#!/usr/bin/env bash
# Prints (does NOT execute) the server commands to create or promote a smoke
# admin user using the app's own password hashing function, and prints teardown SQL.
#
# Usage:
#   ADMIN_EMAIL=smoke_admin@example.com bash scripts/make_smoke_admin.sh
set -euo pipefail

ADMIN_EMAIL="${ADMIN_EMAIL:-smoke_admin@example.com}"

cat <<EOF
# 1. Export the smoke admin password in your server shell (never hardcode or commit it):
export ADMIN_EMAIL="${ADMIN_EMAIL}"
read -rsp "Enter ADMIN_PASSWORD: " ADMIN_PASSWORD && echo
export ADMIN_PASSWORD

# 2. Generate PBKDF2-HMAC-SHA256 hash inside the backend container (reads ADMIN_PASSWORD from env):
ADMIN_HASH=\$(docker compose exec -T -e ADMIN_PASSWORD="\$ADMIN_PASSWORD" backend python -c "import os; from app.auth import hash_password; print(hash_password(os.environ['ADMIN_PASSWORD']))")

# 3. Create or promote the smoke admin user in Postgres:
docker compose exec -T postgres psql -U "\${POSTGRES_USER:-hi_in_user}" -d "\${POSTGRES_DB:-pi_db}" -v ON_ERROR_STOP=1 -c "
INSERT INTO users (email, hashed_password, full_name, role, is_active, created_at)
VALUES ('${ADMIN_EMAIL}', '\${ADMIN_HASH}', 'Smoke Admin', 'admin', true, NOW())
ON CONFLICT (email) DO UPDATE
SET hashed_password = EXCLUDED.hashed_password,
    role = 'admin',
    is_active = true;
"

# 4. Run the full smoke suite with admin approval enabled:
ADMIN_EMAIL="\$ADMIN_EMAIL" ADMIN_PASSWORD="\$ADMIN_PASSWORD" bash scripts/smoke_auth.sh http://127.0.0.1:8001

# 5. Teardown SQL after smoke testing:
docker compose exec -T postgres psql -U "\${POSTGRES_USER:-hi_in_user}" -d "\${POSTGRES_DB:-pi_db}" -c "DELETE FROM users WHERE email = '${ADMIN_EMAIL}';"
EOF
