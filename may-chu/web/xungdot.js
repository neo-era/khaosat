import { getToken } from './storage.js';
import { CONFIG } from './config.js';
const a = getToken(), token = a && (a.token || a);
if (!token) location.replace('login.html');
const tt = document.getElementById('tt'), ds = document.getElementById('ds');
const goi = async b => { const r = await (await fetch(CONFIG.appsScriptUrl, { method: 'POST', headers: { 'Content-Type': 'text/plain', 'X-Token': token }, body: JSON.stringify({ token, ...b }) })).json(); if (!r.ok) throw new Error(r.error); return r; };
const el = (t, c, x) => { const e = document.createElement(t); e.className = c; if (x !== undefined) e.textContent = x; return e; };
const gt = v => v === '' || v === null ? '(trống)' : /^\d{4}-\d\d-\d\dT.*Z$/.test(v) ? new Date(v).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' }) : String(v);
const LY = { khac_noi_dung: 'Đã sửa ở bản cũ', khong_khoa: 'Dòng thiếu mã', trung_khoa: 'Mã bị trùng ở Sheet', ca_bang: 'Thay đổi bất thường ở cả bảng, đã tạm dừng', khac_lua_chon: 'Hạng mục hợp đồng đã đổi ở bản cũ' };
async function tai() {
  try {
    const r = await goi({ action: 'xd_list' });
    ds.replaceChildren(); tt.textContent = r.tong ? `Còn ${r.tong} mục.` : 'Không còn mục nào cần xem.';
    for (const x of r.items) {
      const h = el('section', 'bg-white rounded-xl border border-gray-200 p-4');
      h.append(el('h2', 'font-semibold break-words', `${x.bang} · ${x.khoa.split('#')[0]}`), el('p', 'text-sm text-gray-600 mb-2', LY[x.loai] || x.loai));
      for (const k of x.khac) {
        const d = el('div', 'border-t border-gray-100 py-2 text-sm break-words'); d.append(el('div', 'font-medium', k.cot));
        if (x.loai.startsWith('khac_')) d.append(el('div', 'text-gray-700', 'Máy chủ: ' + gt(k.may_chu)));
        d.append(el('div', 'text-blue-800', (x.loai === 'ca_bang' ? '' : 'Sheet: ') + gt(k.sheet))); h.append(d);
      }
      const n = el('div', 'flex flex-wrap gap-2 mt-3');
      const nut = (chu, chon, c) => { const b = el('button', 'min-h-[44px] px-4 rounded-lg font-medium ' + c, chu); b.onclick = async () => { n.querySelectorAll('button').forEach(z => { z.disabled = true; }); try { await goi({ action: 'xd_xu_ly', bang: x.bang, khoa: x.khoa, hash: x.hash, chon }); await tai(); } catch (e) { tt.textContent = e.message; n.querySelectorAll('button').forEach(z => { z.disabled = false; }); } }; n.append(b); };
      if (x.loai.startsWith('khac_') || x.loai === 'ca_bang') { nut('Lấy theo Sheet', 'sheet', 'bg-blue-700 text-white'); nut('Giữ bản máy chủ', 'may_chu', 'border border-gray-400 text-gray-900'); }
      else nut('Đã xem, bỏ qua', 'may_chu', 'border border-gray-400 text-gray-900');
      h.append(n); ds.append(h);
    }
  } catch (e) { tt.textContent = 'Không tải được danh sách: ' + e.message; }
}
tai();
