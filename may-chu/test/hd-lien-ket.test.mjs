// Token liên kết HĐ (app Quản lý HĐ duy tu): token riêng do máy chủ Kế hoạch ký — server/hd-token.mjs + app.mjs.
import test from 'node:test'; import assert from 'node:assert/strict';
import { moApp, MK } from './_chung.mjs';
import { capHd, docHd, khoaHd, laTokenHd, HD_TTL_MS } from '../server/hd-token.mjs';
const HET = /đăng nhập lại/, NGAY = 24 * 3600e3;
const dongHo = () => { const c = { now: Date.UTC(2026, 11, 1, 2) }; class D extends Date { constructor(...a) { super(...(a.length ? a : [c.now])); } static now() { return c.now; } static [Symbol.hasInstance](x) { return Object.prototype.toString.call(x) === '[object Date]'; } } return { c, D }; };
const vao = async (app, u, mk = MK[u]) => (await app.post({ action: 'login', username: u, password: mk })).token;
const hdInfo = (app, tok) => app.post({ action: 'hd_info', token: tok, phuong: 'X' });

test('hd-token: ký / đọc / sai chữ ký / sai phạm vi / hết hạn', () => {
  const k = khoaHd('s'.repeat(40)), e = Date.now() + 1000, tok = capHd(k, { j: 'abcdefghijklmnop', u: 'admin', e });
  assert.ok(laTokenHd(tok)); assert.deepEqual(docHd(k, tok), { j: 'abcdefghijklmnop', u: 'admin', e });
  assert.equal(docHd(khoaHd('x'.repeat(40)), tok), null, 'khoá khác');
  const [p, , s] = tok.split('.');
  const sua = o => p + '.' + Buffer.from(JSON.stringify(o)).toString('base64url') + '.' + s;
  assert.equal(docHd(k, sua({ v: 1, s: 'hd', j: 'abcdefghijklmnop', u: 'ktv01', e })), null, 'đổi người');
  assert.equal(docHd(k, sua({ v: 1, s: '', j: 'abcdefghijklmnop', u: 'admin', e })), null, 'bỏ phạm vi');
  assert.equal(docHd(k, tok.slice(0, -1) + (tok.at(-1) === 'A' ? 'B' : 'A')), null, 'sai 1 ký tự chữ ký');
  assert.equal(docHd(k, tok, e + 1), null, 'hết hạn');
  assert.equal(HD_TTL_MS, 30 * NGAY);
});

test('phạm vi hd: chỉ list / hd_push / hd_info; không cấp token mới, không dùng lệnh quản trị', async t => {
  const app = await moApp({ nhoGiay: 0 }); t.after(() => app.dong());
  const A = await vao(app, 'admin'), h = await app.post({ action: 'hd_link', token: A });
  assert.equal(h.ok, true); assert.equal(h.can_push, true); assert.ok(h.expires_at > Date.now() + 29 * NGAY);
  assert.equal((await hdInfo(app, h.token)).ok, true);
  assert.equal((await app.post({ action: 'list', token: h.token, type: 'tc_noi' })).ok, true);
  const push = await app.post({ action: 'hd_push', token: h.token, data: { tomTat: [], phuongGoi: [], loaiHM: [], lienKet: [] }, meta: { generated_at: new Date().toISOString() } });
  assert.doesNotMatch(String(push.error || ''), /phạm vi|đăng nhập lại/);
  for (const action of ['users', 'refresh', 'submit', 'delete', 'kpi', 'report'])
    assert.match((await app.post({ action, token: h.token, type: 'tc_noi' })).error, /phạm vi/, action);
  for (const action of ['hd_link', 'xd_list', 'lk_ds', 'lk_thu_hoi', 'danh_ba_dat']) {
    const r = await app.post({ action, token: h.token, username: 'admin', active: true }); assert.equal(r.ok, false, action); assert.equal(r.token, undefined);
  }
  assert.equal((await app.post({ action: 'may_chu', token: h.token })).cho_xem, undefined);
  // ktv (user1, không manage/report) không liên kết được
  assert.match((await app.post({ action: 'hd_link', token: await vao(app, 'ktv01') })).error, /không có quyền liên kết/);
});

test('sai chữ ký / sửa nội dung / bỏ tiền tố / kiểu cũ "hd."+phiên → bị từ chối, không có thêm quyền, không hỏi taikhoan', async t => {
  const app = await moApp({ nhoGiay: 0 }); t.after(() => app.dong());
  const A = await vao(app, 'admin'), h = (await app.post({ action: 'hd_link', token: A })).token, K = await vao(app, 'ktv01');
  const [p, m, s] = h.split('.');
  const o = JSON.parse(Buffer.from(m, 'base64url'));
  const doi = x => p + '.' + Buffer.from(JSON.stringify({ ...o, ...x })).toString('base64url') + '.' + s;
  const n0 = app.tk.goi.whoami;
  for (const tok of [h.slice(0, -1) + (h.at(-1) === 'A' ? 'B' : 'A'), doi({ u: 'ktv01' }), doi({ e: o.e + 365 * NGAY }), doi({ s: '' }), h.slice(5), m + '.' + s, 'hd.' + A, 'hd.' + K, 'hd.' + h])
    for (const action of ['hd_info', 'users', 'list']) { const r = await app.post({ action, token: tok, phuong: 'X', type: 'tc_noi' }); assert.equal(r.ok, false, tok.slice(0, 20) + ' ' + action); assert.match(r.error, HET); }
  assert.equal(app.tk.goi.whoami, n0, 'không mang token lạ đi hỏi taikhoan');
  // X-Token kiểu cũ không mở được thân lớn
  const r = await fetch(app.url + '/api', { method: 'POST', headers: { 'X-Token': 'hd.' + A }, body: JSON.stringify({ action: 'hd_push', token: 'hd.' + A, data: 'A'.repeat(200000) }) });
  assert.equal(r.status, 413);
  const r2 = await fetch(app.url + '/api', { method: 'POST', headers: { 'X-Token': h }, body: JSON.stringify({ action: 'hd_info', token: h, phuong: 'X', pad: 'A'.repeat(200000) }) });
  assert.equal(r2.status, 200, 'token hd thật được gửi thân lớn (hd_push)');
});

test('hạn 30 ngày (không phải 12 giờ); hết hạn → từ chối', async t => {
  const { c, D } = dongHo();
  const app = await moApp({ nhoGiay: 0, DateLop: D }); t.after(() => app.dong());
  const h = (await app.post({ action: 'hd_link', token: await vao(app, 'admin') })).token;
  c.now += 13 * 3600e3; assert.equal((await hdInfo(app, h)).ok, true, 'quá 12 giờ vẫn chạy');
  c.now += 28 * NGAY; assert.equal((await hdInfo(app, h)).ok, true);
  c.now += 2 * NGAY; assert.match((await hdInfo(app, h)).error, HET);
});

test('người cấp mất quyền ở taikhoan → từ chối; còn quyền lại (đăng nhập) → chạy lại; hạ vai trò → từ chối', async t => {
  const app = await moApp({ nhoGiay: 0 }); t.after(() => app.dong());
  const A = await vao(app, 'admin'), h = (await app.post({ action: 'hd_link', token: A })).token;
  app.tk.khoa('admin');
  assert.match((await app.post({ action: 'list', token: A, type: 'tc_noi' })).error, HET);   // phiên bị thu hồi trước hạn → máy chủ biết người cấp mất quyền
  assert.match((await hdInfo(app, h)).error, HET);
  app.tk.khoa('admin', false); const A2 = await vao(app, 'admin');
  assert.equal((await hdInfo(app, h)).ok, true);
  // bỏ quyền app: như khoá
  app.tk.boQuyen('admin'); assert.match((await app.post({ action: 'list', token: A2, type: 'tc_noi' })).error, HET);
  assert.match((await hdInfo(app, h)).error, HET);
  // còn quyền app nhưng bị hạ xuống user1 (không quản lý / báo cáo)
  const U = app.tk.U.get('admin'); U.quyen = true; U.vai_tro = 'user1'; await vao(app, 'admin');
  assert.match((await hdInfo(app, h)).error, /không còn quyền/);
  assert.match((await app.post({ action: 'hd_push', token: h, data: {} })).error, /không còn quyền|quyền quản lý/);
});

test('admin thu hồi liên kết; ngừng tính người dùng → thu hồi luôn; cấp lại = liên kết mới', async t => {
  const app = await moApp({ nhoGiay: 0 }); t.after(() => app.dong());
  const A = await vao(app, 'admin'), h1 = (await app.post({ action: 'hd_link', token: A })).token, h2 = (await app.post({ action: 'hd_link', token: A })).token;
  const ds = await app.post({ action: 'lk_ds', token: A }); assert.equal(ds.ok, true); assert.equal(ds.hd.length, 2); assert.ok(ds.hd.every(x => x.con_hieu_luc));
  assert.ok(ds.danh_ba.some(x => x.username === 'admin' && x.taikhoan === 'con_quyen'));
  assert.equal((await app.post({ action: 'lk_ds', token: await vao(app, 'ktv01') })).ok, false, 'chỉ admin');
  const id1 = JSON.parse(Buffer.from(h1.split('.')[1], 'base64url')).j;
  assert.equal((await app.post({ action: 'lk_thu_hoi', token: A, id: id1 })).so, 1);
  assert.match((await hdInfo(app, h1)).error, HET); assert.equal((await hdInfo(app, h2)).ok, true);
  assert.equal((await app.post({ action: 'lk_thu_hoi', token: A, username: 'ADMIN' })).so, 1);
  assert.match((await hdInfo(app, h2)).error, HET);
  const h3 = (await app.post({ action: 'hd_link', token: A })).token; assert.equal((await hdInfo(app, h3)).ok, true, 'cấp lại');
  const { rows } = await app.pool.query("SELECT o FROM dong WHERE bang='Audit'"); assert.equal(rows.filter(r => r.o[1] === 'hd_thu_hoi').length, 2);
});

test('danh bạ: người mất quyền ở taikhoan không còn được tính; có quyền lại thì tự tính lại; admin ngừng tính tay', async t => {
  const app = await moApp({ nhoGiay: 0 }); t.after(() => app.dong());
  const A = await vao(app, 'admin'), K = await vao(app, 'ktv01');
  const ds = async () => (await app.post({ action: 'users', token: A })).users.map(x => x.username);
  assert.ok((await ds()).includes('ktv01'));
  app.tk.boQuyen('ktv01');
  assert.match((await app.post({ action: 'list', token: K, type: 'tc_noi' })).error, HET);
  assert.ok(!(await ds()).includes('ktv01'), 'mất quyền → không tính');
  const kpi = await app.post({ action: 'kpi', token: A, month: new Date().toISOString().slice(0, 7) }); assert.ok(!kpi.results.some(r => r.username === 'ktv01'));
  app.tk.U.get('ktv01').quyen = true; await vao(app, 'ktv01');
  assert.ok((await ds()).includes('ktv01'), 'có quyền lại → tự tính lại');
  // admin ngừng tính tay: không tự bật lại khi đăng nhập
  assert.equal((await app.post({ action: 'danh_ba_dat', token: A, username: 'ktv01', active: false })).doi, true);
  await vao(app, 'ktv01'); assert.ok(!(await ds()).includes('ktv01'));
  assert.equal((await app.post({ action: 'danh_ba_dat', token: A, username: 'admin', active: false })).ok, false, 'không tự tắt mình');
  assert.equal((await app.post({ action: 'danh_ba_dat', token: A, username: 'ktv01', active: true })).doi, true);
  assert.ok((await ds()).includes('ktv01'));
});

test('phiên hết hạn tự nhiên bị từ chối → không coi là mất quyền', async t => {
  const app = await moApp({ nhoGiay: 0 }); t.after(() => app.dong());
  const A = await vao(app, 'admin'), h = (await app.post({ action: 'hd_link', token: A })).token, K = await vao(app, 'ktv01');
  await app.pool.query("UPDATE phien_tk SET het_han = now() WHERE username='ktv01'");
  app.tk.khoa('ktv01'); app.tk.khoa('ktv01', false);   // taikhoan từ chối token cũ (như đã hết hạn)
  assert.match((await app.post({ action: 'list', token: K, type: 'tc_noi' })).error, HET);
  assert.ok((await app.post({ action: 'users', token: A })).users.some(x => x.username === 'ktv01'));
  assert.equal((await hdInfo(app, h)).ok, true);
});
