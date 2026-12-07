# Deployment Runbook — Phase 1B-2a

> **Prerequisite:** Docker Compose `>= 2.24.0` (required for `ports: !reset []` on `frontend` in `docker-compose.prod.yml`). Check with `docker compose version`.

## 1. Pre-Deploy Backup & Pull
1. **Take an immediate pre-deploy backup:**
   ```bash
   docker compose exec postgres pg_dump -U "${POSTGRES_USER:-hi_in_user}" -d "${POSTGRES_DB:-pi_db}" -Fc -Z 6 > "/tmp/pre_1b2a_$(date +%Y%m%d_%H%M).dump"
   ```
   *Rollback:* `pg_restore` from this dump.
2. **Pull `main` on the server:**
   ```bash
   git checkout main && git pull origin main
   ```
   *Rollback:* `git checkout <previous-sha>`.

## 2. Mandatory Compose Config Check (Run Before Every Recreate)
Works with **no** `DOMAIN`, `ACME_EMAIL`, or `S3_*` variables set in `.env`:
```bash
docker compose -f docker-compose.yml -f docker-compose.prod.yml config \
  | grep -Ev 'PASSWORD|SECRET|API_KEY|DSN'
```
Verify `PRIVATE_DOCS_TO_LLM`, `STORAGE_BACKEND`, `AUTO_CREATE_TABLES` (absent/`false` on Postgres), `pids_limit: 512`, and memory limits look right with no merged lines.

## 3. Scratch-DB Migration & Scratch API Verification
1. Create scratch DB and run Alembic upgrade:
   ```bash
   docker compose exec postgres psql -U "${POSTGRES_USER:-hi_in_user}" -d postgres -c "CREATE DATABASE hi_in_scratch;"
   docker compose run --rm -e DATABASE_URL="postgresql+psycopg2://${POSTGRES_USER:-hi_in_user}:${POSTGRES_PASSWORD}@postgres:5432/hi_in_scratch" backend alembic upgrade head
   ```
2. Run backend pytest or `/health/deep` sanity check against scratch, then drop `hi_in_scratch`:
   ```bash
   docker compose exec postgres psql -U "${POSTGRES_USER:-hi_in_user}" -d postgres -c "DROP DATABASE hi_in_scratch;"
   ```

## 4. Enable `backup` Profile & Optional Hosted S3-Compatible Storage
> **Note:** Self-hosted MinIO (`minio`/`minio-init`) has been moved to `docker-compose.minio.yml.disabled` because official MinIO images fail to pull from Docker Hub / `quay.io` (`pull denied / 401`). Keep `STORAGE_BACKEND=local` (default) or configure a hosted S3-compatible provider (Cloudflare R2, AWS S3, Backblaze B2).

1. Start the `backup` profile (keeping `STORAGE_BACKEND=local` first):
   ```bash
   docker compose -f docker-compose.yml -f docker-compose.prod.yml --profile backup up -d
   ```
2. *(Optional — only if migrating to hosted S3-compatible storage)* Set `S3_BUCKET`, `S3_ACCESS_KEY`, `S3_SECRET_KEY`, `S3_REGION`, and `S3_ENDPOINT_URL` in `.env` (`https://<account-id>.r2.cloudflarestorage.com` for R2, empty for AWS S3, `https://s3.<region>.backblazeb2.com` for Backblaze B2), then run the migration script in `--dry-run` mode from the host using the bind-mount pattern:
   ```bash
   docker compose -f docker-compose.yml -f docker-compose.prod.yml run --rm --no-deps \
     -v "$PWD/scripts":/scripts:ro backend \
     python /scripts/migrate_uploads_to_s3.py --dry-run
   ```
3. Once satisfied, run without `--dry-run` (`STORAGE_BACKEND=local` still active), verify counts, then switch `STORAGE_BACKEND=s3` in `.env` and recreate `backend` and `worker`.
   *Rollback:* Set `STORAGE_BACKEND=local` in `.env` and recreate `backend` and `worker` (source files are never deleted).

## 5. Live Stack Recreate, SearXNG & Health Checks
```bash
docker compose -f docker-compose.yml -f docker-compose.prod.yml --profile backup up -d --build
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --force-recreate searxng
docker compose ps
docker inspect --format '{{.HostConfig.PidsLimit}}' pi-searxng
docker compose exec searxng sh -c 'cat /sys/fs/cgroup/pids.current 2>/dev/null || cat /sys/fs/cgroup/pids/pids.current 2>/dev/null || true'
docker compose exec backend python -c "import urllib.request; print(urllib.request.urlopen('http://127.0.0.1:8000/health/deep').read().decode())"
```
Confirm `nginx -t` and public `/health/deep` returns `403`:
```bash
docker compose exec frontend nginx -t
curl -i http://127.0.0.1/health/deep   # expect 403
```

## 6. HTTPS Cutover (Run ONLY When `DOMAIN` DNS Points to Server)
1. **DNS A record check:**
   ```bash
   dig +short "${DOMAIN}"
   ```
   Must match the server's public IPv4.
2. **Open firewall port 443:**
   ```bash
   sudo ufw allow 443/tcp && sudo ufw allow 443/udp
   ```
3. **Set `.env` with an editor** (never `echo >>`):
   - `DOMAIN=<your-domain>`
   - `ACME_EMAIL=<your-email>`
   - `TRUSTED_PROXY_COUNT=2` (client → Caddy → nginx → backend)
   - `CORS_ALLOWED_ORIGINS=https://<your-domain>`
4. **Start `https` profile & recreate `backend` + `frontend`:**
   ```bash
   docker compose -f docker-compose.yml -f docker-compose.prod.yml -f docker-compose.https.yml --profile backup --profile https up -d --force-recreate frontend backend caddy
   ```
5. **Verify TLS certificate & rate-limit IP isolation:**
   ```bash
   curl -I "https://${DOMAIN}/health"
   curl -I "https://${DOMAIN}/health/deep"   # expect 403
   docker compose logs --tail=30 caddy
   ```
6. **Rollback to nginx-only on port 80:**
   Stop `caddy` (`docker compose -f docker-compose.yml -f docker-compose.prod.yml -f docker-compose.https.yml stop caddy`), set `TRUSTED_PROXY_COUNT=1` in `.env`, and recreate `frontend` + `backend` without `docker-compose.https.yml` (`docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --force-recreate frontend backend`).
