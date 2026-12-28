// Container kehoach-sync: 5 phút/lần nhập bổ sung từ Sheet, chép ảnh Drive, gửi mail thông báo.
// Tài khoản dịch vụ Google chỉ có quyền Người xem.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { nhap, docO, BANG_NHAP } from './nhap.mjs';
import { docBiMat } from '../server/app.mjs';

const b64 = x => Buffer.from(typeof x === 'string' ? x : JSON.stringify(x)).toString('base64url');
const cotChu = n => { let s = ''; for (; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + (n - 1) % 26) + s; return s; };
export class Google {
  constructor(tk, { goc = null, cho = null } = {}) { this.tk = tk; this.goc = goc; this.t = null; this.cho = cho || (ms => new Promise(r => setTimeout(r, ms))); }
  async token() {
    if (this.t && this.t.het > Date.now()) return this.t.v;
    const s = Math.floor(Date.now() / 1000), aud = 'https://oauth2.googleapis.com/token';
    const p = b64({ alg: 'RS256', typ: 'JWT' }) + '.' + b64({ iss: this.tk.client_email, aud, iat: s, exp: s + 3600,
      scope: 'https://www.googleapis.com/auth/spreadsheets.readonly https://www.googleapis.com/auth/drive.readonly' });
    const jwt = p + '.' + crypto.sign('RSA-SHA256', Buffer.from(p), this.tk.private_key).toString('base64url');
    const r = await fetch(this.goc ? this.goc + '/token' : aud, { method: 'POST', body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: jwt }), signal: AbortSignal.timeout(30000) });
    if (!r.ok) throw new Error('Google từ chối tài khoản dịch vụ: HTTP ' + r.status);
    const j = await r.json(); this.t = { v: j.access_token, het: Date.now() + (j.expires_in - 120) * 1000 };
    return this.t.v;
  }
  async lay(mien, duong) {
    for (let lan = 0; ; lan++) {
      if (mien === 'sheets.googleapis.com') {      // hạn mức Google 60 lượt đọc/phút → tự giữ ≤ 50
        const n = Date.now(); this.luot = (this.luot || []).filter(t => n - t < 60e3);
        if (this.luot.length >= 50) await this.cho(60e3 - (n - this.luot[0]) + 100);
        this.luot.push(Date.now());
      }
      let r, loi;
      try { r = await fetch((this.goc || 'https://' + mien) + duong, { headers: { Authorization: 'Bearer ' + await this.token() }, signal: AbortSignal.timeout(120000) }); } catch (e) { loi = e; }
      if (r?.ok) return r;
      if (lan < 4 && (loi || r.status === 429 || r.status >= 500)) { await this.cho(Math.min(40e3, 2 ** lan * (r?.status === 429 ? 8000 : 1500))); continue; }
      throw loi || Object.assign(new Error('Google HTTP ' + r.status), { ma: r.status });
    }
  }
  async docSheet(id) {
    const dau = await (await this.lay('sheets.googleapis.com', `/v4/spreadsheets/${id}?fields=properties.timeZone,sheets.properties(title,gridProperties(rowCount,columnCount))&prettyPrint=false`)).json();
    if (dau.properties.timeZone !== 'Asia/Ho_Chi_Minh' && dau.properties.timeZone !== 'Asia/Saigon') throw new Error('Múi giờ bảng tính là ' + dau.properties.timeZone + ', cần Asia/Ho_Chi_Minh');
    const ten = dau.sheets.map(s => s.properties).filter(({ title: t }) => BANG_NHAP.includes(t) || /^HD_[A-Za-z]+_v\d+$/.test(t));
    // Gộp nhiều khoảng vào một yêu cầu, tổng ≤ 4.000 dòng lưới mỗi yêu cầu
    const khoi = [], hang = new Map(ten.map(p => [p.title, []]));
    for (const { title: t, gridProperties: gp } of ten) for (let a = 1, tong = gp?.rowCount || 2000; a <= tong; a += 2000) khoi.push({ t, a, n: Math.min(2000, tong - a + 1), r: `'${t.replace(/'/g, "''")}'!A${a}:${cotChu(gp?.columnCount || 60)}${Math.min(tong, a + 1999)}` });
    while (khoi.length) {
      const lo = [khoi.shift()]; let n = lo[0].n;
      for (let i = 0; i < khoi.length && lo.length < 20;) if (khoi[i].t !== lo.at(-1).t && !lo.some(x => x.t === khoi[i].t) && n + khoi[i].n <= 4000) { n += khoi[i].n; lo.push(khoi.splice(i, 1)[0]); } else i++;
      const q = new URLSearchParams({ prettyPrint: 'false', includeGridData: 'true', fields: 'sheets(properties.title,data(startRow,rowData.values(effectiveValue,effectiveFormat.numberFormat.type)))' });
      lo.forEach(x => q.append('ranges', x.r));
      const j = await (await this.lay('sheets.googleapis.com', `/v4/spreadsheets/${id}?${q}`)).json();
      for (const s of j.sheets || []) for (const d of s.data || []) { const h = hang.get(s.properties.title); if (h) (d.rowData || []).forEach((r, i) => { h[(d.startRow || 0) + i] = (r.values || []).map(docO); }); }
    }
    const ds = ten.map(p => ({ ten: p.title, hang: Array.from(hang.get(p.title), x => x || []) }));
    return ds;
  }
}

/** Chép ảnh đang chờ. Chỉ theo ID, chỉ nhận JPEG/PNG ≤ 20 MB. */
export async function chepAnh(pool, g, thuMuc, soLuong = 40) {
  fs.mkdirSync(thuMuc, { recursive: true });
  const { rows } = await pool.query("SELECT id FROM tep_cho WHERE lan_thu < 5 AND (lan_thu = 0 OR luc < now() - interval '1 hour') ORDER BY lan_thu, luc LIMIT $1", [soLuong]);
  let ok = 0, moi = false;
  for (const { id } of rows) {
    try {
      const md = await (await g.lay('www.googleapis.com', `/drive/v3/files/${id}?fields=mimeType,size,name,trashed&supportsAllDrives=true`)).json();
      if (!['image/jpeg', 'image/png'].includes(md.mimeType) || +md.size > 20 * 1048576) throw new Error('không phải ảnh JPEG/PNG ≤ 20 MB (' + md.mimeType + ')');
      const d = Buffer.from(await (await g.lay('www.googleapis.com', `/drive/v3/files/${id}?alt=media&supportsAllDrives=true`)).arrayBuffer());
      if (d.length !== +md.size) throw new Error('tải thiếu dữ liệu');
      if (!(d[0] === 0xff && d[1] === 0xd8) && d.readUInt32BE(0) !== 0x89504e47) throw new Error('nội dung không phải ảnh');
      fs.writeFileSync(path.join(thuMuc, id + '.tam'), d); fs.renameSync(path.join(thuMuc, id + '.tam'), path.join(thuMuc, id));
      await pool.query(`INSERT INTO tep(id, mime, thu_muc, ten, kich_thuoc, sha256, da_xoa, nguon) VALUES ($1,$2,'ban-cu',$3,$4,$5,$6,'sheet') ON CONFLICT DO NOTHING`,
        [id, md.mimeType, String(md.name).slice(0, 200), d.length, crypto.createHash('sha256').update(d).digest('hex'), !!md.trashed]);
      await pool.query('DELETE FROM tep_cho WHERE id=$1', [id]); ok++; moi = true;
    } catch (e) { await pool.query('UPDATE tep_cho SET lan_thu=lan_thu+1, loi=$2, luc=now() WHERE id=$1', [id, e.message.slice(0, 300)]); }
  }
  if (moi) await pool.query('UPDATE phien_ban SET rev=rev+1');
  return { ok, loi: rows.length - ok };
}

export async function guiMail(pool, gui) {
  await pool.query("DELETE FROM hang_cho_mail WHERE created_at < now() - interval '30 days'");
  const { rows } = await pool.query("SELECT * FROM hang_cho_mail WHERE gui_luc IS NULL AND lan_thu < 5 AND created_at > now() - interval '2 days' ORDER BY id LIMIT 20");
  for (const m of rows) {
    try { await gui({ to: m.den, subject: m.tieu_de, html: m.html }); await pool.query('UPDATE hang_cho_mail SET gui_luc=now() WHERE id=$1', [m.id]); }
    catch (e) { await pool.query('UPDATE hang_cho_mail SET lan_thu=lan_thu+1, loi=$2 WHERE id=$1', [m.id, String(e.message).slice(0, 300)]); }
  }
}

export async function motLuot(pool, g, sheetId, o) {
  await pool.query("DELETE FROM lich_su_sheet WHERE luc < now() - interval '180 days'");
  await pool.query("DELETE FROM sync_runs WHERE bat_dau < now() - interval '30 days'");
  const { rows: [r] } = await pool.query('INSERT INTO sync_runs DEFAULT VALUES RETURNING id');
  try {
    const kq = await nhap(pool, await g.docSheet(sheetId), o);
    await pool.query('UPDATE sync_runs SET ket_thuc=now(), ok=$2, them=$3, xung_dot=$4, chi_tiet=$5 WHERE id=$1', [r.id, !kq.loi.length, kq.them, kq.xungDot, JSON.stringify({ loi: kq.loi, bang: kq.chiTiet })]);
    return kq;
  } catch (e) {
    await pool.query('UPDATE sync_runs SET ket_thuc=now(), ok=false, chi_tiet=$2 WHERE id=$1', [r.id, JSON.stringify({ loi: [e.message] })]);
    throw e;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const pool = new pg.Pool({ connectionString: docBiMat('DATABASE_URL'), max: 2 });
  const g = new Google(JSON.parse(docBiMat('GOOGLE_SA'))), sheetId = docBiMat('SHEET_ID');
  const mk = docBiMat('SMTP_PASS', false);
  let gui = null;
  if (mk && process.env.SMTP_USER) {
    const t = (await import('nodemailer')).default.createTransport({ host: 'smtp.gmail.com', port: 465, secure: true, auth: { user: process.env.SMTP_USER, pass: mk } });
    gui = m => t.sendMail({ from: `"SAPULICO KS Bot" <${process.env.SMTP_USER}>`, ...m });
  }
  const mot = process.argv.includes('--mot-lan');
  for (;;) {
    let ma = 0;
    try { const k = await motLuot(pool, g, sheetId, { theoSheet: process.env.THEO_SHEET !== '0' }); console.log(new Date().toISOString(), JSON.stringify(k)); if (k.loi.length) ma = 6; }
    catch (e) { console.error(new Date().toISOString(), 'nhập lỗi:', e.message); ma = 4; }
    try { console.log('ảnh', JSON.stringify(await chepAnh(pool, g, process.env.THU_MUC_ANH || '/data/anh', mot ? 100000 : 200))); if (gui) await guiMail(pool, gui); }
    catch (e) { console.error('ảnh/mail lỗi:', e.message); }
    if (mot) { await pool.end(); process.exit(ma); }
    await new Promise(r => setTimeout(r, 300e3));
  }
}
