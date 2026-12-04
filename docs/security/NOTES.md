# Phase 1A Security Notes (Proxy & Deployment)

## 1. Reverse Proxy Client IP Forwarding (`X-Forwarded-For` & `TRUSTED_PROXY_COUNT`)

Behind `frontend/nginx.conf`, every HTTP request from external browsers arrives at the FastAPI `backend` container from the `nginx` container's internal Docker IP.

- **Current impact (`TRUSTED_PROXY_COUNT=0`):** `get_client_ip()` in `backend/app/services/rate_limiter.py` ignores `X-Forwarded-For` and uses `request.client.host`. Consequently, all users behind nginx share a **single rate-limit and anonymous LLM daily budget bucket** per deployment.
- **Why `TRUSTED_PROXY_COUNT` defaults to `0`:** Trusting `X-Forwarded-For` unconditionally allows any client to spoof its IP. `TRUSTED_PROXY_COUNT` must match the exact number of trusted reverse proxies in front of FastAPI.

### Required Phase 1B Configuration
1. **In `frontend/nginx.conf`** (already present on `/api/` and `/uploads/`, verify on all proxied locations):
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
