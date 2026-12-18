# QA Round 2 Reproductions (BUG-021, BUG-022, BUG-023)

All three bugs were reproduced with failing tests **before** any production code changes.

## BUG-021: Visible to Buyers and Required to Publish Actions Not Reflecting Correctly
- **Reproducing Test:** `apps/api/tests/test_qa_round2_reproductions.py::test_repro_021_toggling_system_field_required_and_publishing_enforces_publish_gate` (FAILED: `POST /api/properties/{id}/publish` returned `200` instead of `400/422` when `rera_number` was marked `is_required=True` and published).
- **Exact Root Cause:**
  1. `apps/api/app/routers/properties.py:91-166` (`validate_publish_completeness`): checks a **hard-coded** list of 15 system fields and only queries `get_missing_dynamic_required_fields(db, prop)` for `modules_data.dynamic_fields.*`. Toggling `is_required` on any system field in `form_fields` has zero effect on publish validation.
  2. `apps/web/src/utils/builderCompleteness.ts`: similarly hard-codes required checks for system fields instead of reading `is_required` from `activeSchemaSections`.
  3. `apps/web/src/pages/buyer/PropertyDetailPage.tsx`: renders `Property` columns and `modules_data` sections directly without consulting `visible_to_buyers` from `GET /api/form-schema/active` (or stripping hidden fields).

## BUG-022: Newly Added Master Data Fields Not Displayed in Builder Dashboard
- **Reproducing Tests:**
  - `apps/api/tests/test_qa_round2_reproductions.py::test_repro_022_draft_response_exposes_pending_changes_count_before_publish` (FAILED: `KeyError` / missing `pending_changes_count` in `/api/admin/form-schema/draft`).
  - `apps/web/src/__tests__/QaRound2Reproductions.test.tsx::BUG-022` (FAILED: no `"Draft changes not live"` banner rendered).
- **Exact Root Cause:**
  1. Admin CRUD (`POST /api/admin/form-schema/fields`, `PATCH /api/admin/form-schema/fields/{id}`) writes to the **draft** tables (`form_sections`, `form_fields`), whereas Builder reads `GET /api/form-schema/active`, which serves the latest **published** `form_schema_versions` snapshot (`apps/api/app/services/form_schema_service.py`).
  2. `apps/web/src/pages/admin/AdminFormSchemaPage.tsx:335-372` does not display a persistent `"Draft changes not live - Publish to apply"` banner with a pending-changes count when draft differs from the latest published version, so admins assume clicking Save/Update makes the field live immediately.

## BUG-023: Field Status Remains Active After Updating Visibility Settings
- **Reproducing Test:** `apps/web/src/__tests__/QaRound2Reproductions.test.tsx::BUG-023` (FAILED: `Unable to find a label with the text of: /Active \(shown in builder\)/i`).
- **Exact Root Cause:**
  1. `apps/web/src/pages/admin/AdminFormSchemaPage.tsx:730-747`: The Field Editor modal has checkboxes for `Required to publish` (`is_required`) and `Visible to buyers` (`visible_to_buyers`), **but no control for `is_active` (Status)**.
  2. `apps/web/src/pages/admin/AdminFormSchemaPage.tsx:520-539`: The Fields table shows a `STATUS` column (`Active` / `Inactive`) but no `Visible to buyers` column/badge, causing admins to conflate buyer visibility (`visible_to_buyers`) with field active status (`is_active`).
