# 05 — Buyer, AI & Admin Consumers of Builder Fields

## 1. Buyer Frontend Consumers
- **`apps/web/src/pages/buyer/PropertyDetailPage.tsx`:** Reads hard-coded `property.*` columns (`id`, `name`, `rera_number`, `survey_number`, `area`, `area_unit`, `locality`, `city`, `seller_name`, `asking_price`, `construction_status`, `possession_date`, `unit_count`, `floors`, `towers`, `acreage`, `site_plan_url`, `brochure_url`, `documents`, `overview`, `description`, `amenities`, `latitude`, `longitude`, `green_certification_stage`, `fire_noc_type`, `fire_noc_date`, `photos`) and hard-coded `property.modules_data.*` paths (`unit_configurations` / `configurations`, `indoor_amenities`, `outdoor_amenities`, `neighborhood_points`, `neighbourhood_places`, `commute_places`, `commute_hubs`, `sustainability`, `safety`, `master_plan`, `media_slots`, `pricing_breakdown`, `open_space`, `master_plan_areas`, `phases`, `towers`, `offers`, `liveability_ratings`, `cycling_infrastructure`).
- **`apps/web/src/pages/customer/CustomerPropertyDetailPage.tsx:248-283`:** Reads `modules_data.{unit_configurations, neighborhood_points, outdoor_amenities, indoor_amenities, sustainability, safety, cycling_infrastructure}` and `Property` columns.
- **`CustomerPropertyCard.tsx:24-25`, `CustomerPropertiesPage.tsx:135-136`, `DirectoryPage.tsx:109-110`:** Read `modules_data.unit_configurations`.
- **`ComparePropertiesPage.tsx`:** Reads `Property` columns (`id`, `name`, `locality`, `asking_price`, `property_type`, `photos`) — does **not** read `modules_data`.

---

## 2. Backend AI, Engines & Validator Consumers
- **`apps/api/app/services/packet_builder.py`:**
  - `filter_by_allow_list` (`L36-117`) strictly filters top-level fields against `ALLOWED_PROPERTY_FIELDS` (`L36-71`) and `modules_data` keys against `ALLOWED_MODULES_DATA_KEYS` (`L73-93`), stripping keys containing `owner`, `seller`, `pan`, `aadhaar`, `bank`, `contact`, `phone`, `email` (`L107-108`).
  - **Existing key mismatch:** `unit_configurations` is in `ALLOWED_MODULES_DATA_KEYS` (`L75`), but `build_calculation_packet` (`L251`) reads `md.get("configurations")` without falling back to `unit_configurations`. Likewise `green_certification_stage`, `fire_noc_type`, `fire_noc_date`, and `possession_date` are read at `L603-627` despite missing from `ALLOWED_PROPERTY_FIELDS`.
- **Engines (`apps/api/app/services/engines/` & `calculators/`):**
  - `standout_engine.py:38-156`, `market/peer_engine.py:37-105`, `advisor_pipeline.py:83-236`, `pricing_engine.py`, `spatial_engine.py`, `commute_engine.py`, `world/map_engine.py`, `world/surroundings_engine.py`, `calculators/module_intelligence.py`, `calculators/pricing.py` all read specific `Property` columns and `modules_data.*` keys.
- **`apps/api/app/services/finding_validator.py`:**
  - Validates LLM findings against the generated `packet` (`results`, `data_gaps`, `metadata`, `place_id`/`claim_id` grounding at `L373-785`), rather than reading `Property` directly.
- **`apps/api/app/services/comparator.py:31-85`:**
  - Uses `build_property_evidence_layer` and `Property` columns (`id`, `name`, `locality`, `property_type`, `asking_price`, `total_price`, `area`, `area_unit`, `construction_status`); does not read `modules_data`.

---

## 3. Impact Analysis: Rename, Deactivate, or Add a Field

| Change | Buyer Pages Impact | AI Pipeline Impact | Save / Publish Impact |
|---|---|---|---|
| **Rename a key** | `PropertyDetailPage.tsx` / `CustomerPropertyDetailPage.tsx` silently render `"Not provided"` / empty sections for the renamed key. | `filter_by_allow_list` drops the new key; engines emit `data_gaps` or fall back to defaults. | `validate_publish_completeness` (`properties.py:91-162`) blocks publish with 422 if a required key is renamed. |
| **Deactivate a field** | Optional fields gracefully show `"Not provided"` / omitted cards. | `packet_builder` emits `data_gaps`; `finding_validator.py:680-685` blocks findings referencing those gap fields. | If a field still required in `validate_publish_completeness` is toggled off in the form, builders are blocked from publishing (422). |
| **Add a new field** | **Invisible** on `PropertyDetailPage.tsx` unless a generic dynamic-field section/renderer is added. | **Dropped** by `filter_by_allow_list` (`packet_builder.py:36-93`) and ignored by `build_calculation_packet` unless wired by `ai_role_tag` or allow-listed. | Persisted in `modules_data` on `PUT` (dropped on `POST` unless `create_property` saves `modules_data` / `dynamic_fields`). |
