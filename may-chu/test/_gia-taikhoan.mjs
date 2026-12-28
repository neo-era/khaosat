import crypto from 'node:crypto';
/** Giả lập API nội bộ taikhoan (accounts-admin:3101) đúng các trạng thái của server/accounts-admin/apps-sso.js. */
export function giaTK(ds) {
  const U = new Map(), tok = new Map(), ma = new Map(), sai = new Map(), goi = { login: 0, whoami: 0, exchange: 0, changePassword: 0, userStatus: 0 };
  let id = 0;
  const them = (ten, o) => U.set(ten.toLowerCase(), { id: String(++id), ten_dang_nhap: ten.toLowerCase(), ho_ten: o.ho_ten || ten, vai_tro: o.vai_tro, mk: o.mk, khoa: false, tam: !!o.tam, phien: 1, quyen: o.quyen !== false });
  for (const [ten, o] of Object.entries(ds)) them(ten, o);
  const pub = u => ({ id: u.id, ten_dang_nhap: u.ten_dang_nhap, ho_ten: u.ho_ten, email: '', don_vi: '', chuc_vu: '', ung_dung: 'kehoach', vai_tro: u.vai_tro, quan_tri: u.vai_tro === 'admin', nhom: [], vung: [] });
  const cap = u => { const t = 'v1.' + Buffer.from(JSON.stringify({ u: u.id, r: crypto.randomBytes(6).toString('hex') })).toString('base64url') + '.' + crypto.randomBytes(32).toString('base64url').slice(0, 43); tok.set(t, { u, phien: u.phien }); return { status: 'ok', token: t, het_han_giay: 43200, user: pub(u) }; };
  const SAI = { status: 'error', message: 'Sai tên đăng nhập hoặc mật khẩu.' };
  const kiem = (ten, mk) => {
    const u = U.get(String(ten).toLowerCase()), k = String(ten).toLowerCase();
    if ((sai.get(k) || 0) >= 5) return { status: 'locked', message: 'Đăng nhập sai nhiều lần — tạm khoá 15 phút.' };
    if (!u || u.mk !== mk || !u.quyen) { sai.set(k, (sai.get(k) || 0) + 1); return SAI; }
    if (u.khoa) return { status: 'locked', message: 'Tài khoản đã bị khoá.' };
    sai.delete(k); return u;
  };
  const self = {
    goi, U, hong: false,
    async login(ten, mk) { goi.login++; const u = kiem(ten, mk); if (u.status) return u; if (u.tam) return { status: 'must_change_password', message: 'Cần đổi mật khẩu tạm.' }; return cap(u); },
    async changePassword(ten, mk, moi) { goi.changePassword++; const u = kiem(ten, mk); if (u.status) return u; if (!/^(?=.*[A-Za-z])(?=.*\d).{8,}$/.test(moi)) return { status: 'error', message: 'Mật khẩu mới ≥ 8 ký tự, có chữ và số.' }; u.mk = moi; u.tam = false; u.phien++; return cap(u); },
    async whoami(t) { goi.whoami++; const x = tok.get(t); if (!x) return null; const u = x.u; return !u.khoa && u.quyen && x.phien === u.phien ? pub(u) : null; },
    // user-status: luật như whoami nhưng theo tên, không theo phiên (đổi MK không đổi trạng thái). hong = taikhoan không trả lời.
    async userStatus(ten) {
      goi.userStatus++;
      if (self.hong) throw Object.assign(new Error('fetch failed'), { status: 'error' });
      const u = U.get(String(ten).toLowerCase());
      const status = !u ? 'not_found' : !u.quyen ? 'no_access' : u.khoa ? 'locked' : u.tam ? 'must_change' : 'ok';
      return { status, vai_tro: status === 'ok' ? u.vai_tro : null };
    },
    async exchange(m) { goi.exchange++; const u = ma.get(m); ma.delete(m); return u ? cap(u) : { status: 'error', message: 'Mã không hợp lệ hoặc đã hết hạn.' }; },
    // điều khiển từ test
    capMa(ten) { const m = crypto.randomBytes(16).toString('hex'); ma.set(m, U.get(ten)); return m; },
    khoa(ten, v = true) { const u = U.get(ten); u.khoa = v; if (v) u.phien++; },
    boQuyen(ten) { const u = U.get(ten); u.quyen = false; u.phien++; },
    doiMk(ten, moi) { const u = U.get(ten); u.mk = moi; u.phien++; }          // đổi MK ở trang taikhoan (phiên cũ ở mọi app hết hiệu lực)
  };
  return self;
}
