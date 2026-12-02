#!/usr/bin/env bash
# 사용: dburl.sh <project-ref> <db-password>  → 세션 모드 접속 주소 출력 (GitHub 러너는 IPv6가 없어 풀러 주소 사용)
set -euo pipefail
REF="$1"; PW="$2"
J=$(curl -sS --fail -H "Authorization: Bearer $SUPABASE_ACCESS_TOKEN" "https://api.supabase.com/v1/projects/$REF/config/database/pooler" || true)
HOST=$(echo "${J:-[]}" | jq -r 'if type=="array" then . else [.] end | map(select(.database_type? != "READ_REPLICA")) | .[0].db_host // empty')
USER=$(echo "${J:-[]}" | jq -r 'if type=="array" then . else [.] end | map(select(.database_type? != "READ_REPLICA")) | .[0].db_user // empty')
if [ -z "$HOST" ] && [ -f supabase/.temp/pooler-url ]; then
  U=$(cat supabase/.temp/pooler-url); HOST=$(echo "$U" | sed -E 's#^.*@([^:/]+).*$#\1#'); USER=$(echo "$U" | sed -E 's#^[a-z]+://([^:@]+).*$#\1#')
fi
[ -n "$HOST" ] || { echo "::error::$REF 데이터베이스 접속 주소를 찾지 못했습니다" >&2; exit 1; }
[ -n "$USER" ] || USER="postgres.$REF"
ENC=$(python3 -c 'import sys,urllib.parse;print(urllib.parse.quote(sys.argv[1],safe=""))' "$PW")
echo "postgresql://$USER:$ENC@$HOST:5432/postgres?sslmode=require"
