// Lệnh quản trị, chạy trong container:  node server/quan-tri.mjs <lệnh>
//   khoi-tao <admin> "<Họ tên>"      tạo các bảng còn thiếu + 1 tài khoản admin (in mật khẩu tạm)
//   mat-khau-tam                     cấp mật khẩu tạm cho mọi tài khoản đang mở chưa có mật khẩu (in ra 1 lần)
//   nap-mat-khau < cred.json         nạp {"CRED_xxx": "..."} lấy từ Script Properties bản cũ (cần đúng PWD_PEPPER cũ)
import vm from 'node:vm'; import crypto from 'node:crypto'; import fs from 'node:fs';
import { taoApp, docBiMat } from './app.mjs';
const [lenh, ten, hoTen] = process.argv.slice(2), pep = docBiMat('PWD_PEPPER', false);
const app = await taoApp({ dsn: docBiMat('DATABASE_URL'), biMat: { AUTH_SALT: docBiMat('AUTH_SALT'), ...(pep ? { PWD_PEPPER: pep } : {}) }, goc: process.env.GOC, thuMucAnh: process.env.THU_MUC_ANH || '/data/anh' });
const tam = () => 'Ks-' + crypto.randomBytes(9).toString('base64url');
try {
  await app.chay(ctx => {
    const ss = ctx.SpreadsheetApp.openById();
    if (lenh === 'khoi-tao') {
      const h = JSON.parse(vm.runInContext('JSON.stringify(Object.keys(SHEET_MAP).map(t => [SHEET_MAP[t], HEADERS[t].concat(BONUS_COLS, TAIL_COLS)]).concat([["taikhoan", TAIKHOAN_HEADER]]))', ctx));
      for (const [t, c] of h) if (!ss.getSheetByName(t)) ss.insertSheet(t).appendRow(c);
      const tk = ss.getSheetByName('taikhoan');
      if (ten) { if (tk.getDataRange().getValues().some(r => r[0] === ten)) throw new Error('Đã có ' + ten); const m = tam(); const c = tk.getDataRange().getValues()[0]; tk.appendRow(c.map(k => ({ username: ten, full_name: hoTen || ten, role: 'admin', active: true })[k] ?? '')); ctx.__goi('setPassword', [ten, m, true]); console.log(ten + '\t' + m); }
    } else if (lenh === 'mat-khau-tam') {
      const [c, ...r] = ss.getSheetByName('taikhoan').getDataRange().getValues(), iu = c.indexOf('username'), ia = c.indexOf('active');
      for (const x of r) { const u = String(x[iu]); if (!u || x[ia] !== true || app.kho.tt['CRED_' + u.trim().toLowerCase()]) continue; const m = tam(); ctx.__goi('setPassword', [u, m, true]); console.log(u + '\t' + m); }
    } else if (lenh === 'nap-mat-khau') {
      const j = JSON.parse(fs.readFileSync(0, 'utf8')); let n = 0;
      for (const [k, v] of Object.entries(j)) { const o = typeof v === 'string' ? JSON.parse(v) : v; if (!/^CRED_[^\s|]+$/.test(k) || !/^[0-9a-f]{64}$/.test(o.hash) || !o.salt) throw new Error('Sai dạng: ' + k); app.kho.tt[k] = JSON.stringify(o); n++; }
      console.log('Đã nạp ' + n + ' tài khoản');
    } else throw new Error('Lệnh: khoi-tao | mat-khau-tam | nap-mat-khau');
  });
} finally { await app.pool.end(); }
