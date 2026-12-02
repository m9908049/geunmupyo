#!/usr/bin/env bash
# 사용: export.sh <db-url> <out-dir>  → public 전체 + auth.users/identities 를 CSV로
set -euo pipefail
DB="$1"; OUT="$2"; mkdir -p "$OUT"
psql "$DB" -v ON_ERROR_STOP=1 -At -c "select 'public.'||tablename from pg_tables where schemaname='public' order by 1" > "$OUT/_tables.txt"
printf 'auth.users\nauth.identities\n' >> "$OUT/_tables.txt"
while read -r T; do
  COLS=$(psql "$DB" -v ON_ERROR_STOP=1 -At -c "select string_agg(quote_ident(attname), ',' order by attnum) from pg_attribute where attrelid='$T'::regclass and attnum>0 and not attisdropped and attgenerated=''")
  echo "$COLS" > "$OUT/$T.cols"
  psql "$DB" -v ON_ERROR_STOP=1 -c "\\copy (select $COLS from $T) to '$OUT/$T.csv' csv header"
done < "$OUT/_tables.txt"
date -u +%FT%TZ > "$OUT/_at.txt"
echo "내보낸 표: $(wc -l < "$OUT/_tables.txt")개"
