// Đăng nhập qua tài khoản dùng chung (taikhoan.lavipco.com) — API nội bộ giả lập trong test/_gia-taikhoan.mjs.
import test from 'node:test'; import assert from 'node:assert/strict';
import { moApp, MK, GOC, giaTK } from './_chung.mjs';
const D = { 'Tuyến đường': 'A', 'Phường': 'B', 'Tủ điều khiển': 'C', 'Số lượng': 1 };
const HET = /đăng nhập lại/;

test('đăng nhập: vai trò + họ tên lấy từ taikhoan; token dùng được; có tên trong danh bạ', async t => {
  const tk = giaTK({ ktv09: { mk: 'Ktv09!2026a', vai_tro: 'user1', ho_ten: 'Trần Thị B' }, admin: { mk: MK.admin, vai_tro: 'admin' } });
  const app = await moApp({ tk }); t.after(() => app.dong());
  const r = await app.post({ action: 'login', username: 'KTV09', password: 'Ktv09!2026a', remember: true });
  assert.equal(r.ok, true); assert.equal(r.role, 'user1'); assert.equal(r.full_name, 'Trần Thị B'); assert.equal(r.must_change, false); assert.equal(r.remember, true);
  assert.ok(r.expires_at > Date.now() + 11 * 3600e3);
  const s = await app.post({ action: 'submit', token: r.token, type: 'tc_noi', client_id: 'cid-tk-000001', data: D }); assert.equal(s.ok, true);
  assert.equal((await app.post({ action: 'delete', token: r.token, type: 'tc_noi', stt: s.stt, reason: 'x' })).ok, false, 'user1 không xoá được');
  const A = (await app.post({ action: 'login', username: 'admin', password: MK.admin })).token;
  const u = (await app.post({ action: 'users', token: A })).users.map(x => x.username); assert.ok(u.includes('ktv09'));
  assert.equal((await app.post({ action: 'refresh', token: r.token })).token, r.token);
});

test('sai mật khẩu và không có quyền app: cùng một thông báo; mật khẩu tạm → chuyển sang trang taikhoan', async t => {
  const tk = giaTK({ a: { mk: 'Dung!2026x', vai_tro: 'user1' }, b: { mk: 'Dung!2026x', vai_tro: 'user1', quyen: false }, c: { mk: 'Tam!2026xy', vai_tro: 'user1', tam: true } });
  const app = await moApp({ tk }); t.after(() => app.dong());
  const e1 = (await app.post({ action: 'login', username: 'a', password: 'sai' })).error, e2 = (await app.post({ action: 'login', username: 'b', password: 'Dung!2026x' })).error;
  assert.equal(e1, e2); assert.match(e1, /Sai tên đăng nhập hoặc mật khẩu/);
  const c = await app.post({ action: 'login', username: 'c', password: 'Tam!2026xy' }); assert.equal(c.ok, false); assert.match(c.error, /Mật khẩu tạm/); assert.ok(!c.token);
});

test('khoá / bỏ quyền ở taikhoan → lần gọi kế bị đăng xuất; mỗi yêu cầu cần quyền đều whoami', async t => {
  const app = await moApp({ nhoGiay: 0 }); t.after(() => app.dong());
  const K = (await app.post({ action: 'login', username: 'ktv01', password: MK.ktv01 })).token, A = (await app.post({ action: 'login', username: 'admin', password: MK.admin })).token;
  const n0 = app.tk.goi.whoami; assert.equal((await app.post({ action: 'list', token: K, type: 'tc_noi' })).ok, true); assert.ok(app.tk.goi.whoami > n0);
  app.tk.khoa('ktv01'); assert.match((await app.post({ action: 'list', token: K, type: 'tc_noi' })).error, HET);
  app.tk.khoa('ktv01', false); assert.match((await app.post({ action: 'list', token: K, type: 'tc_noi' })).error, HET, 'mở khoá phải đăng nhập lại');
  app.tk.boQuyen('admin'); assert.match((await app.post({ action: 'xd_list', token: A })).error, HET);
});

test('nhớ whoami tối đa nhoGiay giây', async t => {
  const app = await moApp({ nhoGiay: 60 }); t.after(() => app.dong());
  const K = (await app.post({ action: 'login', username: 'ktv01', password: MK.ktv01 })).token;
  await app.post({ action: 'list', token: K, type: 'tc_noi' }); const n = app.tk.goi.whoami;
  await app.post({ action: 'list', token: K, type: 'tc_noi' }); assert.equal(app.tk.goi.whoami, n);
});

test('token của app khác / token cũ v2 / token sai dạng bị từ chối; sai dạng không hỏi taikhoan', async t => {
  const app = await moApp(); t.after(() => app.dong());
  const khac = 'v1.' + Buffer.from('{"a":"chamcong"}').toString('base64url') + '.' + 'x'.repeat(43);
  assert.match((await app.post({ action: 'list', token: khac, type: 'tc_noi' })).error, HET);
  const n = app.tk.goi.whoami;
  for (const tok of ['abc', 'v1.x.y', Buffer.from('v2|admin|9999999999999|1|0|1|' + 'a'.repeat(64)).toString('base64url'), 'hd.abc'])
    assert.match((await app.post({ action: 'list', token: tok, type: 'tc_noi' })).error, HET, tok);
  assert.equal(app.tk.goi.whoami, n);
  // thân lớn chỉ nhận khi X-Token là phiên còn hiệu lực
  const r = await fetch(app.url + '/api', { method: 'POST', headers: { 'X-Token': khac }, body: JSON.stringify({ action: 'upload_photo', token: khac, base64: 'A'.repeat(200000) }) });
  assert.equal(r.status, 413);
});

test('trang đăng nhập chung: mã một lần đổi được 1 lần', async t => {
  const app = await moApp(); t.after(() => app.dong());
  const ma = app.tk.capMa('ktv01');
  const r = await app.post({ action: 'sso_exchange', ma }); assert.equal(r.ok, true); assert.equal(r.role, 'user1');
  assert.equal((await app.post({ action: 'list', token: r.token, type: 'tc_noi' })).ok, true);
  assert.equal((await app.post({ action: 'sso_exchange', ma })).ok, false);
});

test('đổi mật khẩu đi qua taikhoan; token cũ hết hiệu lực; quản lý người dùng chuyển về taikhoan', async t => {
  const app = await moApp({ nhoGiay: 0 }); t.after(() => app.dong());
  const k = await app.post({ action: 'login', username: 'ktv01', password: MK.ktv01, remember: true });
  assert.equal((await app.post({ action: 'change_password', token: k.token, current_password: 'sai', new_password: 'KtvMoi!2027' })).ok, false);
  const c = await app.post({ action: 'change_password', token: k.token, current_password: MK.ktv01, new_password: 'KtvMoi!2027' });
  assert.equal(c.ok, true); assert.notEqual(c.token, k.token); assert.equal(c.remember, true); assert.equal(app.tk.U.get('ktv01').mk, 'KtvMoi!2027');
  assert.match((await app.post({ action: 'list', token: k.token, type: 'tc_noi' })).error, HET);
  assert.equal((await app.post({ action: 'list', token: c.token, type: 'tc_noi' })).ok, true);
  const A = (await app.post({ action: 'login', username: 'admin', password: MK.admin })).token;
  for (const action of ['reset_password', 'user_create', 'user_update']) assert.match((await app.post({ action, token: A, username: 'ktv01', new_password: 'Abcdef!123', role: 'admin' })).error, /taikhoan\.lavipco\.com/, action);
  assert.match((await app.post({ action: 'reset_own_password', username: 'ktv01' })).error, /tắt/);
});

test('token liên kết HĐ là token riêng của máy chủ (không chứa phiên taikhoan); khoá ở taikhoan → chết', async t => {
  const app = await moApp({ nhoGiay: 0 }); t.after(() => app.dong());
  const A = (await app.post({ action: 'login', username: 'admin', password: MK.admin })).token;
  const h = await app.post({ action: 'hd_link', token: A }); assert.equal(h.ok, true); assert.match(h.token, /^khd1\./); assert.ok(!h.token.includes(A));
  assert.equal((await app.post({ action: 'hd_info', token: h.token, phuong: 'X' })).ok, true);
  assert.match((await app.post({ action: 'users', token: h.token })).error, /phạm vi/);
  assert.match((await app.post({ action: 'change_password', token: h.token, current_password: MK.admin, new_password: 'Moi!2027abc' })).error, HET);
  app.tk.khoa('admin'); assert.match((await app.post({ action: 'list', token: A, type: 'tc_noi' })).error, HET);
  assert.match((await app.post({ action: 'hd_info', token: h.token, phuong: 'X' })).error, HET);
});

test('taikhoan không trả lời → báo bận (503), không cho vào', async t => {
  const tk = giaTK({ admin: { mk: MK.admin, vai_tro: 'admin' } });
  const app = await moApp({ tk, nhoGiay: 0 }); t.after(() => app.dong());
  const A = (await app.post({ action: 'login', username: 'admin', password: MK.admin })).token;
  tk.whoami = async () => { throw new Error('ECONNREFUSED'); }; tk.login = tk.whoami;
  for (const b of [{ action: 'list', token: A, type: 'tc_noi' }, { action: 'login', username: 'admin', password: MK.admin }]) {
    const r = await fetch(app.url + '/api', { method: 'POST', body: JSON.stringify(b) }); assert.equal(r.status, 503); assert.match((await r.json()).error, /tài khoản đang bận/);
  }
});
