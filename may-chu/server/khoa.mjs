// Khoá của từng bảng + mã hoá ô. Dùng chung cho API và job nhập.
import crypto from 'node:crypto';

export const SHEET_KS = ['Tang cuong den', 'Ngam Hoa', 'Thay den', '4, HKN', '5. TCNoi', '6, Cap luon can', '7. TCNgam',
  '8. Thay Can', '9. Thay thế tru', '10.choa den', '11. Nap tru', '12, Vo tu', '13 Tăng cường đèn kc xa', '14 Decal số trụ',
  '15. Nâng móng', '16. Thao go bang ron', '17. Bao cao su co', '18. Thay sua tu'];

const KHOA = { taikhoan: ['username'], 'phan quyen': ['vaiTro'], KPI_Targets: ['param'], notification_targets: ['email'],
  tailieu: ['id'], lichcongtac: ['id'], sobbht: ['id'], client_ids: ['client_id'],
  TrinhSo_ChoCot: ['Loại', 'STT'], HD_ChonHM: ['Loại', 'STT', 'Mã HM'] };
SHEET_KS.forEach(s => { KHOA[s] = ['STT']; });
export const cotKhoa = bang => KHOA[bang] || null;

/** Khoá của 1 dòng, hoặc null (bảng không có khoá / thiếu ô khoá). */
export function khoaDong(bang, cot, o) {
  const k = KHOA[bang];
  if (!k) return null;
  const v = k.map(c => { const i = cot.indexOf(c); const x = i < 0 ? '' : o[i]; return x === null || x === undefined ? '' : String(x).trim(); });
  if (v.some(x => x === '')) return null;
  return bang === 'taikhoan' ? v[0].toLowerCase() : v.join('|');      // KTV01 và ktv01 dùng chung mật khẩu → là một
}

// Date ↔ jsonb
export const ma = o => o.map(v => v instanceof Date ? { $d: isNaN(v) ? null : v.toISOString() } : v === undefined ? '' : v);
export const giai = o => o.map(v => v && typeof v === 'object' && '$d' in v ? new Date(v.$d) : v === null ? '' : v);

/** Băm nội dung dòng theo tên cột, bỏ ô trống → thêm cột trống / đổi thứ tự cột không sinh khác biệt giả. */
export function bamDong(cot, o) {
  const dem = {}, ds = [];
  ma(o).forEach((v, i) => {
    let c = String(cot[i] ?? ''); dem[c] = (dem[c] || 0) + 1; if (dem[c] > 1) c += '#' + dem[c];
    if (v === '' || v === null) return;
    ds.push([c, v]);
  });
  ds.sort((a, b) => a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0);
  return crypto.createHash('sha256').update(JSON.stringify(ds)).digest('hex');
}
