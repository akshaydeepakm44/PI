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
