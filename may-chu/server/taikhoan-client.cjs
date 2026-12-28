// Thư viện mẫu cho app trên máy chủ LAVIPCO dùng tài khoản chung (taikhoan.lavipco.com).
// Không phụ thuộc gói nào (Node ≥ 18, dùng fetch sẵn có). Chép nguyên tệp này vào app, hoặc require trực tiếp.
//
//   const tk = require('./taikhoan-client').createClient({ app: 'kehoach', keyFile: '/run/secrets/acc_app_kehoach_key' });
//   const r = await tk.login(ten, matKhau, { ip: req.ip });   // { status:'ok', token, user } | must_change_password | lỗi
//   const me = await tk.whoami(token);                          // null nếu phiên hết hạn / bị thu hồi
//   const st = await tk.userStatus('nv.a');                     // { status:'ok'|'locked'|'no_access'|'not_found'|'must_change', vai_tro }
//   location: tk.loginUrl('https://kehoach.lavipco.com/vao')   // trang đăng nhập chung → quay về ?ma=… → tk.exchange(ma)
'use strict';
const fs = require('fs');

class TaiKhoanError extends Error {
  constructor(status, message, httpCode) { super(message || status); this.status = status; this.httpCode = httpCode; }
}

function createClient(opts) {
  const app = String(opts.app || '');
  const base = (opts.baseUrl || process.env.TAIKHOAN_INTERNAL_URL || 'http://accounts-admin:3101').replace(/\/$/, '');
  const publicBase = (opts.publicUrl || 'https://taikhoan.lavipco.com').replace(/\/$/, '');
  const timeoutMs = opts.timeoutMs || 8000;
  const fetchFn = opts.fetch || fetch;
  const key = () => opts.key || fs.readFileSync(opts.keyFile || process.env.TAIKHOAN_APP_KEY_FILE, 'utf8').trim();
  if (!/^[a-z][a-z0-9_]{1,30}$/.test(app)) throw new Error('createClient: mã app không hợp lệ');

  async function post(path, body) {
    const r = await fetchFn(base + path, { method: 'POST', headers: { 'content-type': 'application/json', 'x-app-key': key() },
      body: JSON.stringify({ app, ...body }), signal: AbortSignal.timeout(timeoutMs) });
    let j = {}; try { j = await r.json(); } catch (e) { /* */ }
    return { code: r.status, j };
  }
  // Trả nguyên kết quả để app hiện thông báo tiếng Việt (j.message): status ok | must_change_password | error (sai MK hoặc không có quyền app — cố ý giống nhau) | locked …
  const login = async (ten, matKhau, o = {}) => (await post('/internal/auth/login', { ten, matKhau, ip: o.ip || '' })).j;
  const changePassword = async (ten, matKhau, matKhauMoi, o = {}) => (await post('/internal/auth/change-password', { ten, matKhau, matKhauMoi, ip: o.ip || '' })).j;
  const exchange = async ma => (await post('/internal/auth/exchange', { ma })).j;
  // null = phiên không còn hợp lệ (hết hạn, bị khoá, bị bỏ quyền, đổi mật khẩu) → đưa người dùng về trang đăng nhập
  async function whoami(token) {
    if (!token) return null;
    const { code, j } = await post('/internal/auth/whoami', { token });
    if (code === 200 && j.status === 'ok') return j.user;
    if (code === 401 || code === 403) return null;
    throw new TaiKhoanError(j.status || 'error', j.message || 'Máy chủ tài khoản lỗi', code);
  }
  // Trạng thái hiện tại của 1 người Ở APP NÀY (không cần token của họ) — dùng cho liên kết/uỷ quyền do người đó cấp:
  // { status: 'ok'|'locked'|'no_access'|'not_found'|'must_change', vai_tro }. Lỗi khoá app / quá tần suất / mạng → ném TaiKhoanError
  // (app tự quyết định dự phòng; đừng coi lỗi là 'ok').
  async function userStatus(ten) {
    const { code, j } = await post('/internal/auth/user-status', { ten });
    if (code === 200 && ['ok', 'locked', 'no_access', 'not_found', 'must_change'].includes(j.status)) return { status: j.status, vai_tro: j.vai_tro || null };
    throw new TaiKhoanError(j.status || 'error', j.message || 'Máy chủ tài khoản lỗi', code);
  }
  const loginUrl = quayVe => publicBase + '/dang-nhap?app=' + encodeURIComponent(app) + '&quay_ve=' + encodeURIComponent(quayVe);
  return { login, changePassword, exchange, whoami, userStatus, loginUrl };
}

module.exports = { createClient, TaiKhoanError };
