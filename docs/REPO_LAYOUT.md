# Repository Layout

## Directory Tree
```text
.
├── apps/
│   ├── api/                 # FastAPI backend, SQLAlchemy models, Alembic migrations, worker, pytest suite
│   └── web/                 # React 19 + TypeScript + Vite frontend, nginx config, Vitest suite
├── packages/                # Reserved for Phase 3 shared packages (e.g., packages/ai-core)
├── infra/
│   ├── backup/              # Container-oriented backup, scratch-restore, and offsite rclone scripts
│   └── caddy/               # Caddyfile for optional HTTPS termination (--profile https)
├── searxng/                 # SearXNG settings.yml mounted into pi-searxng
├── scripts/                 # Repo checks, security scans, DB/upload migration, and smoke scripts
├── docs/                    # Architecture, security, inventory, and operations runbooks
├── qa/                      # Historical QA audit records (including PHASE0_AUDIT.md)
├── docker-compose.yml       # Base Compose stack (postgres, redis, searxng, backend, worker, frontend)
├── docker-compose.prod.yml  # Production overrides (limits, healthchecks, backup, caddy)
├── docker-compose.https.yml # HTTPS cutover override (removes host port 80 from frontend)
└── package.json             # Root dev/build launcher scripts
```

## Ownership & Responsibilities
- **`apps/api/`**: Python 3.11+ / FastAPI application (`app/`), Alembic migrations (`alembic/`), configuration (`alembic.ini`, `pytest.ini`), and backend tests (`tests/`). Builds the `backend` and `worker` Docker images.
- **`apps/web/`**: React/Vite SPA (`src/`), Nginx reverse-proxy configuration (`nginx.conf`), TypeScript/Vitest configuration, and frontend unit/component tests (`src/__tests__/`). Builds the `frontend` Docker image.
- **`infra/`**: Operational scripts and reverse-proxy configuration. `infra/backup/` is referenced directly by host cron / `~/run_backup.sh` and the Compose `backup` service.
- **`scripts/`**: CI/ops verification (`check_compose.py`, `check_paths.py`, `anti_bypass_scan.py`, `fake_data_scan.py`, `secret_scan.py`, `check_prod_bundle.py`, `gen_endpoint_matrix.py`) and maintenance utilities (`migrate_uploads_to_s3.py`, `smoke_auth.sh`).
- **`packages/`**: Empty placeholder (`packages/README.md`) reserved for Phase 3.

## Running Tests & Checks
### Backend (`apps/api`)
```bash
cd apps/api
DATABASE_URL=sqlite:///./test_hi_in.db python -m pytest tests/ --tb=short -q
```

### Frontend (`apps/web`)
```bash
cd apps/web
npx tsc -b
npx oxlint --quiet
npx vitest run
```

### Repo-Wide Guards (from repo root)
```bash
python scripts/check_compose.py
python scripts/check_paths.py
python scripts/anti_bypass_scan.py
python scripts/fake_data_scan.py
python scripts/gen_endpoint_matrix.py
```

## Phase 3 Plan for `packages/ai-core`
In Phase 3, shared AI extraction/validation schemas, prompt/policy helpers, and canonical field definitions currently under `apps/api/app/services/` and `apps/api/app/config/` will be extracted into `packages/ai-core/` so both API, worker, and evaluation tooling consume a single versioned package without duplicating logic.
