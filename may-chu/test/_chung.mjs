import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import pg from 'pg';
import { taoApp } from '../server/app.mjs';
import { giaTK } from './_gia-taikhoan.mjs';
export { giaTK };
export const BM = { AUTH_SALT: 's'.repeat(40), PWD_PEPPER: 'p'.repeat(64) };
export const GOC = 'https://kehoach.lavipco.com';
export const MK = { admin: 'AdminGoc!2026', ktv01: 'KtvGoc!2026', demo: 'DemoGoc!2026' };
export const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const HOST = process.env.PGT || 'postgres://postgres@localhost:55440/';
let n = 0;
export async function csdl() {
  const ten = 't' + process.pid + '_' + (++n);
  const a = new pg.Client(HOST + 'postgres'); await a.connect(); await a.query('CREATE DATABASE ' + ten); await a.end();
  const c = new pg.Client(HOST + ten); await c.connect(); await c.query(fs.readFileSync(new URL('../server/schema.sql', import.meta.url), 'utf8')); await c.end();
  return HOST + ten;
}
/** Tài khoản ở taikhoan (giả lập): admin/ktv01/demo với vai trò như sheet TK. */
export const taoTK = () => giaTK({ admin: { mk: MK.admin, vai_tro: 'admin', ho_ten: 'Quản Trị Viên' }, ktv01: { mk: MK.ktv01, vai_tro: 'user1', ho_ten: 'Nguyễn Văn A' }, demo: { mk: MK.demo, vai_tro: 'demo', ho_ten: 'Tài Khoản Demo' } });
export async function moApp({ dsn, DateLop, seed = true, nhatKy, tk = taoTK(), nhoGiay } = {}) {
  dsn ||= await csdl();
  const app = await taoApp({ dsn, biMat: BM, goc: GOC, thuMucAnh: fs.mkdtempSync(path.join(os.tmpdir(), 'anh')), DateLop, nhatKy: nhatKy || (() => {}), tk, nhoGiay });
  app.tk = tk;
  if (seed) await app.chay(ctx => {
    const ss = ctx.SpreadsheetApp.openById();
    const tao = (t, r) => { const s = ss.insertSheet(t); r.forEach(x => s.appendRow(x)); };
    tao('taikhoan', TK); 
    ctx.__chay = 1;
    for (const [t, h] of tieuDe(ctx)) tao(t, [h]);
  });
  await new Promise(r => app.may.listen(0, '127.0.0.1', r));
  app.url = 'http://127.0.0.1:' + app.may.address().port;
  app.post = async (b, h = {}) => (await fetch(app.url + '/api', { method: 'POST', headers: { 'Content-Type': 'text/plain', ...h }, body: typeof b === 'string' ? b : JSON.stringify(b) })).json();
  app.dsn = dsn;
  return app;
}
export const TK = [['username', 'full_name', 'role', 'active', 'created_at'], ['admin', 'Quản Trị Viên', 'admin', true, ''], ['ktv01', 'Nguyễn Văn A', 'user1', true, ''], ['demo', 'Tài Khoản Demo', 'demo', true, '']];
import vm from 'node:vm';
export const tieuDe = ctx => JSON.parse(vm.runInContext('JSON.stringify(Object.keys(SHEET_MAP).map(t => [SHEET_MAP[t], HEADERS[t].concat(BONUS_COLS, TAIL_COLS)]))', ctx));
