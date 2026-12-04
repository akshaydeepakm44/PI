# Phase 0 Architecture & Repository Audit (`qa/PHASE0_AUDIT.md`)

> Read-only audit conducted at commit `c2ebe3d` (`52` commits total). No source files were modified, no packages installed, no servers started.

---

## A. Repo Map
### Top-level Structure (depth 3, excluding `node_modules`, `.git`, `dist`)
- `.` (`(root)`): `app.js`, `server.js`, `docker-compose.yml`, `start-local.bat`, `start-live.bat`, `start-live.ps1`, `.env.example`, `README.md`, `styles.css`
- `backend/`: `alembic/` (`versions/` 6 migrations), `app/` (`config/`, `routers/`, `services/` with `agent/`, `calculators/`, `engines/`, `llm/`, `prompts/`), `tests/` (29 test files), `scripts/` (4 scripts), `uploads/`, `backups/`
- `frontend/`: `public/` (43 static assets), `src/` (`components/`, `config/`, `context/`, `demo/`, `pages/`, `services/`, `utils/`, `__tests__/` 18 test files), `package.json`, `vite.config.ts`, `tailwind.config.js`
- `docs/`: `DEPLOY_CHECKLIST.md`, `DOMAIN_REVIEW_GUIDE.md`, `LICENSES.md`, `PRIVACY.md`
- `qa/`: `REPORT_*.md`, `AUDIT.md`, `BUILDER_DIAGNOSIS.md`, `screenshots/`, `test_pdfs/`, `test_assets/`, verification scripts
- `scripts/`: `anti_bypass_scan.py`, `fake_data_scan.py`, `secret_scan.py`, `check_deepseek_tools.py`, `live_agent_test.py`, `backup_and_restore_test.py`, `migrate_sqlite_to_postgres.py`, `dev_seed.py`, `check_prod_bundle.py`, `capture_client_portal.py`, `download_portal_assets.py`
- `searxng/`: `settings.yml`
- `assets/`, `assets_backup/`: static marketing/architecture images

### Lines of Code by Top-Level Folder
| Folder | Lines of Code |
|---|---:|
| `frontend` | 35,780 |
| `backend` | 32,008 |
| `(root)` | 8,168 |
| `qa` | 3,020 |
| `scripts` | 911 |
| `docs` | 535 |
| `searxng` | 68 |

### Entry Points & Run/Build Scripts
- **Backend API:** `backend/app/main.py` (`uvicorn app.main:app`)
- **Background Worker:** `backend/app/worker.py` (`python -m app.worker`)
- **Frontend SPA:** `frontend/src/main.tsx` -> `frontend/src/App.tsx` (`npm run dev`, `npm run build` -> `tsc -b && vite build`, `npm test` -> `vitest run`, `npm run lint` -> `oxlint`)
- **Legacy Root Prototype:** `server.js`, `app.js`, `styles.css`
- **Local/Live Launchers:** `start-local.bat`, `start-live.bat`, `start-live.ps1`

### Git History (`52` commits; last 20 subjects)
1. `c2ebe3d` Remove Demo mode badge and demo role switcher in live mode, fix login error handling
2. `8fda815` Disable query retries on DataSourcesPage, guard LoginPage JSON parse, and shorten robots timeout
3. `eefa2aa` Show email/password form on LoginPage and admin auth banner on DataSourcesPage
4. `d635936` Add Admin item to profile dropdown
5. `7599e38` Add priority-tier coverage, early-stop empty-read panel, and admin domain review shortcut
6. `f2d5102` Switch LLM stack to DeepSeek, add YAML field catalogue and self-repairing agent loop
7. `4eb661d` Pin verified Docker Hub tags for searxng and crawl4ai
8. `008c065` Improve blocked-link flow: slug prefill, allow-only reading, reconciliation, admin policy audit, and DDG removal
9. `fa8e2d3` Add resilient SearXNG engines and increase request timeout
10. `177883b` Increase SearXNG max_results to 12 and pass proposed_name to avoid portal-only crowding
11. `f6d78e6` Fix SearXNG internal URL and depends_on in docker-compose.yml
12. `5cd0047` Stop emitting hardcoded amenities/sustainability metrics or questions when empty
13. `b7a4b8f` Normalize air_quality_strip hourly objects {hour, median_pm2_5} to numbers
14. `f281761` Prevent blank white screen with ErrorBoundary, skip empty-data AI questions, fix NaN detour
15. `6217d3f` Map builder modules_data to buyer PropertyDetailPage and add Liveability point_type
16. `26b5970` Fix LocationPicker dropdown z-index/bias, serialize saves to prevent 409 conflicts, add sidebar completion ticks, restore media slots, and add Neighbourhood/Commute toggle
17. `ce2a271` Fix tsc -b errors in LocationPicker.test.tsx and MediaUploader.tsx
18. `0255e1c` Implement builder draft/publish workflow, hardened uploads, LocationPicker, unit config persistence, and field-registry summary
19. `1657714` Auto-run SearXNG allowed-source crawl in extract-link when direct page is blocked or unreadable
20. `ddd737f` Improve search-sources snippet fallback and move search-first UI to top of blocked panel

---

## B. Stack
- **Backend:** Python `3.13.4` (local) / `3.11-slim` (Docker), FastAPI `>=0.110.0`, Uvicorn `>=0.28.0`, SQLAlchemy `>=2.0.28`, Alembic `>=1.13.1`, Pydantic `>=2.6.0`, PyJWT `>=2.8.0`, httpx `>=0.27.0`, PyMuPDF `>=1.24.0`, pdfplumber `>=0.11.0`, pytesseract `>=0.3.10`, Pillow `>=10.0.0`, trafilatura `1.12.2`, extruct `0.17.0`, tldextract `5.1.3`, redis `>=5.0.0`, psycopg2-binary `>=2.9.9`.
- **Frontend:** React `19.3.1`, TypeScript `~6.0.3`, Vite `^8.3.4`, Tailwind CSS `^3.4.19`, `@tanstack/react-query` `^5.104.5`, `react-router-dom` `^7.18.4`, `axios` `^1.20.0`, `leaflet` `^1.9.4`, `lucide-react` `^1.61.0`, Vitest `^5.0.5`, oxlint `^1.88.0`. (No separate chart library; custom SVG/HTML visuals in `SectionAIAnalysisVisual.tsx` and `SunPathDiagram.tsx`.)
- **Database & Migrations:** PostgreSQL (prod/Docker) / SQLite (local tests). Alembic head: `b2c3d4e5f6a7 (head)`.
  - Migrations: `fa6fcbe966e8_initial_schema.py` -> `efd1832fc756_add_intelligence_reports_table.py` -> `a1b2c3d4e5f6_add_analysis_feedback_table.py` -> `03015c91ed66_add_normalized_tables_and_provenance.py` -> `0764398960d4_add_property_research_and_job_metrics.py` -> `b2c3d4e5f6a7_add_property_analysis_jobs.py`
- **Docker Compose Services (`docker-compose.yml`):** `postgres`, `redis`, `searxng`, `crawl4ai` (isolated network `crawl4ai_isolated`), `backend`, `worker`, `frontend`, `frontend-dev`, `staging-backup`.
- **Environment Variable Names:**
  - `.env.example`: `APP_ENV`, `APP_PORT`, `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD`, `DATABASE_URL`, `TEST_DATABASE_URL`, `REDIS_URL`, `SECRET_KEY`, `DEMO_MODE`, `DEEPSEEK_API_KEY`, `DEEPSEEK_BASE_URL`, `DEEPSEEK_MODEL_FAST`, `DEEPSEEK_MODEL_DEEP`, `DEEPSEEK_TIMEOUT_SECONDS`, `DEEPSEEK_MAX_RETRIES`, `DEEPSEEK_ENABLE_THINKING_FOR_AGENT`, `DEEPSEEK_TEMPERATURE`, `ENABLE_DEEPSEEK_SERVER_TOOLS`, `PRIVATE_DOCS_TO_LLM`, `SIMILARITY_THRESHOLD`, `VIRUS_SCAN_CMD`, `VITE_AI_ANALYSIS_MODE`, `VITE_PROPERTY_ANALYSIS_DEMO`, `PROPERTY_ANALYSIS_MODE`, `SEARXNG_URL`, `SEARXNG_SECRET`, `RENDER_JS_PAGES`, `SEARCH_MAX_QUERIES`, `FETCH_MAX_PAGES`, `FETCH_USER_AGENT`
  - `backend/.env.example`: `SECRET_KEY`, `ALGORITHM`, `ACCESS_TOKEN_EXPIRE_MINUTES`, `DATABASE_URL`, `DEMO_MODE`, `NOMINATIM_USER_AGENT`, `OSRM_BASE_URL`, `OPEN_METEO_AQ_URL`, `OVERPASS_PRIMARY_URL`
- **Uploads, Jobs & Caching:** Local filesystem (`backend/uploads/photos`, `backend/uploads/documents`, Docker volume `backend_uploads`); background jobs via FastAPI `BackgroundTasks` + DB-backed `worker.py` (`AnalysisJob`); caching via in-memory TTL dicts (`cache.py`, `_SEARCH_CACHE`, `_PAGE_CACHE`, `_ROBOTS_CACHE`) + DB table `feature_intelligence_cache`.

---

## C. Routes
### Backend Endpoints (by router module)
| Module | Method & Path | Auth / Role |
|---|---|---|
| `admin.py` | `GET /admin/overview`, `GET /admin/properties`, `PATCH /admin/properties/{property_id}/status`, `GET /admin/jobs`, `POST /admin/jobs/{job_id}/retry`, `GET /admin/sources`, `POST /admin/sources/live-check`, `GET /admin/issues`, `PATCH /admin/issues/{issue_id}/resolve`, `POST /admin/issues/audit`, `GET /admin/audit-logs`, `GET /admin/metrics`, `GET /admin/domain-policies`, `PUT /admin/domain-policies/{domain}`, `GET /admin/domain-review-queue`, `GET /admin/searxng-health`, `GET /admin/search-providers/status`, `GET /admin/domain-review-shortcut` | `require_role(["admin"])` |
| `admin_feedback.py` | `POST/PUT/DELETE/GET /admin/feedback`, `GET /admin/feedback/summary`, `GET /admin/feedback/export`, `GET /admin/analysis-queue` | **`public` (auth gap)** |
| `auth.py` | `POST /auth/register`, `POST /auth/login`, `POST /auth/demo-login` | `public` |
| `auth.py` | `GET /auth/me` | `authenticated` |
| `documents.py` | `POST /properties/{id}/documents`, `POST /documents/{id}/retry`, `GET/POST /properties/{id}/discrepancies*`, `POST /properties/{id}/facts/{id}/confirm` | `require_role(["seller", "admin"])` |
| `documents.py` | `GET /properties/{id}/documents`, `GET /documents/{id}/download` | `optional_user` |
| `enquiries.py` | `POST /enquiries`, `GET /buyer/enquiries`, `GET /seller/enquiries`, `POST /seller/enquiries/{id}/reply` | `require_role` |
| `feature_intelligence.py` | `GET /properties/{id}/feature-intelligence`, `POST .../followup`, `POST .../advisor`, `DELETE .../cache`, `GET /admin/feature-intelligence/health` | **`public` (cache delete & admin health unauthenticated)** |
| `geocoding.py` | `GET /geocoding/{search,autocomplete,reverse,nearby}` | `public` |
| `intelligence.py` | `GET/POST /intelligence/properties/{id}*`, `POST /intelligence/compare` | `public` / `optional_user` |
| `properties.py` | `GET /properties` | `public` |
| `properties.py` | `GET/POST/PUT /properties/{id}`, `POST /properties/{id}/{publish,unpublish}`, `GET /seller/properties/{id}` | **`optional_user` (auth gap on writes)** |
| `properties.py` | `DELETE /properties/{id}`, `GET /seller/properties`, `GET /seller/analytics` | `require_role` |
| `property_analysis.py` | `GET /v1/property-analysis/config`, `POST /v1/property-analysis/describe-picture` | `public` |
| `property_analysis.py` | `POST /v1/property-analysis/{extract-link,extract-text,extract-pdf,extract-screenshot,search-sources,agent-research,{id}/confirm,{id}/run,{id}/cancel}`, `GET /v1/property-analysis/{id}` | `optional_user` |
| `routing.py` | `POST /routing/route`, `POST /routing/point-metrics` | `public` |
| `uploads.py` | `POST /uploads/{photo,document}`, `GET /uploads/document/{file_id}`, `DELETE /uploads/file` | `optional_user` |
| `wishlists.py` | `GET /wishlists`, `POST/DELETE /wishlists/{property_id}` | `require_role` |

### Frontend Routes & Navigation
- **PublicLayout routes (`/`):** `/`, `/directory`, `/projects`, `/properties/:id`, `/compare`, `/map`, `/commute`, `/wishlist`, `/dashboard`, `/dashboard/{projects,units,comparison,commute,settings}`, `/shortlists`, `/buyer`, `/assistant`, `/property-analysis`, `/builder`, `/builder/create`, `/builder/properties/:id/review`, `/seller/create`, `/login`, `/register`.
- **AppLayout routes (`RoleGuard` is currently a pass-through in `App.tsx`):** `/seller*`, `/buyer*`, `/admin` (`AdminOverviewPage`), `/admin/analysis-review`, `/admin/listings`, `/admin/jobs`, `/admin/sources`, `/admin/issues`, `/admin/audit-log`.
- **Navbar & Profile Menu (`PublicLayout.tsx`):**
  - Navbar: `Home`, `Listings`, `Builder`, `Property analysis`, Search bar.
  - Profile menu: `Dashboard` (`/dashboard` - works), `Builder Portal` (`/builder` - works), `Admin` (`/admin` - works), `Account` (`/dashboard?tab=settings` - works), `Sign out` (**broken/partial**: navigates to `/` without calling `logout()` or clearing `hi_in_token`).

---

## D. Auth and Roles
- **Exists:** Email/password registration (`POST /auth/register`, forces `buyer` or `seller`, rejects `admin` self-signup), login (`POST /auth/login` returning PyJWT HS256 token, 7-day expiry), PBKDF2-HMAC-SHA256 salted password hashing (`app/auth.py`), roles `buyer`/`seller`/`admin` via `require_role`, `demo-login` endpoint (blocked unless `DEMO_MODE=true`).
- **Missing:** Google OAuth sign-in, admin invitation tokens/emails, refresh tokens/revocation, frontend `RoleGuard` enforcement (currently pass-through), and `Sign out` token clearing in `PublicLayout.tsx`.

---

## E. Requirement Matrix
| Req | Description | Status | File Evidence |
|---|---|---|---|
| R1 | Public landing page with real published properties only | **working** | `LandingPage.tsx`, `properties.py` (`GET /properties` filters `status="published"`) |
| R2 | Sign-in/up for buyer, builder, admin; Google sign-in; admin invite | **partial** | `auth.py` (email/pwd + no admin self-signup); **missing** Google OAuth & admin invite flow |
| R3 | Navbar and profile menu fully working | **partial** | `PublicLayout.tsx` (links work, `Sign out` does not clear `localStorage` or call `logout()`) |
| R4 | Builder dashboard (catalogue, drafts/publish, uploads, location picker, custom points, summary) | **working** | `BuilderPage.tsx`, `BuilderReviewPage.tsx`, `LocationPicker.tsx`, `builderSchema.json` |
| R5 | Admin: approve/reject listings, manage users, domain policy, review AI feedback | **partial** | `admin.py` (listings, domain policies, review shortcut, audit log); **missing** user management UI/endpoints; `admin_feedback.py` lacks auth |
| R6 | Listing page with filters; property detail with 9 sections | **working** | `DirectoryPage.tsx`, `PropertyDetailPage.tsx`, `SectionAIAnalysis.tsx` |
| R7 | Buyer dashboard: wishlist, compare, enquiries | **working** | `DashboardPage.tsx`, `WishlistPage.tsx`, `wishlists.py`, `enquiries.py` |
| R8 | Compare page with AI advisor | **working** | `ComparePropertiesPage.tsx`, `intelligence.py` (`POST /intelligence/compare`), `comparator.py` |
| R9 | Per-section AI analysis with advisor findings, builder questions, call button | **partial** | `SectionAIAnalysisCard.tsx`, `ai_feature_analyst.py`, `feature_intelligence.py` |
| R10 | Commute map with routes (Jio API) | **partial** | `MyCommutePage.tsx`, `routing.py`, `routing.py` service uses **OSRM** (`router.project-osrm.org`), **not Jio API** |
| R11 | Tower plan orientation and sun analysis | **working** | `engines/solar_engine.py`, `SunPathDiagram.tsx` |
| R12 | Tower analysis with conditional recommendations | **working** | `engines/spatial_engine.py`, `engines/standout_engine.py`, `finding_validator.py` |
| R13 | Preference questions and personalised ordering with consent | **partial** | `AIPropertyIntelligenceCard.tsx`, `advisor_pipeline.py` (preference chips & reranking; no persistent consent table) |
| R14 | Self-rectifying answers (generate, critique, revise, then show) | **working** | `ai_feature_analyst.py` (2-step + validator retry loop), `agent/runner.py` (`CHECK` + `REPAIR`) |
| R15 | Property analysis from links and pictures with DeepSeek search and fetch | **partial** | `property_analysis.py`, `agent/runner.py`, `web_search.py`, `web_fetcher.py` (DeepSeek search/fetch + Tesseract OCR; vision picture analysis unavailable) |
| R16 | Document ingestion feeding the AI | **working** | `documents.py`, `document_pipeline.py`, `feature_intelligence.py` (`search_document_chunks`) |
| R17 | Real data only outside tests | **partial** | `fake_data_scan.py` passes, `DEMO_MODE=false` supported, but `frontend/src/demo/*` and `seed.py` still ship in repo |
| R18 | Production readiness (Docker, PostgreSQL, object storage, HTTPS, backups, monitoring, CI) | **partial** | `docker-compose.yml`, `alembic/`, `staging-backup` exist; **missing** object storage (S3), HTTPS/TLS config, monitoring/metrics stack, CI workflows |
| R19 | AI core portable into another codebase | **partial** | `engines/*`, `finding_validator.py`, `fields_catalogue.py` are clean; `ai_feature_analyst.py`, `agent/runner.py`, `deepseek_client.py`, `job_queue.py` couple to `app.config` / `app.routers` / `app.database` |

---

## F. AI Layer & Coupling Map
- **Portable core (zero `app.*` host imports):** `engines/*` (`air_engine`, `audit_engine`, `commute_engine`, `pricing_engine`, `solar_engine`, `spatial_engine`, `standout_engine`, `assumptions`, `models`), `finding_validator.py` (997L), `evidence.py` (547L), `fields_catalogue.py` (289L), `web_analysis_validator.py` (128L), `calculators/*`.
- **Config-coupled only (`app.config`):** `llm/deepseek_client.py`, `agent/runner.py`, `ai_analyst.py`, `ai_feature_analyst.py`, `finding_evaluator.py`, `document_pipeline.py`, `web_search.py`, `web_fetcher.py`, `web_extractor.py`, `uniqueness_guard.py`.
- **Host-DB/Router coupled:** `pipeline.py` (imports `app.database`), `job_queue.py` (imports `app.routers.feature_intelligence.db_feature_cache`), `packet_builder.py` (imports `air_quality`, `overpass`).
- **Cut line for `packages/ai-core`:** Inject a `AIConfig` dataclass/protocol instead of `app.config.settings`, and inject a `PropertyDataProvider` + `CacheStore` + `JobLogger` interface so `ai-core` has zero SQLAlchemy/FastAPI imports.
- **`PropertyDataProvider` interface needed:**
  - `get_property(property_id: int) -> PropertySnapshot`
  - `get_document_chunks(property_id: int, query: str, limit: int) -> list[DocChunk]`
  - `get_environment_context(lat: float, lon: float) -> EnvContext` (POIs, air quality, routes)
  - `save_analysis_trace(job_id: int, trace: list[dict], usage: dict) -> None`
  - `get_cached_analysis(key: str) -> dict | None` / `set_cached_analysis(key: str, val: dict) -> None`

---

## G. Fake, Simulated or Hardcoded Data
- `frontend/src/demo/` (`3` files: `sampleAnalyses.ts` 954L, `fixtures.ts`, `propertyAnalysis/`) — demo fixtures for buyer AI cards and PropertyAnalysisPage demo mode.
- `frontend/public/` (`43` assets including `mvv_mk_park.jpg`, `ramez_seapoint.jpg`, `sreeja_ocean_view.jpg`, `urbanrise_the_coast.jpg`, `vizag_hero.jpg`, `buyer-1..4.jpeg`) and `assets/` (`11` images).
- `backend/app/seed.py` — sample seed data; `backend/tests/golden_bad_findings.json` — regression fixture; `frontend/src/context/AuthContext.tsx` (`DEFAULT_ACTIVE_USER` `buyer@hiin.io`).

---

## H. Quality & Test Inventory
- **Backend tests (`29` files, `212` collected tests):** Last full SQLite run (`c2ebe3d` parent): `200 passed, 12 failed` (all 12 pre-existing at `4eb661d`: `test_admin_feedback.py` [2], `test_advisor_pipeline.py` [1], `test_api.py` [2], `test_engines.py` [1], `test_link_extraction_blockers.py` [3], `test_phase3.py` [3]). Tests needing live services: `scripts/live_agent_test.py`, `scripts/check_deepseek_tools.py`, `backend/scripts/run_property_1_live.py` (not run offline).
- **Frontend tests (`18` files, `93` tests):** `npx tsc -b` passes (`0` errors); last `vitest run`: `73 passed, 20 failed` (all 20 pre-existing at `4eb661d`).
- **Offline lint (`npx oxlint src/ --quiet`):** `15 errors, 234 warnings` (15 `react-hooks/rules-of-hooks` errors in `PropertyAnalysisPage.tsx` lines 756–842 where hooks are called after an early return).
- **`TODO`/`FIXME` count:** `0`.
- **Files > 800 lines (`12`):** `BuilderPage.tsx` (3473), `SectionAIAnalysisVisual.tsx` (2490), `PropertyDetailPage.tsx` (1572), `property_analysis.py` (1227), `app.js` (1174), `LivePropertyAnalysis.tsx` (1171), `AIPropertyIntelligenceCard.tsx` (1105), `EditListingPage.tsx` (1084), `web_extractor.py` (1041), `PropertyAnalysisPage.tsx` (1012), `finding_validator.py` (997), `sampleAnalyses.ts` (954).
- **Duplicated logic:** Legacy `app.js`/`server.js` alongside React SPA; `BuilderPage.tsx` & `EditListingPage.tsx` duplicate form state; `property_analysis.py` keeps `_run_searxng_allowed_crawl` alongside `agent/runner.py`.

---

## I. Security & Operations
- **Auth gaps:** `admin_feedback.py` (7 admin endpoints are `public`), `properties.py` (`POST/PUT/publish/unpublish` use `optional_user`), `feature_intelligence.py` (`DELETE .../cache` and `GET /admin/feature-intelligence/health` are `public`), `App.tsx` `RoleGuard` is a pass-through.
- **CORS:** `allow_origins=["*"]` in `backend/app/main.py` (too permissive for prod with credentials).
- **Input/Upload/SSRF:** Magic-byte validation + optional virus scan hook (`VIRUS_SCAN_CMD`) in `uploads.py`/`documents.py`; strong SSRF guard + DNS rebinding defense in `web_fetcher.py`; `enforce_egress_policy` in `deepseek_client.py`.
- **Rate limiting:** Client-side rate limit & user daily quota in `deepseek_client.py`, per-domain fetch throttle in `web_fetcher.py`; **no** global HTTP API rate limiter middleware.
- **Scans:** `anti_bypass_scan.py`: `0 violations`; `fake_data_scan.py`: `0 violations`; `secret_scan.py`: `Working tree secret scan: found` (local `.env`), `Git history secret scan: found`.
- **Dependencies & Ops:** `PyJWT`, `FastAPI`, `React 19`, `Vite 8`, `Typescript 6` are current; `psycopg2-binary` (prefer `psycopg` in prod), `alembic` migrations present; `staging-backup` container defined, no centralized log aggregation, Prometheus/Sentry monitoring, or GitHub Actions CI.

---

## J. Data Model Fit
- `Property` (70 columns) carries **9 JSON blobs** (`boundary_geojson`, `amenities`, `utilities`, `photos`, `documents`, `modules_data`, `published_snapshot`, `field_provenance`, `extra_data`), overlapping with normalized tables (`PropertyPhase`, `Block`, `UnitType`, `Offer`, `Amenity`, `SustainabilityFeature`, `SafetyFeature`, `Media`, `Document`).
- `PropertyAnalysisJob` stores `extracted_fields`, `confirmed_fields`, `research_log`, `evidence_ledger`, `result_json`, `timings_ms` as JSON blobs; `fields_catalogue.yaml` (69 fields) maps partly to `Property` columns and partly into `modules_data`/`extra_data` JSON.

---

## K. Recommendation
### Keep / Refactor / Rebuild Table
| Component | Action | Effort | Risk | Notes |
|---|---|---|---|---|
| `engines/*`, `finding_validator.py`, `evidence.py`, `fields_catalogue.py` | **Keep** (extract to `packages/ai-core`) | M | Low | Already pure Python with minimal host coupling |
| `deepseek_client.py`, `agent/runner.py`, `web_search.py`, `web_fetcher.py` | **Refactor** | M | Med | Inject `AIConfig` & `PropertyDataProvider`, remove `app.config` imports |
| `admin_feedback.py`, `properties.py` auth, `main.py` CORS, `RoleGuard` | **Refactor** (Security fix) | S | High | Lock down public admin/write endpoints and `allow_origins` |
| `BuilderPage.tsx` (3473L), `EditListingPage.tsx` (1084L) | **Refactor** | L | Med | Split into schema-driven step components & shared hook |
| `PropertyAnalysisPage.tsx` (1012L, 15 hook errors), `SectionAIAnalysisVisual.tsx` (2490L) | **Refactor** | M | Med | Fix conditional hooks, split visual subcomponents |
| `PublicLayout.tsx` (`Sign out`), `LoginPage.tsx` | **Refactor** | S | Low | Wire real `logout()`, add Google OAuth & admin invite |
| `routing.py` (OSRM -> Jio API) | **Rebuild** (adapter) | M | Med | Swap OSRM HTTP client for Jio Maps/Routing API behind `RoutingProvider` |
| Root `app.js`, `server.js`, `styles.css` | **Delete / Archive** | S | Low | Legacy pre-React prototype cluttering root (8,168 LOC) |
| CI/CD, S3 object storage, monitoring, HTTPS | **Rebuild / Add** | M | High | Required before production launch |

### Proposed Monorepo Layout
```text
packages/
  ai-core/          # Pure Python: engines, agent runner, deepseek_client, validators, catalogue
apps/
  api/              # FastAPI host: models, alembic, routers, PropertyDataProvider adapter, worker
  web/              # React + Vite SPA
infra/
  docker/           # docker-compose, searxng, nginx/TLS, backup scripts
docs/ & qa/
```

### Top 10 Risks
1. **Unauthenticated admin/write endpoints** (`admin_feedback.py`, `properties.py` `optional_user`, `feature_intelligence.py` cache delete, `RoleGuard` no-op).
2. **Secrets in git history & local `.env`** (`secret_scan.py` `found` in history — old key rotation + history purge pending).
3. **Permissive CORS (`*`) & missing API rate-limiting** on public endpoints.
4. **Domain policy bottleneck**: 0 domains currently `allow` until admin reviews & approves via `/admin/sources`.
5. **15 React `rules-of-hooks` errors** in `PropertyAnalysisPage.tsx` (`oxlint` fails).
6. **12 pre-existing backend & 20 pre-existing frontend test failures** masking regressions.
7. **OSRM used instead of Jio API** for commute routing (`R10`).
8. **9 JSON blobs on `Property` & `PropertyAnalysisJob`** duplicating normalized tables.
9. **Local disk uploads (`backend/uploads/`)** not ready for multi-instance horizontal scaling (needs S3/object storage).
10. **No CI pipeline, HTTPS termination, or observability/alerting** in repo.

### Questions for Product / Architecture Sign-off
1. Do you have Jio Maps/Routing API credentials & endpoint docs ready for `R10`, or should OSRM remain fallback?
2. Which Google OAuth client flow (ID token vs auth code) do you want for `R2`, and how should admin invitations be delivered (email/SMTP vs one-time CLI token)?
3. Should we purge git history & rotate the exposed key before creating the `packages/ai-core` monorepo split?
4. Which object storage provider (AWS S3, Cloudflare R2, MinIO) should replace local `backend/uploads/`?
5. Should legacy root `app.js` / `server.js` be deleted in Phase 1?
6. Should `frontend/src/demo/*` be stripped from production builds (`import.meta.env.DEV` only)?
7. Which PostgreSQL version and managed backup/monitoring stack (Sentry, Prometheus/Grafana) are targeted for production?
8. Do you want `Property` JSON blobs (`modules_data`, `amenities`, `utilities`) migrated exclusively into the normalized tables?
