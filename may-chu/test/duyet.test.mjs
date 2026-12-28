// Mỗi ca ứng với một lỗi chuyên gia độc lập đã tái hiện (27/12/2026).
import test from 'node:test'; import assert from 'node:assert/strict'; import net from 'node:net'; import fs from 'node:fs'; import { spawn } from 'node:child_process';
import { moApp, csdl, TK, MK, PNG, BM, giaTK } from './_chung.mjs'; import { nhap } from '../sync/nhap.mjs';
const vao = async (a, u) => (await a.post({ action: 'login', username: u, password: MK[u] })).token;
const H = ['STT', 'Tuyến đường', 'Số lượng', 'Username']; const T = '5. TCNoi';
const S = (r, x = {}) => [{ ten: T, hang: [H, ...r] }, ...Object.entries({ taikhoan: TK, ...x }).map(([ten, hang]) => ({ ten, hang }))];
const HD = ['Loại', 'STT', 'Năm', 'Gói', 'Gói chọn tay', 'Mã HM', 'Hệ số', 'Tên HM', 'Người chọn', 'Lúc']; const hm = (ma, s = 'TCN-1') => ['tc_noi', s, '2026', 'G1', '', ma, '1', 't', 'ktv01', ''];
const mk = app => app.chay(ctx => { for (const [u, m] of Object.entries(MK)) 0; });

test('C1: chạy như container thật (tiến trình riêng) và /healthz trả lời', async t => {
  const dsn = await csdl(); fs.mkdirSync('/tmp/c1', { recursive: true }); fs.writeFileSync('/tmp/c1/d', dsn); fs.writeFileSync('/tmp/c1/s', BM.AUTH_SALT);
  const p = spawn('node', ['server/app.mjs'], { cwd: new URL('..', import.meta.url), env: { ...process.env, TZ: 'Asia/Ho_Chi_Minh', PORT: '8799', DATABASE_URL_FILE: '/tmp/c1/d', AUTH_SALT_FILE: '/tmp/c1/s', GOC: 'https://x', THU_MUC_ANH: '/tmp/c1/a' } });
  t.after(() => p.kill()); let ok = false;
  for (let i = 0; i < 40 && !ok; i++) { await new Promise(r => setTimeout(r, 150)); ok = await fetch('http://127.0.0.1:8799/healthz').then(r => r.ok, () => false); }
  assert.ok(ok);
});
test('C2: đường dẫn hỏng không làm chết tiến trình', async t => {
  const app = await moApp(); t.after(() => app.dong());
  await new Promise(r => { const s = net.connect(app.may.address().port, '127.0.0.1', () => s.end('GET // HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n')); s.on('data', d => assert.match(String(d), /400/)); s.on('close', r); });
  assert.equal((await fetch(app.url + '/healthz')).status, 200);
});
test('C3: yêu cầu sai token không làm nạp lại CSDL', async t => {
  const app = await moApp(); t.after(() => app.dong()); const K = await vao(app, 'ktv01'); await app.post({ action: 'list', token: K }); const r = app.kho.rev;
  for (const b of [{ action: 'may_chu' }, { action: 'xd_list', token: 'x' }, { action: 'xd_list', token: K }, { action: 'xd_xu_ly', token: K, chon: 'sheet' }]) { assert.equal((await app.post(b)).ok, false); assert.equal(app.kho.rev, r, JSON.stringify(b).slice(0, 40)); }
});
test('C4: thân lớn không token bị chặn; tên đăng nhập dài không vào nhật ký; khoá theo mạng; ảnh lớn có token vẫn gửi được', async t => {
  const app = await moApp(); t.after(() => app.dong()); const K = await vao(app, 'ktv01');
  const r = await fetch(app.url + '/api', { method: 'POST', body: 'x'.repeat(1e5) }).then(x => x.status, () => 413); assert.equal(r, 413);
  for (let i = 0; i < 7; i++) await app.post({ action: 'login', username: 'a'.repeat(5e4), password: 'x' });
  assert.equal((await app.pool.query("SELECT count(*)::int n FROM dong WHERE bang='Audit'")).rows[0].n, 0);
  const to = Buffer.concat([PNG, Buffer.alloc(5e6)]).toString('base64');
  assert.equal((await app.post({ action: 'upload_photo', token: K, base64: to, mimeType: 'image/png', folder: 'khaosat/tc_noi' }, { 'X-Token': K })).ok, true);
  for (let i = 0; i < 100; i++) await app.post({ action: 'login', username: 'u' + i, password: 'x' }, { 'X-Forwarded-For': '1.2.3.4' });
  assert.match((await app.post({ action: 'login', username: 'admin', password: MK.admin }, { 'X-Forwarded-For': '1.2.3.4' })).error, /từ mạng này/);
  assert.equal((await app.post({ action: 'login', username: 'admin', password: MK.admin }, { 'X-Forwarded-For': '5.6.7.8' })).ok, true);
});
test('C5: đổi / bỏ hạng mục HĐ ở Sheet → một xung đột cấp nhóm, không trộn; lấy theo Sheet đúng; máy chủ đổi thì Sheet không đổi không sinh xung đột', async t => {
  const app = await moApp({ seed: false }); t.after(() => app.dong()); const d = [['TCN-1', 'A', 3, 'ktv01'], ['TCN-2', 'A', 3, 'ktv01']];
  const ds = async () => (await app.pool.query("SELECT o->>5 m FROM dong WHERE bang='HD_ChonHM' AND o->>1='TCN-1' ORDER BY 1")).rows.map(r => r.m);
  await nhap(app.pool, S(d, { HD_ChonHM: [HD, hm('HM1'), hm('HM9', 'TCN-2')] })); await mk(app); const A = await vao(app, 'admin');
  let k = await nhap(app.pool, S(d, { HD_ChonHM: [HD, hm('HM1'), hm('HM9', 'TCN-2')] })); assert.equal(k.xungDot, 0);
  k = await nhap(app.pool, S(d, { HD_ChonHM: [HD, hm('HM2'), hm('HM9', 'TCN-2')] })); assert.equal(k.xungDot, 1); assert.deepEqual(await ds(), ['HM1']);
  let l = await app.post({ action: 'xd_list', token: A }); assert.match(l.items[0].khac[0].sheet, /HM2/); assert.match(l.items[0].khac[0].may_chu, /HM1/);
  assert.equal((await app.post({ action: 'xd_xu_ly', token: A, ...l.items[0], chon: 'sheet' })).ok, true); assert.deepEqual(await ds(), ['HM2']);
  k = await nhap(app.pool, S(d, { HD_ChonHM: [HD, hm('HM2'), hm('HM9', 'TCN-2')] })); assert.equal(k.xungDot, 0);
  k = await nhap(app.pool, S(d, { HD_ChonHM: [HD, hm('HM9', 'TCN-2')] })); assert.equal(k.xungDot, 1, 'bỏ chọn ở Sheet'); assert.deepEqual(await ds(), ['HM2']);
  // theoSheet: nhóm chưa sửa thì thay nguyên nhóm
  await nhap(app.pool, S(d, { HD_ChonHM: [HD, hm('HM2'), hm('HM7', 'TCN-2')] }), { theoSheet: true });
  assert.deepEqual((await app.pool.query("SELECT o->>5 m FROM dong WHERE bang='HD_ChonHM' AND o->>1='TCN-2'")).rows.map(r => r.m), ['HM7']);
  // máy chủ tự bỏ chọn, Sheet không đổi
  await app.chay(ctx => ctx.SpreadsheetApp.openById().getSheetByName('HD_ChonHM').deleteRow(2)); k = await nhap(app.pool, S(d, { HD_ChonHM: [HD, hm('HM2'), hm('HM7', 'TCN-2')] })); assert.equal(k.xungDot + k.them, 0);
});
test('T1–T3: phân quyền chỉ admin nhận; KTV01 không thành tài khoản mới; active trống / mất dòng thì khoá', async t => {
  const tkg = giaTK({ admin: { mk: MK.admin, vai_tro: 'admin' }, ktv01: { mk: MK.ktv01, vai_tro: 'user1', ho_ten: 'Nguyễn Văn A' }, ql: { mk: 'QuanLy!2026', vai_tro: 'user' } });
  const app = await moApp({ seed: false, tk: tkg }); t.after(() => app.dong()); const PQ = [['vaiTro', 'submit', 'manage'], ['user', true, true]]; const tk = [...TK, ['ql', 'QL', 'user', true, ''], ['xoa', 'X', 'user1', true, '']];
  await nhap(app.pool, S([], { taikhoan: tk, 'phan quyen': PQ })); await mk(app); await app.chay(ctx => 0);
  const Q = (await app.post({ action: 'login', username: 'ql', password: 'QuanLy!2026' })).token;
  const tk2 = [tk[0], tk[1], ['ktv01', 'Nguyễn Văn A', 'user1', '', ''], tk[3], tk[4], ['KTV01', 'Giả', 'admin', true, '']];
  await nhap(app.pool, S([], { taikhoan: tk2, 'phan quyen': [PQ[0].concat('users_manage'), PQ[1].concat(true)] }));
  assert.equal((await app.pool.query("SELECT o->3 a FROM dong WHERE khoa='xoa'")).rows[0].a, true, 'vắng 1 lượt chưa khoá');
  await nhap(app.pool, S([], { taikhoan: tk2 }));
  const l = await app.post({ action: 'xd_list', token: Q }); const pq = l.items.find(x => x.bang === 'phan quyen'); assert.match((await app.post({ action: 'xd_xu_ly', token: Q, ...pq, chon: 'sheet' })).error, /Chỉ admin/);
  // Bản máy chủ: tài khoản + vai trò chỉ lấy từ taikhoan; dòng 'KTV01 admin' / active trống ở Sheet không cấp quyền, không khoá
  const kv = await app.post({ action: 'login', username: 'KTV01', password: MK.ktv01 }); assert.equal(kv.ok, true); assert.equal(kv.role, 'user1');
  assert.match((await app.post({ action: 'xd_list', token: kv.token })).error, /không có quyền/);
  assert.equal((await app.pool.query("SELECT o->3 a FROM dong WHERE khoa='xoa'")).rows[0].a, false);
});
test('T4–T5: Sheet đổi rồi trả lại → đóng mục chờ; STT trùng, sắp xếp lại không sinh xung đột giả, không ghi đè', async t => {
  const app = await moApp({ seed: false }); t.after(() => app.dong()); const n = async () => (await app.pool.query("SELECT count(*)::int n FROM sheet_xung_dot WHERE trang_thai='cho'")).rows[0].n;
  const d = v => ['TCN-1', 'A', v, 'k']; await nhap(app.pool, S([d(3)])); await nhap(app.pool, S([d(9)])); assert.equal(await n(), 1); await nhap(app.pool, S([d(3)])); assert.equal(await n(), 0); await nhap(app.pool, S([d(9)])); assert.equal(await n(), 1); await nhap(app.pool, S([d(3)]));
  const X = ['TCN-5', 'X', 1, 'k'], Y = ['TCN-5', 'Y', 1, 'k']; await nhap(app.pool, S([d(3), X, Y])); assert.equal(await n(), 1);
  const k = await nhap(app.pool, S([Y, X, d(3)]), { theoSheet: true }); assert.deepEqual([k.xungDot, k.capNhat], [0, 0]); assert.equal((await app.pool.query("SELECT o->>1 x FROM dong WHERE khoa='TCN-5'")).rows[0].x, 'X');
});
test('T7: khách huỷ tải ảnh giữa chừng không rò tệp mở', async t => {
  const app = await moApp(); t.after(() => app.dong()); const K = await vao(app, 'ktv01');
  const u = (await app.post({ action: 'upload_photo', token: K, base64: Buffer.concat([PNG, Buffer.alloc(9e6)]).toString('base64'), mimeType: 'image/png', folder: 'khaosat/tc_noi' }, { 'X-Token': K })).url.replace(/^.*\/anh/, '/anh');
  const fd = () => fs.readdirSync('/proc/self/fd').filter(f => { try { return fs.readlinkSync('/proc/self/fd/' + f).includes('/anh'); } catch { return false; } }).length;
  for (let i = 0; i < 20; i++) await new Promise(r => { const s = net.connect(app.may.address().port, '127.0.0.1', () => s.write(`GET ${u} HTTP/1.1\r\nHost: x\r\n\r\n`)); s.once('data', () => { s.destroy(); r(); }); });
  await new Promise(r => setTimeout(r, 400)); assert.equal(fd(), 0);
});

test('N1: nhiều kết nối ẩn danh gửi dở không ăn hết bộ nhớ, người có token vẫn dùng được', async t => {
  const app = await moApp(); t.after(() => app.dong()); const K = await vao(app, 'ktv01'); const cs = [];
  for (let i = 0; i < 200; i++) { const s = net.connect(app.may.address().port, '127.0.0.1', () => s.write('POST /api HTTP/1.1\r\nHost: x\r\nTransfer-Encoding: chunked\r\n\r\n')); s.on('error', () => {}); cs.push(s); }
  await new Promise(r => setTimeout(r, 200)); const c = 'f000\r\n' + 'x'.repeat(0xf000) + '\r\n'; for (let k = 0; k < 30; k++) cs.forEach(s => s.writable && s.write(c));
  await new Promise(r => setTimeout(r, 500));
  assert.equal((await app.post({ action: 'list', token: K }, { 'X-Token': K })).ok, true); assert.ok(process.memoryUsage().rss < 700e6); cs.forEach(s => s.destroy());
});
test('N2: Sheet mở lại thì mở lại; mất cả bảng / admin cuối cùng không bị khoá; có nhật ký', async t => {
  const app = await moApp({ seed: false }); t.after(() => app.dong()); const a = async k => (await app.pool.query('SELECT o->3 a FROM dong WHERE khoa=$1', [k])).rows[0].a; const tat = TK.map(r => r[0] === 'ktv01' ? [r[0], r[1], r[2], false, ''] : r);
  await nhap(app.pool, S([])); await nhap(app.pool, S([], { taikhoan: tat })); assert.equal(await a('ktv01'), false); await nhap(app.pool, S([])); assert.equal(await a('ktv01'), true);
  await nhap(app.pool, S([], { taikhoan: [TK[0], TK[1], TK[3]] })); await nhap(app.pool, S([])); assert.equal(await a('ktv01'), true, 'vắng 1 lượt');
  for (let i = 0; i < 3; i++) { const k = await nhap(app.pool, S([], { taikhoan: [TK[0], TK[3]] })); if (i) assert.match(k.loi.join(), /admin cuối cùng/); } assert.equal(await a('admin'), true);
  assert.deepEqual((await app.pool.query("SELECT o->>1 x FROM dong WHERE bang='Audit' ORDER BY thu_tu")).rows.map(r => r.x), ['khoa_tu_sheet', 'mo_khoa_tu_sheet']);
});
test('N6–N7: đóng được mục chờ khi dòng đã xoá; nhập 8.000 nhóm HĐ nhanh', async t => {
  const app = await moApp({ seed: false }); t.after(() => app.dong()); const d = v => ['TCN-1', 'A', v, 'k'];
  await nhap(app.pool, S([d(1)])); await mk(app); const A = await vao(app, 'admin'); await nhap(app.pool, S([d(2)])); await app.chay(ctx => ctx.SpreadsheetApp.openById().getSheetByName('5. TCNoi').deleteRow(2));
  const l = await app.post({ action: 'xd_list', token: A }); assert.equal((await app.post({ action: 'xd_xu_ly', token: A, ...l.items[0], chon: 'may_chu' })).ok, true);
  const s = performance.now(); await nhap(app.pool, S([d(2)], { HD_ChonHM: [HD, ...Array.from({ length: 8000 }, (_, i) => hm('HM1', 'S' + i))] })); assert.ok(performance.now() - s < 3000);
  const k = await nhap(app.pool, S([d(2)], { HD_ChonHM: [HD, ...Array.from({ length: 8000 }, (_, i) => hm('HM1', 'S' + i))] })); assert.equal(k.them + k.xungDot, 0);
});
