// Chạy mã nghiệp vụ của bản cũ (apps-script/Code.gs) trên máy chủ, thay các dịch vụ Google bằng bản nội bộ.
// Mỗi yêu cầu chạy trong một ngữ cảnh mới (giống Apps Script), không có đường ra Internet.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import crypto from 'node:crypto';

const buf = x => Buffer.isBuffer(x) ? x : Array.isArray(x) ? Buffer.from(x.map(b => b & 255)) : Buffer.from(String(x), 'utf8');
const coDau = b => Array.from(b, v => v > 127 ? v - 256 : v);

function dinhDang(date, tz, mau) {
  const d = new Date(date);
  if (isNaN(d)) throw new Error('Ngày không hợp lệ');
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).formatToParts(d).map(x => [x.type, x.value]));
  return mau.replace(/yyyy|yy|MM|dd|HH|mm|ss/g, t => ({ yyyy: p.year, yy: p.year.slice(2), MM: p.month, dd: p.day, HH: p.hour, mm: p.minute, ss: p.second })[t]);
}

/** Sửa có chủ ý so với bản cũ. Không khớp đúng 1 chỗ → dừng, không chạy với mã lệch. */
const SUA = [
  // STT sinh ở máy chủ có chữ M → không bao giờ trùng STT của bản cũ (chỉ gồm 0-9A-F)
  ["getUuid().replace(/-/g, '').slice(0, 4).toUpperCase();\n    if (!used[id])", "getUuid().replace(/-/g, '').slice(0, 4).toUpperCase().replace(/^/, 'M');\n    if (!used[id])"],
  // Nhận ảnh lưu trên chính máy chủ
  ["  const u = String(url || '');\n  if (/^https:\\/\\/drive", "  const u = String(url || '');\n  if (__laAnhMayChu(u)) return 'drive';\n  if (/^https:\\/\\/drive"],
  ["const PWD_ITERS = 100;", "const PWD_ITERS = 20000;"],
  ["return { ok: true, url: 'https://drive.google.com/uc?export=view&id=' + fileId, fileId: fileId };", "return { ok: true, url: __urlAnh(fileId), fileId: fileId };"],
  ["📊 Mở trong Google Sheets", "📊 Mở ứng dụng khảo sát"]
];
const THEM = `
;weeklyBackup = function () { return { ok: true, backup_id: 'may-chu', file_name: 'sao lưu hằng đêm trên máy chủ' }; };
deriveHash = __bam;
this.__goi = function (ten, args) { return ({ verifyToken, can, setPassword, appendAuditLog })[ten].apply(null, args); };
// ===== Tài khoản dùng chung (taikhoan.lavipco.com) =====
// Bản máy chủ không giữ mật khẩu. app.mjs đã gọi whoami cho token của yêu cầu và đặt __nguoi = { token, user, het_han };
// mọi chỗ nghiệp vụ gọi verifyToken() đều nhận người dùng + vai trò lấy từ taikhoan. Token kiểu cũ (v2) bị từ chối.
// Token liên kết HĐ: __nguoi = { token, hd: true, user: <người cấp, vai trò taikhoan gần nhất> }.
(function () {
  var HET = 'Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại';
  var QL = 'Tài khoản được cấp và quản lý tại ' + __taikhoan + ' — liên hệ quản trị hệ thống.';
  verifyToken = function (token) {
    if (!token) throw new Error('missing token');
    var n = globalThis.__nguoi;
    if (!n || n.token !== String(token)) throw new Error(HET);
    var u = n.user;
    // Token liên kết HĐ (máy chủ Kế hoạch tự ký, xem server/hd-token.mjs): vai trò = vai trò taikhoan xác nhận gần nhất của người cấp;
    // người cấp phải còn quyền quản lý hoặc báo cáo (điều kiện cấp, như handleHdLink). hd_push còn tự đòi 'manage'.
    if (n.hd && !can(String(u.vai_tro || ''), 'manage') && !can(String(u.vai_tro || ''), 'report')) throw new Error('Người cấp liên kết HĐ không còn quyền quản lý hoặc báo cáo — liên kết lại');
    return { username: String(u.ten_dang_nhap), role: String(u.vai_tro || ''), full_name: String(u.ho_ten || u.ten_dang_nhap),
      must_change: false, remember: n.remember === true, issued_at: Date.now(), scope: n.hd ? HD_SCOPE : '' };
  };
  // refresh / đổi MK: trả lại chính token taikhoan (hạn do taikhoan quyết, 12 giờ). Token HĐ do app.mjs cấp (lệnh hd_link), không qua đây.
  generateToken = function (username, remember, issuedAt, opts) {
    var n = globalThis.__nguoi;
    if (!n || n.hd) throw new Error(HET);
    if (opts && opts.scope) throw new Error('Token phạm vi chỉ cấp ở máy chủ');
    return { token: n.token, expires_at: n.het_han };
  };
  tokenScope_ = function (token) { var n = globalThis.__nguoi; return n && n.hd && n.token === String(token) ? HD_SCOPE : ''; };
  handleLogin = function () { return { ok: false, error: 'Sai tên đăng nhập hoặc mật khẩu' }; };
  handleChangePassword = function () { return { ok: false, error: 'Đổi mật khẩu tại ' + __taikhoan }; };
  handleResetPassword = handleUserCreate = handleUserUpdate = function () { return { ok: false, error: QL }; };
  setPassword = function () { throw new Error(QL); };
})();
`;

export function napMa(tep) {
  let s = fs.readFileSync(tep, 'utf8').replace(/\r\n/g, '\n');
  for (const [a, b] of SUA) {
    if (s.split(a).length !== 2) throw new Error('Mã nghiệp vụ đã đổi, không áp được chỗ sửa: ' + a.slice(0, 60));
    s = s.replace(a, () => b);
  }
  // link "mở dòng trong Google Sheets" ở email → link ứng dụng
  const re = /const rowLink = 'https:\/\/docs\.google\.com[\s\S]*?;\n/;
  if (!re.test(s)) throw new Error('Không thấy rowLink');
  s = s.replace(re, () => 'const rowLink = __goc + "/manage.html";\n');
  return new vm.Script(s + THEM, { filename: 'Code.gs' });
}

/** Bộ nhớ tạm có hạn (thay CacheService). */
export class Dem {
  constructor(now = Date.now) { this.m = new Map(); this.now = now; }
  get(k) { const e = this.m.get(k); if (!e) return null; if (e.het <= this.now()) { this.m.delete(k); return null; } return e.v; }
  put(k, v, s = 600) { if (String(k).length > 250 || String(v).length > 100 * 1024) throw new Error('Vượt giới hạn bộ nhớ tạm'); if (this.m.size > 5000) for (const [a, e] of this.m) if (e.het <= this.now()) this.m.delete(a); this.m.set(k, { v: String(v), het: this.now() + s * 1000 }); }
  remove(k) { this.m.delete(k); }
}

export const GOC_THU_MUC = 'khaosat-goc';
export const tenTep = id => { if (!/^[A-Za-z0-9_-]{10,100}$/.test(id)) throw new Error('mã ảnh sai'); return id; };

/** @param {{kho, dem, biMat:{AUTH_SALT,PWD_PEPPER}, goc:string, thuMucAnh:string, DateLop?}} m */
export function taoNguCanh(ma, m) {
  const { kho, dem, biMat, goc, thuMucAnh } = m;
  const tt = { ...biMat, SPREADSHEET_ID: 'may-chu', DRIVE_FOLDER_ID: GOC_THU_MUC };
  const DateLop = m.DateLop || Date;
  const lap = a => { let i = 0; return { hasNext: () => i < a.length, next: () => a[i++] }; };
  const thuMuc = p => ({
    getId: () => GOC_THU_MUC + (p ? '/' + p : ''), getParents: () => lap(p ? [thuMuc(p.split('/').slice(0, -1).join('/'))] : []),
    getFoldersByName: n => lap([thuMuc(p ? p + '/' + n : n)]), createFolder: n => thuMuc(p ? p + '/' + n : n),
    createFile: b => {
      const id = 'KH' + crypto.randomBytes(18).toString('base64url'), d = b._b;
      const jpg = d[0] === 0xff && d[1] === 0xd8 && d[2] === 0xff, png = d.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
      const mime = jpg ? 'image/jpeg' : png ? 'image/png' : null;
      if (!mime) throw new Error('Tệp không phải ảnh JPEG/PNG');
      fs.writeFileSync(path.join(thuMucAnh, id), d, { flag: 'wx' });
      const t = { id, mime, thu_muc: p, ten: b.getName(), kich_thuoc: d.length, sha256: crypto.createHash('sha256').update(d).digest('hex'), da_xoa: false };
      kho.tepMoi.push(t); kho.tep.set(id, t);
      return { getId: () => id, setSharing() {} };
    }
  });
  const khongCo = ten => () => { throw new Error(ten + ' không dùng trên máy chủ'); };
  const ctx = {
    Date: DateLop, Logger: { log() {} }, console: { log() {}, warn() {}, error: e => m.nhatKy?.(e) },
    __laAnhMayChu: u => u.startsWith(goc + '/anh?id=') && /^[A-Za-z0-9_-]{10,100}$/.test(u.slice(goc.length + 8)),
    __urlAnh: id => goc + '/anh?id=' + id, __goc: goc, __taikhoan: m.taikhoanUrl || 'https://taikhoan.lavipco.com', __nguoi: m.nguoi || null,
    __bam: (mk, salt, vong) => {
      const k = Buffer.from(tt.PWD_PEPPER || tt.AUTH_SALT, 'utf8');
      let c = crypto.createHmac('sha256', k).update(String(mk) + salt, 'utf8').digest();
      for (let i = 1; i < vong; i++) c = crypto.createHmac('sha256', k).update(c).digest();
      return c.toString('hex');
    },
    Utilities: {
      formatDate: dinhDang, getUuid: () => crypto.randomUUID(),
      computeDigest: (a, s) => coDau(crypto.createHash(a).update(String(s), 'utf8').digest()),
      computeHmacSha256Signature: (s, k) => coDau(crypto.createHmac('sha256', buf(k)).update(buf(s)).digest()),
      newBlob: (x, mime, ten) => { const b = buf(x); return { _b: b, getBytes: () => coDau(b), getDataAsString: () => b.toString('utf8'), getContentType: () => mime, getName: () => ten }; },
      // Trả Buffer (không đổi ra mảng số) cho nhanh; chỉ dùng .length và newBlob
      base64Decode: s => Buffer.from(String(s), 'base64'), base64Encode: b => buf(b).toString('base64'),
      base64EncodeWebSafe: s => buf(s).toString('base64url'), base64DecodeWebSafe: s => Buffer.from(String(s), 'base64url'),
      Charset: { UTF_8: 1 }, DigestAlgorithm: { SHA_256: 'sha256', SHA_1: 'sha1' }
    },
    // API xử lý lần lượt từng yêu cầu + khoá CSDL → không cần khoá riêng
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {}, tryLock: () => true, hasLock: () => false }) },
    CacheService: { getScriptCache: () => dem },
    PropertiesService: { getScriptProperties: () => ({
      getProperty: k => k === 'BACKUP_AT' ? String(DateLop.now()) : tt[k] ?? kho.tt[k] ?? null,
      getProperties: () => ({ ...kho.tt }), setProperty: (k, v) => { kho.tt[k] = String(v); }, deleteProperty: k => { delete kho.tt[k]; } }) },
    ContentService: { createTextOutput: t => ({ setMimeType: () => t }), MimeType: { JSON: 1 } },
    SpreadsheetApp: { openById: () => kho.soBang(), flush() {},
      newDataValidation: () => { const b = new Proxy({}, { get: (_, k) => k === 'build' ? () => ({}) : () => b }); return b; },
      newConditionalFormatRule: () => { const b = new Proxy({}, { get: (_, k) => k === 'build' ? () => ({}) : () => b }); return b; } },
    DriveApp: {
      Access: { ANYONE_WITH_LINK: 1 }, Permission: { VIEW: 1 },
      getFolderById: id => { if (id !== GOC_THU_MUC && !id.startsWith(GOC_THU_MUC + '/')) throw new Error('không có thư mục'); return thuMuc(id.slice(GOC_THU_MUC.length + 1)); },
      getFileById: id => {
        const t = kho.tep.get(id); if (!t) throw new Error('không có tệp');
        return { getId: () => id, getMimeType: () => t.mime, getParents: () => lap([thuMuc(t.thu_muc)]),
          getBlob: () => { const b = fs.readFileSync(path.join(thuMucAnh, tenTep(id))); return { getContentType: () => t.mime, getBytes: () => b }; },
          setTrashed: v => { t.da_xoa = !!v; kho.tepDoi.set(id, !!v); } };
      }
    },
    GmailApp: { sendEmail: (den, tieuDe, _, o) => { if (m.guiMail) kho.mail.push({ den: String(den), tieuDe: String(tieuDe), html: String(o?.htmlBody || '') }); } },
    // Cloudinary cũ: máy chủ không có đường ra Internet → báo "chưa xoá", ảnh cũ do bản cũ quản lý
    UrlFetchApp: { fetch: () => ({ getResponseCode: () => 503, getContentText: () => '{"result":"offline"}' }) },
    ScriptApp: { getProjectTriggers: () => [], newTrigger: khongCo('Hẹn giờ'), deleteTrigger() {}, WeekDay: {} }
  };
  vm.createContext(ctx);
  ma.runInContext(ctx);
  return ctx;
}
