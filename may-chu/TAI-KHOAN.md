# Bản máy chủ Kế hoạch — tài khoản, liên kết HĐ, danh bạ

Đăng nhập và kiểm phiên đi qua tài khoản dùng chung `taikhoan.lavipco.com` (API nội bộ `accounts-admin:3101`, `whoami` ở mỗi yêu cầu, nhớ ≤ 10 s; liên kết HĐ hỏi `user-status`, nhớ ≤ 60 s). App không giữ mật khẩu.

## 1. Token liên kết HĐ (app Quản lý HĐ duy tu)

- `hd_link` (phiên thường, quyền `manage` hoặc `report`) → token **riêng của máy chủ Kế hoạch**:
  `khd1.<base64url {v:1, s:'hd', j:<mã liên kết>, u:<người cấp>, e:<hết hạn>}>.<HMAC-SHA256>` (`server/hd-token.mjs`).
  - Không chứa token phiên taikhoan. Bỏ/sửa bất kỳ phần nào → sai chữ ký. So chữ ký thời gian hằng (`timingSafeEqual`).
  - Phạm vi `hd` nằm trong phần được ký; chỉ dùng được cho `list` / `hd_push` / `hd_info` (`HD_SCOPE_ACTIONS` của Code.gs). Lệnh riêng của máy chủ (`hd_link`, `xd_*`, `lk_*`, `danh_ba_dat`) từ chối token `hd`.
  - Hạn **30 ngày** như bản cũ. Khoá ký dẫn xuất từ `AUTH_SALT` (đổi `AUTH_SALT` = mọi liên kết HĐ chết).
  - Mỗi token một dòng bảng `hd_lien_ket`. Token kiểu trước (`'hd.' + phiên taikhoan`) không còn được nhận.
- Mỗi lần dùng: chữ ký + hạn → dòng `hd_lien_ket` còn, chưa thu hồi → người cấp **còn quyền theo taikhoan** (`user-status`) → vai trò còn `manage`/`report` (`hd_push` còn đòi `manage`).

### Người cấp còn quyền — hỏi thẳng taikhoan (`user-status`, từ 28/12/2026)

Mỗi lần dùng token hd, máy chủ gọi `POST accounts-admin:3101/internal/auth/user-status {app:'kehoach', ten:<người cấp>}` (khoá app kehoach,
`tk.userStatus` trong `server/taikhoan-client.cjs`), **nhớ tối đa 60 s** (`nhoTTGiay`). Luật như `whoami` của taikhoan, cho đúng app kehoach:

| `status` | Liên kết HĐ | Bảng `nguoi_tk` / danh bạ |
|---|---|---|
| `ok` | chạy, vai trò = `vai_tro` taikhoan trả | `con_quyen=true`, `xac_nhan_luc` = lúc hỏi; dòng danh bạ do máy chủ tắt thì tự bật lại |
| `locked` (khoá / hết hạn) · `no_access` (bỏ quyền kehoach) · `not_found` (xoá) | **dừng ngay** (≤ 60 s), kể cả khi người đó không mở Kế hoạch | `con_quyen=false`, tắt dòng danh bạ (Audit `danh_ba`) |
| `must_change` (quản trị đặt MK tạm) | tạm dừng tới khi người đó đổi MK | không đổi, **không** tắt danh bạ |

- **Đổi mật khẩu không còn làm tạm dừng liên kết** (trạng thái theo tên, không theo phiên). Phiên Kế hoạch bị taikhoan từ chối trước hạn (`phien_tk`)
  → máy chủ hỏi `user-status` để phân biệt: đổi MK / thu hồi phiên (`ok`, `must_change`) thì không coi là mất quyền; mất quyền thật thì như bảng trên.
- Đăng nhập / `whoami` được → cũng ghi nhớ là `ok` (vai trò mới nhất).
- **Dự phòng khi taikhoan không trả lời** (mạng, 5xx, 429, khoá app sai): dùng kết quả gần nhất (RAM, hoặc `nguoi_tk.con_quyen` + `xac_nhan_luc` sau khởi động lại)
  **chỉ khi ≤ 10 phút**; quá 10 phút → từ chối ("Liên kết HĐ đã hết hạn hoặc bị thu hồi — vui lòng đăng nhập lại"). Đã biết bị khoá thì vẫn từ chối. Lỗi ghi nhật ký `taikhoan user-status: …`.
- Không đổi: thu hồi tay, hạn 30 ngày, phạm vi `hd`.

### Thu hồi / cấp lại

Trang **Liên kết HĐ & danh bạ người dùng** (`lienket.html`, chỉ admin, lối vào ở trang chủ):
- **Thu hồi** từng liên kết (`lk_thu_hoi {id}`) hoặc mọi liên kết của một người (`lk_thu_hoi {username}`). Ghi Audit `hd_thu_hoi`.
- **Cấp lại** = người đó bấm liên kết lại trong app Quản lý HĐ (`hd_link` cấp token mới).

## 2. Danh bạ người dùng (sheet `taikhoan` của Kế hoạch)

Sheet chỉ là danh bạ (tên, vai trò, `active`) cho danh sách người khảo sát và KPI. Dòng được thêm khi người đó đăng nhập bản máy chủ lần đầu.
- Máy chủ phát hiện mất quyền (`user-status` trả `locked`/`no_access`/`not_found`) → `active = FALSE` (Audit `danh_ba`, người thực hiện `may-chu`) → không còn trong `users`, KPI.
- Người đó đăng nhập / dùng được lại → máy chủ **tự bật lại** — chỉ với dòng do chính máy chủ đã tắt (`nguoi_tk.tat_danh_ba`).
- **Dọn người đã nghỉ** (bị xoá/bỏ quyền ở taikhoan nhưng không mở lại Kế hoạch và không có liên kết HĐ đang dùng nên máy chủ chưa hỏi tới): admin mở `lienket.html` → mục Danh bạ, cột trạng thái taikhoan (`còn quyền` / `⚠️ đã thu hồi phiên` / `chưa đăng nhập bản máy chủ`, kèm lúc xác nhận gần nhất) → bấm **Ngừng tính** (`danh_ba_dat {username, active:false}`). Ngừng tính tay cũng thu hồi luôn liên kết HĐ của người đó, và máy chủ không tự bật lại khi họ đăng nhập; bấm **Tính lại** để bật.
- Khoá/mở tài khoản thật vẫn làm ở `taikhoan.lavipco.com` — danh bạ không cho/không chặn đăng nhập.
- Dòng danh bạ máy chủ đã đổi được đánh dấu "máy chủ sửa" → lần nhập từ Sheet cũ sau đó nếu dòng đó đổi sẽ vào "Dữ liệu từ bản cũ cần xem".

## 3. Bảng CSDL (schema.sql, job nhập không có quyền)

`nguoi_tk` (trạng thái taikhoan gần nhất — dự phòng ≤ 10 phút) · `phien_tk` (băm phiên + hạn, tự dọn khi quá hạn) · `hd_lien_ket` (liên kết HĐ).

Test: `test/hd-lien-ket.test.mjs`, `test/taikhoan.test.mjs`.
