// Bản máy chủ: tài khoản dùng chung https://taikhoan.lavipco.com (không còn tài khoản riêng của Kế hoạch).
// - Mật khẩu tạm → chuyển sang trang đăng nhập chung của taikhoan; đổi xong quay về login.html?ma=<mã một lần>.
// - login.html?ma=… → máy chủ Kế hoạch đổi mã lấy phiên (action sso_exchange) → vào trang chủ theo vai trò (trang cố định, không theo đường dẫn nhận về).
import { saveToken } from './storage.js';
import { clearListCaches } from './list-cache.js';
import { defaultHomeFor } from './auth.js';
import { CONFIG } from './config.js';

export const TAIKHOAN = 'https://taikhoan.lavipco.com';
export const trangDangNhapChung = () => TAIKHOAN + '/dang-nhap?app=kehoach&quay_ve=' + encodeURIComponent(location.origin + '/login.html');

/** true = đã vào được (đang chuyển trang). */
export async function vaoBangMa() {
  const ma = new URLSearchParams(location.search).get('ma');
  if (!ma) return false;
  history.replaceState(null, '', location.pathname);          // không để mã trên thanh địa chỉ / lịch sử
  const loi = m => { const e = document.getElementById('error-msg'); if (e) { e.textContent = m; e.classList.remove('hidden'); } };
  try {
    const res = await (await fetch(CONFIG.appsScriptUrl, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ action: 'sso_exchange', ma, remember: true }) })).json();
    if (!res.ok) { loi(res.error || 'Không đăng nhập được'); return false; }
    clearListCaches();
    saveToken({ token: res.token, username: res.username, full_name: res.full_name, role: res.role, must_change: false, remember: true, expires_at: res.expires_at }, true);
    location.replace(defaultHomeFor(res.role));
    return true;
  } catch (e) { loi('Mất mạng — thử lại'); return false; }
}
