#!/usr/bin/env bash
set -euo pipefail
# Non-secret, independently verified role names. Never infer them from a connection URL.
: "${PROJECT_REF:?Missing project}" "${SUPABASE_ACCESS_TOKEN:?Missing deployment access}"
: "${PACKING_PRIMARY_ROLE:?Confirm the primary API role before release}"
[[ "$PROJECT_REF" =~ ^[a-z0-9]+$ ]] || exit 1
roles=("$PACKING_PRIMARY_ROLE")
if [[ -n "${POOLER_CANARY_URL:-}" ]]; then
  roles+=("${PACKING_CANARY_ROLE:?Confirm the canary API role before release}")
fi
query=$'BEGIN READ ONLY;\nSET LOCAL search_path TO public;\nSET LOCAL row_security = off;\n'
query+="$(<scripts/sql/assert-packing-links.sql)"
query+=$'\nSET LOCAL row_security = on;\n'
for role in "${roles[@]}"; do
  [[ "$role" =~ ^[a-z_][a-z0-9_]{0,62}$ ]] || exit 1
  query+="SET LOCAL ROLE \"$role\";"
  query+="$(<scripts/sql/assert-packing-writer.sql)"
  query+=$'\nRESET ROLE;\n'
done
query+=$'\nSELECT true AS packing_preflight_ok;\nCOMMIT;'
# Refuse non-JSON responses and do not print database errors, tokens or records.
jq -n --arg query "$query" '{query:$query}' |
  curl --fail --silent --show-error --max-time 45 --request POST \
    "https://api.supabase.com/v1/projects/$PROJECT_REF/database/query" \
    -H "Authorization: Bearer $SUPABASE_ACCESS_TOKEN" -H 'Content-Type: application/json' --data-binary @- |
  jq -e 'type=="array" and length==1 and .[0].packing_preflight_ok==true' >/dev/null
