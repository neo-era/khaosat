// So từng lệnh: Code.gs gốc trên bộ giả lập có sẵn của repo  ↔  bản máy chủ qua HTTP + PostgreSQL.
import test from 'node:test'; import assert from 'node:assert/strict'; import vm from 'node:vm';
import { loadAuthGs } from './repo/tests/_auth-harness.mjs'; import { mkSheet } from './repo/tests/_harness.mjs';
import { moApp, tieuDe, MK, PNG, GOC } from './_chung.mjs';

const dd = (d, tz, p) => { const x = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(d)).map(a => [a.type, a.value]));
  return p.replace(/yyyy|yy|MM|dd|HH|mm|ss/g, t => ({ yyyy: x.year, yy: x.year.slice(2), MM: x.month, dd: x.day, HH: x.hour, mm: x.minute, ss: x.second })[t]); };

/** Chuẩn hoá: mã ngẫu nhiên → thứ tự xuất hiện; kiểu ô (ngày/số) → chữ. */
function chuan() {
  const m = {};
  const so = (loai, v) => { const k = loai + v; const d = m[loai] ||= new Map(); if (!d.has(k)) d.set(k, d.size + 1); return `<${loai}${d.get(k)}>`; };
  const chu = s => String(s)
    .replace(/https:\/\/(drive\.google\.com\/uc\?export=view&|kehoach\.lavipco\.com\/anh\?)id=([A-Za-z0-9_-]+)/g, (_, a, i) => so('anh', i))
    .replace(/\b([A-Z]{2,3}-\d{6}-)M?[0-9A-F]{4}\b/g, x => so('stt', x))
    .replace(/\b[0-9a-f]{8}\b/g, x => so('id', x))
    .replace(/^(\d{4}-\d\d-\d\d)T(\d\d:\d\d:\d\d)\.\d+Z$/, x => dd(x, '', 'yyyy-MM-dd HH:mm:ss'))
    .replace(/^(\d{4}-\d\d-\d\d) 00:00:00$/, '$1').replace(/^(\d{4}-\d\d-\d\d \d\d:\d\d):00$/, '$1').replace(/^'/, '').replace(/\.$/, '');   // thông báo của taikhoan có dấu chấm cuối
  const di = v => v === null || v === undefined ? '' : Array.isArray(v) ? v.map(di) : typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().filter(k => !['token', 'fileId', 'base64', 'temp_password', 'password', 'new_password', 'expires_at', 'has_password'].includes(k)).map(k => [chu(k), di(v[k])])) : chu(v);
  return di;
}

test('34 lệnh: bản máy chủ trả kết quả giống bản cũ', async t => {
  const gs = loadAuthGs();
  gs.Utilities.formatDate = dd;
  vm.runInContext("appendAuditLog = (...a) => { audit.push(a); }; ", gs);
  gs.props.BACKUP_AT = String(gs.clock.now);
  for (const [t, h] of tieuDe(gs)) gs.sheets[t] = mkSheet(t, [h]);
  gs.LockService.getScriptLock = () => ({ waitLock() {}, releaseLock() {}, tryLock: () => true, hasLock: () => false });
  vm.runInContext(`{ const g = getSpreadsheet; getSpreadsheet = () => Object.assign(g(), { getSheets: () => Object.values(sheets), deleteSheet: s => { delete sheets[s.getName()]; } }); }`, gs);
  class D extends Date { constructor(...a) { super(...(a.length ? a : [gs.clock.now])); } static now() { return gs.clock.now; } static [Symbol.hasInstance](x) { return Object.prototype.toString.call(x) === '[object Date]'; } }
  const app = await moApp({ DateLop: D }); t.after(() => app.dong());
  const A = chuan(), B = chuan(), da = new Set(); const S = { cu: {}, moi: {} };
  // khacCoY: lệnh tài khoản — bản máy chủ cố ý khác (tài khoản dùng chung taikhoan.lavipco.com), kiểm riêng thay vì so
  const goi = async (ten, f, khacCoY) => {
    const bc = f(S.cu), bm = f(S.moi); da.add(bc.action);
    app.kho.huy();                                    // ép nạp lại từ PostgreSQL trước mỗi lệnh → dữ liệu phải nằm thật trong CSDL
    const a = gs.post(bc), b = await app.post(bm);
    if (khacCoY) { khacCoY(b, a); gs.clock.now += 61e3; return [a, b]; }
    assert.deepEqual(B(JSON.parse(JSON.stringify(b))), A(JSON.parse(JSON.stringify(a))), ten + ' lệch\n' + JSON.stringify(a).slice(0, 500) + '\n' + JSON.stringify(b).slice(0, 500));
    gs.clock.now += 61e3;
    return [a, b];
  };
  const luu = (k, r, f) => { S.cu[k] = f(r[0]); S.moi[k] = f(r[1]); };
  const D0 = { 'Tuyến đường': 'Lê Lợi', 'Phường': 'Phường Bến Thành', 'Tủ điều khiển': 'PE01', 'Số lượng': '3', 'Ghi chú': '=1+1' };

  await goi('sai mật khẩu', () => ({ action: 'login', username: 'admin', password: 'x' }));
  luu('t', await goi('login', () => ({ action: 'login', username: 'admin', password: MK.admin })), r => r.token);
  luu('k', await goi('login ktv', () => ({ action: 'login', username: 'ktv01', password: MK.ktv01, remember: true })), r => r.token);
  luu('d', await goi('login demo', () => ({ action: 'login', username: 'demo', password: MK.demo })), r => r.token);
  await goi('refresh', s => ({ action: 'refresh', token: s.t }));
  await goi('lạ', () => ({ action: 'khong_co' }));
  await goi('tự đặt lại mk', () => ({ action: 'reset_own_password' }));
  await goi('không token', () => ({ action: 'list' }));

  const types = ['tang_cuong_den', 'ngam_hoa', 'thay_den', 'hkn', 'tc_noi', 'cap_luon_can', 'tc_ngam', 'thay_can', 'thay_tru', 'choa_den', 'nap_tru', 'vo_tu', 'tc_den_kc_xa', 'decal_so_tru', 'nang_mong', 'thao_go_bang_ron', 'bao_cao_su_co', 'thay_sua_tu'];
  const mau = t => { const R = JSON.parse(vm.runInContext(`JSON.stringify(FIELD_RULES['${t}'])`, gs)); const o = { ...D0 };
    R.req.forEach(k => { o[k] ??= 'Giá trị thử'; }); [...R.pos, ...R.cnt].forEach(k => { o[k] = '4'; }); R.pos.forEach(k => { o[k] = '7.5'; }); R.dt.forEach(k => { o[k] = '2026-11-09 08:15'; }); o['vĩ độ'] = 10.77; o['kinh độ'] = 106.7; o['Trình Sở'] = 'Trình Sở'; return o; };
  luu('anh', await goi('upload_photo', s => ({ action: 'upload_photo', token: s.k, base64: PNG.toString('base64'), mimeType: 'image/png', folder: 'khaosat/tc_noi', fileName: 'a.png' })), r => r.url);
  await goi('upload demo', s => ({ action: 'upload_photo', token: s.d, base64: 'AA', folder: 'khaosat/tc_noi' }));
  await goi('upload thư mục lạ', s => ({ action: 'upload_photo', token: s.k, base64: 'AA', folder: '../x' }));
  for (const t of types) luu(t, await goi('submit ' + t, s => ({ action: 'submit', token: s.k, type: t, data: mau(t), photos: t === 'tc_noi' ? [s.anh] : [], client_id: 'client-' + t, ua: 'UA' })), r => r.stt);
  await goi('gửi trùng', s => ({ action: 'submit', token: s.k, type: 'tc_noi', data: mau('tc_noi'), client_id: 'client-tc_noi' }));
  await goi('thiếu trường', s => ({ action: 'submit', token: s.k, type: 'tc_noi', data: {}, client_id: 'client-thieu' }));
  await goi('ảnh lạ', s => ({ action: 'submit', token: s.k, type: 'tc_noi', data: mau('tc_noi'), photos: ['https://evil.example/a.png'], client_id: 'client-la12' }));
  await goi('demo gửi', s => ({ action: 'submit', token: s.d, type: 'tc_noi', data: mau('tc_noi') }));
  await goi('hàng chờ trễ', s => ({ action: 'submit', token: s.k, type: 'hkn', data: mau('hkn'), client_id: 'client-tre1', from_queue: true, client_at: gs.clock.now - 5 * 3600e3 }));
  await goi('list hết', s => ({ action: 'list', token: s.t }));
  await goi('list ktv', s => ({ action: 'list', token: s.k, type: 'tc_noi' }));
  await goi('list theo ngày', s => ({ action: 'list', token: s.t, from: '2026-11-09', to: '2026-11-09' }));
  await goi('check_dup', s => ({ action: 'check_dup', token: s.k, type: 'tang_cuong_den', data: mau('tang_cuong_den'), lat: 10.77, lng: 106.7, tuyen: 'Lê Lợi' }));
  await goi('update', s => ({ action: 'update', token: s.t, type: 'tc_noi', stt: s.tc_noi, data: { 'Số lượng': '9', 'Ghi chú': 'đã sửa' } }));
  await goi('update sai', s => ({ action: 'update', token: s.t, type: 'tc_noi', stt: s.tc_noi, data: { 'Số lượng': '-1' } }));
  await goi('ktv sửa', s => ({ action: 'update', token: s.k, type: 'tc_noi', stt: s.tc_noi, data: { 'Số lượng': '2' } }));
  await goi('set_status', s => ({ action: 'set_status', token: s.t, type: 'hkn', stts: [s.hkn], status: 'Nghiệm thu', note: 'ok' }));
  await goi('xoá bản nghiệm thu', s => ({ action: 'delete', token: s.t, type: 'hkn', stt: s.hkn, reason: 'nhập nhầm rồi' }));
  await goi('delete', s => ({ action: 'delete', token: s.t, type: 'tc_noi', stt: s.tc_noi, reason: 'nhập nhầm tuyến' }));
  await goi('list đã xoá', s => ({ action: 'list', token: s.t, status: 'deleted' }));
  await goi('restore', s => ({ action: 'restore', token: s.t, type: 'tc_noi', stt: s.tc_noi }));
  await goi('photo lạ', s => ({ action: 'photo_base64', token: s.k, url: 'https://drive.google.com/uc?export=view&id=KHONGCO12345' }));
  await goi('photo_base64', s => ({ action: 'photo_base64', token: s.k, url: s.anh }));
  await goi('kpi', s => ({ action: 'kpi', token: s.t, month: '2026-11' }));
  await goi('report', s => ({ action: 'report', token: s.t, from: '2026-11-01', to: '2026-11-30', groupBy: 'day' }));
  await goi('export_raw', s => ({ action: 'export_raw', token: s.t, from: '2026-11-01', to: '2026-11-30' }));
  await goi('users', s => ({ action: 'users', token: s.t }));
  await goi('users ktv', s => ({ action: 'users', token: s.k }));
  await goi('user_create', s => ({ action: 'user_create', token: s.t, username: 'ktv02', full_name: 'Trần B', role: 'user1', password: 'MatKhau!22' }), (b, a) => { assert.equal(a.ok, true); assert.equal(b.ok, false); assert.match(b.error, /taikhoan\.lavipco\.com/); });
  await goi('user_update', s => ({ action: 'user_update', token: s.t, username: 'ktv02', full_name: 'Trần Bê', active: false }), (b, a) => { assert.equal(a.ok, true); assert.equal(b.ok, false); assert.match(b.error, /taikhoan\.lavipco\.com/); });
  await goi('reset_password', s => ({ action: 'reset_password', token: s.t, username: 'demo', new_password: 'DemoMoi!33' }), (b, a) => { app.tk.U.get('demo').phien++; app.tk.U.get('demo').tam = true;   /* quản trị đặt lại MK demo ở taikhoan (MK tạm) */ assert.equal(a.ok, true); assert.equal(b.ok, false); assert.match(b.error, /taikhoan\.lavipco\.com/); });
  await goi('token demo chết', s => ({ action: 'list', token: s.d }), (b, a) => { assert.equal(a.ok, false); assert.equal(b.ok, false); assert.match(b.error, /đăng nhập lại/); });
  luu('doc', await goi('docs_create', s => ({ action: 'docs_create', token: s.t, title: 'NĐ thử', category: 'Tiêu chuẩn kỹ thuật', url: 'https://a.vn/x', description: 'm' })), r => r.id);
  await goi('docs_list', s => ({ action: 'docs_list', token: s.k }));
  await goi('docs_delete', s => ({ action: 'docs_delete', token: s.t, id: s.doc }));
  luu('lich', await goi('schedule_create', s => ({ action: 'schedule_create', token: s.t, items: [{ ktv_username: 'ktv01', ngay: '2026-11-12', loai_ks: 'hkn', khu_vuc: 'Q1' }] })), r => r.created_ids[0]);
  await goi('schedule_list', s => ({ action: 'schedule_list', token: s.t, from: '2026-11-01', to: '2026-11-30' }));
  await goi('schedule_update', s => ({ action: 'schedule_update', token: s.k, id: s.lich, fields: { status: 'done' } }));
  await goi('schedule_delete', s => ({ action: 'schedule_delete', token: s.t, id: s.lich }));
  luu('bb', await goi('sobbht_save', s => ({ action: 'sobbht_save', token: s.t, items: [{ 'Số BBHT': '01/07/Q5', 'Ngày': '2026-11-09', 'Phường': 'Chợ Lớn', 'Người làm': 'A' }] })), r => r.created[0]);
  await goi('sobbht sửa', s => ({ action: 'sobbht_save', token: s.t, items: [{ id: s.bb, 'Người làm': 'B' }] }));
  await goi('sobbht_list', s => ({ action: 'sobbht_list', token: s.t }));
  await goi('sobbht_delete', s => ({ action: 'sobbht_delete', token: s.t, id: s.bb }));
  await goi('bulk_import', s => ({ action: 'bulk_import', token: s.t, type: 'vo_tu', rows: [{ 'Tuyến đường': 'X', 'Phường': 'Y', 'Tủ điều khiển': 'PE2', 'Số lượng': 1 }] }));
  await goi('hd trống', s => ({ action: 'hd_info', token: s.k, phuong: 'Bến Thành' }));
  luu('hd', await goi('hd_link', s => ({ action: 'hd_link', token: s.t })), r => r.token);
  const HD = { tomTat: [['G1', 'MGT', 2026, 'HM186', 'Tiếp địa', 'cái', 10, 1, 9, 0]], phuongGoi: [['Bến Thành', 'G1']], loaiHM: [['tc_noi', 'HM186', 'N']], lienKet: [] };
  await goi('hd_push', s => ({ action: 'hd_push', token: s.hd, data: HD, meta: { generated_at: '2026-11-09T01:00:00.000Z' } }));
  await goi('hd_push lần 2', s => ({ action: 'hd_push', token: s.hd, data: HD, meta: { generated_at: '2026-11-09T02:00:00.000Z' } }));
  await goi('token hd ngoài phạm vi', s => ({ action: 'users', token: s.hd }));
  await goi('hd_info', s => ({ action: 'hd_info', token: s.k, phuong: 'Phường Bến Thành', type: 'tc_noi', tatCa: true }));
  await goi('hd_chon', s => ({ action: 'hd_chon', token: s.k, type: 'tc_noi', stt: s.tc_noi, hd: { goi: 'G1', nam: 2026, ds: [{ ma: 'HM186', heSo: 2 }] } }));
  await goi('list kèm hd', s => ({ action: 'list', token: s.t, type: 'tc_noi', hd: true }));
  await goi('đổi mật khẩu', s => ({ action: 'change_password', token: s.k, current_password: MK.ktv01, new_password: 'KtvMoi!2027' }), (b, a) => { assert.equal(a.ok, true); assert.equal(b.ok, true); assert.equal(b.remember, a.remember); assert.equal(app.tk.U.get('ktv01').mk, 'KtvMoi!2027'); });
  await goi('token cũ chết', s => ({ action: 'list', token: s.k }), (b, a) => { assert.equal(a.ok, false); assert.equal(b.ok, false); assert.match(b.error, /đăng nhập lại/); });

  const lenh = [...gs.doPost.toString().matchAll(/case '([a-z_]+)'/g)].map(m => m[1]);
  assert.equal(lenh.length, 34);
  assert.deepEqual(lenh.filter(x => !da.has(x)), [], 'lệnh chưa thử');

  // Nhật ký giống nhau, và ảnh tải được
  const { rows } = await app.pool.query("SELECT o FROM dong WHERE bang='Audit' ORDER BY thu_tu");
  const TK_LOG = ['user_create', 'user_update', 'reset_password', 'change_password'];
  // 'danh_ba': chỉ bản máy chủ. demo bị đặt lại MK ở taikhoan (phiên chết trước hạn) → user-status 'must_change' = KHÔNG mất quyền → không tắt danh bạ
  assert.deepEqual(rows.filter(r => r.o[1] === 'danh_ba').map(r => r.o[4]), []);
  assert.deepEqual(rows.map(r => r.o[1]).filter(x => x !== 'danh_ba'), gs.audit.map(a => a[0]).filter(x => !TK_LOG.includes(x)));
  const r = await fetch(app.url + S.moi.anh.slice(GOC.length)); assert.equal(r.status, 200); assert.deepEqual(Buffer.from(await r.arrayBuffer()), PNG);
  // Dữ liệu nằm trong CSDL
  assert.equal((await app.pool.query("SELECT count(*)::int n FROM dong WHERE bang='4, HKN'")).rows[0].n, 2);
});
