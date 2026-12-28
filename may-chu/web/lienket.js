// Bản máy chủ, chỉ admin: liên kết app Quản lý HĐ đã cấp (thu hồi) + danh bạ người dùng của Kế hoạch (tính / ngừng tính).
import { getToken } from './storage.js';
import { CONFIG } from './config.js';
const a = getToken(), token = a && (a.token || a);
if (!token) location.replace('login.html');
const tt = document.getElementById('tt'), ds = document.getElementById('ds');
const goi = async b => { const r = await (await fetch(CONFIG.appsScriptUrl, { method: 'POST', headers: { 'Content-Type': 'text/plain', 'X-Token': token }, body: JSON.stringify({ token, ...b }) })).json(); if (!r.ok) throw new Error(r.error); return r; };
const el = (t, c, x) => { const e = document.createElement(t); e.className = c; if (x !== undefined) e.textContent = x; return e; };
const ngay = v => v ? new Date(v).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' }) : '—';
const TK = { con_quyen: 'còn quyền ở taikhoan', mat_quyen: '⚠️ taikhoan đã thu hồi phiên', chua_ro: 'chưa đăng nhập bản máy chủ' };
const nut = (chu, c, f) => { const b = el('button', 'min-h-[44px] px-4 rounded-lg font-medium ' + c, chu); b.onclick = async () => { b.disabled = true; try { await f(); await tai(); } catch (e) { tt.textContent = e.message; b.disabled = false; } }; return b; };
async function tai() {
  try {
    const r = await goi({ action: 'lk_ds' });
    ds.replaceChildren(); tt.textContent = '';
    const h1 = el('section', 'bg-white rounded-xl border border-gray-200 p-4'); h1.append(el('h2', 'font-semibold mb-2', 'Liên kết app Quản lý HĐ'));
    if (!r.hd.length) h1.append(el('p', 'text-sm text-gray-600', 'Chưa cấp liên kết nào.'));
    for (const x of r.hd) {
      const d = el('div', 'border-t border-gray-100 py-2 text-sm flex flex-wrap items-center gap-2');
      const tg = x.thu_hoi_luc ? `đã thu hồi ${ngay(x.thu_hoi_luc)} (${x.thu_hoi_boi})` : !x.nguoi_con_quyen ? 'tạm dừng: người cấp không còn quyền' : x.con_hieu_luc ? 'đang dùng' : 'hết hạn';
      d.append(el('div', 'flex-1 min-w-[12rem]', `${x.username} · cấp ${ngay(x.cap_luc)} · hạn ${ngay(x.het_han)} · ${tg}`));
      if (!x.thu_hoi_luc) d.append(nut('Thu hồi', 'border border-red-600 text-red-700', () => goi({ action: 'lk_thu_hoi', id: x.id })));
      h1.append(d);
    }
    h1.append(el('p', 'text-xs text-gray-600 mt-2', 'Cấp lại: người đó bấm liên kết lại trong app Quản lý HĐ.'));
    const h2 = el('section', 'bg-white rounded-xl border border-gray-200 p-4'); h2.append(el('h2', 'font-semibold mb-2', 'Danh bạ người dùng (sheet taikhoan)'));
    for (const x of r.danh_ba) {
      const d = el('div', 'border-t border-gray-100 py-2 text-sm flex flex-wrap items-center gap-2');
      d.append(el('div', 'flex-1 min-w-[12rem]', `${x.username} · ${x.full_name} · ${x.role} · ${x.active ? 'đang tính' : 'ngừng tính'} · ${TK[x.taikhoan]}${x.xac_nhan_luc ? ' (xác nhận ' + ngay(x.xac_nhan_luc) + ')' : ''}`));
      d.append(x.active ? nut('Ngừng tính', 'border border-gray-400 text-gray-900', () => goi({ action: 'danh_ba_dat', username: x.username, active: false }))
        : nut('Tính lại', 'bg-blue-700 text-white', () => goi({ action: 'danh_ba_dat', username: x.username, active: true })));
      h2.append(d);
    }
    ds.append(h1, h2);
  } catch (e) { tt.textContent = 'Không tải được: ' + e.message; }
}
tai();
