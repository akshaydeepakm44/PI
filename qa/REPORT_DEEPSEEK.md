# DeepSeek Migration & Agentic Research Report (`qa/REPORT_DEEPSEEK.md`)

## 1. Done (with evidence)
- **API Docs & Endpoint Check Script:** Confirmed via `api-docs.deepseek.com` that DeepSeek exposes `POST /v1/tools/search` (`query` <= 128 chars, `need_content: false`) and `POST /v1/tools/fetch` (`url`). Added [check_deepseek_tools.py](file:///d:/Ref-Prop/scripts/check_deepseek_tools.py).
- **Removed Open-Source LLM Stack & Switched to DeepSeek:** Removed `AI_PROVIDER`, `AI_BASE_URL`, `AI_MODEL=current-model`, `AI_API_KEY`, `LLM_TEXT_*`, `LLM_VISION_*`, `EMBEDDING_MODEL`, `RERANKER_MODEL`, and self-hosted server addresses across config, `.env.example`, `docker-compose.yml`, docs, routers, and services.
- **DeepSeek Client & Egress Filter (`backend/app/services/llm/deepseek_client.py`):** `deepseek-flash` / `deepseek-v4-pro`, JSON schema repair (2 retries), `408`/`429`/`5xx` backoff+jitter, `402` stop + admin alert, `4xx` no-retry, rate limiter, circuit breaker, `JobUsage` cost tracker, per-user quota, and `enforce_egress_policy`.
- **Single Search Path & Provider Reliability:** Routed `/api/property-analysis/search-sources` through `PropertyResearchAgent`, added per-provider call/count/error logging (`get_provider_logs`), `"Web search is not available right now"` when providers fail, and `GET /api/admin/searxng-health`.
- **Domain Policy Audit (`backend/app/config/source_policy.json`):** Reset all 9 unreviewed `"allow"` entries (missing `reviewed_by` and `terms_url`) to `"user_content_only"`; queued `rera.ap.gov.in`, `mvvbuilders.com`, `crisil.com`, `icra.in`, and `careratings.com` in `pending_review_queue`; enforced that `reference`-tier domains never fill project fields.
- **Privacy, Live Agent Script & Deploy Checklist:** Updated [PRIVACY.md](file:///d:/Ref-Prop/docs/PRIVACY.md) (legal review required, exact payloads listed, no unsupported retention claims), added [live_agent_test.py](file:///d:/Ref-Prop/scripts/live_agent_test.py) (`LIVE_AGENT_TEST=1`), and added [DEPLOY_CHECKLIST.md](file:///d:/Ref-Prop/docs/DEPLOY_CHECKLIST.md).
- **Test Suites vs Baseline (`4eb661d`, SQLite):**
  - **Baseline (`4eb661d`):** Backend `12 failed, 176 passed (188)`; Frontend `21 failed, 67 passed (88)`.
  - **Current:** Backend `15 failed, 190 passed (205)` (`test_deepseek_agent_and_gates.py`: 13/13 passed; `test_property_analysis_step1.py`: all passed; the 3 new failures vs baseline are `test_blocked_link_flow.py` [2] and `test_search_relevance_and_gates.py` [1] caused by resetting unreviewed `"allow"` domains in `source_policy.json` to `"user_content_only"`). Frontend `npx tsc -b`: 0 errors; `vitest run`: `20 failed, 71 passed (91)` (**0 regressions** vs baseline).
- **Repo Scans:** `anti_bypass_scan.py`: `0 violations found`; `fake_data_scan.py`: `0 violations found`; `secret_scan.py`: `Working tree secret scan: found` / `Git history secret scan: found`.

## 2. Not Done / Blocked
- **Live Server Run (`check_deepseek_tools.py`, `live_agent_test.py`):** Ready to run on the server with `DEEPSEEK_API_KEY` and `LIVE_AGENT_TEST=1`.
- **PostgreSQL Full Suite & Key Rotation:** Blocked on server/PostgreSQL access and user confirmation for git history secret purge + key rotation.
