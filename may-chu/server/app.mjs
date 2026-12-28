import vm from 'node:vm';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { pipeline } from 'node:stream';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { Kho } from './kho.mjs';
import { napMa, taoNguCanh, Dem, tenTep } from './nghiep-vu.mjs';
import { giai } from './khoa.mjs';
import tkLib from './taikhoan-client.cjs';

const DAY = path.dirname(fileURLToPath(import.meta.url));
const MAX_BODY = 20 * 1024 * 1024;           // chỉ khi kèm token hợp lệ ở header X-Token
const MAX_AN_DANH = 64 * 1024, MAX_DANG_NHAN = 60 * 1024 * 1024, MAX_NHAN_AN_DANH = 10 * 1024 * 1024, MAX_CHO = 200;
const CHI_ADMIN = new Set(['taikhoan', 'phan quyen', 'KPI_Targets', 'notification_targets']);
// Lệnh chỉ đọc: không lấy khoá ghi
const CHI_DOC = new Set(['refresh', 'list', 'kpi', 'report', 'users', 'docs_list', 'schedule_list', 'export_raw', 'photo_base64', 'check_dup', 'hd_info']);
const loi = (s, ma = 200) => ({ ma, than: JSON.stringify({ ok: false, error: s }) });

export const TAIKHOAN = 'https://taikhoan.lavipco.com';
/** Token của taikhoan (dạng v1.<…>.<…>), có thể kèm tiền tố 'hd.' (token cấp cho app Quản lý HĐ). Chỉ kiểm dạng — chữ ký do taikhoan kiểm qua whoami. */
export const laTokenTK = t => typeof t === 'string' && /^(hd\.)?v1\.[A-Za-z0-9_-]{10,600}\.[A-Za-z0-9_-]{43}$/.test(t);
const HET = 'Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại';

export async function taoApp({ dsn, biMat, goc, thuMucAnh, nguon = path.join(DAY, '../nguon/Code.gs'), DateLop, nhatKy = () => {}, guiMail = true, tk, nhoGiay = 10 }) {
  // Tài khoản dùng chung: đăng nhập + kiểm phiên đều hỏi taikhoan (API nội bộ accounts-admin:3101), app không giữ mật khẩu
  tk ||= tkLib.createClient({ app: 'kehoach', keyFile: process.env.TAIKHOAN_APP_KEY_FILE || '/run/secrets/acc_app_kehoach_key' });
  if (!biMat?.AUTH_SALT || biMat.AUTH_SALT.length < 32) throw new Error('Thiếu AUTH_SALT (≥ 32 ký tự)');
  const pool = new pg.Pool({ connectionString: dsn, max: 5 });
  pool.on('error', e => nhatKy('pg: ' + e.message));
  const kho = new Kho(pool), dem = new Dem(DateLop ? DateLop.now : undefined), ma = napMa(nguon);
  fs.mkdirSync(thuMucAnh, { recursive: true });

  let hang = Promise.resolve();                       // xử lý lần lượt từng yêu cầu
  const lanLuot = f => { const p = hang.then(f, f); hang = p.catch(() => {}); return p; };

  async function chay(viec, chiDoc, nguoi = null) {
    const c = await pool.connect();
    try {
      await c.query(chiDoc ? 'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY' : 'BEGIN');
      // Khoá phiên bản: job nhập từ Sheet và API không bao giờ ghi chen nhau
      if (!chiDoc) await c.query('SELECT rev FROM phien_ban FOR UPDATE');
      if (await kho.nap(c)) { dem.remove('hd_data'); for (const k of [...dem.m.keys()]) if (/^(hd_idx|cid_)/.test(k)) dem.remove(k); }
      const kq = await viec(taoNguCanh(ma, { kho, dem, biMat, goc, thuMucAnh, DateLop, guiMail, nguoi, taikhoanUrl: TAIKHOAN, nhatKy: e => nhatKy('nghiệp vụ: ' + (e?.message || e)) }), c);
      if (kho.bay) {
        if (chiDoc) throw Object.assign(new Error('can-ghi'), { canGhi: true });
        const rev = await kho.ghi(c);
        await c.query('COMMIT');
        kho.xong(rev);
      } else await c.query('COMMIT');
      return kq;
    } catch (e) {
      // Lỗi quyền/đầu vào chưa đổi gì trong bộ nhớ → không nạp lại cả CSDL
      if (kho.bay || e.code) kho.huy();
      await c.query('ROLLBACK').catch(() => {});
      throw e;
    } finally { c.release(); }
  }

  // ===== Lệnh chỉ có ở bản máy chủ =====
  const quyen = (ctx, token) => {
    const u = ctx.__goi('verifyToken', [token]);
    if (u.scope || !ctx.__goi('can', [u.role, 'manage'])) throw new Error('Tài khoản không có quyền quản lý');
    return u;
  };
  const RIENG = {
    may_chu: async (ctx, c, b) => {
      const u = ctx.__goi('verifyToken', [b.token]);
      const { rows: [r] } = await c.query('SELECT ket_thuc FROM sync_runs WHERE ok ORDER BY id DESC LIMIT 1');
      const { rows: [n] } = await c.query("SELECT count(*)::int n FROM sheet_xung_dot WHERE trang_thai='cho'");
      const ql = !u.scope && ctx.__goi('can', [u.role, 'manage']);
      return { ok: true, nhap_luc: r?.ket_thuc || null, ...(ql ? { cho_xem: n.n } : {}) };
    },
    xd_list: async (ctx, c, b) => {
      quyen(ctx, b.token);
      const { rows } = await c.query(`SELECT x.bang, x.khoa, x.loai, x.dong_sheet, x.hash, x.luc, d.o, b.cot FROM sheet_xung_dot x
        LEFT JOIN dong d ON d.bang=x.bang AND d.khoa=x.khoa LEFT JOIN bang b ON b.ten=x.bang
        WHERE x.trang_thai='cho' ORDER BY x.luc DESC LIMIT 200`);
      const { rows: [n] } = await c.query("SELECT count(*)::int n FROM sheet_xung_dot WHERE trang_thai='cho'");
      const chon = (d, cot) => d.map(o => { const g = k => o[cot.indexOf(k)] ?? ''; return `${g('Gói')} ${g('Năm')}: ${g('Mã HM')} × ${g('Hệ số')}`; }).join('; ');
      const items = rows.map(r => {
        if (r.loai === 'khac_lua_chon') return { bang: r.bang, khoa: r.khoa, loai: r.loai, hash: r.hash, luc: r.luc, khac: [{ cot: 'Hạng mục hợp đồng',
          may_chu: chon((kho.bang.get(r.bang)?.dong || []).filter(d => d.khoa?.startsWith(r.khoa + '|')).map(d => d.o), r.cot), sheet: chon(r.dong_sheet.dong.map(giai), r.cot) }] };
        const o = r.o ? giai(r.o) : null, s = Object.fromEntries(Object.entries(r.dong_sheet).map(([k, v]) => [k, giai([v])[0]]));
        const khac = [];
        for (const k of Object.keys(s)) {
          const i = r.cot ? r.cot.indexOf(k) : -1, a = o && i >= 0 ? o[i] ?? '' : '';
          if (!o || JSON.stringify(a) !== JSON.stringify(s[k])) khac.push({ cot: k, may_chu: a, sheet: s[k] });
        }
        return { bang: r.bang, khoa: r.khoa, loai: r.loai, hash: r.hash, luc: r.luc, khac: khac.filter(k => k.sheet !== '' || k.may_chu !== '') };
      });
      return { ok: true, items, tong: n.n };
    },
    xd_xu_ly: async (ctx, c, b) => {
      const u = quyen(ctx, b.token), chon = String(b.chon);
      if (!['sheet', 'may_chu'].includes(chon)) return { ok: false, error: 'Lựa chọn không hợp lệ' };
      const { rows: [x] } = await c.query("SELECT * FROM sheet_xung_dot WHERE bang=$1 AND khoa=$2 AND trang_thai='cho' FOR UPDATE", [String(b.bang), String(b.khoa)]);
      if (!x) return { ok: false, error: 'Mục này đã được xử lý' };
      if (x.hash !== b.hash) return { ok: false, error: 'Dòng trên Sheet vừa đổi lần nữa — tải lại danh sách rồi chọn' };
      if (x.loai === 'ca_bang') {                       // thay đổi bất thường ở cả bảng: admin cho phép 1 lần hoặc giữ nguyên
        if (u.role !== 'admin') return { ok: false, error: 'Chỉ admin được cho phép thay đổi cả bảng' };
        if (chon === 'sheet') await c.query('UPDATE bang SET cot_sheet=NULL, cho_phep=true WHERE ten=$1', [x.bang]);
        await c.query('UPDATE sheet_xung_dot SET trang_thai=$3, xu_ly_boi=$4, xu_ly_luc=now() WHERE bang=$1 AND khoa=$2', [x.bang, x.khoa, chon === 'sheet' ? 'sheet' : 'bo_qua', u.username]);
        ctx.__goi('appendAuditLog', ['xung_dot', u.username, x.bang, x.khoa, chon === 'sheet' ? 'cho phép cập nhật cả bảng theo Sheet' : 'giữ bản máy chủ']);
        return { ok: true };
      }
      if (x.loai === 'khac_lua_chon') {                 // hạng mục HĐ: xử lý nguyên nhóm (loại, STT)
        const bang = kho.bang.get(x.bang), nhom = () => bang.dong.findIndex(r => r.khoa?.startsWith(x.khoa + '|'));
        const cu = bang.dong.filter(r => r.khoa?.startsWith(x.khoa + '|')).map(r => r.o);
        if (chon === 'sheet') {
          for (let i; (i = nhom()) >= 0;) bang._xoaHang(i + 2, 1);
          for (const o of x.dong_sheet.dong) bang._them(giai(o));
          // nhóm lại đúng theo Sheet → các lần sau tiếp tục tự cập nhật
          kho.sauGhi.push(["UPDATE dong SET nguon='sheet', sua_luc=NULL WHERE bang=$1 AND starts_with(khoa, $2)", [x.bang, x.khoa + '|']], ['DELETE FROM dong_da_xoa WHERE bang=$1 AND starts_with(khoa, $2)', [x.bang, x.khoa + '|']]);
        }
        else await c.query('UPDATE dong SET sua_luc=now() WHERE bang=$1 AND starts_with(khoa, $2)', [x.bang, x.khoa + '|']);
        await c.query('INSERT INTO nhom_hash(bang, khoa, hash) VALUES ($1,$2,$3) ON CONFLICT (bang, khoa) DO UPDATE SET hash=$3', [x.bang, x.khoa, x.hash]);
        await c.query('UPDATE sheet_xung_dot SET trang_thai=$3, xu_ly_boi=$4, xu_ly_luc=now() WHERE bang=$1 AND khoa=$2', [x.bang, x.khoa, chon, u.username]);
        ctx.__goi('appendAuditLog', ['xung_dot', u.username, x.bang, x.khoa, (chon === 'sheet' ? 'lấy theo Sheet · trước đó: ' + JSON.stringify(cu).slice(0, 3000) : 'giữ bản máy chủ')]);
        return { ok: true };
      }
      if (x.loai !== 'khac_noi_dung' && chon === 'sheet') return { ok: false, error: 'Dòng này không lấy theo Sheet được (thiếu hoặc trùng mã) — sửa mã trên Sheet' };
      const bang = kho.bang.get(x.bang), d = bang?.dong.find(r => r.khoa === x.khoa);
      if (x.loai === 'khac_noi_dung' && !d && chon === 'sheet') return { ok: false, error: 'Dòng không còn trên máy chủ' };
      const cu = {};
      if (chon === 'sheet') {
        if (CHI_ADMIN.has(x.bang) && u.role !== 'admin') return { ok: false, error: 'Chỉ admin được nhận thay đổi tài khoản, phân quyền, cấu hình' };
        const h = Object.keys(x.dong_sheet), v = giai(Object.values(x.dong_sheet));
        bang.cot.forEach((k, i) => { const j = h.indexOf(k); if (j >= 0) { cu[k] = d.o[i]; while (d.o.length <= i) d.o.push(''); d.o[i] = v[j]; } });
        bang._cham(d);
        kho.sauGhi.push(["UPDATE dong SET sua_luc=NULL WHERE bang=$1 AND khoa=$2 AND nguon='sheet'", [x.bang, x.khoa]]);
      }
      if (d) await c.query('UPDATE dong SET sheet_hash=$3, sua_luc=now() WHERE bang=$1 AND khoa=$2', [x.bang, x.khoa, x.hash]);
      await c.query('UPDATE sheet_xung_dot SET trang_thai=$3, xu_ly_boi=$4, xu_ly_luc=now() WHERE bang=$1 AND khoa=$2', [x.bang, x.khoa, d ? chon : 'bo_qua', u.username]);
      ctx.__goi('appendAuditLog', ['xung_dot', u.username, x.bang, x.khoa, (chon === 'sheet' ? 'lấy theo Sheet' : 'giữ bản máy chủ') +
        (chon === 'sheet' ? ' · trước đó: ' + JSON.stringify(cu).slice(0, 3000) : '')]);
      return { ok: true };
    }
  };

  // ===== Phiên taikhoan: whoami ở mỗi yêu cầu cần quyền, nhớ tối đa nhoGiay giây (mặc định 10) (tài liệu cho phép ≤ 60) =====
  const bay = () => (DateLop || Date).now();
  const nho = new Map(), hanTK = new Map();
  const ghiHan = (t, giay, nhoMay) => { if (hanTK.size > 5000) hanTK.clear(); hanTK.set(t, { het: bay() + Math.max(60, Number(giay) || 0) * 1000, nho: nhoMay === true }); };
  /** → { token, user, het_han } hoặc null (token sai / hết hạn / bị khoá / bị bỏ quyền). Lỗi kết nối taikhoan → ném. */
  async function xacThuc(token) {
    if (!laTokenTK(token)) return null;
    const e = nho.get(token);
    if (e && e.het > bay()) return e.n;
    const goc = token.replace(/^hd\./, '');
    const user = await tk.whoami(goc);
    if (!user) { nho.delete(token); hanTK.delete(goc); return null; }
    if (nho.size > 5000) nho.clear();
    const h = hanTK.get(goc), n = { token, user, het_han: h ? h.het : bay() + 30 * 60 * 1000, remember: h ? h.nho : true };
    nho.set(token, { n, het: bay() + nhoGiay * 1000 });
    return n;
  }
  const veMay = (r, b) => ({ ok: true, token: r.token, username: r.user.ten_dang_nhap, full_name: r.user.ho_ten || r.user.ten_dang_nhap, role: r.user.vai_tro,
    must_change: false, remember: b.remember === true, expires_at: hanTK.get(r.token).het });
  /** Danh bạ người khảo sát (sheet taikhoan, không mật khẩu): thêm người mới đăng nhập lần đầu để danh sách / KPI có tên. */
  const ghiDanhBa = u => lanLuot(async () => {
    const f = ctx => {
      const ss = ctx.SpreadsheetApp.openById();
      let sh = ss.getSheetByName('taikhoan');
      if (!sh) { sh = ss.insertSheet('taikhoan'); sh.appendRow(JSON.parse(vm.runInContext('JSON.stringify(TAIKHOAN_HEADER)', ctx))); }
      const [h, ...r] = sh.getDataRange().getValues(), iu = h.indexOf('username');
      if (iu < 0 || r.some(x => String(x[iu]).trim().toLowerCase() === String(u.ten_dang_nhap).toLowerCase())) return;
      sh.appendRow(h.map(k => ({ username: u.ten_dang_nhap, full_name: u.ho_ten || u.ten_dang_nhap, role: u.vai_tro, active: true, created_at: new Date() })[k] ?? ''));
    };
    try { await chay(f, true); } catch (e) { if (!e.canGhi) throw e; await chay(f, false); }
  }).catch(e => nhatKy('danh bạ: ' + e.message));
  const loiTK = r => loi((r && r.message) || 'Máy chủ tài khoản đang bận, thử lại sau ít phút');
  /** Lệnh tài khoản: chuyển cho taikhoan, không vào mã nghiệp vụ. */
  async function lenhTaiKhoan(lenh, b, ip) {
    if (lenh === 'login' || lenh === 'sso_exchange') {
      const r = lenh === 'login' ? await tk.login(String(b.username ?? '').trim(), String(b.password ?? ''), { ip }) : await tk.exchange(String(b.ma ?? ''));
      if (r && r.status === 'ok' && r.token && r.user) {
        ghiHan(r.token, r.het_han_giay, b.remember); await ghiDanhBa(r.user);
        return { ma: 200, than: JSON.stringify(veMay(r, b)) };
      }
      // Mật khẩu tạm: đổi ở trang đăng nhập chung của taikhoan rồi quay về login.html?ma=…
      if (r && r.status === 'must_change_password') return loi('Mật khẩu tạm — cần đổi mật khẩu ở trang tài khoản LAVIPCO');
      return lenh === 'login' ? loiTK(r) : loi('Mã đăng nhập không hợp lệ hoặc đã hết hạn — đăng nhập lại');
    }
    // change_password: đổi ở taikhoan (mật khẩu dùng chung mọi app), cấp token mới
    const n = await xacThuc(b.token);
    if (!n || n.token.startsWith('hd.')) return loi(HET);
    const r = await tk.changePassword(n.user.ten_dang_nhap, String(b.current_password ?? ''), String(b.new_password ?? ''), { ip });
    if (r && r.status === 'ok' && r.token) { nho.delete(b.token); ghiHan(r.token, r.het_han_giay, n.remember); return { ma: 200, than: JSON.stringify({ ok: true, message: 'Đã đổi mật khẩu', token: r.token, expires_at: hanTK.get(r.token).het, remember: n.remember }) }; }
    return loiTK(r);
  }
  const saiIp = new Dem(DateLop ? DateLop.now : undefined);
  const dangNhan = { that: 0, an: 0 }; let dangCho = 0;

  async function api(than, ip = '') {
    let b;
    try { b = JSON.parse(than); } catch { return loi('invalid JSON body'); }
    if (!b || typeof b !== 'object' || Array.isArray(b)) return loi('invalid JSON body');
    const lenh = String(b.action);
    let nguoi = null;
    if (lenh === 'login' || lenh === 'sso_exchange' || lenh === 'change_password') {
      if (String(b.username ?? '').length > 64 || String(b.password ?? '').length > 200 || String(b.ma ?? '').length > 200) return loi('Sai tên đăng nhập hoặc mật khẩu');
      if (lenh !== 'change_password' && Number(saiIp.get(ip) || 0) >= 100) return loi('Sai mật khẩu quá nhiều lần từ mạng này. Thử lại sau 15 phút.');
      try {
        const kq = await lenhTaiKhoan(lenh, b, ip);
        if (lenh === 'login' && kq.than.startsWith('{"ok":false') && !kq.than.includes('Mật khẩu tạm')) { const e = saiIp.m.get(ip); if (saiIp.get(ip) === null) saiIp.put(ip, 1, 900); else e.v = String(Number(e.v) + 1); }   // cửa sổ cố định 15 phút
        return kq;
      } catch (e) { nhatKy('taikhoan ' + lenh + ': ' + e.message); return loi('Máy chủ tài khoản đang bận, thử lại sau ít phút', 503); }
    }
    if (lenh !== 'reset_own_password' && b.token !== undefined) {
      try { nguoi = await xacThuc(b.token); } catch (e) { nhatKy('taikhoan whoami: ' + e.message); return loi('Máy chủ tài khoản đang bận, thử lại sau ít phút', 503); }
      if (!nguoi) return loi(HET);   // sai / hết hạn / bị khoá / bị bỏ quyền ở taikhoan → app đăng xuất
    } else if (lenh !== 'reset_own_password' && b.token === undefined && Object.hasOwn(RIENG, lenh)) return loi('missing token');
    if (dangCho >= MAX_CHO) return loi('Máy chủ đang bận, thử lại sau ít phút', 503);
    const viec = Object.hasOwn(RIENG, lenh)
      ? async (ctx, c) => JSON.stringify(await RIENG[lenh](ctx, c, b))
      : async ctx => ctx.doPost({ postData: { contents: than } });
    const chayN = (d) => chay(viec, d, nguoi);
    const chiDoc = CHI_DOC.has(lenh) || lenh === 'may_chu' || lenh === 'xd_list';
    dangCho++;
    try {
      const kq = { ma: 200, than: await lanLuot(async () => {
        try { return await chayN(chiDoc); }
        catch (e) { if (e.canGhi) return chayN(false); throw e; }
      }) };
      return kq;
    } catch (e) {
      if (Object.hasOwn(RIENG, lenh) && !e.code) return loi(e.message);
      nhatKy('lỗi lệnh ' + lenh.slice(0, 30) + ': ' + (e.code || '') + ' ' + e.message);
      return loi('Máy chủ đang bận, thử lại sau ít phút', 503);
    } finally { dangCho--; }
  }

  const dauAnh = { 'Cache-Control': 'private, max-age=86400', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; sandbox", 'Referrer-Policy': 'no-referrer' };
  const may = http.createServer((q, r) => {
    const tra = (ma, than, loai = 'application/json; charset=utf-8') => { r.writeHead(ma, { 'Content-Type': loai, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }); r.end(than); };
    let u; try { u = new URL(q.url, 'http://x'); } catch { return tra(400, '{"ok":false}'); }
    if (u.pathname === '/healthz') {
      return pool.query("SELECT (SELECT ket_thuc FROM sync_runs WHERE ok ORDER BY id DESC LIMIT 1) t").then(x => tra(200, JSON.stringify({ ok: true, nhap_luc: x.rows[0].t })), () => tra(503, '{"ok":false}'));
    }
    if (u.pathname === '/anh' && (q.method === 'GET' || q.method === 'HEAD')) {
      const id = u.searchParams.get('id') || '';
      if (!/^[A-Za-z0-9_-]{10,100}$/.test(id)) return tra(404, '{"ok":false}');
      return pool.query('SELECT mime, kich_thuoc FROM tep WHERE id=$1 AND NOT da_xoa', [id]).then(({ rows: [t] }) => {
        if (!t) return tra(404, '{"ok":false}');
        const f = fs.createReadStream(path.join(thuMucAnh, tenTep(id)));
        f.on('error', () => r.headersSent ? r.destroy() : tra(404, '{"ok":false}'));
        f.on('open', () => { r.writeHead(200, { ...dauAnh, 'Content-Type': t.mime, 'Content-Length': t.kich_thuoc }); q.method === 'HEAD' ? (f.destroy(), r.end()) : pipeline(f, r, () => {}); });
      }).catch(() => tra(503, '{"ok":false}'));
    }
    if (u.pathname === '/api' && q.method === 'GET') return tra(200, '{"ok":true,"service":"khaosat","version":"may-chu"}');
    if (u.pathname !== '/api' || q.method !== 'POST') return tra(404, '{"ok":false,"error":"not found"}');
    // Trang khác không được gọi hộ (không mở CORS)
    if (q.headers.origin && q.headers.origin !== goc) return tra(403, '{"ok":false,"error":"forbidden origin"}');
    const xt = q.headers['x-token'];
    // Thân lớn (ảnh) chỉ nhận khi token ở header là phiên taikhoan còn hiệu lực (whoami trước khi đọc thân)
    q.pause();
    (laTokenTK(xt) ? xacThuc(xt).catch(() => null) : Promise.resolve(null)).then(x => nhan(q, r, tra, !!x));
  });
  function nhan(q, r, tra, that) {
    const loai = that ? 'that' : 'an', tran = that ? MAX_BODY : MAX_AN_DANH, tranTong = that ? MAX_DANG_NHAN : MAX_NHAN_AN_DANH;
    if (Number(q.headers['content-length'] || 0) > tran) { r.setHeader('Connection', 'close'); return tra(413, '{"ok":false,"error":"Dữ liệu quá lớn"}'); }
    if (dangNhan[loai] > tranTong) { r.setHeader('Connection', 'close'); return tra(503, '{"ok":false,"error":"Máy chủ đang bận, thử lại sau ít phút"}'); }
    let n = 0, m = [], tinh = 0; const nha = () => { dangNhan[loai] -= tinh; tinh = 0; clearTimeout(hen); };
    const hen = setTimeout(() => q.destroy(), that ? 120000 : 15000);
    q.on('data', d => { n += d.length; if (n > tran) { m = []; if (n > tran * 2 + 1048576) q.destroy(); return; }
      tinh += d.length; dangNhan[loai] += d.length; m.push(d);
      if (dangNhan[loai] > tranTong) { m = []; q.destroy(); } });
    q.on('error', () => {}); r.on('close', nha);
    q.on('end', () => {
      clearTimeout(hen);
      if (n > tran) return tra(413, '{"ok":false,"error":"Dữ liệu quá lớn"}');
      const than = Buffer.concat(m).toString('utf8'); m = [];
      const ip = String(q.headers['x-forwarded-for'] || q.socket.remoteAddress).split(',').pop().trim().slice(0, 64);
      api(than, ip).then(x => tra(x.ma, x.than));
    });
    q.resume();
  }
  may.requestTimeout = 120000; may.headersTimeout = 15000; may.maxConnections = 2000;
  return { may, pool, kho, api, chay: (f, d) => lanLuot(() => chay(f, d)), dong: async () => { await new Promise(x => may.close(x)); await pool.end(); } };
}

/** Bí mật đọc từ tệp (docker secrets), không qua biến môi trường. */
export const docBiMat = (ten, batBuoc = true) => {
  const f = process.env[ten + '_FILE'];
  if (f && fs.existsSync(f)) return fs.readFileSync(f, 'utf8').trim();
  if (batBuoc) throw new Error('Thiếu tệp bí mật ' + ten);
  return undefined;
};

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (new Date('2026-01-01').getTimezoneOffset() !== -420) throw new Error('Phải đặt TZ=Asia/Ho_Chi_Minh');
  const app = await taoApp({ dsn: docBiMat('DATABASE_URL'), biMat: { AUTH_SALT: docBiMat('AUTH_SALT') },
    goc: process.env.GOC, thuMucAnh: process.env.THU_MUC_ANH || '/data/anh', guiMail: process.env.GUI_MAIL === '1', nhatKy: s => console.error(new Date().toISOString(), s) });
  app.may.listen(Number(process.env.PORT || 3000), () => console.log('kehoach API :3000'));
  for (const s of ['SIGTERM', 'SIGINT']) process.on(s, () => app.dong().then(() => process.exit(0)));
}
