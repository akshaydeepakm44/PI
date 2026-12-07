#!/usr/bin/env bash
set -euo pipefail

# Run on the server to generate strong random secrets ONCE to stdout.
# Never writes to any repository file. Paste into the server .env using an editor.

gen_secret() {
  local bytes="${1:-48}"
  if command -v python3 >/dev/null 2>&1; then
    python3 -c "import secrets; print(secrets.token_urlsafe(${bytes}))"
  elif command -v openssl >/dev/null 2>&1; then
    openssl rand -base64 "${bytes}" | tr '+/' '-_' | tr -d '='
  else
    echo "ERROR: Neither python3 nor openssl found." >&2
    exit 1
  fi
}

echo "# Generated secrets — copy into server .env with an editor (never commit):"
echo "SECRET_KEY=$(gen_secret 48)"
echo "POSTGRES_PASSWORD=$(gen_secret 32)"
echo "SEARXNG_SECRET=$(gen_secret 32)"
echo "S3_ACCESS_KEY=hiin_$(gen_secret 12)"
echo "S3_SECRET_KEY=$(gen_secret 36)"
