// Anh Lâm chốt 27/12/2026: tự cập nhật theo Sheet với dòng chưa ai sửa trên máy chủ; cả hai cùng sửa thì hỏi.
import test from 'node:test'; import assert from 'node:assert/strict'; import { moApp, TK, MK } from './_chung.mjs'; import { nhap } from '../sync/nhap.mjs';
test('trạng thái, Trình Sở, xoá mềm ở bản cũ tự sang; máy chủ đã sửa thì hỏi; tài khoản, phân quyền, người nhận mail luôn hỏi', async t => {
  const app = await moApp({ seed: false }); t.after(() => app.dong()); const o = { theoSheet: true };
  const H = ['STT', 'Tuyến đường', 'Số lượng', 'Username', 'Submitted At', 'Deleted At', 'Trạng thái xử lý', 'Trình Sở', 'Cập nhật trạng thái']; const d = (s, x = {}) => H.map(h => ({ STT: s, 'Tuyến đường': 'A', 'Số lượng': 1, Username: 'ktv01', 'Submitted At': '2026-11-09T01:15:00.000Z', 'Trạng thái xử lý': 'Chờ thiết kế', ...x })[h] ?? '');
  const PQ = [['vaiTro', 'submit', 'manage'], ['admin', true, true], ['user1', true, false]], NM = [['email', 'enabled', 'only_types'], ['a@b.vn', true, '']];
  const S = (r, tk = TK, pq = PQ, nm = NM) => [{ ten: '5. TCNoi', hang: [H, ...r] }, { ten: 'taikhoan', hang: tk }, { ten: 'phan quyen', hang: pq }, { ten: 'notification_targets', hang: nm }];
  await nhap(app.pool, S([d('T1'), d('T2'), d('T3')]), o); await app.chay(ctx => ctx.__goi('setPassword', ['admin', MK.admin, false]));
  const A = (await app.post({ action: 'login', username: 'admin', password: MK.admin })).token, xem = async s => (await app.post({ action: 'list', token: A, type: 'tc_noi', stt: s, includeDeleted: true })).rows[0];
  assert.equal((await app.post({ action: 'set_status', token: A, type: 'tc_noi', stt: 'T2', status: 'Đã thiết kế' })).ok, true);
  const moi = [d('T1', { 'Trạng thái xử lý': 'Nghiệm thu', 'Trình Sở': 'Trình Sở' }), d('T2', { 'Trạng thái xử lý': 'Đã thi công' }), d('T3', { 'Deleted At': new Date('2026-12-01T01:00:00Z') })];
  const k = await nhap(app.pool, S(moi, TK.map(r => r[0] === 'ktv01' ? [r[0], r[1], 'admin', true, ''] : r), [PQ[0], PQ[1], ['user1', true, true]], [NM[0], ['a@b.vn', false, '']]), o);
  assert.equal(k.capNhat, 2); assert.equal((await xem('T1'))['Trạng thái xử lý'], 'Nghiệm thu'); assert.equal((await xem('T1'))['Trình Sở'], 'Trình Sở'); assert.equal((await xem('T2'))['Trạng thái xử lý'], 'Đã thiết kế'); assert.ok((await xem('T3'))['Deleted At']);
  assert.deepEqual((await app.post({ action: 'xd_list', token: A })).items.map(x => x.bang).sort(), ['5. TCNoi', 'notification_targets', 'phan quyen', 'taikhoan']);
  // "Giữ bản máy chủ" rồi Sheet không đổi → không hỏi lại; chạy lặp không đổi gì
  const l = (await app.post({ action: 'xd_list', token: A })).items.find(x => x.bang === '5. TCNoi'); await app.post({ action: 'xd_xu_ly', token: A, ...l, chon: 'may_chu' });
  const k2 = await nhap(app.pool, S(moi), o); assert.deepEqual([k2.capNhat, (await app.post({ action: 'xd_list', token: A })).items.filter(x => x.bang === '5. TCNoi').length], [0, 0]);
});
import { LOI } from '../sync/nhap.mjs';
const H0 = ['STT', 'Tuyến đường', 'Số lượng', 'Username']; const T0 = '5. TCNoi', O = { theoSheet: true };
const X = (h, r) => [{ ten: 'taikhoan', hang: TK }, { ten: T0, hang: [h, ...r] }]; const dg = (s, v, a = 'A') => [s, a, v, 'ktv01'];
const sl = async (p, k) => (await p.query("SELECT o->2 v FROM dong WHERE bang=$1 AND khoa=$2", [T0, k])).rows[0]?.v;
const cho = async p => (await p.query("SELECT loai FROM sheet_xung_dot WHERE trang_thai='cho'")).rows.map(r => r.loai);
const vaoA = async app => { await app.chay(ctx => ctx.__goi('setPassword', ['admin', MK.admin, false])); return (await app.post({ action: 'login', username: 'admin', password: MK.admin })).token; };

test('V1: đổi tên cột ở Sheet không làm trắng số liệu; trả tên cột thì nhập tiếp; cố ý bỏ cột thì admin cho phép, số cũ vẫn còn', async t => {
  const app = await moApp({ seed: false }); t.after(() => app.dong()); const p = app.pool; await nhap(p, X(H0, [dg('A1', 3), dg('A2', 4)]), O); const H1 = ['STT', 'Tuyến đường', 'SL', 'Username'];
  let k = await nhap(p, X(H1, [dg('A1', 3), dg('A2', 4)]), O); assert.match(k.loi.join(), /mất cột: Số lượng/); assert.equal(await sl(p, 'A1'), 3); assert.deepEqual(await cho(p), ['ca_bang']);
  k = await nhap(p, X(H0, [dg('A1', 5), dg('A2', 4)]), O); assert.equal(await sl(p, 'A1'), 5); assert.deepEqual(await cho(p), []);
  await nhap(p, X(H1, [dg('A1', 9), dg('A2', 4)]), O); const A = await vaoA(app), l = (await app.post({ action: 'xd_list', token: A })).items[0]; assert.equal((await app.post({ action: 'xd_xu_ly', token: A, ...l, chon: 'sheet' })).ok, true);
  k = await nhap(p, X(H1, [dg('A1', 9), dg('A2', 4)]), O); assert.equal(k.loi.filter(x => /mất cột/.test(x)).length, 0); assert.equal(await sl(p, 'A1'), 5, 'giữ số cũ'); assert.equal((await p.query("SELECT count(*)::int n FROM lich_su_sheet")).rows[0].n, 3);
});
test('V1b: hơn 50 dòng và 30 % đổi cùng lúc → dừng, admin cho phép mới cập nhật', async t => {
  const app = await moApp({ seed: false }); t.after(() => app.dong()); const p = app.pool; const D = v => Array.from({ length: 100 }, (_, i) => dg('B' + i, v)); await nhap(p, X(H0, D(1)), O);
  let k = await nhap(p, X(H0, D(2)), O); assert.equal(k.capNhat, 0); assert.equal(await sl(p, 'B5'), 1); const A = await vaoA(app); const l = (await app.post({ action: 'xd_list', token: A })).items[0];
  await app.post({ action: 'xd_xu_ly', token: A, ...l, chon: 'sheet' }); k = await nhap(p, X(H0, D(2)), O); assert.equal(k.capNhat, 100); k = await nhap(p, X(H0, D(3)), O); assert.equal(k.capNhat, 0, 'chỉ cho phép 1 lần');
});
test('V2: ô lỗi không ghi đè số liệu, không sinh bản ghi rác', async t => {
  const app = await moApp({ seed: false }); t.after(() => app.dong()); const p = app.pool; await nhap(p, X(H0, [dg('A1', 3)]), O);
  const k = await nhap(p, X(H0, [dg('A1', LOI), dg(LOI, 1), dg('A9', LOI)]), O); assert.equal(await sl(p, 'A1'), 3); assert.equal((await p.query('SELECT count(*)::int n FROM dong WHERE bang=$1', [T0])).rows[0].n, 1); assert.match(k.loi.join(), /3 dòng chứa ô lỗi/);
  await nhap(p, X(H0, [dg('A1', 4), dg('A9', 1)]), O); assert.equal(await sl(p, 'A1'), 4); assert.equal(await sl(p, 'A9'), 1);
});
test('V3: gửi form làm thêm cột không biến dòng cũ thành "đã sửa trên máy chủ"', async t => {
  const app = await moApp({ seed: false }); t.after(() => app.dong()); const p = app.pool; const H = ['STT', 'Tuyến đường', 'Số lượng', 'Username', ...Array.from({ length: 30 }, (_, i) => 'C' + i)]; const r = v => H.map((_, i) => ['A1', 'A', v, 'ktv01'][i] ?? 'x');
  await nhap(p, X(H, [r(1)]), O); await app.chay(ctx => ctx.__goi('setPassword', ['ktv01', MK.ktv01, false])); const K = (await app.post({ action: 'login', username: 'ktv01', password: MK.ktv01 })).token;
  const g = await app.post({ action: 'submit', token: K, type: 'tc_noi', client_id: 'v3v3v3v3v3', data: { 'Tuyến đường': 'B', 'Phường': 'C', 'Tủ điều khiển': 'D', 'Số lượng': 2, 'Trình Sở': 'Trình Sở' } }); assert.ok(g.ok);
  assert.ok((await p.query('SELECT cot FROM bang WHERE ten=$1', [T0])).rows[0].cot.includes('Trình Sở')); assert.equal((await p.query("SELECT sua_luc FROM dong WHERE khoa='A1'")).rows[0].sua_luc, null);
  const k = await nhap(p, X(H, [r(7)]), O); assert.deepEqual([k.capNhat, k.xungDot, await sl(p, 'A1')], [1, 0, 7]);
  // chèn giữa: dữ liệu dời đúng cột, vẫn không tính là sửa
  await app.chay(ctx => ctx.SpreadsheetApp.openById().getSheetByName(T0).insertColumnBefore(3)); const x = (await p.query("SELECT o, sua_luc FROM dong WHERE khoa='A1'")).rows[0]; assert.deepEqual([x.o[2], x.o[3], x.sua_luc], ['', 7, null]);
});
test('V4–V5: "Giữ bản máy chủ" được giữ mãi; "Lấy theo Sheet" thì các lần sau tự cập nhật', async t => {
  const app = await moApp({ seed: false }); t.after(() => app.dong()); const p = app.pool; await nhap(p, X(H0, [dg('A1', 3), dg('A2', 3)])); await nhap(p, X(H0, [dg('A1', 99), dg('A2', 5)])); const A = await vaoA(app);
  for (const l of (await app.post({ action: 'xd_list', token: A })).items) await app.post({ action: 'xd_xu_ly', token: A, ...l, chon: l.khoa === 'A1' ? 'may_chu' : 'sheet' });
  const k = await nhap(p, X(H0, [dg('A1', 99, 'đổi'), dg('A2', 6)]), O); assert.equal(await sl(p, 'A1'), 3); assert.equal(await sl(p, 'A2'), 6); assert.deepEqual([k.capNhat, k.xungDot], [1, 1]);
});
test('V6–V7: tiêu đề không ở dòng 1 thì báo; mục trùng mã hết trùng thì tự đóng', async t => {
  const app = await moApp({ seed: false }); t.after(() => app.dong()); const p = app.pool; await nhap(p, X(H0, [dg('A1', 3), dg('A1', 4)]), O); assert.deepEqual(await cho(p), ['trung_khoa']); await nhap(p, X(H0, [dg('A1', 3)]), O); assert.deepEqual(await cho(p), []);
  const k = await nhap(p, X([], [H0, dg('A1', 3)]), O); assert.match(k.loi.join(), /dòng 1 trống/);
});
