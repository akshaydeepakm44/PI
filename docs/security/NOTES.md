# Phase 1A Security Notes (Proxy & Deployment)

## 1. Reverse Proxy Client IP Forwarding (`X-Forwarded-For` & `TRUSTED_PROXY_COUNT`)

Behind `apps/web/nginx.conf`, every HTTP request from external browsers arrives at the FastAPI `backend` container from the `nginx` container's internal Docker IP.

- **Current impact (`TRUSTED_PROXY_COUNT=0`):** `get_client_ip()` in `apps/api/app/services/rate_limiter.py` ignores `X-Forwarded-For` and uses `request.client.host`. Consequently, all users behind nginx share a **single rate-limit and anonymous LLM daily budget bucket** per deployment.
- **Why `TRUSTED_PROXY_COUNT` defaults to `0`:** Trusting `X-Forwarded-For` unconditionally allows any client to spoof its IP. `TRUSTED_PROXY_COUNT` must match the exact number of trusted reverse proxies in front of FastAPI.

### Required Phase 1B Configuration
1. **In `apps/web/nginx.conf`** (already present on `/api/` and `/uploads/`, verify on all proxied locations):
   ```nginx
   proxy_set_header X-Real-IP $remote_addr;
   proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
   proxy_set_header X-Forwarded-Proto $scheme;
   ```
   If an external CDN/load balancer sits in front of nginx, also configure `set_real_ip_from` / `real_ip_header X-Forwarded-For;` in nginx or set `TRUSTED_PROXY_COUNT=2`.
2. **In backend environment (`.env` / `docker-compose.yml`):**
   ```env
   TRUSTED_PROXY_COUNT=1
   ```
   (Use `1` when nginx is the sole reverse proxy in front of FastAPI; increment by 1 for each additional trusted proxy/LB hop.)

---

## 2. `PUT /api/properties/{id}` Behaviour on `published` Listings (Part A4)

- **Current behaviour (`apps/api/app/routers/properties.py:345-366`):**
  - When `prop.status == "published"` and a seller/admin calls `PUT /api/properties/{id}` without setting `status="published"`, the handler ensures `prop.published_snapshot` is populated (`_snapshot_property(prop)`), pops `"status"` from `update_data`, sets `prop.has_unpublished_changes = True`, and writes the updated fields directly onto the `Property` row.
  - Public endpoints (`GET /api/properties` and `GET /api/properties/{id}` for non-owners) serve `prop.published_snapshot` when `isinstance(prop.published_snapshot, dict)` (`properties.py:180-185, 213-217`).
  - Sellers cannot self-publish (`PUT` strips `"status"` or forces `"draft"`/`"pending_review"` via `POST /publish`), so unreviewed edits do not overwrite `published_snapshot` for public JSON responses.
- **Residual gap:**
  - Live `Property` columns are mutated in-place while `status` remains `"published"`. Any secondary reader that queries `Property` columns directly instead of `published_snapshot` (for example photo URL indexing or admin review diffing) sees the unreviewed edits, and there is no atomic diff between live snapshot and staged draft.
- **Proposed fix (deferred to post-baseline feature work):**
  - Add a `draft_payload` JSON column on `Property`. When `prop.status == "published"`, `PUT /api/properties/{id}` writes edits to `prop.draft_payload` and sets `has_unpublished_changes = True` without mutating the live `Property` columns. On `POST /publish` + admin approval (`PATCH /api/admin/properties/{id}/status` -> `"published"`), apply `draft_payload` onto `Property`, refresh `published_snapshot`, and clear `draft_payload`.

---

## 3. Schema Authority (`AUTO_CREATE_TABLES` & Alembic) (Part C1)

- `AUTO_CREATE_TABLES` defaults to `true` only when `DATABASE_URL` starts with `sqlite`, and `false` for PostgreSQL/production.
- When `false`, neither `Base.metadata.create_all()` (`main.py`, `feature_intelligence.py`) nor `ensure_property_columns()` runs on import/startup; `apps/api/Dockerfile` executes `alembic upgrade head` before `uvicorn`.

---

## 4. Multi-Tab Session Sharing & Optional Idle Timeout (BUG-019)

- **Decision (Intended Behaviour):** Auth tokens (`hi_in_token` and `hi_in_user`) are stored in `localStorage` so opening the application in a new browser tab continues the active session without re-prompting for credentials.
- **UI Safeguard:** Builder, Admin (`AppLayout.tsx`), and Customer (`CustomerLayout.tsx`) headers display `Signed in as <email> - Sign out` so users immediately see which account is active in the current tab.
- **Optional Idle Timeout:** `AuthContext.tsx` supports `VITE_IDLE_TIMEOUT_MINUTES` (default off when unset or `<= 0`). When configured to a positive number of minutes, user inactivity across `mousemove`, `keydown`, `click`, `scroll`, and `touchstart` triggers `logout()`.
