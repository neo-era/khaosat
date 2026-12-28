// Token "liên kết HĐ" (app Quản lý HĐ duy tu) — do CHÍNH máy chủ Kế hoạch ký, không chứa token phiên taikhoan.
//   khd1.<base64url(JSON {v:1, s:'hd', j:<mã liên kết>, u:<tên đăng nhập>, e:<hết hạn ms>})>.<base64url(HMAC-SHA256)>
// Phạm vi 's' nằm trong phần được ký. Khoá ký dẫn xuất từ AUTH_SALT (đổi AUTH_SALT = mọi liên kết HĐ chết).
// Hợp lệ về chữ ký chưa đủ: app.mjs còn kiểm mã liên kết trong CSDL (chưa thu hồi) và người cấp còn quyền.
import crypto from 'node:crypto';

export const HD_TTL_MS = 30 * 24 * 60 * 60 * 1000;          // như bản cũ (HD_TOKEN_TTL_MS)
const TIEN_TO = 'khd1.';
const RX = /^khd1\.([A-Za-z0-9_-]{20,600})\.([A-Za-z0-9_-]{43})$/;

export const laTokenHd = t => typeof t === 'string' && RX.test(t);
export const khoaHd = authSalt => crypto.createHmac('sha256', String(authSalt)).update('kehoach:hd-link:v1').digest();
const ky = (khoa, phan) => crypto.createHmac('sha256', khoa).update(TIEN_TO + phan).digest('base64url');

/** @param {{j:string,u:string,e:number}} p */
export function capHd(khoa, p) {
  const phan = Buffer.from(JSON.stringify({ v: 1, s: 'hd', j: String(p.j), u: String(p.u), e: Number(p.e) })).toString('base64url');
  return TIEN_TO + phan + '.' + ky(khoa, phan);
}

/** → {j,u,e} hoặc null (sai dạng / sai chữ ký / sai phạm vi / hết hạn). So chữ ký thời gian hằng. */
export function docHd(khoa, token, bay = Date.now()) {
  const m = typeof token === 'string' && token.match(RX);
  if (!m) return null;
  const a = Buffer.from(m[2]), b = Buffer.from(ky(khoa, m[1]));
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  let p; try { p = JSON.parse(Buffer.from(m[1], 'base64url').toString('utf8')); } catch { return null; }
  if (!p || p.v !== 1 || p.s !== 'hd' || typeof p.j !== 'string' || typeof p.u !== 'string' || !Number.isFinite(p.e) || p.e <= bay) return null;
  return { j: p.j, u: p.u, e: p.e };
}
