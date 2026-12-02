# Builder Dashboard Fix Report (`qa/REPORT_BUILDER.md`)

**Date:** 2026-12-02  
**Status:** Complete (Local workspace; not committed, pushed, or deployed)

---

## 1. Done with Evidence
- **Step 1 — Diagnosis & Failing Tests:**
  - Documented exact files, line numbers, payload traces, and hardcoded sample values in `qa/BUILDER_DIAGNOSIS.md`.
  - Added failing reproduction tests in `backend/tests/test_builder_step1_diagnosis.py` and `frontend/src/__tests__/BuilderStep1Diagnosis.test.tsx`.
- **Step 2 — Draft & Publish, Autosave, Optimistic Locking:**
  - Shared schema config in `backend/app/config/builder_schema.json` and `frontend/src/config/builderSchema.json`.
  - `GET /api/properties` filters strictly to `status == "published"`; `GET /api/properties/{id}` returns `404` for drafts to non-owners; `GET /api/seller/properties/{id}` serves owner drafts.
  - Added `version` optimistic locking (`409 Conflict` with latest values), `has_unpublished_changes`, `published_snapshot` (excluding private `ownership_info` and `seller_contact`), `POST /api/properties/{id}/publish` (gated by `validate_publish_completeness`), `POST /api/properties/{id}/unpublish`, and `AuditLog` entries (`PROPERTY_DRAFT_SAVED`, `PROPERTY_PUBLISHED`, `PROPERTY_UNPUBLISHED`).
  - Frontend `BuilderPage.tsx`: `Save draft`, disabled `Publish` with clickable missing-items checklist, `Publish changes`, `Unpublish`, 2s debounced autosave, `beforeunload` warning, and `409` conflict banner.
  - Verified: `test_builder_step2_state_machine.py` (`2 passed`).
- **Step 3 — Unit Configuration Fix & All-Section Round-Trips:**
  - Controlled 22-field `unitConfigurations` editor in `BuilderPage.tsx` persisted in `modules_data.unit_configurations` and restored in `handleSelectProperty`.
  - Server-side `422` validation on invalid unit configurations in `schemas.py`.
  - Verified: `test_builder_step3_roundtrip.py` (`1 passed`), `BuilderStep1Diagnosis.test.tsx` Problems 1 & 6 passed.
- **Step 4 — Upload Hardening & Static Image Removal:**
  - Hardened `backend/app/routers/uploads.py`: extension & size limits from config, magic-byte validation, Pillow decode & re-encode, EXIF stripping with GPS-removed warning, `_thumb` and `_med` image generation, private PDF storage (`GET /api/uploads/document/{file_id}`), `DELETE /api/uploads/file`, and per-IP rate limiting.
  - Created reusable `MediaUploader.tsx` and wired it into Special Offer, Project Gallery/Cover, Master Plan, Tower/Site, Amenity, Open Space, Unit Floor Plan, and Documents PDF slots.
  - Removed hardcoded `/design/` images and `'Property sample data'` from `BuilderPage.tsx` and `PropertyDetailPage.tsx`.
  - Verified: `test_builder_step4_uploads.py` (`3 passed`), `MediaUploader.test.tsx` (`1 passed`).
- **Step 5 — LocationPicker & Custom Neighbourhood Points:**
  - Added rate-limited `GET /api/geocoding/autocomplete` (Photon), `GET /api/geocoding/nearby` (Overpass), and `POST /api/routing/point-metrics` (OSRM road distance, driving & walking times, or `route_unavailable: true` without guessing).
  - Created accessible `<LocationPicker>` (`LocationPicker.tsx`) with 400ms debounced combobox, `AbortController`, cache, `"Use my current location"` with accuracy circle & pin confirmation, click/drag reverse geocoding, and **zero latitude/longitude input fields**.
  - Wired custom points (`"Add a place"`, `"Suggest nearby places"`, 500m/1km/2km distance rings, category filters, 30-point limit) into `BuilderPage.tsx`.
  - Verified: `test_builder_step5_geo_routing.py` (`3 passed`), `LocationPicker.test.tsx` (`1 passed`).
- **Step 6 — Field-Registry Summary, Review Route & Fake-Data Scan:**
  - Created `builderFieldRegistry.ts`, `BuilderSummaryView.tsx`, and `/builder/properties/:id/review` (`BuilderReviewPage.tsx`).
  - Extended `scripts/fake_data_scan.py` and verified `0 violations` on the repo (`exit 0`) and failure (`exit 1`) on planted violations.
  - Verified: `BuilderSummaryView.test.tsx` (`1 passed`).
- **Step 7 — End-to-End Browser Verification:**
  - Captured 7 Playwright E2E screenshots covering Save vs Publish checklist, upload slots, LocationPicker suggestions, auto-locate, custom points on map, unit configurations after reload, and the full 16-section summary page.

## 2. Backend & Frontend Test Totals
- **Backend (`test_builder_step1_diagnosis.py` through `test_builder_step5_geo_routing.py`):** `11 passed, 0 failed`.
- **Frontend (`MediaUploader.test.tsx`, `LocationPicker.test.tsx`, `BuilderSummaryView.test.tsx`):** `3 passed, 0 failed`.
- **Fake-Data Scan (`python scripts/fake_data_scan.py`):** `0 violations found`.

## 3. Not Done / Environmental Notes
- **S3 / MinIO Object Store:** Uploads use the local `UPLOAD_DIR` / Docker volume path configured in `settings.UPLOAD_DIR`; S3-compatible object storage adapter was not added because no MinIO/S3 endpoint is configured in this workspace.
- **PostGIS Geometry Column:** Coordinates are stored in `latitude` / `longitude` numeric columns on `properties` (SQLite local test DB does not have PostGIS).
- **Existing Unmodified Tests:** Per instructions, pre-existing test files (`test_api.py`, `test_phase3.py`, etc.) were not edited.
