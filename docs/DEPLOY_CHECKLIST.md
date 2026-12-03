# Deployment Checklist (Staging & Production)

> **Do NOT commit secrets or deploy until all pre-push blockers below are cleared.**

## 1. Pre-Push Blockers
- [ ] **Rotate old model key & purge git history** (after explicit owner confirmation).
- [ ] **HTTPS enforced** on public ingress / reverse proxy.
- [ ] **Full backend & frontend test suites green against PostgreSQL** (not SQLite).
- [ ] **Secret, anti-bypass, and fake-data scans clean:**
  - `python scripts/secret_scan.py`
  - `python scripts/anti_bypass_scan.py`
  - `python scripts/fake_data_scan.py`
- [ ] **Legal review of DeepSeek Terms & Privacy Policy completed** (`docs/PRIVACY.md`).

## 2. Required Environment Variable Names
Set in `.env` (never commit `.env` or print values):
- `DEEPSEEK_API_KEY`
- `DEEPSEEK_BASE_URL` (default `https://api.deepseek.com`)
- `DEEPSEEK_MODEL_FAST` (`deepseek-flash`)
- `DEEPSEEK_MODEL_DEEP` (`deepseek-v4-pro`)
- `DEEPSEEK_TIMEOUT_SECONDS` (`30`)
- `DEEPSEEK_MAX_RETRIES` (`3`)
- `DEEPSEEK_ENABLE_THINKING_FOR_AGENT` (`true`)
- `DEEPSEEK_DAILY_USER_QUOTA` (`50`)
- `ENABLE_DEEPSEEK_SERVER_TOOLS` (`false`)
- `PRIVATE_DOCS_TO_LLM` (`false`)
- `SEARXNG_URL` (`http://searxng:8080`)
- `DATABASE_URL` (PostgreSQL connection string)
- `REDIS_URL`
- `SECRET_KEY`

## 3. PostgreSQL Backup & Migration
```bash
# Backup before migrating
pg_dump "$DATABASE_URL" > backup_$(date +%Y%m%d_%H%M%S).sql

# Apply migrations / schema checks inside backend container
docker compose exec backend alembic upgrade head
```

## 4. Docker Compose (Staging Profile)
```bash
git pull origin main
docker compose up -d --build --force-recreate searxng backend worker frontend
```

## 5. Health Checks to Verify
- `GET /health` -> `{"status": "ok"}`
- `GET /api/v1/property-analysis/config` -> `web_available: true`, `vision_available: false`, no secrets or internal URLs leaked
- `GET /api/admin/searxng-health` (admin auth) -> `healthy: true`, `result_count > 0`, check `unresponsive_engines`
- `GET /api/admin/feature-intelligence/health` -> `llm_configured: true`, `llm_model: "deepseek-flash"`
- `python scripts/check_deepseek_tools.py` -> `search` & `fetch` status `200`
- `LIVE_AGENT_TEST=1 python scripts/live_agent_test.py` -> completes with verified quotes and trace

## 6. Rollback Steps
```bash
# 1. Restore previous git commit & rebuild containers
git checkout <previous_good_sha>
docker compose up -d --build --force-recreate searxng backend worker frontend

# 2. If schema changed, restore PostgreSQL backup
psql "$DATABASE_URL" < backup_<timestamp>.sql
```
