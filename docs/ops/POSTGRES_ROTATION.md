# Postgres Password Rotation Procedure

Because the `postgres_data` Docker volume initializes `POSTGRES_PASSWORD` only on first cluster creation, changing `POSTGRES_PASSWORD` in `.env` alone will **not** change the password inside PostgreSQL and will lock out `backend` and `worker`.

## Safe Rotation Steps (Run on Server)
1. Generate a strong new password (do **not** print it to logs):
   ```bash
   bash scripts/gen_secrets.sh
   ```
2. Update the role password inside the running Postgres container first:
   ```bash
   docker compose exec postgres psql -U "${POSTGRES_USER:-hi_in_user}" -d postgres -c "ALTER USER ${POSTGRES_USER:-hi_in_user} WITH PASSWORD '<NEW_PASSWORD>';"
   ```
3. Immediately update `POSTGRES_PASSWORD` (and `DATABASE_URL` / `TEST_DATABASE_URL` if set explicitly) in the server `.env` using an editor (`nano .env`).
4. Validate rendered compose config (filtering secrets):
   ```bash
   docker compose -f docker-compose.yml -f docker-compose.prod.yml config | grep -E 'POSTGRES_|DATABASE_URL|TRUSTED_PROXY_COUNT' | sed 's/:[^@]*@/:***@/g'
   ```
5. Recreate `backend` and `worker`:
   ```bash
   docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --force-recreate backend worker
   ```
6. Verify `/health` returns `{"status":"healthy","db":"ok"}`:
   ```bash
   docker compose exec backend python -c "import urllib.request; print(urllib.request.urlopen('http://127.0.0.1:8000/health').read().decode())"
   ```
