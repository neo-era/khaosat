#!/usr/bin/env bash
# Sao lưu phần riêng của kehoach mà backup.sh chung chưa có: volume ảnh + compose.kehoach.yml. Chạy 01:45 hằng đêm.
# CSDL kehoach và secrets đã nằm trong backup.sh chung.
set -euo pipefail
mountpoint -q /srv/cstm-backup || { echo "NAS chưa gắn /srv/cstm-backup — KHÔNG sao lưu ảnh" >&2; exit 3; }
# Ngoài thư mục lvp-apps: backup.sh chung tự xoá thư mục con quá 30 ngày ở đó
D=/srv/cstm-backup/kehoach-anh; mkdir -p "$D"; chmod 700 "$D"
# Ảnh không bao giờ bị sửa → chỉ chép ảnh mới, không xoá bản sao
docker run --rm --network none -v lvp-apps_kehoach_anh:/d:ro -v "$D":/o alpine sh -c 'cd /d && for f in *; do [ -f "$f" ] || continue; case "$f" in *.tam) continue;; esac; [ -e "/o/$f" ] || { cp "$f" "/o/$f.tam" && mv "/o/$f.tam" "/o/$f"; }; done; echo "ảnh: $(ls /d | wc -l) gốc, $(ls /o | wc -l) sao"'
cp /opt/lvp-apps/compose.kehoach.yml "$D.compose.yml"
