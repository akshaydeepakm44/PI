# Deployment Runbook — Phase 1B-2b (Monorepo Layout Cutover)

> **Scope:** Moves `backend/` -> `apps/api/` and `frontend/` -> `apps/web/` with **zero behaviour change**. Service names (`backend`, `worker`, `frontend`, `postgres`, `redis`, `searxng`), `container_name` values (`pi-*`), volume names (`backend_uploads`, `backend_backups`, `postgres_data`, `redis_data`), network names, and published ports remain unchanged.

---

## 1. Pre-Cutover Backup & Save Old Compose Config
1. **Take an immediate pre-cutover database backup:**
   ```bash
   docker compose exec postgres pg_dump -U "${POSTGRES_USER:-hi_in_user}" -d "${POSTGRES_DB:-pi_db}" -Fc -Z 6 > "/tmp/pre_1b2b_$(date +%Y%m%d_%H%M).dump"
   ```
   *Verify:* `ls -lh /tmp/pre_1b2b_*.dump` shows a non-zero `.dump` file.
   *Rollback:* Restore with `pg_restore` from this dump if needed.
2. **Save the pre-move `docker compose config` (secrets filtered) for structural diffing:**
   ```bash
   docker compose -f docker-compose.yml -f docker-compose.prod.yml config \
     | grep -Ev 'PASSWORD|SECRET|API_KEY|DSN' > /tmp/compose_old.yml
   ```
   *Verify:* `wc -l /tmp/compose_old.yml` is non-zero.

---

## 2. Fetch & Checkout Monorepo Branch (Tag Pre-Move State First)
1. **Tag the current live commit for instant rollback:**
   ```bash
   git tag -f pre-monorepo HEAD
   ```
2. **Fetch and checkout the target branch:**
   ```bash
   git fetch origin
   git checkout <phase-1b2b-branch>
   git pull origin <phase-1b2b-branch>
   ```
   *Verify:* `ls -d apps/api apps/web infra/backup` succeeds and `test ! -d backend && test ! -d frontend`.
   *Rollback:* `git checkout pre-monorepo`.

---

## 3. Verify `docker compose config` Parity (Build Contexts Only)
1. **Run repo compose & path checks:**
   ```bash
   python3 scripts/check_compose.py
   python3 scripts/check_paths.py
   ```
   *Verify:* Both print `PASSED`.
2. **Diff new vs. old rendered Compose config (secrets filtered):**
   ```bash
   docker compose -f docker-compose.yml -f docker-compose.prod.yml config \
     | grep -Ev 'PASSWORD|SECRET|API_KEY|DSN' > /tmp/compose_new.yml
   diff -u /tmp/compose_old.yml /tmp/compose_new.yml || true
   ```
   *Verify:* The diff shows **only** `context:` path updates (`.../backend` -> `.../apps/api` and `.../frontend` -> `.../apps/web`). Service names, `container_name` values, volumes (`backend_uploads`, `backend_backups`, etc.), networks, and ports must be identical.
   *Rollback:* `git checkout pre-monorepo` if any unexpected service/volume/network diff appears.

---

## 4. Scratch Build of `api` (`backend`/`worker`) and `web` (`frontend`) Images
```bash
docker compose -f docker-compose.yml -f docker-compose.prod.yml build backend frontend
```
*Verify:* Both images build cleanly with exit code `0` (also updates `worker`, which shares the `./apps/api` build context).
*Rollback:* `git checkout pre-monorepo && docker compose -f docker-compose.yml -f docker-compose.prod.yml build backend frontend`.

---

## 5. Scratch DB Migration, Scratch API on Port `8001` & `smoke_auth.sh` (39 PASS)
1. **Create scratch DB and run Alembic upgrade from the new `apps/api` image:**
   ```bash
   docker compose exec postgres psql -U "${POSTGRES_USER:-hi_in_user}" -d postgres -c "CREATE DATABASE hi_in_scratch;"
   docker compose -f docker-compose.yml -f docker-compose.prod.yml run --rm --no-deps \
     -e DATABASE_URL="postgresql+psycopg2://${POSTGRES_USER:-hi_in_user}:${POSTGRES_PASSWORD}@postgres:5432/hi_in_scratch" \
     backend alembic upgrade head
   ```
   *Verify:* `alembic upgrade head` completes with exit code `0`.
2. **Start a scratch API container on host port `8001` against `hi_in_scratch` and run `smoke_auth.sh`:**
   ```bash
   docker compose -f docker-compose.yml -f docker-compose.prod.yml run -d --rm --name pi-backend-scratch \
     -p 127.0.0.1:8001:8000 \
     -e DATABASE_URL="postgresql+psycopg2://${POSTGRES_USER:-hi_in_user}:${POSTGRES_PASSWORD}@postgres:5432/hi_in_scratch" \
     backend uvicorn app.main:app --host 0.0.0.0 --port 8000
   sleep 3
   BASE_URL=http://127.0.0.1:8001 bash scripts/smoke_auth.sh
   ```
   *Verify:* `smoke_auth.sh` reports **39 PASS** (0 FAIL).
3. **Clean up scratch container and scratch DB:**
   ```bash
   docker stop pi-backend-scratch || true
   docker compose exec postgres psql -U "${POSTGRES_USER:-hi_in_user}" -d postgres -c "DROP DATABASE IF EXISTS hi_in_scratch;"
   ```
   *Rollback:* Do not proceed to Step 6 if `smoke_auth.sh` fails; `git checkout pre-monorepo`.

---

## 6. Live Recreate of `backend`, `worker`, and `frontend` Only
```bash
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --no-deps --force-recreate backend worker frontend
```
*(If HTTPS with Caddy is active, include `-f docker-compose.https.yml --profile https` and do not alter `postgres`, `redis`, `searxng`, or `caddy`.)*
*Verify:* `docker compose -f docker-compose.yml -f docker-compose.prod.yml ps` shows `pi-backend`, `pi-worker`, and `pi-frontend-proxy` all `Up (healthy)`.
*Rollback:* See Step 9.

---

## 7. Post-Cutover Health Checks
```bash
docker compose exec frontend nginx -t
docker compose exec backend python -c "import urllib.request; print(urllib.request.urlopen('http://127.0.0.1:8000/health/deep').read().decode())"
curl -i http://127.0.0.1/health/deep   # expect 403
```
*Verify:* `nginx -t` succeeds, internal `/health/deep` reports `ok`, and public `/health/deep` returns `403`.

---

## 8. Confirm Nightly Backup Script Works From New Tree
```bash
docker compose -f docker-compose.yml -f docker-compose.prod.yml --profile backup run --rm --no-deps backup /infra/backup/backup.sh
```
*(Or run `~/run_backup.sh` if configured on the host.)*
*Verify:* Completes with `[backup] Completed ...` and exit code `0`, confirming `~/PI/infra/backup` and volume `pi_backend_uploads` still work unchanged.

---

## 9. Rollback Procedure
If any live check fails after Step 6:
```bash
git checkout pre-monorepo
docker compose -f docker-compose.yml -f docker-compose.prod.yml build backend frontend
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --no-deps --force-recreate backend worker frontend
docker compose -f docker-compose.yml -f docker-compose.prod.yml restart frontend
```
Verify `docker compose ps` shows all services healthy and `curl -i http://127.0.0.1/health` returns `200`.
