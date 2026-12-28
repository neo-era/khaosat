// Bản máy chủ: dòng báo cố định ở trang chủ + lối vào danh sách "Dữ liệu từ bản cũ cần xem".
import { getToken } from './storage.js';
import { CONFIG } from './config.js';
const hop = document.createElement('div');
hop.className = 'max-w-3xl mx-auto px-4 py-3 text-sm text-gray-700';
hop.textContent = 'Bản máy chủ LAVIPCO. Dữ liệu nhập ở đây không hiện ở bản cũ.';
document.body.append(hop);
try {
  const a = getToken();
  const token = a && (a.token || a);
  if (token) {
    const r = await (await fetch(CONFIG.appsScriptUrl, { method: 'POST', headers: { 'Content-Type': 'text/plain', 'X-Token': token }, body: JSON.stringify({ action: 'may_chu', token }) })).json();
    if (r.ok) {
      if (r.nhap_luc) {
        const phut = Math.round((Date.now() - new Date(r.nhap_luc)) / 60000);
        hop.append(document.createElement('br'), phut <= 15 ? `Đã nhận dữ liệu bản cũ cách đây ${phut} phút.` : `⚠️ Dữ liệu bản cũ chưa cập nhật ${phut < 120 ? phut + ' phút' : Math.round(phut / 60) + ' giờ'} qua.`);
      }
      if (a.role === 'admin') { const l = document.createElement('a'); l.href = 'lienket.html'; l.className = 'block mt-2 underline text-blue-700'; l.textContent = 'Liên kết HĐ & danh bạ người dùng'; hop.append(l); }
      if (r.cho_xem) { const l = document.createElement('a'); l.href = 'xungdot.html'; l.className = 'block mt-2 rounded-lg border border-amber-400 bg-amber-50 text-amber-900 px-4 py-3 font-semibold'; l.textContent = `Dữ liệu từ bản cũ cần xem (${r.cho_xem})`; hop.append(l); }
    }
  }
} catch { /* mất mạng: giữ dòng báo tĩnh */ }
