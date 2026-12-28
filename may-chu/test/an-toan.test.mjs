import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs';
import { moApp, MK, PNG, GOC, BM } from './_chung.mjs'; import { nhanO } from '../server/kho.mjs';
import { Kho } from '../server/kho.mjs';
const D = { 'Tuyến đường': 'A', 'Phường': 'B', 'Tủ điều khiển': 'C', 'Số lượng': 1 };
const vao = async (a, u) => (await a.post({ action: 'login', username: u, password: MK[u] })).token;

test('30 bản gửi cùng lúc + gửi trùng client_id: không mất, không trùng, sống qua khởi động lại', async t => {
  const app = await moApp(); const K = await vao(app, 'ktv01');
  const kq = await Promise.all(Array.from({ length: 30 }, (_, i) => app.post({ action: 'submit', token: K, type: 'tc_noi', client_id: 'cid-' + String(i % 20).padStart(6, '0'), data: { ...D, 'Ghi chú': "'0123" } })));
  assert.ok(kq.every(r => r.ok)); assert.equal(new Set(kq.map(r => r.stt)).size, 20);
  await app.dong();
  const b = await moApp({ dsn: app.dsn, seed: false }); t.after(() => b.dong());
  assert.equal((await b.post({ action: 'list', token: K, type: 'tc_noi' })).total, 20, 'token và dữ liệu còn sau khởi động lại');
});

test('CSDL lỗi giữa chừng: báo bận, không ghi nửa vời, sau đó chạy lại bình thường', async t => {
  const app = await moApp(); t.after(() => app.dong()); const K = await vao(app, 'ktv01');
  const goc = Kho.prototype.ghi; Kho.prototype.ghi = async function (c) { await goc.call(this, c); throw Object.assign(new Error('đứt'), { code: '57P01' }); };
  const r = await fetch(app.url + '/api', { method: 'POST', body: JSON.stringify({ action: 'submit', token: K, type: 'tc_noi', client_id: 'cid-loi-001', data: D }) });
  Kho.prototype.ghi = goc; assert.equal(r.status, 503); assert.ok(!JSON.stringify(await r.json()).includes('đứt'));
  assert.equal((await app.post({ action: 'list', token: K, type: 'tc_noi' })).total, 0);
  const x = await app.post({ action: 'submit', token: K, type: 'tc_noi', client_id: 'cid-loi-001', data: D }); assert.ok(x.ok && !x.duplicate);
});

test('token giả / token ký bằng khoá khác / nguồn lạ / thân hỏng đều bị từ chối', async t => {
  const app = await moApp(); t.after(() => app.dong());
  const cu = Buffer.from('v2|admin|9999999999999|1|1|1|' + 'a'.repeat(64)).toString('base64url');
  assert.match((await app.post({ action: 'users', token: cu })).error, /signature/);
  for (const l of ['users', 'export_raw', 'xd_list', 'xd_xu_ly', 'may_chu', '__proto__', 'constructor']) assert.equal((await app.post({ action: l })).ok, false, l);
  assert.equal((await app.post('{hỏng')).ok, false); assert.equal((await app.post('null')).ok, false); assert.equal((await app.post('[]')).ok, false);
  const r = await fetch(app.url + '/api', { method: 'POST', headers: { Origin: 'https://xau.example' }, body: '{}' }); assert.equal(r.status, 403);
  assert.equal((await app.post({ action: 'x' }, { Origin: GOC })).ok, false);
  for (const p of ['/anh?id=../../etc/passwd', '/anh?id=', '/anh?id=KHONGCO123456', '/x']) assert.equal((await fetch(app.url + p)).status, 404, p);
});

test('khoá sau 5 lần sai, mật khẩu băm 20.000 vòng, không nằm trần trong CSDL', async t => {
  const app = await moApp(); t.after(() => app.dong());
  for (let i = 0; i < 5; i++) await app.post({ action: 'login', username: 'admin', password: 'sai' });
  assert.match((await app.post({ action: 'login', username: 'admin', password: MK.admin })).error, /tạm khoá/);
  const { rows } = await app.pool.query('SELECT gia_tri FROM thuoc_tinh'); const s = JSON.stringify(rows);
  for (const m of [...Object.values(MK), ...Object.values(BM)]) assert.ok(!s.includes(m));
  assert.equal(JSON.parse(rows[0].gia_tri).iters, 20000);
});

test('mã băm của bản cũ (100 vòng + pepper cũ) đăng nhập được', async t => {
  const { loadAuthGs } = await import('./repo/tests/_auth-harness.mjs'); const gs = loadAuthGs();
  const app = await moApp(); t.after(() => app.dong());
  await app.chay((ctx) => { app.kho.tt.CRED_ktv01 = gs.props.CRED_ktv01; });
  assert.equal((await app.post({ action: 'login', username: 'ktv01', password: MK.ktv01 })).ok, true);
});

test('ảnh giả danh bị từ chối; ảnh đã xoá không xem được, khôi phục thì xem lại được', async t => {
  const app = await moApp(); t.after(() => app.dong()); const K = await vao(app, 'ktv01'), A = await vao(app, 'admin');
  const up = b => app.post({ action: 'upload_photo', token: K, base64: b.toString('base64'), mimeType: 'image/png', folder: 'khaosat/tc_noi' });
  assert.equal((await up(Buffer.from('<script>alert(1)</script>'))).ok, false);
  const a = (await up(PNG)).url; assert.ok(a.startsWith(GOC + '/anh?id=KH')); const xem = async () => (await fetch(app.url + a.slice(GOC.length))).status;
  const s = (await app.post({ action: 'submit', token: K, type: 'tc_noi', client_id: 'cid-anh-0001', data: D, photos: [a] })).stt;
  assert.equal(await xem(), 200); await app.post({ action: 'delete', token: A, type: 'tc_noi', stt: s, reason: 'thử xoá ảnh' }); assert.equal(await xem(), 404);
  const r = await app.post({ action: 'restore', token: A, type: 'tc_noi', stt: s }); assert.equal(r.ok, true); assert.equal(await xem(), 200);
});

test('nhật ký chỉ được thêm', async t => {
  const app = await moApp(); t.after(() => app.dong()); const A = await vao(app, 'admin'); await app.post({ action: 'hd_link', token: A });
  await assert.rejects(app.pool.query("DELETE FROM dong WHERE bang='Audit'"), /chỉ được thêm/); await assert.rejects(app.pool.query("UPDATE dong SET o='[]' WHERE bang='Audit'"), /chỉ được thêm/);
});

test('đổi kiểu ô giống Google Sheets', () => {
  assert.equal(+nhanO('2026-11-09 08:15:00'), Date.UTC(2026, 10, 9, 1, 15)); assert.equal(nhanO('3'), 3); assert.equal(nhanO('0123'), '0123'); assert.equal(nhanO("'=1+1"), '=1+1');
  assert.equal(nhanO('2026-02-31'), '2026-02-31'); assert.equal(nhanO('TRUE'), true); assert.equal(nhanO('PE01'), 'PE01'); assert.equal(nhanO('2026-11-09T01:15:00.000Z'), '2026-11-09T01:15:00.000Z');
});
