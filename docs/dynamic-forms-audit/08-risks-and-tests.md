# 08 — Risks, Static-Schema Test Dependencies & Test Plan

## 1. Security & Data-Loss Risks
1. **XSS / HTML injection in admin-edited labels, tooltips & options:** React auto-escapes JSX text, but any `dangerouslySetInnerHTML`, Leaflet `bindPopup(...)` string interpolation (`PropertyMap.tsx:339-362`), or email/PDF template rendering must HTML-escape `label`, `tooltip`, and `option_label`. Reject `<script` / HTML tags on admin write.
2. **Mass assignment & privilege escalation:**
   - `BuilderPage` save endpoints (`PUT /properties/{id}`) must **reject** writes to `admin_only` fields or `is_system` protected keys from non-admin users, and validate `modules_data.dynamic_fields` keys against active `form_fields`.
   - `field_key` must match `^[a-z][a-z0-9_]{1,63}$` and never collide with reserved `Property` columns (`id`, `seller_id`, `status`, `version`, `published_snapshot`, `is_verified`).
3. **Oversized options / payload DoS:** Cap options per field (e.g. max 100 options, max 150 chars/label), max `modules_data` JSON size, and max `validation_rules` depth.
4. **Data-loss risks:**
   - Renaming `field_key` would orphan existing values in `Property` / `modules_data` → enforce `field_key` immutability after creation.
   - Hard-deleting a field/option would break historical property display → enforce soft-delete (`is_active = false`) and preserve `published_snapshot`.
   - Turning a field `is_required = true` after properties are already `published` → only enforce new required fields on next `publish` or show a warning in `AdminListingsPage`.

---

## 2. Existing Tests Depending on Static Schema
- **Backend (`apps/api/tests/`):**
  - `test_builder_step2_state_machine.py:77-81` (`test_shared_builder_schema_matches_backend_and_frontend`): asserts `builder_schema.json == builderSchema.json`.
  - `test_builder_step2_state_machine.py:46-144`: hard-codes the 19 required fields for `validate_publish_completeness` 422 and `published_snapshot`.
  - `test_builder_step3_roundtrip.py:45-161`: asserts exact `modules_data` key structure round-trips via `PUT` + `GET`.
  - `test_builder_step1_diagnosis.py:68-87`: tests `unit_configurations` negative number validation.
- **Frontend (`apps/web/src/__tests__/`):**
  - `BuilderSummaryView.test.tsx:6,43,50-57`: imports `BUILDER_FIELD_REGISTRY` / `SUMMARY_SECTIONS` directly and asserts `totalRequired: 19` and all `summary-section-*` IDs.
  - `BuilderStep1Diagnosis.test.tsx:28-73`: depends on static labels/placeholders (`"Publish Listing"`, `"Scale & Density"`, `"e.g., Sunshine Residency"`, `"Save Unit Configuration"`).
  - `BuilderDraftPersistence.test.tsx:28-59`: depends on static placeholders (`/Sunshine Residency/i`, `/e\.g\. Hyderabad/i`).

---

## 3. Test Plan for Dynamic Forms Implementation
1. **Migration & Seed tests:** Verify Alembic upgrade creates all 4 tables + `properties.form_schema_version`, seeds all existing 16 sections & fields idempotently, and leaves existing `Property` rows intact.
2. **Auth & Security tests (Endpoint Matrix):**
   - Non-admin (buyer, builder, unauthenticated) calling `POST/PATCH/PUT` `/api/admin/form-schema/*` receives `401`/`403`.
   - `GET /api/form-schema/active` never leaks `admin_only` fields to public/builder callers.
   - Invalid `field_key`, HTML/script in labels, or >100 options rejected with `422`.
3. **Dynamic Validation & Publish Gate tests:**
   - Toggling a field `is_active = false` removes it from `validate_publish_completeness` 422 missing list without deleting stored values.
   - Adding a new `is_required = true` field blocks `POST /properties/{id}/publish` with 422 until supplied, then succeeds once saved in `modules_data.dynamic_fields`.
4. **AI Role Tag & `packet_builder` tests:**
   - Fields tagged `excluded_pii` / `excluded_private` never appear in `packet_builder` output.
   - Fields tagged e.g. `unit_pricing` or `sustainability` appear in `packet.tagged_fields` with label & value.
5. **Frontend Rendering tests (Vitest):**
   - Mock `GET /api/form-schema/active` with custom sections/fields of all 9 types (`text`, `email`, `number`, `area`, `select`, `date`, `image`, `radio`, `multi-select`), verify dynamic rendering, tooltip display, reorder order, and round-trip save payload.
