// Lệnh quản trị, chạy trong container:  node server/quan-tri.mjs <lệnh>
//   khoi-tao                         tạo các bảng khảo sát còn thiếu (không tạo tài khoản)
// Tài khoản KHÔNG tạo ở đây: cấp ở https://taikhoan.lavipco.com (thẻ Người dùng → tích app kehoach, chọn vai trò).
import vm from 'node:vm';
import { taoApp, docBiMat } from './app.mjs';
const [lenh] = process.argv.slice(2);
const app = await taoApp({ dsn: docBiMat('DATABASE_URL'), biMat: { AUTH_SALT: docBiMat('AUTH_SALT') }, goc: process.env.GOC, thuMucAnh: process.env.THU_MUC_ANH || '/data/anh' });
try {
  await app.chay(ctx => {
    const ss = ctx.SpreadsheetApp.openById();
    if (lenh === 'khoi-tao') {
      const h = JSON.parse(vm.runInContext('JSON.stringify(Object.keys(SHEET_MAP).map(t => [SHEET_MAP[t], HEADERS[t].concat(BONUS_COLS, TAIL_COLS)]).concat([["taikhoan", TAIKHOAN_HEADER]]))', ctx));
      for (const [t, c] of h) if (!ss.getSheetByName(t)) ss.insertSheet(t).appendRow(c);
    } else throw new Error('Lệnh: khoi-tao (tài khoản cấp ở taikhoan.lavipco.com)');
  });
} finally { await app.pool.end(); }
