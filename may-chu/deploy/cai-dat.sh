#!/usr/bin/env bash
# Chạy trên cstm-srv1, trong /opt/lvp-apps, sau khi chép gói vào apps/kehoach và giao diện vào site/kehoach.
# KHÔNG đụng /opt/cstm, không sửa compose.yml chung. Chạy lại nhiều lần được.
set -euo pipefail
cd /opt/lvp-apps
export KEHOACH_SHA=${KEHOACH_SHA:-$(cat apps/kehoach/PHIEN_BAN)}
DC="docker compose -p lvp-apps -f compose.yml -f compose.kehoach.yml"
umask 077
bm() { [ -s "secrets/$1" ] || printf '%s' "$2" > "secrets/$1"; chown 1000:1000 "secrets/$1"; chmod 400 "secrets/$1"; }
P_APP=$(openssl rand -hex 24); P_SYNC=$(openssl rand -hex 24)
bm kehoach_db_app "postgres://kehoach_app:$P_APP@postgres-apps:5432/kehoach"
bm kehoach_db_sync "postgres://kehoach_sync:$P_SYNC@postgres-apps:5432/kehoach"
bm kehoach_auth_salt "$(openssl rand -hex 32)"
# Tài khoản dùng chung taikhoan.lavipco.com: không còn PWD_PEPPER; cần khoá app do deploy-ls.sh sinh (docs/accounts-tich-hop.md mục 2)
[ -s secrets/acc_apps/acc_app_kehoach_key ] || { echo "Thiếu secrets/acc_apps/acc_app_kehoach_key — chạy deploy-ls.sh (ACC_APPS có kehoach)"; exit 1; }
for f in kehoach_google_sa kehoach_sheet_id kehoach_smtp; do [ -e secrets/$f ] || { : > secrets/$f; chown 1000:1000 secrets/$f; chmod 400 secrets/$f; }; done
mk() { sed -E 's#.*://[^:]+:([^@]+)@.*#\1#' "secrets/$1"; }
PG="$DC exec -T postgres-apps psql -U postgres -v ON_ERROR_STOP=1 -q"
[ "$($PG -Atc "select 1 from pg_database where datname='kehoach'" </dev/null)" = 1 ] || $PG -c "CREATE DATABASE kehoach" </dev/null
for v in app sync; do
  printf "DO \$\$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='kehoach_%s') THEN CREATE ROLE kehoach_%s LOGIN; END IF; END \$\$; ALTER ROLE kehoach_%s PASSWORD '%s' CONNECTION LIMIT 10;" $v $v $v "$(mk kehoach_db_$v)" | $PG
done
printf 'REVOKE CONNECT ON DATABASE kehoach FROM PUBLIC; GRANT CONNECT ON DATABASE kehoach TO kehoach_app, kehoach_sync;' | $PG
cat apps/kehoach/server/schema.sql apps/kehoach/deploy/quyen.sql | $PG -1 -d kehoach
$DC config -q
cp apps/kehoach/deploy/kehoach-sao-luu.{service,timer} /etc/systemd/system/ && systemctl daemon-reload && systemctl enable --now kehoach-sao-luu.timer
# chỉ dựng + khởi động lại kehoach, không đụng service khác
$DC build kehoach </dev/null
$DC up -d --no-deps kehoach </dev/null
for i in $(seq 45); do sleep 2; [ "$(docker inspect -f '{{.State.Health.Status}}' "$($DC ps -q kehoach)")" = healthy ] && { echo "OK kehoach $KEHOACH_SHA"; exit 0; }; done
$DC logs --tail 30 kehoach </dev/null; exit 1
