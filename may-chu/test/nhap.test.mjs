import test from 'node:test'; import assert from 'node:assert/strict'; import http from 'node:http'; import crypto from 'node:crypto'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { moApp, TK, MK, PNG } from './_chung.mjs';
import { nhap, docO } from '../sync/nhap.mjs'; import { Google, chepAnh, motLuot, guiMail } from '../sync/main.mjs';

const H = ['STT', 'ngày khảo sát', 'Tuyến đường', 'Số lượng', 'Ảnh (URLs)', 'Username', 'Submitted At', 'Deleted At', 'Trạng thái xử lý'];
const d0 = new Date('2026-11-09T01:15:00Z');
const dong = (stt, them = {}) => H.map(h => ({ STT: stt, 'ngày khảo sát': d0, 'Tuyến đường': 'Lê Lợi', 'Số lượng': 3, Username: 'ktv01', 'Submitted At': '2026-11-09T01:15:00.000Z', 'Trạng thái xử lý': 'Chờ thiết kế', ...them })[h] ?? '');
const T = '5. TCNoi';
const KS = ['Tang cuong den', 'Ngam Hoa', 'Thay den', '4, HKN', '5. TCNoi', '6, Cap luon can', '7. TCNgam', '8. Thay Can', '9. Thay thế tru', '10.choa den', '11. Nap tru', '12, Vo tu', '13 Tăng cường đèn kc xa', '14 Decal số trụ', '15. Nâng móng', '16. Thao go bang ron', '17. Bao cao su co', '18. Thay sua tu'];
const bo = (hang, them = {}) => [{ ten: 'taikhoan', hang: TK }, ...KS.map(t => ({ ten: t, hang: t === T ? hang : [H] })), ...Object.entries(them).map(([ten, hang]) => ({ ten, hang }))];
const dem = async (p, w = '') => (await p.query(`SELECT count(*)::int n FROM dong WHERE bang=$1 ${w}`, [T])).rows[0].n;
const cho = async p => (await p.query("SELECT bang, khoa, loai FROM sheet_xung_dot WHERE trang_thai='cho' ORDER BY khoa")).rows;

test('nhập bổ sung: lần đầu, chạy lặp, thêm, sửa, trùng, thiếu khoá, xoá trắng, mất cột', async t => {
  const app = await moApp({ seed: false }); t.after(() => app.dong()); const p = app.pool;
  let k = await nhap(p, bo([H, dong('TCN-1'), H.map(() => ''), dong('TCN-2')]));
  assert.equal(k.loi.length, 0); assert.equal(await dem(p, "AND nguon='sheet'"), 2);
  k = await nhap(p, bo([H, dong('TCN-1'), dong('TCN-2')])); assert.deepEqual([k.them, k.xungDot], [0, 0], 'chạy lặp không sinh gì');
  // thêm cột trống + đổi thứ tự cột ở Sheet → không xung đột giả
  const H2 = [...H, 'Trình Sở']; k = await nhap(p, bo([H2, [...dong('TCN-1'), ''], [...dong('TCN-2'), ''], [...dong('TCN-3'), 'Trình Sở']]));
  assert.deepEqual([k.them, k.xungDot], [1, 0]);
  // sửa dòng cũ + dòng không STT + STT trùng
  const xau = [H2, ...[dong('TCN-1', { 'Số lượng': 99 }), dong('TCN-2'), dong('TCN-3', {}), dong(''), dong('TCN-2', { 'Tuyến đường': 'Khác' })].map(r => [...r, ''])];
  k = await nhap(p, bo(xau)); assert.deepEqual((await cho(p)).map(x => x.loai).sort(), ['khac_noi_dung', 'khac_noi_dung', 'khong_khoa', 'trung_khoa']);   // TCN-3 mất giá trị Trình Sở ở Sheet
  assert.equal((await p.query("SELECT o FROM dong WHERE khoa='TCN-1'")).rows[0].o[3], 3, 'không ghi đè');
  k = await nhap(p, bo(xau)); assert.equal(k.xungDot, 0, 'chạy lặp không nhân xung đột');
  k = await nhap(p, bo([])); assert.equal(await dem(p), 3, 'sheet trắng không xoá gì');
  k = await nhap(p, bo([H])); assert.equal(await dem(p), 3);
  k = await nhap(p, bo([H.slice(1), dong('X').slice(1)])); assert.match(k.loi[0], /thiếu cột khoá/); assert.equal(await dem(p), 3);
  await assert.rejects(() => p.query('SELECT 1/0')); // pool còn dùng được
});

test('mật khẩu cũ trong sheet taikhoan không vào CSDL; khoá do taikhoan quyết, không theo sheet cũ', async t => {
  const app = await moApp({ seed: false, nhoGiay: 0 }); t.after(() => app.dong());
  const tk = [[...TK[0], 'password_hash'], ...TK.slice(1).map(r => [...r, 'BAMCU123456'])];
  const b = bo([H]); b[0] = { ten: 'taikhoan', hang: tk }; await nhap(app.pool, b);
  assert.equal((await app.pool.query("SELECT count(*)::int n FROM dong WHERE o::text LIKE '%BAMCU%'")).rows[0].n + (await app.pool.query("SELECT count(*)::int n FROM bang WHERE cot::text LIKE '%password%'")).rows[0].n, 0);
  await app.chay(ctx => 0);
  const { token } = await app.post({ action: 'login', username: 'ktv01', password: MK.ktv01 }); assert.ok(token);
  b[0].hang = tk.map(r => r[0] === 'ktv01' ? r.map((v, i) => i === 3 ? false : v) : r); await nhap(app.pool, b);
  assert.notEqual((await app.post({ action: 'list', token, type: 'tc_noi' })).ok, false, 'sheet cũ khoá không khoá ở máy chủ');
  app.tk.khoa('ktv01'); assert.match((await app.post({ action: 'list', token, type: 'tc_noi' })).error, /đăng nhập lại/);
});

test('dòng của bản mới không bị đụng; xoá trên máy chủ không bị thêm lại; xử lý xung đột', async t => {
  const app = await moApp({ seed: false }); t.after(() => app.dong()); const p = app.pool;
  const b = (h, x) => bo(h, x);
  const SO = ['id', 'Số BBHT', 'Ngày']; const so = { sobbht: [SO, ['aaaa1111', '01/07/Q5', '2026-11-09'], ['bbbb2222', '2', '2026-11-09']] };
  await nhap(p, b([H, dong('TCN-1')], so));
  await app.chay(ctx => { for (const [u, m] of Object.entries(MK)) 0; });
  const A = (await app.post({ action: 'login', username: 'admin', password: MK.admin })).token, K = (await app.post({ action: 'login', username: 'ktv01', password: MK.ktv01 })).token;
  let r = await app.post({ action: 'submit', token: K, type: 'tc_noi', client_id: 'abcdefgh1', data: { 'Tuyến đường': 'A', 'Phường': 'B', 'Tủ điều khiển': 'C', 'Số lượng': 1 } });
  assert.match(r.stt, /^TCN-\d{6}-M[0-9A-F]{4}$/);
  assert.equal((await app.post({ action: 'sobbht_delete', token: A, id: 'aaaa1111' })).ok, true);
  await nhap(p, b([H, dong('TCN-1', { 'Trạng thái xử lý': 'Đã thi công' })], so));
  assert.deepEqual((await app.post({ action: 'sobbht_list', token: A })).items.map(x => x.id), ['bbbb2222']);
  assert.equal(await dem(p, "AND nguon='app'"), 1);
  // danh sách cần xem
  assert.match((await app.post({ action: 'xd_list', token: K })).error, /không có quyền/);
  let l = await app.post({ action: 'xd_list', token: A }); assert.equal(l.tong, 1); assert.deepEqual(l.items[0].khac, [{ cot: 'Trạng thái xử lý', may_chu: 'Chờ thiết kế', sheet: 'Đã thi công' }]);
  const i = l.items[0];
  assert.equal((await app.post({ action: 'xd_xu_ly', token: A, bang: i.bang, khoa: i.khoa, hash: 'cu', chon: 'sheet' })).ok, false);
  assert.equal((await app.post({ action: 'xd_xu_ly', token: A, bang: i.bang, khoa: i.khoa, hash: i.hash, chon: 'sheet' })).ok, true);
  const dl = await app.post({ action: 'list', token: A, type: 'tc_noi', stt: 'TCN-1' }); assert.equal(dl.rows[0]['Trạng thái xử lý'], 'Đã thi công');
  assert.equal(new Date(dl.rows[0]['ngày khảo sát']).getTime(), d0.getTime());
  let k = await nhap(p, b([H, dong('TCN-1', { 'Trạng thái xử lý': 'Đã thi công' })], so)); assert.equal(k.xungDot, 0);
  // giữ bản máy chủ → không hỏi lại
  await nhap(p, b([H, dong('TCN-1', { 'Số lượng': 7 })], so)); l = await app.post({ action: 'xd_list', token: A });
  await app.post({ action: 'xd_xu_ly', token: A, bang: T, khoa: 'TCN-1', hash: l.items[0].hash, chon: 'may_chu' });
  k = await nhap(p, b([H, dong('TCN-1', { 'Số lượng': 7 })], so)); assert.equal(k.xungDot, 0); assert.equal((await app.post({ action: 'may_chu', token: A })).cho_xem, 0);
});

test('chế độ theoSheet: chỉ cập nhật dòng máy chủ chưa sửa', async t => {
  const app = await moApp({ seed: false }); t.after(() => app.dong()); const p = app.pool;
  await nhap(p, bo([H, dong('TCN-1'), dong('TCN-2')])); await p.query("UPDATE dong SET sua_luc=now() WHERE khoa='TCN-2'");
  const k = await nhap(p, bo([H, dong('TCN-1', { 'Số lượng': 5 }), dong('TCN-2', { 'Số lượng': 5 })]), { theoSheet: true });
  assert.deepEqual([k.capNhat, k.xungDot], [1, 1]);
  assert.deepEqual((await p.query("SELECT khoa, o->3 s FROM dong WHERE bang=$1 ORDER BY khoa", [T])).rows.map(r => r.s), [5, 3]);
});

test('dữ liệu hợp đồng chép nguyên bộ, chỉ khi đổi', async t => {
  const app = await moApp({ seed: false }); t.after(() => app.dong()); const p = app.pool;
  const HD = v => ({ ['HD_TomTat_v' + v]: [['Gói', 'Mã gói thầu', 'Năm', 'Mã HM', 'Tên HM', 'ĐVT', 'KL HĐ', 'Đã vào KH', 'Còn lại', 'NT luỹ kế'], ['G1', 'M', 2026, 'HM1', 'x', 'cái', 1, 0, 1, 0]], ['HD_PhuongGoi_v' + v]: [['Phường', 'Gói'], ['Bến Thành', 'G1']], ['HD_LoaiHM_v' + v]: [['Loại', 'Mã HM', 'Nhóm'], ['tc_noi', 'HM1', '']], ['HD_LienKet_v' + v]: [['Loại', 'STT', 'Gói', 'Mã HM', 'Phụ lục', 'Trạng thái', 'Tháng']] });
  await nhap(p, bo([H], HD(5))); const rev = async () => (await p.query('SELECT rev FROM phien_ban')).rows[0].rev; const r1 = await rev();
  await nhap(p, bo([H], HD(5))); assert.equal(await rev(), r1);
  await app.chay(ctx => 0); const K = (await app.post({ action: 'login', username: 'ktv01', password: MK.ktv01 })).token;
  const i = await app.post({ action: 'hd_info', token: K, phuong: 'Bến Thành', type: 'tc_noi', nam: 2026 }); assert.equal(i.has, true); assert.equal(i.hm[0].ma, 'HM1');
});

test('Google giả: đọc ngày/số đúng kiểu, chép ảnh an toàn, gửi mail', async t => {
  const app = await moApp({ seed: false }); t.after(() => app.dong()); const p = app.pool;
  const o = v => v instanceof Date ? { effectiveValue: { numberValue: (+v + 7 * 3600e3) / 86400e3 + 25569 }, effectiveFormat: { numberFormat: { type: 'DATE_TIME' } } } : typeof v === 'number' ? { effectiveValue: { numberValue: v } } : typeof v === 'boolean' ? { effectiveValue: { boolValue: v } } : v === '' ? {} : { effectiveValue: { stringValue: v } };
  assert.equal(+docO(o(d0)), +d0);
  const ID = 'ANHDRIVE_0001', XAU = 'KHONGPHAIANH1';
  let tz = 'Asia/Ho_Chi_Minh', chet = false, yc = 0, bi429 = 1; const ds = bo([H, dong('TCN-1', { 'Ảnh (URLs)': `https://drive.google.com/uc?export=view&id=${ID}|https://drive.google.com/uc?export=view&id=${XAU}` })]);
  const g = http.createServer((q, r) => { const u = new URL(q.url, 'http://x'); const j = x => r.end(JSON.stringify(x));
    if (chet) { r.statusCode = 500; return r.end(); }
    if (u.pathname === '/token') return j({ access_token: 'T', expires_in: 3600 });
    if (q.headers.authorization !== 'Bearer T') { r.statusCode = 401; return r.end(); }
    if (u.pathname.startsWith('/v4/')) { const rgs = u.searchParams.getAll('ranges'); yc++; if (bi429 && rgs.length) { bi429--; r.statusCode = 429; return r.end(); } if (!rgs.length) return j({ properties: { timeZone: tz }, sheets: [...ds, { ten: 'Khác' }].map(s => ({ properties: { title: s.ten, gridProperties: { rowCount: s.ten === T ? 4500 : 1000, columnCount: 30 } } })) });
      return j({ sheets: rgs.map(rg => { const [, ten, a] = rg.match(/^'(.*)'!A(\d+):/); const s = ds.find(x => x.ten === ten); return { properties: { title: ten }, data: [{ startRow: a - 1, rowData: s.hang.slice(a - 1, +a + 1999).map(h => ({ values: h.map(o) })) }] }; }) }); }
    const id = u.pathname.split('/').pop(); if (u.searchParams.get('alt')) return r.end(PNG);
    return j(id === ID ? { mimeType: 'image/png', size: String(PNG.length), name: 'a.png' } : { mimeType: 'application/pdf', size: '10', name: 'b' }); });
  await new Promise(r => g.listen(0, r)); t.after(() => g.close());
  const { privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048, privateKeyEncoding: { type: 'pkcs8', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } });
  const G = new Google({ client_email: 'x@y', private_key: privateKey }, { goc: 'http://127.0.0.1:' + g.address().port, cho: async () => {} });
  const k = await motLuot(p, G, 'S'); assert.equal(k.them, 4); assert.ok(yc <= 12, 'số yêu cầu Google: ' + yc); assert.equal(+new Date((await p.query("SELECT o FROM dong WHERE khoa='TCN-1'")).rows[0].o[1].$d), +d0);
  const tm = fs.mkdtempSync(path.join(os.tmpdir(), 'x')); const ca = await chepAnh(p, G, tm); assert.deepEqual(ca, { ok: 1, loi: 1 }, JSON.stringify((await p.query("SELECT * FROM tep_cho")).rows)); assert.deepEqual(fs.readFileSync(path.join(tm, ID)), PNG);
  tz = 'America/New_York'; await assert.rejects(motLuot(p, G, 'S'), /Múi giờ/); tz = 'Asia/Ho_Chi_Minh';
  chet = true; await assert.rejects(motLuot(p, G, 'S')); assert.equal(await dem(p), 1);
  assert.deepEqual((await p.query('SELECT ok FROM sync_runs ORDER BY id')).rows.map(r => r.ok), [true, false, false]);
  await p.query("INSERT INTO hang_cho_mail(den,tieu_de,html) VALUES ('a@b','t','h')"); const g2 = []; await guiMail(p, async m => g2.push(m)); await guiMail(p, async m => g2.push(m)); assert.equal(g2.length, 1);
});
