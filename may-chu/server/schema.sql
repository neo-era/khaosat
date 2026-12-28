-- CSDL "kehoach" — app Khảo sát chiếu sáng SAPULICO (bản máy chủ). Chạy lại nhiều lần được.
CREATE TABLE IF NOT EXISTS phien_ban (mot boolean PRIMARY KEY DEFAULT true CHECK (mot), rev bigint NOT NULL DEFAULT 1);
INSERT INTO phien_ban DEFAULT VALUES ON CONFLICT DO NOTHING;

-- mỗi "bang" ứng với 1 sheet của bản cũ, giữ nguyên tên cột gốc
CREATE TABLE IF NOT EXISTS bang (
  ten text PRIMARY KEY, thu_tu serial, cot jsonb NOT NULL DEFAULT '[]', cot_chu jsonb NOT NULL DEFAULT '[]',
  co_tieu_de boolean NOT NULL DEFAULT false);
CREATE TABLE IF NOT EXISTS dong (
  bang text NOT NULL REFERENCES bang(ten) ON DELETE CASCADE, thu_tu bigint NOT NULL,
  khoa text, o jsonb NOT NULL,
  nguon text NOT NULL DEFAULT 'app' CHECK (nguon IN ('app','sheet')),
  sheet_hash text, nhap_luc timestamptz, sua_luc timestamptz,         -- sua_luc: máy chủ đã sửa dòng này
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (bang, thu_tu));
CREATE UNIQUE INDEX IF NOT EXISTS dong_khoa ON dong (bang, khoa) WHERE khoa IS NOT NULL;
-- khoá đã xoá trên máy chủ: job nhập không được thêm lại
CREATE TABLE IF NOT EXISTS dong_da_xoa (bang text, khoa text, luc timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (bang, khoa));

CREATE TABLE IF NOT EXISTS thuoc_tinh (khoa text PRIMARY KEY, gia_tri text NOT NULL, updated_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS tep (
  id text PRIMARY KEY, mime text NOT NULL, thu_muc text NOT NULL DEFAULT '', ten text NOT NULL DEFAULT '',
  kich_thuoc bigint NOT NULL, sha256 text NOT NULL, da_xoa boolean NOT NULL DEFAULT false,
  nguon text NOT NULL DEFAULT 'app', created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS tep_cho (id text PRIMARY KEY, lan_thu int NOT NULL DEFAULT 0, loi text, luc timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS hang_cho_mail (
  id bigserial PRIMARY KEY, den text NOT NULL, tieu_de text NOT NULL, html text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(), gui_luc timestamptz, lan_thu int NOT NULL DEFAULT 0, loi text);

CREATE TABLE IF NOT EXISTS sheet_xung_dot (
  bang text, khoa text, loai text NOT NULL, dong_sheet jsonb NOT NULL, hash text NOT NULL,
  trang_thai text NOT NULL DEFAULT 'cho' CHECK (trang_thai IN ('cho','sheet','may_chu','bo_qua')),
  luc timestamptz NOT NULL DEFAULT now(), xu_ly_boi text, xu_ly_luc timestamptz, PRIMARY KEY (bang, khoa));
-- băm nội dung Sheet đã nhận: nhóm hạng mục HĐ (loại|STT), tài khoản đã mất khỏi Sheet
CREATE TABLE IF NOT EXISTS nhom_hash (bang text, khoa text, hash text NOT NULL, PRIMARY KEY (bang, khoa));
-- cột đã thấy ở Sheet lần trước; cờ admin cho phép cập nhật hàng loạt 1 lần
ALTER TABLE bang ADD COLUMN IF NOT EXISTS cot_sheet jsonb;
ALTER TABLE bang ADD COLUMN IF NOT EXISTS cho_phep boolean NOT NULL DEFAULT false;
-- giá trị cũ trước mỗi lần tự cập nhật theo Sheet (giữ 180 ngày)
CREATE TABLE IF NOT EXISTS lich_su_sheet (id bigserial PRIMARY KEY, bang text NOT NULL, khoa text NOT NULL, o_cu jsonb NOT NULL, luc timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS lich_su_khoa ON lich_su_sheet (bang, khoa);
CREATE TABLE IF NOT EXISTS sync_runs (
  id bigserial PRIMARY KEY, bat_dau timestamptz NOT NULL DEFAULT now(), ket_thuc timestamptz,
  ok boolean, them int NOT NULL DEFAULT 0, xung_dot int NOT NULL DEFAULT 0, chi_tiet jsonb);

-- Nhật ký chỉ được thêm, không sửa/xoá
CREATE OR REPLACE FUNCTION chan_sua_audit() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.bang = 'Audit' THEN RAISE EXCEPTION 'Nhật ký Audit chỉ được thêm'; END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END $$;
DROP TRIGGER IF EXISTS audit_chi_them ON dong;
CREATE TRIGGER audit_chi_them BEFORE UPDATE OR DELETE ON dong FOR EACH ROW EXECUTE FUNCTION chan_sua_audit();
CREATE OR REPLACE VIEW thuoc_tinh_hd AS SELECT khoa, gia_tri, updated_at FROM thuoc_tinh WHERE khoa IN ('HD_VERSION','HD_SHEET_BAM') WITH CHECK OPTION;

-- ===== Tài khoản dùng chung (taikhoan.lavipco.com) — dữ liệu riêng của máy chủ, không phải sheet =====
-- Trạng thái người dùng mà taikhoan xác nhận GẦN NHẤT (whoami thành công → con_quyen; phiên bị thu hồi trước hạn → mất quyền).
-- tat_danh_ba: chính máy chủ đã tắt dòng danh bạ (sheet taikhoan) của người này → chỉ máy chủ tự bật lại.
CREATE TABLE IF NOT EXISTS nguoi_tk (
  username text PRIMARY KEY, vai_tro text NOT NULL DEFAULT '', ho_ten text NOT NULL DEFAULT '',
  con_quyen boolean NOT NULL, xac_nhan_luc timestamptz, mat_luc timestamptz, tat_danh_ba boolean NOT NULL DEFAULT false);
-- Phiên taikhoan đã cấp qua Kế hoạch (băm, không lưu token) → biết phiên bị từ chối trước hạn là của ai
CREATE TABLE IF NOT EXISTS phien_tk (bam text PRIMARY KEY, username text NOT NULL, het_han timestamptz NOT NULL);
CREATE INDEX IF NOT EXISTS phien_tk_het ON phien_tk (het_han);
-- Liên kết app Quản lý HĐ: mỗi token hd một dòng; thu hồi = thu_hoi_luc
CREATE TABLE IF NOT EXISTS hd_lien_ket (
  id text PRIMARY KEY, username text NOT NULL, vai_tro_cap text NOT NULL, cap_luc timestamptz NOT NULL, het_han timestamptz NOT NULL,
  thu_hoi_luc timestamptz, thu_hoi_boi text);
CREATE INDEX IF NOT EXISTS hd_lien_ket_user ON hd_lien_ket (username);
