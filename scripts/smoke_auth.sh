#!/usr/bin/env bash
# End-to-end auth, RBAC, IDOR, mass-assignment, approval-flow & photo-variant smoke test
# Usage: bash scripts/smoke_auth.sh http://127.0.0.1:8001
#
# Optional admin approval flow:
#   ADMIN_EMAIL=smoke_admin@example.com ADMIN_PASSWORD='...' bash scripts/smoke_auth.sh http://127.0.0.1:8001
#
# Rate-limit / login-throttle note:
#   /api/auth/register and /api/auth/login are protected by RATE_LIMIT_AUTH
#   (default 10/min per IP) and per-account+IP failure throttling. This script
#   uses unique timestamp+PID emails per run and only 1 login per user so it
#   never trips rate limits on a clean run.
set -uo pipefail

BASE_URL="${1:-http://127.0.0.1:8001}"
BASE_URL="${BASE_URL%/}"
TS="$(date +%s)_$$"
PASS_COUNT=0
FAIL_COUNT=0
SKIP_COUNT=0
RESULTS=()

# Wait up to 60s for GET /api/health to return 200
HEALTH_OK=0
HCODE="000"
for _ in $(seq 1 30); do
  HCODE="$(curl -s -o /dev/null -w "%{http_code}" "$BASE_URL/api/health" || echo "000")"
  if [[ "$HCODE" == "200" ]]; then
    HEALTH_OK=1
    break
  fi
  sleep 2
done
if [[ "$HEALTH_OK" -ne 1 ]]; then
  echo "ERROR: $BASE_URL/api/health did not return 200 within 60s (last HTTP $HCODE)."
  exit 2
fi

json_get() {
  local file="$1" expr="$2"
  python3 - "$file" "$expr" <<'PYEOF'
import json, sys
try:
    with open(sys.argv[1], "r", encoding="utf-8") as f:
        data = json.load(f)
    val = data
    for part in sys.argv[2].split("."):
        if isinstance(val, dict):
            val = val.get(part, "")
        else:
            val = ""
            break
    print("" if val is None else val)
except Exception:
    print("")
PYEOF
}

record() {
  local name="$1" ok="$2" detail="$3"
  if [[ "$ok" == "PASS" ]]; then
    PASS_COUNT=$((PASS_COUNT + 1))
  elif [[ "$ok" == "SKIP" ]]; then
    SKIP_COUNT=$((SKIP_COUNT + 1))
  else
    FAIL_COUNT=$((FAIL_COUNT + 1))
  fi
  RESULTS+=("$(printf "%-55s | %-4s | %s" "$name" "$ok" "$detail")")
}

check_code() {
  local name="$1" expected="$2" actual="$3"
  if [[ "$actual" == "$expected" ]]; then
    record "$name" "PASS" "HTTP $actual"
  else
    record "$name" "FAIL" "expected $expected, got $actual"
  fi
}

SELLER1_EMAIL="smoke_s1_${TS}@example.com"
SELLER2_EMAIL="smoke_s2_${TS}@example.com"
BUYER_EMAIL="smoke_b1_${TS}@example.com"
SMOKE_PASS="SmokePass!_${TS}"

TMP_PNG="$(mktemp /tmp/smoke_photo_XXXXXX.png)"
python3 - "$TMP_PNG" <<'PYEOF'
import struct, sys, zlib
def png_chunk(t, d):
    return struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d) & 0xffffffff)
raw = b'\x00\xff\x00\x00'
ihdr = struct.pack('>IIBBBBB', 1, 1, 8, 2, 0, 0, 0)
idat = zlib.compress(raw)
with open(sys.argv[1], 'wb') as f:
    f.write(b'\x89PNG\r\n\x1a\n' + png_chunk(b'IHDR', ihdr) + png_chunk(b'IDAT', idat) + png_chunk(b'IEND', b''))
PYEOF

# 1. Register & login seller1 and buyer
S1_REG_CODE="$(curl -s -o /dev/null -w "%{http_code}" -X POST "$BASE_URL/api/auth/register" -H "Content-Type: application/json" \
  -d "{\"email\":\"$SELLER1_EMAIL\",\"full_name\":\"Smoke Seller 1\",\"password\":\"$SMOKE_PASS\",\"role\":\"seller\"}")"
check_code "1a. Seller1 register" "200" "$S1_REG_CODE"
S1_LOGIN_CODE="$(curl -s -o "/tmp/s1_login_${TS}.json" -w "%{http_code}" -X POST "$BASE_URL/api/auth/login" \
  -H "Content-Type: application/json" -d "{\"email\":\"$SELLER1_EMAIL\",\"password\":\"$SMOKE_PASS\"}")"
check_code "1b. Seller1 login" "200" "$S1_LOGIN_CODE"
S1_TOKEN="$(json_get "/tmp/s1_login_${TS}.json" "access_token")"
S1_ID="$(json_get "/tmp/s1_login_${TS}.json" "user.id")"
if [[ -z "$S1_TOKEN" || -z "$S1_ID" ]]; then
  record "1c. Seller1 token & id non-empty" "FAIL" "empty token or user.id"
else
  record "1c. Seller1 token & id non-empty" "PASS" "id=$S1_ID"
fi

B_REG_CODE="$(curl -s -o /dev/null -w "%{http_code}" -X POST "$BASE_URL/api/auth/register" -H "Content-Type: application/json" \
  -d "{\"email\":\"$BUYER_EMAIL\",\"full_name\":\"Smoke Buyer\",\"password\":\"$SMOKE_PASS\",\"role\":\"buyer\"}")"
check_code "1d. Buyer register" "200" "$B_REG_CODE"
B_LOGIN_CODE="$(curl -s -o "/tmp/b_login_${TS}.json" -w "%{http_code}" -X POST "$BASE_URL/api/auth/login" \
  -H "Content-Type: application/json" -d "{\"email\":\"$BUYER_EMAIL\",\"password\":\"$SMOKE_PASS\"}")"
check_code "1e. Buyer login" "200" "$B_LOGIN_CODE"
B_TOKEN="$(json_get "/tmp/b_login_${TS}.json" "access_token")"
if [[ -z "$B_TOKEN" ]]; then
  record "1f. Buyer token non-empty" "FAIL" "empty token"
else
  record "1f. Buyer token non-empty" "PASS" "token present"
fi

# 2. Seller1: upload photo, create draft, test draft visibility, mass assignment via GET-before/after, publish
UP_CODE="$(curl -s -o "/tmp/up_${TS}.json" -w "%{http_code}" -X POST "$BASE_URL/api/uploads/photo" \
  -H "Authorization: Bearer $S1_TOKEN" -F "file=@${TMP_PNG};type=image/png")"
check_code "2a. Seller1 upload PNG" "200" "$UP_CODE"
PHOTO_URL="$(json_get "/tmp/up_${TS}.json" "url")"
THUMB_URL="$(json_get "/tmp/up_${TS}.json" "thumb_url")"
if [[ -z "$PHOTO_URL" || -z "$THUMB_URL" ]]; then
  record "2b. Upload URLs non-empty" "FAIL" "missing url or thumb_url"
else
  record "2b. Upload URLs non-empty" "PASS" "urls returned"
fi

DRAFT_AUTH_CODE="$(curl -s -o /dev/null -w "%{http_code}" -H "Authorization: Bearer $S1_TOKEN" "$BASE_URL$PHOTO_URL")"
check_code "2c. Seller1 fetch own unreferenced photo" "200" "$DRAFT_AUTH_CODE"
DRAFT_ANON_CODE="$(curl -s -o /dev/null -w "%{http_code}" "$BASE_URL$PHOTO_URL")"
check_code "2d. Anonymous fetch unreferenced photo" "401" "$DRAFT_ANON_CODE"

CREATE_CODE="$(curl -s -o "/tmp/prop_${TS}.json" -w "%{http_code}" -X POST "$BASE_URL/api/properties" \
  -H "Authorization: Bearer $S1_TOKEN" -H "Content-Type: application/json" \
  -d "{
    \"name\":\"Smoke Test Residency ${TS}\",
    \"property_type\":\"Apartments (APT)\",
    \"city\":\"Hyderabad\",
    \"locality\":\"Gachibowli\",
    \"address\":\"Plot 1\",
    \"latitude\":17.44,
    \"longitude\":78.34,
    \"description\":\"Smoke property\",
    \"seller_name\":\"Smoke Builder\",
    \"seller_contact\":\"9999999999\"
  }")"
check_code "2e. Seller1 create draft property" "201" "$CREATE_CODE"
PROP_ID="$(json_get "/tmp/prop_${TS}.json" "id")"
PROP_VER="$(json_get "/tmp/prop_${TS}.json" "version")"

# Read property back with GET before PUT
GET_BEFORE_CODE="$(curl -s -o "/tmp/get_before_${TS}.json" -w "%{http_code}" -H "Authorization: Bearer $S1_TOKEN" "$BASE_URL/api/seller/properties/$PROP_ID")"
check_code "2f. GET property before PUT" "200" "$GET_BEFORE_CODE"
BEFORE_SID="$(json_get "/tmp/get_before_${TS}.json" "seller_id")"
BEFORE_STATUS="$(json_get "/tmp/get_before_${TS}.json" "status")"

# Mass assignment test on PUT + populate all fields required by validate_publish_completeness
PUT_CODE="$(curl -s -o "/tmp/put_${TS}.json" -w "%{http_code}" -X PUT "$BASE_URL/api/properties/$PROP_ID" \
  -H "Authorization: Bearer $S1_TOKEN" -H "Content-Type: application/json" \
  -d "{
    \"seller_id\":999999,
    \"status\":\"published\",
    \"version\":${PROP_VER:-1},
    \"acreage\":4.5,
    \"unit_count\":80,
    \"construction_status\":\"Under Construction\",
    \"possession_date\":\"Dec 2027\",
    \"photos\":[{\"url\":\"$PHOTO_URL\",\"caption\":\"Main\"}],
    \"modules_data\":{
      \"pricing_basis\":\"Super Built-up Area\",
      \"pricing_breakdown\":{\"pricing_basis\":\"Super Built-up Area\",\"base_rate\":8500},
      \"phases\":[{\"name\":\"Phase 1\",\"reraNo\":\"P02400009999\"}],
      \"towers\":[{\"name\":\"T1\",\"floors\":10,\"unitsPerFloor\":4,\"lifts\":2}],
      \"unit_configurations\":[{\"bhk\":\"2 BHK\",\"label\":\"2BHK\",\"area\":1200,\"area_type\":\"super_built_up\",\"price\":9000000}],
      \"contact\":{\"name\":\"Smoke Builder\",\"phone\":\"9999999999\",\"email\":\"smoke@example.com\"}
    }
  }")"
check_code "2g. Seller1 PUT with seller_id+status" "200" "$PUT_CODE"

# Read property back with GET after PUT
GET_AFTER_CODE="$(curl -s -o "/tmp/get_after_${TS}.json" -w "%{http_code}" -H "Authorization: Bearer $S1_TOKEN" "$BASE_URL/api/seller/properties/$PROP_ID")"
check_code "2h. GET property after PUT" "200" "$GET_AFTER_CODE"
AFTER_SID="$(json_get "/tmp/get_after_${TS}.json" "seller_id")"
AFTER_STATUS="$(json_get "/tmp/get_after_${TS}.json" "status")"
PUB_VER="$(json_get "/tmp/get_after_${TS}.json" "version")"

if [[ -n "$BEFORE_SID" && -n "$AFTER_SID" && "$BEFORE_SID" == "$AFTER_SID" && "$AFTER_SID" == "$S1_ID" && "$AFTER_STATUS" == "draft" ]]; then
  record "2i. Mass-assign seller_id+status ignored" "PASS" "seller_id=$AFTER_SID status=$AFTER_STATUS"
else
  record "2i. Mass-assign seller_id+status ignored" "FAIL" "before=($BEFORE_SID,$BEFORE_STATUS) after=($AFTER_SID,$AFTER_STATUS)"
fi

# Seller publish -> pending_review (NOT public until admin approves)
PUB_CODE="$(curl -s -o "/tmp/pub_${TS}.json" -w "%{http_code}" -X POST "$BASE_URL/api/properties/$PROP_ID/publish" \
  -H "Authorization: Bearer $S1_TOKEN" -H "Content-Type: application/json" -d "{\"version\":${PUB_VER:-2}}")"
if [[ "$PUB_CODE" != "200" ]]; then
  PUB_ERR="$(python3 - "/tmp/pub_${TS}.json" <<'PYEOF'
import json, sys
try:
    print(json.dumps(json.load(open(sys.argv[1], "r", encoding="utf-8")).get("detail", "")))
except Exception:
    print("unparseable error body")
PYEOF
)"
  echo "Publish failed (HTTP $PUB_CODE) detail: $PUB_ERR"
fi
check_code "2j. Seller1 publish -> 200" "200" "$PUB_CODE"
PUB_STATUS="$(json_get "/tmp/pub_${TS}.json" "status")"
if [[ "$PUB_STATUS" == "pending_review" ]]; then
  record "2k. Status is pending_review (not public)" "PASS" "status=$PUB_STATUS"
else
  record "2k. Status is pending_review (not public)" "FAIL" "expected pending_review, got '$PUB_STATUS'"
fi

curl -s -o "/tmp/list_pend_${TS}.json" "$BASE_URL/api/properties"
PEND_IN_LIST="$(python3 - "/tmp/list_pend_${TS}.json" "$PROP_ID" <<'PYEOF'
import json, sys
try:
    items = json.load(open(sys.argv[1], "r", encoding="utf-8"))
    pid = int(sys.argv[2])
    print("yes" if any(isinstance(p, dict) and p.get("id") == pid for p in items) else "no")
except Exception:
    print("err")
PYEOF
)"
if [[ "$PEND_IN_LIST" == "no" ]]; then
  record "2l. pending_review hidden from public list" "PASS" "id=$PROP_ID absent"
else
  record "2l. pending_review hidden from public list" "FAIL" "result=$PEND_IN_LIST"
fi

PEND_PHOTO_CODE="$(curl -s -o /dev/null -w "%{http_code}" "$BASE_URL$PHOTO_URL")"
check_code "2m. pending_review photo 401 anonymous" "401" "$PEND_PHOTO_CODE"

# Optional Admin approval via ADMIN_EMAIL / ADMIN_PASSWORD (never echo credentials)
APPROVED_PUBLIC=0
if [[ -n "${ADMIN_EMAIL:-}" && -n "${ADMIN_PASSWORD:-}" ]]; then
  ADM_CODE="$(curl -s -o "/tmp/adm_${TS}.json" -w "%{http_code}" -X POST "$BASE_URL/api/auth/login" \
    -H "Content-Type: application/json" -d "{\"email\":\"$ADMIN_EMAIL\",\"password\":\"$ADMIN_PASSWORD\"}")"
  check_code "2n. Admin login" "200" "$ADM_CODE"
  ADM_TOKEN="$(json_get "/tmp/adm_${TS}.json" "access_token")"
  if [[ -n "$ADM_TOKEN" ]]; then
    APP_CODE="$(curl -s -o /dev/null -w "%{http_code}" -X PATCH "$BASE_URL/api/admin/properties/$PROP_ID/status" \
      -H "Authorization: Bearer $ADM_TOKEN" -H "Content-Type: application/json" -d '{"status":"published","reason":"Smoke approval"}')"
    check_code "2o. Admin approve -> published" "200" "$APP_CODE"
    if [[ "$APP_CODE" == "200" ]]; then
      APPROVED_PUBLIC=1
    fi
  else
    record "2o. Admin approve -> published" "FAIL" "empty admin token"
  fi
else
  record "2n. Admin approval (set ADMIN_EMAIL/ADMIN_PASSWORD)" "SKIP" "admin credentials not provided"
fi

if [[ "$APPROVED_PUBLIC" -eq 1 ]]; then
  PUB_ORIG_CODE="$(curl -s -o /dev/null -w "%{http_code}" "$BASE_URL$PHOTO_URL")"
  PUB_THUMB_CODE="$(curl -s -o /dev/null -w "%{http_code}" "$BASE_URL$THUMB_URL")"
  check_code "2p. Anonymous fetch published photo" "200" "$PUB_ORIG_CODE"
  check_code "2q. Anonymous fetch published thumb" "200" "$PUB_THUMB_CODE"

  curl -s -o "/tmp/list_${TS}.json" "$BASE_URL/api/properties"
  LIST_HAS_PROP="$(python3 - "/tmp/list_${TS}.json" "$PROP_ID" <<'PYEOF'
import json, sys
try:
    with open(sys.argv[1], "r", encoding="utf-8") as f:
        items = json.load(f)
    pid = int(sys.argv[2])
    print("yes" if any(isinstance(p, dict) and p.get("id") == pid for p in items) else "no")
except Exception:
    print("no")
PYEOF
)"
  if [[ "$LIST_HAS_PROP" == "yes" ]]; then
    record "2r. Public listing contains approved property" "PASS" "id=$PROP_ID present"
  else
    record "2r. Public listing contains approved property" "FAIL" "id=$PROP_ID missing"
  fi
else
  record "2p. Post-approval public photo & listing checks" "SKIP" "requires admin approval"
fi

# 3. Buyer checks
B_PROP_CODE="$(curl -s -o /dev/null -w "%{http_code}" -X POST "$BASE_URL/api/properties" -H "Authorization: Bearer $B_TOKEN" -H "Content-Type: application/json" -d '{}')"
check_code "3a. Buyer POST /api/properties -> 403" "403" "$B_PROP_CODE"
B_ADM_CODE="$(curl -s -o /dev/null -w "%{http_code}" -H "Authorization: Bearer $B_TOKEN" "$BASE_URL/api/admin/overview")"
check_code "3b. Buyer GET /api/admin/overview -> 403" "403" "$B_ADM_CODE"
if [[ "$APPROVED_PUBLIC" -eq 1 ]]; then
  W_ADD_CODE="$(curl -s -o /dev/null -w "%{http_code}" -X POST "$BASE_URL/api/wishlists/$PROP_ID" -H "Authorization: Bearer $B_TOKEN")"
  check_code "3c. Buyer wishlist add" "201" "$W_ADD_CODE"
  W_DEL_CODE="$(curl -s -o /dev/null -w "%{http_code}" -X DELETE "$BASE_URL/api/wishlists/$PROP_ID" -H "Authorization: Bearer $B_TOKEN")"
  check_code "3d. Buyer wishlist remove" "204" "$W_DEL_CODE"
  ENQ_CODE="$(curl -s -o /dev/null -w "%{http_code}" -X POST "$BASE_URL/api/enquiries" -H "Authorization: Bearer $B_TOKEN" \
    -H "Content-Type: application/json" -d "{\"property_id\":$PROP_ID,\"buyer_name\":\"Smoke Buyer\",\"buyer_email\":\"$BUYER_EMAIL\",\"message\":\"Smoke enquiry\"}")"
  check_code "3e. Buyer submit enquiry" "201" "$ENQ_CODE"

  # Seller unpublish returns listing to draft
  UNPUB_CODE="$(curl -s -o "/tmp/unpub_${TS}.json" -w "%{http_code}" -X POST "$BASE_URL/api/properties/$PROP_ID/unpublish" \
    -H "Authorization: Bearer $S1_TOKEN")"
  check_code "3f. Seller1 unpublish -> 200" "200" "$UNPUB_CODE"
  UNPUB_STATUS="$(json_get "/tmp/unpub_${TS}.json" "status")"
  if [[ "$UNPUB_STATUS" == "draft" ]]; then
    record "3g. Unpublished status is draft" "PASS" "status=$UNPUB_STATUS"
  else
    record "3g. Unpublished status is draft" "FAIL" "expected draft, got '$UNPUB_STATUS'"
  fi
else
  record "3c-3g. Buyer wishlist, enquiry & unpublish" "SKIP" "requires admin approval"
fi

# 4. Second seller IDOR checks
S2_REG_CODE="$(curl -s -o "/tmp/s2_reg_${TS}.json" -w "%{http_code}" -X POST "$BASE_URL/api/auth/register" -H "Content-Type: application/json" \
  -d "{\"email\":\"$SELLER2_EMAIL\",\"full_name\":\"Smoke Seller 2\",\"password\":\"$SMOKE_PASS\",\"role\":\"seller\"}")"
check_code "4a. Seller2 register" "200" "$S2_REG_CODE"
S2_TOKEN="$(json_get "/tmp/s2_reg_${TS}.json" "access_token")"
if [[ -z "$S2_TOKEN" ]]; then
  record "4b. Seller2 token non-empty" "FAIL" "empty token"
else
  record "4b. Seller2 token non-empty" "PASS" "token present"
fi

check_code "4c. Seller2 edit Seller1 property -> 403" "403" "$(curl -s -o /dev/null -w "%{http_code}" -X PUT "$BASE_URL/api/properties/$PROP_ID" -H "Authorization: Bearer $S2_TOKEN" -H "Content-Type: application/json" -d '{"name":"Hijack"}')"
check_code "4d. Seller2 publish Seller1 prop -> 403" "403" "$(curl -s -o /dev/null -w "%{http_code}" -X POST "$BASE_URL/api/properties/$PROP_ID/publish" -H "Authorization: Bearer $S2_TOKEN")"
check_code "4e. Seller2 delete Seller1 prop -> 403" "403" "$(curl -s -o /dev/null -w "%{http_code}" -X DELETE "$BASE_URL/api/properties/$PROP_ID" -H "Authorization: Bearer $S2_TOKEN")"
check_code "4f. Seller2 delete Seller1 photo -> 403" "403" "$(curl -s -o /dev/null -w "%{http_code}" -X DELETE "$BASE_URL/api/uploads/file?url=$PHOTO_URL" -H "Authorization: Bearer $S2_TOKEN")"

# 5. API Cleanup (property + uploaded photo)
DEL_PHOTO_CODE="$(curl -s -o /dev/null -w "%{http_code}" -X DELETE "$BASE_URL/api/uploads/file?url=$PHOTO_URL" -H "Authorization: Bearer $S1_TOKEN")"
check_code "5a. Cleanup uploaded photo" "200" "$DEL_PHOTO_CODE"
DEL_PROP_CODE="$(curl -s -o /dev/null -w "%{http_code}" -X DELETE "$BASE_URL/api/properties/$PROP_ID" -H "Authorization: Bearer $S1_TOKEN")"
check_code "5b. Cleanup property" "204" "$DEL_PROP_CODE"

rm -f "$TMP_PNG" "/tmp/s1_login_${TS}.json" "/tmp/b_login_${TS}.json" "/tmp/up_${TS}.json" \
      "/tmp/prop_${TS}.json" "/tmp/get_before_${TS}.json" "/tmp/put_${TS}.json" \
      "/tmp/get_after_${TS}.json" "/tmp/pub_${TS}.json" "/tmp/list_pend_${TS}.json" \
      "/tmp/adm_${TS}.json" "/tmp/list_${TS}.json" "/tmp/unpub_${TS}.json" "/tmp/s2_reg_${TS}.json"

echo ""
echo "================ SMOKE TEST RESULTS ($BASE_URL) ================"
for line in "${RESULTS[@]}"; do
  echo "$line"
done
echo "================================================================"
echo "PASS: $PASS_COUNT | FAIL: $FAIL_COUNT | SKIP: $SKIP_COUNT"
echo ""
echo "Optional SQL cleanup for test users (run manually on server if desired):"
echo "  DELETE FROM users WHERE email IN ('$SELLER1_EMAIL', '$SELLER2_EMAIL', '$BUYER_EMAIL');"

if [[ "$FAIL_COUNT" -ne 0 ]]; then
  exit 1
fi
exit 0
