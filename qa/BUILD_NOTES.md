# Build & Verification Notes

**Date:** 2026-11-27
**Environment:** Windows local workspace (`D:\Ref-Prop`)

## 1. Local Environment & Binary Constraints
- **Docker / WSL2 / PostgreSQL 16:** `docker` and `psql` are not installed on this Windows host, and `wsl -d Ubuntu` fails with `Wsl/Service/CreateInstance/MountDisk/HCS/ERROR_PATH_NOT_FOUND` (missing `ext4.vhdx`). Therefore:
  - `docker compose --profile staging up -d --build` could **not** run locally.
  - PostgreSQL 16 live container tests, `alembic` against PostgreSQL 16, and PostgreSQL `FOR UPDATE SKIP LOCKED` / `to_tsvector` execution against a live Postgres server are **blocked locally** until run on a Docker/Linux host (e.g., OVH server).
- **Tesseract OCR:** Not installed on this Windows host (`pytesseract` raises missing binary), so `scanned_noc.pdf` (image-only PDF) returned `extraction_status: "failed"` with `"No readable text found in PDF (scanned PDF without OCR text layer)"`. `tesseract-ocr` is configured in `backend/Dockerfile` for container builds.

## 2. Live E2E Observations (`qa/live_e2e_results.json`)
- **Empty DB check (5 routes):** `/`, `/directory`, `/dashboard`, `/properties/1`, `/builder` all rendered `0` property cards and `0` banned strings (`ramky`, `dlf cyber city`, `oakridge`, `ratnadeep`, `wipro circle`). Screenshots saved in `qa/screenshots/empty_*.png`.
- **Builder to Listing:** Creating & publishing `Emerald Heights Pune` appeared on `/` and `/properties/1` in `3.74s` with `"Not provided"` shown for empty fields.
- **Documents & Privacy:** Private document download by another user returned `403 Forbidden`. Follow-up Q&A returned citation `cost_sheet_mismatch.pdf` (page `1`).
- **Live LLM Latency & Validation:** During `GET /api/v1/properties/1/feature-intelligence?module=pricing`, the remote LLM endpoint was reachable but timed out (`30.0s`) or failed finding-validator rules on retries, causing the second `after_fi` call after price edit to exceed the 240s HTTP client timeout (`"feature-intelligence freshness error: timed out"`).
- **Existing Tests Preserved:**
  - `backend/tests/test_api.py::test_demo_login` fails (`403 == 200`) because `DEMO_MODE` now defaults to `false`.
  - `backend/tests/test_advisor_pipeline.py::test_map_engine_plausibility_guards` fails because `LOCAL_OSM_POIS` was emptied (`[]`) per fake-data removal.
  - `backend/tests/test_phase3.py` (3 tests: `test_generate_ai_report_deterministic`, `test_ai_report_api_endpoints`, `test_real_llm_evaluation_if_available`) fail because `generate_deterministic_fallback_report` now returns `"AI summary unavailable. Showing plain calculated figures only."` instead of the removed `executive_assessment` narrative.
  - `frontend/src/__tests__/NeighbourhoodCommuteAdvisor.test.tsx` (1 test: `3. My Commute`) fails because `baseDestinations` (`DLF Cyber City` = `31 mins`) was removed from `SectionAIAnalysisVisual.tsx`.

## 3. Link-Extraction Diagnostics & Domain Policy (2026-12-02)
- **Diagnostics Run (`build_fetch_diagnostics`):**
  1. **Failing link (`https://www.99acres.com/mvv-and-gv-the-grand-madhurawada-visakhapatnam-npxid-r402731`)**:
     - `domain_policy`: `"blocked"` (`99acres.com` in `backend/app/config/source_policy.json`)
     - Local NAT64/SSRF check: `status_code=0`, `bytes=0`, `blocked_reason="ssrf_blocked: Blocked resolved non-public IP: 64:ff9b::17de:1fcf"`, `extracted_text_length=0`, `is_js_shell=false`, `embedded_data_present=false`, `timing_ms=181`.
     - Server/IPv4 behavior: HTTP 403 / anti-bot challenge; domain policy enforces `page_not_readable` without auto-fetching or passing URL slugs to the extractor.
  2. **Allowed site 1 (`https://en.wikipedia.org/wiki/Madhurawada`)**:
     - `domain_policy`: `"allow"`
     - `status_code=200`, `bytes=155587`, `content_type="text/html"`, `block_marker_found=false`, `extracted_text_length=6631`, `is_js_shell=false`, `embedded_data_present=true`, `embedded_data_types=["opengraph", "json-ld"]`, `timing_ms=2940`.
  3. **Allowed site 2 (`https://en.wikipedia.org/wiki/Visakhapatnam`)**:
     - `domain_policy`: `"allow"`
     - `status_code=200`, `bytes=1175749`, `content_type="text/html"`, `block_marker_found=false`, `extracted_text_length=85148`, `is_js_shell=false`, `embedded_data_present=true`, `embedded_data_types=["opengraph", "json-ld"]`, `timing_ms=4445`.
- **Domain Policy & Licensing Recommendation:**
  - `backend/app/config/source_policy.json` records per-domain `policy` (`allow` | `user_content_only` | `blocked`), `terms_checked_date`, and `notes`.
  - Major property portals (`99acres.com` as `blocked`; `magicbricks.com`, `housing.com`, `squareyards.com`, `commonfloor.com`, `nobroker.in` as `user_content_only`) remain restricted until a human confirms permission.
  - **Recommendation:** Seek licensed data access / official API partnerships with property portals rather than automated scraping.
- **User-initiated capture (`ALLOW_USER_PAGE_SUBMIT=false`):** Optional browser action that sends the text of a page the user is viewing; gated off by default until legal sign-off.
