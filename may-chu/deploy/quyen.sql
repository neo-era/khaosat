-- Chạy bằng chủ CSDL, sau schema.sql. Mật khẩu 2 vai trò đặt trong cai-dat.sh.
REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO kehoach_app, kehoach_sync;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO kehoach_app, kehoach_sync;
GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO kehoach_app, kehoach_sync;
REVOKE ALL ON thuoc_tinh FROM kehoach_sync;
GRANT SELECT, INSERT, UPDATE ON thuoc_tinh_hd TO kehoach_sync;
-- job nhập từ Sheet không cần (và không được) đụng phiên / liên kết HĐ
REVOKE ALL ON nguoi_tk, phien_tk, hd_lien_ket FROM kehoach_sync;
