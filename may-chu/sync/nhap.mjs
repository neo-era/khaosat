// Nhập bổ sung MỘT CHIỀU Sheet (bản cũ) → PostgreSQL. Chỉ thêm khoá mới; không xoá, không ghi đè.
import { SHEET_KS, cotKhoa, khoaDong, bamDong, ma } from '../server/khoa.mjs';

const KHAC = ['taikhoan', 'phan quyen', 'KPI_Targets', 'notification_targets', 'tailieu', 'lichcongtac', 'sobbht', 'Audit', 'TrinhSo_ChoCot', 'HD_ChonHM'];
export const BANG_NHAP = [...SHEET_KS, ...KHAC];
const RE_HD = /^HD_[A-Za-z]+_v(\d+)$/;

/** Ô công thức lỗi (#REF!, #N/A…): dòng chứa ô này không được nhập/cập nhật. */
export const LOI = Object.freeze({ $loi: 1 });
/** Ô của Sheets API → giá trị JS (giống getValues của Apps Script). */
export function docO(c) {
  const v = c?.effectiveValue;
  if (!v) return '';
  if ('stringValue' in v) return v.stringValue;
  if ('boolValue' in v) return v.boolValue;
  if ('errorValue' in v) return LOI;
  if ('numberValue' in v) {
    const t = c.effectiveFormat?.numberFormat?.type;
    if (t === 'DATE' || t === 'DATE_TIME') return new Date(Math.round(v.numberValue * 86400) * 1000 - 25569 * 86400e3 - 7 * 3600e3);
    return v.numberValue;
  }
  return '';
}
const trong = v => v === '' || v === null || v === undefined;

/**
 * An toàn: tài khoản bị khoá hoặc bị xoá hẳn ở bản cũ thì khoá ở bản mới. Chỉ mở lại khi chính job này đã khoá.
 * Chống khoá nhầm hàng loạt: mất dòng phải vắng 2 lượt liền; >3 tài khoản cùng lúc hoặc admin cuối cùng → không khoá, báo lỗi.
 */
async function khoaTaiKhoan(c, { ten, cot, co, tkSheet, kq }) {
  const i = cot.indexOf('active'), r0 = cot.indexOf('role');
  const tt = new Map((await c.query('SELECT khoa, hash FROM nhom_hash WHERE bang=$1', [ten])).rows.map(r => [r.khoa, r.hash]));
  const dat = (k, h) => h ? c.query('INSERT INTO nhom_hash(bang, khoa, hash) VALUES ($1,$2,$3) ON CONFLICT (bang, khoa) DO UPDATE SET hash=$3', [ten, k, h]) : c.query('DELETE FROM nhom_hash WHERE bang=$1 AND khoa=$2', [ten, k]);
  const ghi = async (k, r, v, lyDo) => {
    const x = r.o.slice(); while (x.length <= i) x.push(''); x[i] = v; r.o = x;
    await c.query('UPDATE dong SET o=$3, sua_luc=now(), updated_at=now() WHERE bang=$1 AND khoa=$2', [ten, k, JSON.stringify(x)]);
    await c.query(`INSERT INTO bang(ten, cot, co_tieu_de) VALUES ('Audit','["timestamp","action","username","target_sheet","target_stt","note"]',true) ON CONFLICT DO NOTHING`);
    await c.query("INSERT INTO dong(bang, thu_tu, o) SELECT 'Audit', coalesce(max(thu_tu),0)+1, $1::jsonb FROM dong WHERE bang='Audit'", [JSON.stringify([{ $d: new Date().toISOString() }, v ? 'mo_khoa_tu_sheet' : 'khoa_tu_sheet', 'job nhập', 'taikhoan', k, lyDo])]);
  };
  const khoa = []; let doi = false;
  for (const [k, r] of co) {
    const s = tkSheet.get(k), t = tt.get(k), dangMo = r.o[i] === true;
    if (s?.boQua) continue;
    if (s?.mo) { if (t) { if (t.startsWith('khoa') && !dangMo) { await ghi(k, r, true, 'Sheet đã mở lại'); doi = true; } await dat(k, null); } continue; }
    if (s) { if (dangMo && s.h !== r.sheet_hash && t !== 'khoa:active') khoa.push([k, r, 'khoa:active', 'bị khoá ở Sheet']); continue; }
    if (r.nguon !== 'sheet' || t?.startsWith('khoa')) continue;
    if (t !== 'vang:1') { await dat(k, 'vang:1'); continue; }
    if (dangMo) khoa.push([k, r, 'khoa:mat', 'không còn trong Sheet']);
  }
  if (!khoa.length) return doi;
  const bo = new Set(khoa.map(x => x[0])), conAdmin = [...co].some(([k, r]) => !bo.has(k) && r.o[r0] === 'admin' && r.o[i] === true);
  if (khoa.length > 3 || !conAdmin) { kq.loi.push(`Sheet taikhoan khoá/mất ${khoa.length} tài khoản${conAdmin ? '' : ', gồm admin cuối cùng'} — chưa khoá ở máy chủ, cần admin xem: ${[...bo].slice(0, 10).join(', ')}`); return doi; }
  for (const [k, r, h, l] of khoa) { await ghi(k, r, false, l); await dat(k, h); }
  return true;
}

/** Hạng mục HĐ: mỗi (loại, STT) là một nhóm tối đa 3 mã — so và xử lý nguyên nhóm, không trộn cũ với mới. */
async function nhomHD(c, { ten, s, cotS, cot, co, max, xungDot, xdCho, xep, theoSheet, ct, kq }) {
  const nhomLoi = new Set(); let coLoi = false;
  const nhom = new Map(), goc = new Map((await c.query('SELECT khoa, hash FROM nhom_hash WHERE bang=$1', [ten])).rows.map(r => [r.khoa, r.hash]));
  for (const h of s.hang.slice(1)) {
    const o = h.slice(0, cotS.length); if (o.every(trong)) continue;
    ct.sheet++;
    const loi = o.includes(LOI), k = khoaDong(ten, cotS, o.map((v, i) => v === LOI ? (cotS[i] === 'Mã HM' ? '#' : '') : v)); if (!k) { if (loi) coLoi = true; continue; }
    const g = k.split('|').slice(0, 2).join('|'); if (loi) { nhomLoi.add(g); } const m = nhom.get(g) || nhom.set(g, new Map()).get(g); if (!m.has(k)) m.set(k, o);
  }
  if (!ct.sheet) return false;                                       // sheet trắng: không làm gì
  if (coLoi) { kq.loi.push(`Sheet "${ten}" có dòng lỗi không đọc được loại/STT — đã dừng nhập bảng này`); return false; }
  if (nhomLoi.size) kq.loi.push(`Sheet "${ten}" có ô lỗi ở ${nhomLoi.size} bản ghi, chưa nhập`);
  const mc = new Map(); for (const [k, r] of co) { const g = k.split('|').slice(0, 2).join('|'); (mc.get(g) || mc.set(g, []).get(g)).push(r); }
  for (const g of goc.keys()) if (!nhom.has(g)) nhom.set(g, new Map());   // bỏ chọn ở Sheet
  for (const g of nhomLoi) nhom.delete(g);
  let doi = false; const loMoi = [], loHash = [], xoaNhom = new Set((await c.query('SELECT khoa FROM dong_da_xoa WHERE bang=$1', [ten])).rows.map(r => r.khoa.split('|').slice(0, 2).join('|')));
  for (const [g, m] of nhom) {
    const h = [...m.values()].map(o => bamDong(cotS, o)).sort().join('').slice(0, 640) || 'trong';
    const bam = bamDong(['x'], [h]), cu = mc.get(g) || [];
    if (goc.get(g) === bam) { if (xdCho.has(g)) await c.query("DELETE FROM sheet_xung_dot WHERE bang=$1 AND khoa=$2 AND trang_thai='cho'", [ten, g]); continue; }
    const chuaSua = goc.has(g) && cu.every(r => r.nguon === 'sheet' && !r.sua_luc) && !xoaNhom.has(g);
    if ((!goc.has(g) && !cu.length) || (theoSheet && chuaSua)) {
      if (!cu.length && !goc.has(g)) { for (const [k, o] of m) loMoi.push({ t: ++max, k, o: ma(xep(o)) }); loHash.push({ k: g, h: bam }); ct.them += m.size; kq.them += m.size; doi = true; continue; }
      await c.query('DELETE FROM dong WHERE bang=$1 AND starts_with(khoa, $2)', [ten, g + '|']);
      for (const [k, o] of m) await c.query("INSERT INTO dong(bang, thu_tu, khoa, o, nguon, nhap_luc) VALUES ($1,$2,$3,$4,'sheet',now())", [ten, ++max, k, JSON.stringify(ma(xep(o)))]);
      await c.query('INSERT INTO nhom_hash(bang, khoa, hash) VALUES ($1,$2,$3) ON CONFLICT (bang, khoa) DO UPDATE SET hash=$3', [ten, g, bam]);
      await c.query("DELETE FROM sheet_xung_dot WHERE bang=$1 AND khoa=$2 AND trang_thai='cho'", [ten, g]);
      ct.them += m.size; kq.them += m.size; doi = true; continue;
    }
    await xungDot(g, 'khac_lua_chon', null, bam, { dong: [...m.values()].map(o => ma(xep(o))) });
  }
  for (let i = 0; i < loMoi.length; i += 1000) await c.query("INSERT INTO dong(bang, thu_tu, khoa, o, nguon, nhap_luc) SELECT $1, x.t, x.k, x.o, 'sheet', now() FROM jsonb_to_recordset($2::jsonb) AS x(t bigint, k text, o jsonb)", [ten, JSON.stringify(loMoi.slice(i, i + 1000))]);
  if (loHash.length) await c.query('INSERT INTO nhom_hash(bang, khoa, hash) SELECT $1, x.k, x.h FROM jsonb_to_recordset($2::jsonb) AS x(k text, h text) ON CONFLICT (bang, khoa) DO UPDATE SET hash=excluded.hash', [ten, JSON.stringify(loHash)]);
  return doi;
}

/** sheets: [{ ten, hang: [[giá trị]] }] → { them, xungDot, chiTiet, loi } */
export async function nhap(pool, sheets, { theoSheet = false } = {}) {
  const c = await pool.connect();
  const kq = { them: 0, xungDot: 0, capNhat: 0, chiTiet: {}, loi: [] };
  try {
    await c.query('BEGIN');
    await c.query('SELECT rev FROM phien_ban FOR UPDATE');
    let doi = false;
    const theoTen = new Map(sheets.map(s => [s.ten, s]));
    for (const ten of BANG_NHAP) {
      let s = theoTen.get(ten);
      if (!s) { if (SHEET_KS.includes(ten) || ten === 'taikhoan') kq.loi.push(`Không thấy sheet "${ten}"`); continue; }
      if (ten === 'taikhoan') {   // không chép cột mã băm mật khẩu kiểu cũ (nếu còn)
        const bo = (s.hang[0] || []).map((k, i) => /hash|pass|salt|mật khẩu/i.test(String(k)) ? i : -1).filter(i => i >= 0);
        if (bo.length) s = { ten, hang: s.hang.map(r => r.filter((_, i) => !bo.includes(i))) };
      }
      if (ten === 'tailieu') s = { ten, hang: s.hang.map(r => r.map(v => v instanceof Date ? new Date(+v + 7 * 3600e3).toISOString().slice(0, 19).replace('T', ' ') : v)) };
      const ct = kq.chiTiet[ten] = { sheet: 0, them: 0, xung_dot: 0 };
      const cotS = (s.hang[0] || []).map(String);
      while (cotS.length && cotS.at(-1) === '') cotS.pop();
      if (!cotS.length) {                                           // sheet trắng: không làm gì
        if (s.hang.slice(1).some(r => !r.every(trong))) kq.loi.push(`Sheet "${ten}": dòng 1 trống nhưng bên dưới có dữ liệu — tiêu đề phải ở dòng 1`);
        continue;
      }
      if (s.hang[0].includes(LOI)) { kq.loi.push(`Sheet "${ten}": tiêu đề có ô lỗi`); continue; }
      const K = cotKhoa(ten);
      if (K && K.some(k => !cotS.includes(k))) { kq.loi.push(`Sheet "${ten}" thiếu cột khoá ${K.join(', ')}`); continue; }

      let b = (await c.query('SELECT * FROM bang WHERE ten=$1', [ten])).rows[0];
      if (!b) { b = (await c.query("INSERT INTO bang(ten, cot, co_tieu_de) VALUES ($1,$2,true) RETURNING *", [ten, JSON.stringify(cotS)])).rows[0]; doi = true; }
      let cot = b.cot;
      const thayCho = new Set(), khoaO = o => khoaDong(ten, cotS, o.map(v => v === LOI ? '' : v));
      const xdCu = new Map((await c.query('SELECT khoa, hash FROM sheet_xung_dot WHERE bang=$1', [ten])).rows.map(r => [r.khoa, r.hash]));
      const xungDot = async (khoa, loai, o, h, js) => {
        thayCho.add(khoa);
        if (xdCu.get(khoa) === h) return;                            // đã ghi nhận đúng nội dung này
        await c.query(`INSERT INTO sheet_xung_dot(bang, khoa, loai, dong_sheet, hash) VALUES ($1,$2,$3,$4,$5)
          ON CONFLICT (bang, khoa) DO UPDATE SET loai=$3, dong_sheet=$4, hash=$5, trang_thai='cho', luc=now(), xu_ly_boi=NULL, xu_ly_luc=NULL`,
          [ten, khoa, loai, JSON.stringify(js || Object.fromEntries(ma(o).map((v, i) => [cotS[i] ?? '', v]).filter(([k]) => k !== ''))), h]);
        xdCu.set(khoa, h); ct.xung_dot++; kq.xungDot++;
      };
      // Cột từng có ở Sheet, đang có số liệu, nay biến mất (đổi tên / xoá) → không đụng bảng này, hỏi admin
      const mat = (b.cot_sheet || []).filter(k => k !== '' && !cotS.includes(k)), matCo = [];
      for (const k of mat) if ((await c.query("SELECT 1 FROM dong WHERE bang=$1 AND nguon='sheet' AND coalesce(o->>$2::int, '') <> '' LIMIT 1", [ten, cot.indexOf(k)])).rowCount) matCo.push(k);
      if (matCo.length) {
        kq.loi.push(`Sheet "${ten}" mất cột: ${matCo.join(', ')} — đã dừng nhập bảng này`);
        await xungDot('(cả bảng) cột', 'ca_bang', null, bamDong(['x'], [JSON.stringify([matCo, cotS])]), { 'Lý do': `Sheet không còn cột: ${matCo.join(', ')} (có thể bị đổi tên hoặc xoá). Trả lại tên cột ở Sheet là tự nhập tiếp. Nếu cố ý bỏ cột, chọn "Lấy theo Sheet"; số liệu cũ của cột đó vẫn giữ trên máy chủ.` });
        continue;
      }
      if (JSON.stringify(b.cot_sheet) !== JSON.stringify(cotS)) await c.query('UPDATE bang SET cot_sheet=$2 WHERE ten=$1', [ten, JSON.stringify(cotS)]);
      const thieu = cotS.filter(x => x !== '' && !cot.includes(x));
      if (thieu.length || !b.co_tieu_de) { cot = [...cot, ...thieu]; await c.query('UPDATE bang SET cot=$2, co_tieu_de=true WHERE ten=$1', [ten, JSON.stringify(cot)]); doi = true; }
      if (ten === 'sobbht' && !b.cot_chu.length) await c.query('UPDATE bang SET cot_chu=$2 WHERE ten=$1', [ten, JSON.stringify(cot.map((_, i) => i + 1))]);
      if (ten === 'HD_ChonHM' && !b.cot_chu.length) await c.query('UPDATE bang SET cot_chu=$2 WHERE ten=$1', [ten, JSON.stringify(cot.map((_, i) => i + 1))]);

      const co = new Map((await c.query('SELECT khoa, sheet_hash, nguon, sua_luc, o, thu_tu FROM dong WHERE bang=$1 AND khoa IS NOT NULL', [ten])).rows.map(r => [r.khoa, r]));
      const xoa = new Set((await c.query('SELECT khoa FROM dong_da_xoa WHERE bang=$1', [ten])).rows.map(r => r.khoa));
      let { max } = (await c.query('SELECT coalesce(max(thu_tu),0)::bigint max FROM dong WHERE bang=$1', [ten])).rows[0]; max = Number(max);
      const moi = [], capNhat = [], oLoi = [], tkSheet = new Map(), thay = new Set(), lan = {}, xdCho = new Set((await c.query("SELECT khoa FROM sheet_xung_dot WHERE bang=$1 AND trang_thai='cho'", [ten])).rows.map(r => r.khoa));

      const xep = o => cot.map(k => { const i = cotS.indexOf(k); return i < 0 || k === '' ? '' : o[i] ?? ''; });

      if (ten === 'HD_ChonHM') { if (await nhomHD(c, { ten, s, cotS, cot, co, max, xungDot, xdCho, xep, theoSheet, ct, kq })) doi = true; continue; }
      const sl = new Map();                                          // khoá xuất hiện mấy lần, với những nội dung nào
      if (K) for (const o of s.hang.slice(1)) { const k = khoaO(o); if (k) (sl.get(k) || sl.set(k, []).get(k)).push(bamDong(cotS, o.slice(0, cotS.length))); }

      for (const h0 of s.hang.slice(1)) {
        const o = h0.slice(0, cotS.length);
        if (o.every(trong)) continue;
        ct.sheet++;
        const h = bamDong(cotS, o);
        let khoa;
        if (!K) { lan[h] = (lan[h] || 0) + 1; khoa = 'h:' + h.slice(0, 40) + '#' + lan[h]; }   // Audit: không có khoá → theo nội dung + lần thứ mấy
        else {
          khoa = khoaO(o);
          if (o.includes(LOI)) { oLoi.push(khoa || '(không đọc được mã)'); if (khoa) { thay.add(khoa); if (ten === 'taikhoan') tkSheet.set(khoa, { boQua: true }); } continue; }
          if (!khoa) { lan[h] = (lan[h] || 0) + 1; await xungDot('(trống)#' + h.slice(0, 16) + '#' + lan[h], 'khong_khoa', o, h); continue; }
        }
        if (ten === 'taikhoan' && co.has(khoa) && String(o[cotS.indexOf('username')]).trim() === String(co.get(khoa).o[cot.indexOf('username')]).trim()) tkSheet.set(khoa, { mo: !cotS.includes('active') || o[cotS.indexOf('active')] === true, h });
        // STT trùng ở Sheet: dòng đang ứng với máy chủ là dòng có nội dung đã nhập, dù Sheet bị sắp xếp lại
        const trung = (sl.get(khoa)?.length || 0) > 1, daNhap = co.get(khoa)?.sheet_hash;
        if (trung && daNhap && h !== daNhap) { await xungDot(khoa + ' (trùng)#' + h.slice(0, 8), 'trung_khoa', o, h); continue; }
        if (thay.has(khoa)) { await xungDot(khoa + ' (trùng)#' + h.slice(0, 8), 'trung_khoa', o, h); continue; }
        thay.add(khoa);
        const cu = co.get(khoa);
        if (!cu) {
          if (xoa.has(khoa)) continue;                               // đã xoá trên máy chủ
          moi.push({ t: ++max, k: khoa, o: ma(xep(o)), h }); continue;
        }
        if (cu.sheet_hash === h) { if (xdCho.has(khoa)) await c.query('DELETE FROM sheet_xung_dot WHERE bang=$1 AND khoa=$2', [ten, khoa]); continue; }   // Sheet đã trở lại như cũ
        if (theoSheet && cu.nguon === 'sheet' && !cu.sua_luc && !['taikhoan', 'phan quyen', 'notification_targets'].includes(ten)) {
          // cột Sheet không có thì giữ giá trị máy chủ
          const m = ma(o); capNhat.push({ khoa, h, cu: cu.o, o: cot.map((k, i) => { const j = k === '' ? -1 : cotS.indexOf(k); return j < 0 ? cu.o[i] ?? '' : m[j] ?? ''; }) }); continue;
        }
        await xungDot(khoa, 'khac_noi_dung', o, h);
      }
      if (oLoi.length) kq.loi.push(`Sheet "${ten}" có ${oLoi.length} dòng chứa ô lỗi (#REF!…), chưa nhập: ${oLoi.slice(0, 5).join(', ')}`);
      if (capNhat.length > 50 && capNhat.length > 0.3 * co.size && !b.cho_phep) {
        // Kéo công thức / dán đè nhầm: dừng lại hỏi admin
        kq.loi.push(`Sheet "${ten}" đổi ${capNhat.length}/${co.size} dòng cùng lúc — đã dừng cập nhật, chờ admin`);
        await xungDot('(cả bảng) nhiều dòng', 'ca_bang', null, bamDong(['x'], [capNhat.map(x => x.h).join('')]), { 'Lý do': `${capNhat.length}/${co.size} dòng ở Sheet đổi cùng lúc, có thể do dán đè hoặc kéo công thức nhầm. Kiểm tra Sheet; nếu đúng ý, chọn "Lấy theo Sheet".` });
      } else {
        for (let i = 0; i < capNhat.length; i += 500) {
          const lo = JSON.stringify(capNhat.slice(i, i + 500));
          await c.query('INSERT INTO lich_su_sheet(bang, khoa, o_cu) SELECT $1, x.khoa, x.cu FROM jsonb_to_recordset($2::jsonb) AS x(khoa text, cu jsonb)', [ten, lo]);
          await c.query('UPDATE dong d SET o=x.o, sheet_hash=x.h, updated_at=now() FROM jsonb_to_recordset($2::jsonb) AS x(khoa text, o jsonb, h text) WHERE d.bang=$1 AND d.khoa=x.khoa', [ten, lo]);
          await c.query("DELETE FROM sheet_xung_dot x USING jsonb_to_recordset($2::jsonb) AS y(khoa text) WHERE x.bang=$1 AND x.khoa=y.khoa AND x.trang_thai='cho'", [ten, lo]);
        }
        if (capNhat.length) { kq.capNhat += capNhat.length; doi = true; }
        if (b.cho_phep) await c.query('UPDATE bang SET cho_phep=false WHERE ten=$1', [ten]);
      }
      // Mục chờ về dòng thiếu mã / trùng mã / cả bảng mà lượt này không còn gặp → tự đóng
      await c.query("DELETE FROM sheet_xung_dot WHERE bang=$1 AND trang_thai='cho' AND loai IN ('trung_khoa','khong_khoa','ca_bang') AND NOT (khoa = ANY($2))", [ten, [...thayCho]]);
      for (let i = 0; i < moi.length; i += 1000) await c.query(`INSERT INTO dong(bang, thu_tu, khoa, o, nguon, sheet_hash, nhap_luc)
        SELECT $1, x.t, x.k, x.o, 'sheet', x.h, now() FROM jsonb_to_recordset($2::jsonb) AS x(t bigint, k text, o jsonb, h text)`, [ten, JSON.stringify(moi.slice(i, i + 1000))]);
      if (ten === 'taikhoan' && ct.sheet && cot.includes('active') && await khoaTaiKhoan(c, { ten, cot, co, tkSheet, kq })) doi = true;
      ct.them = moi.length; kq.them += moi.length; if (moi.length) doi = true;
    }

    // Dữ liệu hợp đồng (HD_*_vN): app Quản lý HĐ ghi cả bộ theo phiên bản → chép nguyên bộ mới nhất
    const hd = sheets.filter(s => RE_HD.test(s.ten)), v = Math.max(0, ...hd.map(s => +s.ten.match(RE_HD)[1]));
    const bo = hd.filter(s => +s.ten.match(RE_HD)[1] === v);
    if (bo.length === 4 && bo.some(s => s.hang.some(r => r.includes(LOI)))) kq.loi.push('Dữ liệu hợp đồng HD_* có ô lỗi, chưa nhập');
    else if (bo.length === 4) {
      const bam = bamDong(bo.map(s => s.ten.replace(/_v\d+$/, '')).sort(), bo.sort((a, b) => a.ten < b.ten ? -1 : 1).map(s => JSON.stringify(s.hang.map(ma))));
      const tt = Object.fromEntries((await c.query("SELECT khoa, gia_tri FROM thuoc_tinh_hd WHERE khoa IN ('HD_VERSION','HD_SHEET_BAM')")).rows.map(r => [r.khoa, r.gia_tri]));
      if (tt.HD_SHEET_BAM !== bam) {
        const cuV = tt.HD_VERSION ? JSON.parse(tt.HD_VERSION) : null, vm = (cuV?.v || 0) + 1, luc = new Date().toISOString();
        await c.query("DELETE FROM bang WHERE ten ~ '^HD_[A-Za-z]+_v[0-9]+$'");
        for (const s of bo) {
          const t = s.ten.replace(/_v\d+$/, '_v' + vm);
          await c.query('INSERT INTO bang(ten, cot, co_tieu_de) VALUES ($1,$2,true)', [t, JSON.stringify(s.hang[0].map(String))]);
          await c.query(`INSERT INTO dong(bang, thu_tu, o, nguon, nhap_luc) SELECT $1, x.t, x.o, 'sheet', now() FROM jsonb_to_recordset($2::jsonb) AS x(t bigint, o jsonb)`,
            [t, JSON.stringify(s.hang.slice(1).filter(r => !r.every(trong)).map((r, i) => ({ t: i + 1, o: ma(r) })))]);
        }
        const g = (k, x) => c.query('INSERT INTO thuoc_tinh_hd(khoa, gia_tri) VALUES ($1,$2) ON CONFLICT (khoa) DO UPDATE SET gia_tri=$2, updated_at=now()', [k, x]);
        await g('HD_VERSION', JSON.stringify({ v: vm, generated_at: luc, pushed_at: luc, by: 'nhập từ bản cũ', source: 'v' + v }));
        await g('HD_SHEET_BAM', bam); doi = true;
      }
    }

    // Ảnh Drive của các dòng đã nhập → hàng chờ chép về máy chủ
    await c.query(`INSERT INTO tep_cho(id) SELECT DISTINCT m[1] FROM dong d, jsonb_array_elements_text(d.o) t, regexp_matches(t, '(?:[?&]id=|/d/)([A-Za-z0-9_-]{10,100})', 'g') m
      WHERE d.bang = ANY($1) AND t LIKE '%drive.google.com%' AND NOT EXISTS (SELECT 1 FROM tep WHERE tep.id = m[1]) ON CONFLICT DO NOTHING`, [SHEET_KS]);
    if (doi) await c.query('UPDATE phien_ban SET rev=rev+1');
    await c.query('COMMIT');
    return kq;
  } catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; }
  finally { c.release(); }
}
