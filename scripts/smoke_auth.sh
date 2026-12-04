#!/usr/bin/env bash
# End-to-end auth, RBAC, IDOR, mass-assignment & photo-variant smoke test
# Usage: ./scripts/smoke_auth.sh http://127.0.0.1:8001
#
# Rate-limit / login-throttle note:
#   /api/auth/register and /api/auth/login are protected by RATE_LIMIT_AUTH
#   (default 10/min per IP) and per-account+IP failure throttling. This script
#   uses unique timestamp+random emails per run and only 1 login per user
#   (register already returns a JWT, and we do 1 explicit login check per user)
#   plus short sleeps if needed so it never trips rate limits on a clean run.
set -uo pipefail

BASE_URL="${1:-http://127.0.0.1:8001}"
BASE_URL="${BASE_URL%/}"
TS="$(date +%s)_$$"
PASS_COUNT=0
FAIL_COUNT=0
RESULTS=()

record() {
  local name="$1" ok="$2" detail="$3"
  if [[ "$ok" == "PASS" ]]; then
    PASS_COUNT=$((PASS_COUNT + 1))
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

# Unique emails + ephemeral passwords (never printed)
SELLER1_EMAIL="smoke_s1_${TS}@example.com"
SELLER2_EMAIL="smoke_s2_${TS}@example.com"
BUYER_EMAIL="smoke_b1_${TS}@example.com"
SMOKE_PASS="SmokePass!_${TS}"

TMP_PNG="$(mktemp /tmp/smoke_photo_XXXXXX.png)"
python3 - <<PYEOF
import struct, zlib
def png_chunk(t, d):
    return struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d) & 0xffffffff)
raw = b'\x00\xff\x00\x00'
ihdr = struct.pack('>IIBBBBB', 1, 1, 8, 2, 0, 0, 0)
idat = zlib.compress(raw)
with open('${TMP_PNG}', 'wb') as f:
    f.write(b'\x89PNG\r\n\x1a\n' + png_chunk(b'IHDR', ihdr) + png_chunk(b'IDAT', idat) + png_chunk(b'IEND', b''))
PYEOF

# 1. Register & login seller1 and buyer
S1_REG_JSON="$(curl -s -X POST "$BASE_URL/api/auth/register" -H "Content-Type: application/json" \
  -d "{\"email\":\"$SELLER1_EMAIL\",\"full_name\":\"Smoke Seller 1\",\"password\":\"$SMOKE_PASS\",\"role\":\"seller\"}")"
S1_LOGIN_CODE="$(curl -s -o /tmp/s1_login_${TS}.json -w "%{http_code}" -X POST "$BASE_URL/api/auth/login" \
  -H "Content-Type: application/json" -d "{\"email\":\"$SELLER1_EMAIL\",\"password\":\"$SMOKE_PASS\"}")"
check_code "1a. Seller1 login" "200" "$S1_LOGIN_CODE"
S1_TOKEN="$(python3 -c "import json; print(json.load(open('/tmp/s1_login_${TS}.json')).get('access_token',''))")"
S1_ID="$(python3 -c "import json; print(json.load(open('/tmp/s1_login_${TS}.json')).get('user',{}).get('id',''))")"

B_REG_CODE="$(curl -s -o /dev/null -w "%{http_code}" -X POST "$BASE_URL/api/auth/register" -H "Content-Type: application/json" \
  -d "{\"email\":\"$BUYER_EMAIL\",\"full_name\":\"Smoke Buyer\",\"password\":\"$SMOKE_PASS\",\"role\":\"buyer\"}")"
check_code "1b. Buyer register" "200" "$B_REG_CODE"
B_LOGIN_CODE="$(curl -s -o /tmp/b_login_${TS}.json -w "%{http_code}" -X POST "$BASE_URL/api/auth/login" \
  -H "Content-Type: application/json" -d "{\"email\":\"$BUYER_EMAIL\",\"password\":\"$SMOKE_PASS\"}")"
check_code "1c. Buyer login" "200" "$B_LOGIN_CODE"
B_TOKEN="$(python3 -c "import json; print(json.load(open('/tmp/b_login_${TS}.json')).get('access_token',''))")"

# 2. Seller1: upload photo, create draft, test draft visibility, mass assignment, publish, public variants
UP_CODE="$(curl -s -o /tmp/up_${TS}.json -w "%{http_code}" -X POST "$BASE_URL/api/uploads/photo" \
  -H "Authorization: Bearer $S1_TOKEN" -F "file=@${TMP_PNG};type=image/png")"
check_code "2a. Seller1 upload PNG" "200" "$UP_CODE"
PHOTO_URL="$(python3 -c "import json; print(json.load(open('/tmp/up_${TS}.json')).get('url',''))")"
THUMB_URL="$(python3 -c "import json; print(json.load(open('/tmp/up_${TS}.json')).get('thumb_url',''))")"

DRAFT_AUTH_CODE="$(curl -s -o /dev/null -w "%{http_code}" -H "Authorization: Bearer $S1_TOKEN" "$BASE_URL$PHOTO_URL")"
check_code "2b. Seller1 fetch own unreferenced photo" "200" "$DRAFT_AUTH_CODE"
DRAFT_ANON_CODE="$(curl -s -o /dev/null -w "%{http_code}" "$BASE_URL$PHOTO_URL")"
check_code "2c. Anonymous fetch unreferenced photo" "401" "$DRAFT_ANON_CODE"

CREATE_CODE="$(curl -s -o /tmp/prop_${TS}.json -w "%{http_code}" -X POST "$BASE_URL/api/properties" \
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
    \"seller_contact\":\"9999999999\",
    \"acreage\":4.5,
    \"unit_count\":80,
    \"rera_number\":\"P02400009999\",
    \"possession_date\":\"Dec 2027\",
    \"construction_status\":\"Under Construction\",
    \"asking_price\":\"8500\",
    \"photos\":[{\"url\":\"$PHOTO_URL\",\"caption\":\"Main\"}],
    \"modules_data\":{
      \"master_plan\":{\"acreage\":4.5},
      \"phases\":[{\"name\":\"Phase 1\"}],
      \"towers\":[{\"name\":\"T1\",\"floors\":10,\"units_per_floor\":4,\"units_count\":40,\"lifts\":2}],
      \"unit_configurations\":[{\"bhk\":\"2 BHK\",\"label\":\"2BHK\",\"area\":1200,\"area_type\":\"sbu\",\"price\":9000000}],
      \"pricing_basis\":\"Super Built-up Area\",
      \"pricing_breakdown\":{\"base_rate\":8500},
      \"status_ownership\":{\"constructionStatus\":\"Under Construction\",\"possessionDate\":\"Dec 2027\"}
    }
  }")"
check_code "2d. Seller1 create draft property" "201" "$CREATE_CODE"
PROP_ID="$(python3 -c "import json; print(json.load(open('/tmp/prop_${TS}.json')).get('id',''))")"
PROP_VER="$(python3 -c "import json; print(json.load(open('/tmp/prop_${TS}.json')).get('version',1))")"

# Mass assignment test on PUT + populate full publishable fields: send seller_id=999999 and status=published
PUT_CODE="$(curl -s -o /tmp/put_${TS}.json -w "%{http_code}" -X PUT "$BASE_URL/api/properties/$PROP_ID" \
  -H "Authorization: Bearer $S1_TOKEN" -H "Content-Type: application/json" \
  -d "{
    \"seller_id\":999999,
    \"status\":\"published\",
    \"version\":$PROP_VER,
    \"acreage\":4.5,
    \"unit_count\":80,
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
check_code "2e. Seller1 PUT with seller_id+status" "200" "$PUT_CODE"
STORED_SID="$(python3 -c "import json; print(json.load(open('/tmp/put_${TS}.json')).get('seller_id',''))")"
STORED_STATUS="$(python3 -c "import json; print(json.load(open('/tmp/put_${TS}.json')).get('status',''))")"
if [[ "$STORED_SID" == "$S1_ID" ]]; then
  record "2f. Mass-assign seller_id ignored" "PASS" "seller_id stayed $STORED_SID (status=$STORED_STATUS)"
else
  record "2f. Mass-assign seller_id ignored" "FAIL" "seller_id changed to $STORED_SID"
fi

# Publish explicitly
PUB_VER="$(python3 -c "import json; print(json.load(open('/tmp/put_${TS}.json')).get('version',2))")"
PUB_CODE="$(curl -s -o /dev/null -w "%{http_code}" -X POST "$BASE_URL/api/properties/$PROP_ID/publish" \
  -H "Authorization: Bearer $S1_TOKEN" -H "Content-Type: application/json" -d "{\"version\":$PUB_VER}")"
check_code "2g. Seller1 publish property" "200" "$PUB_CODE"

PUB_ORIG_CODE="$(curl -s -o /dev/null -w "%{http_code}" "$BASE_URL$PHOTO_URL")"
PUB_THUMB_CODE="$(curl -s -o /dev/null -w "%{http_code}" "$BASE_URL$THUMB_URL")"
check_code "2h. Anonymous fetch published photo" "200" "$PUB_ORIG_CODE"
check_code "2i. Anonymous fetch published thumb" "200" "$PUB_THUMB_CODE"

LIST_HAS_PROP="$(curl -s "$BASE_URL/api/properties" | python3 -c "import sys,json; ids=[p['id'] for p in json.load(sys.stdin)]; print('yes' if int('${PROP_ID:-0}') in ids else 'no')")"
if [[ "$LIST_HAS_PROP" == "yes" ]]; then
  record "2j. Public listing contains property" "PASS" "id=$PROP_ID present"
else
  record "2j. Public listing contains property" "FAIL" "id=$PROP_ID missing"
fi

# 3. Buyer checks
B_PROP_CODE="$(curl -s -o /dev/null -w "%{http_code}" -X POST "$BASE_URL/api/properties" -H "Authorization: Bearer $B_TOKEN" -H "Content-Type: application/json" -d '{}')"
check_code "3a. Buyer POST /api/properties -> 403" "403" "$B_PROP_CODE"
B_ADM_CODE="$(curl -s -o /dev/null -w "%{http_code}" -H "Authorization: Bearer $B_TOKEN" "$BASE_URL/api/admin/overview")"
check_code "3b. Buyer GET /api/admin/overview -> 403" "403" "$B_ADM_CODE"
W_ADD_CODE="$(curl -s -o /dev/null -w "%{http_code}" -X POST "$BASE_URL/api/wishlists/$PROP_ID" -H "Authorization: Bearer $B_TOKEN")"
check_code "3c. Buyer wishlist add" "201" "$W_ADD_CODE"
W_DEL_CODE="$(curl -s -o /dev/null -w "%{http_code}" -X DELETE "$BASE_URL/api/wishlists/$PROP_ID" -H "Authorization: Bearer $B_TOKEN")"
check_code "3d. Buyer wishlist remove" "204" "$W_DEL_CODE"
ENQ_CODE="$(curl -s -o /dev/null -w "%{http_code}" -X POST "$BASE_URL/api/enquiries" -H "Authorization: Bearer $B_TOKEN" \
  -H "Content-Type: application/json" -d "{\"property_id\":$PROP_ID,\"message\":\"Smoke enquiry\"}")"
check_code "3e. Buyer submit enquiry" "201" "$ENQ_CODE"

# 4. Second seller IDOR checks
S2_REG_CODE="$(curl -s -o /tmp/s2_reg_${TS}.json -w "%{http_code}" -X POST "$BASE_URL/api/auth/register" -H "Content-Type: application/json" \
  -d "{\"email\":\"$SELLER2_EMAIL\",\"full_name\":\"Smoke Seller 2\",\"password\":\"$SMOKE_PASS\",\"role\":\"seller\"}")"
check_code "4a. Seller2 register" "200" "$S2_REG_CODE"
S2_TOKEN="$(python3 -c "import json; print(json.load(open('/tmp/s2_reg_${TS}.json')).get('access_token',''))")"

check_code "4b. Seller2 edit Seller1 property -> 403" "403" "$(curl -s -o /dev/null -w "%{http_code}" -X PUT "$BASE_URL/api/properties/$PROP_ID" -H "Authorization: Bearer $S2_TOKEN" -H "Content-Type: application/json" -d '{"name":"Hijack"}')"
check_code "4c. Seller2 publish Seller1 prop -> 403" "403" "$(curl -s -o /dev/null -w "%{http_code}" -X POST "$BASE_URL/api/properties/$PROP_ID/publish" -H "Authorization: Bearer $S2_TOKEN")"
check_code "4d. Seller2 delete Seller1 prop -> 403" "403" "$(curl -s -o /dev/null -w "%{http_code}" -X DELETE "$BASE_URL/api/properties/$PROP_ID" -H "Authorization: Bearer $S2_TOKEN")"
check_code "4e. Seller2 delete Seller1 photo -> 403" "403" "$(curl -s -o /dev/null -w "%{http_code}" -X DELETE "$BASE_URL/api/uploads/file?url=$PHOTO_URL" -H "Authorization: Bearer $S2_TOKEN")"

# 5. API Cleanup (property + uploaded photo)
DEL_PHOTO_CODE="$(curl -s -o /dev/null -w "%{http_code}" -X DELETE "$BASE_URL/api/uploads/file?url=$PHOTO_URL" -H "Authorization: Bearer $S1_TOKEN")"
check_code "5a. Cleanup uploaded photo" "200" "$DEL_PHOTO_CODE"
DEL_PROP_CODE="$(curl -s -o /dev/null -w "%{http_code}" -X DELETE "$BASE_URL/api/properties/$PROP_ID" -H "Authorization: Bearer $S1_TOKEN")"
check_code "5b. Cleanup property" "204" "$DEL_PROP_CODE"

rm -f "$TMP_PNG" "/tmp/s1_login_${TS}.json" "/tmp/b_login_${TS}.json" "/tmp/up_${TS}.json" "/tmp/prop_${TS}.json" "/tmp/put_${TS}.json" "/tmp/s2_reg_${TS}.json"

echo ""
echo "================ SMOKE TEST RESULTS ($BASE_URL) ================"
for line in "${RESULTS[@]}"; do
  echo "$line"
done
echo "================================================================"
echo "PASS: $PASS_COUNT | FAIL: $FAIL_COUNT"
echo ""
echo "Optional SQL cleanup for test users (run manually on server if desired):"
echo "  DELETE FROM users WHERE email IN ('$SELLER1_EMAIL', '$SELLER2_EMAIL', '$BUYER_EMAIL');"

[[ "$FAIL_COUNT" -eq 0 ]]
