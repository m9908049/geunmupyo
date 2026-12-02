#!/usr/bin/env bash
# 사용: restore.sh <db-url> <dir>  → 2차 서버를 내보낸 데이터로 통째로 교체 (한 트랜잭션)
set -euo pipefail
DB="$1"; DIR="$2"; SQL="$DIR/_restore.sql"
HAVE=$(psql "$DB" -v ON_ERROR_STOP=1 -At -c "select 'public.'||tablename from pg_tables where schemaname='public'")
PUB=$(grep '^public\.' "$DIR/_tables.txt" | while read -r T; do echo "$HAVE" | grep -qx "$T" && echo "$T"; done | paste -sd, -)
{
  echo "\\set ON_ERROR_STOP 1"
  echo "begin;"
  echo "set session_replication_role = replica;"
  [ -n "$PUB" ] && echo "truncate table $PUB cascade;"
  echo "delete from auth.identities; delete from auth.users;"
  while read -r T; do
    case "$T" in public.*) echo "$HAVE" | grep -qx "$T" || continue;; esac
    echo "\\copy $T ($(cat "$DIR/$T.cols")) from '$DIR/$T.csv' csv header"
  done < "$DIR/_tables.txt"
  # 번호 자동 증가 값 맞추기
  echo "select setval(pg_get_serial_sequence(format('%I.%I', n.nspname, c.relname), a.attname), greatest(coalesce((xpath('/row/m/text()', query_to_xml(format('select max(%I) as m from %I.%I', a.attname, n.nspname, c.relname), false, true, '')))[1]::text::bigint, 0), 1)) from pg_attribute a join pg_class c on c.oid = a.attrelid join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r' and a.attnum > 0 and pg_get_serial_sequence(format('%I.%I', n.nspname, c.relname), a.attname) is not null;"
  echo "insert into public.app_settings(key, value) values ('standby_restored_at', '$(cat "$DIR/_at.txt")') on conflict (key) do update set value = excluded.value;"
  echo "commit;"
} > "$SQL"
psql "$DB" -q -f "$SQL"
echo "2차 서버 복원 완료 ($(cat "$DIR/_at.txt") 기준)"
