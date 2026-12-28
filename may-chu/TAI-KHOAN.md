# Bản máy chủ Kế hoạch — tài khoản, liên kết HĐ, danh bạ

Đăng nhập và kiểm phiên đi qua tài khoản dùng chung `taikhoan.lavipco.com` (API nội bộ `accounts-admin:3101`, `whoami` ở mỗi yêu cầu, nhớ ≤ 10 s). App không giữ mật khẩu.

## 1. Token liên kết HĐ (app Quản lý HĐ duy tu)

- `hd_link` (phiên thường, quyền `manage` hoặc `report`) → token **riêng của máy chủ Kế hoạch**:
  `khd1.<base64url {v:1, s:'hd', j:<mã liên kết>, u:<người cấp>, e:<hết hạn>}>.<HMAC-SHA256>` (`server/hd-token.mjs`).
  - Không chứa token phiên taikhoan. Bỏ/sửa bất kỳ phần nào → sai chữ ký. So chữ ký thời gian hằng (`timingSafeEqual`).
  - Phạm vi `hd` nằm trong phần được ký; chỉ dùng được cho `list` / `hd_push` / `hd_info` (`HD_SCOPE_ACTIONS` của Code.gs). Lệnh riêng của máy chủ (`hd_link`, `xd_*`, `lk_*`, `danh_ba_dat`) từ chối token `hd`.
  - Hạn **30 ngày** như bản cũ. Khoá ký dẫn xuất từ `AUTH_SALT` (đổi `AUTH_SALT` = mọi liên kết HĐ chết).
  - Mỗi token một dòng bảng `hd_lien_ket`. Token kiểu trước (`'hd.' + phiên taikhoan`) không còn được nhận.
- Mỗi lần dùng: chữ ký + hạn → dòng `hd_lien_ket` còn, chưa thu hồi → người cấp **còn quyền theo taikhoan** (bảng `nguoi_tk`) → vai trò còn `manage`/`report` (`hd_push` còn đòi `manage`).

### Người cấp còn quyền — biết bằng cách nào

API nội bộ taikhoan chỉ có `login`, `change-password`, `whoami(token)`, `exchange`. **Không có lệnh hỏi trạng thái người dùng theo tên** (không cần token phiên). Vì vậy máy chủ ghi lại kết quả gần nhất taikhoan trả về (`nguoi_tk`):

| Sự kiện | Kết quả |
|---|---|
| `whoami` / đăng nhập được | `con_quyen = true`, vai trò mới nhất |
| Một phiên đã cấp qua Kế hoạch (bảng `phien_tk`, chỉ lưu băm) bị taikhoan từ chối **trước hạn** (khoá, bỏ quyền app, đặt lại/đổi mật khẩu ở nơi khác) | `con_quyen = false` → mọi liên kết HĐ của người đó ngừng chạy, dòng danh bạ tắt |
| Phiên bị từ chối vì đã quá hạn 12 giờ | không coi là mất quyền |

Giới hạn: người bị khoá ở taikhoan mà **không mở Kế hoạch lần nào nữa** thì máy chủ không biết → liên kết HĐ của họ vẫn chạy tới khi admin thu hồi hoặc hết 30 ngày. Đổi mật khẩu ở trang taikhoan cũng làm liên kết HĐ tạm dừng tới khi người đó đăng nhập lại Kế hoạch.
Muốn kiểm trực tiếp: cần thêm ở dịch vụ tài khoản dùng chung một lệnh nội bộ, vd `POST /internal/auth/user-status {app, ten}` (khoá app) → `{status, vai_tro}` theo đúng luật `whoami` (trạng thái, hạn tài khoản, buộc đổi MK, còn quyền app). Có lệnh này thì `xacThucHd` gọi nó (nhớ ≤ 60 s) thay cho `nguoi_tk`.

### Thu hồi / cấp lại

Trang **Liên kết HĐ & danh bạ người dùng** (`lienket.html`, chỉ admin, lối vào ở trang chủ):
- **Thu hồi** từng liên kết (`lk_thu_hoi {id}`) hoặc mọi liên kết của một người (`lk_thu_hoi {username}`). Ghi Audit `hd_thu_hoi`.
- **Cấp lại** = người đó bấm liên kết lại trong app Quản lý HĐ (`hd_link` cấp token mới).

## 2. Danh bạ người dùng (sheet `taikhoan` của Kế hoạch)

Sheet chỉ là danh bạ (tên, vai trò, `active`) cho danh sách người khảo sát và KPI. Dòng được thêm khi người đó đăng nhập bản máy chủ lần đầu.
- Máy chủ phát hiện mất quyền (bảng trên) → `active = FALSE` (Audit `danh_ba`, người thực hiện `may-chu`) → không còn trong `users`, KPI.
- Người đó đăng nhập / dùng được lại → máy chủ **tự bật lại** — chỉ với dòng do chính máy chủ đã tắt (`nguoi_tk.tat_danh_ba`).
- **Dọn người đã nghỉ** (bị xoá/bỏ quyền ở taikhoan nhưng không mở lại Kế hoạch nên máy chủ chưa biết): admin mở `lienket.html` → mục Danh bạ, cột trạng thái taikhoan (`còn quyền` / `⚠️ đã thu hồi phiên` / `chưa đăng nhập bản máy chủ`, kèm lúc xác nhận gần nhất) → bấm **Ngừng tính** (`danh_ba_dat {username, active:false}`). Ngừng tính tay cũng thu hồi luôn liên kết HĐ của người đó, và máy chủ không tự bật lại khi họ đăng nhập; bấm **Tính lại** để bật.
- Khoá/mở tài khoản thật vẫn làm ở `taikhoan.lavipco.com` — danh bạ không cho/không chặn đăng nhập.
- Dòng danh bạ máy chủ đã đổi được đánh dấu "máy chủ sửa" → lần nhập từ Sheet cũ sau đó nếu dòng đó đổi sẽ vào "Dữ liệu từ bản cũ cần xem".

## 3. Bảng CSDL (schema.sql, job nhập không có quyền)

`nguoi_tk` (trạng thái taikhoan gần nhất) · `phien_tk` (băm phiên + hạn, tự dọn khi quá hạn) · `hd_lien_ket` (liên kết HĐ).

Test: `test/hd-lien-ket.test.mjs`, `test/taikhoan.test.mjs`.
