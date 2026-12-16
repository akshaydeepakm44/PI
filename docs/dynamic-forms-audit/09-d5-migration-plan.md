# 09 — Stage D5 Migration Plan (Remaining Builder Sections)

## 1. What Stage D5 Proved
The `sustainability` section in `apps/web/src/pages/seller/BuilderPage.tsx` now renders its 4 system fields (`rainwater`, `solar_power`, `stp`, `ev_charging`) from `activeSchemaSections` (`GET /api/form-schema/active`) while preserving exact storage keys in `modules_data.sustainability.{rainwater, solarPower, stp, evCharging}` and falling back cleanly when offline.

---

## 2. What Must Change to Migrate the Remaining Sections

### A. Simple Scalar / Key-Value Sections (Low-Medium Effort)
Sections: `safety_security`, `master_plan_areas`, `open_space`, `cycling`, `scale_density`, `status_ownership`, `contact`, `project`.
1. **Unify `localStorage` draft & `useState` hooks:** Replace individual `useState` variables in `BuilderPage.tsx` with a keyed `formValues` store indexed by `storage_target` (`column:<col>` or `modules_data.<path>`).
2. **Storage-target adapter:** Write a bidirectional mapper (`readByStorageTarget(property, target)` / `writeByStorageTarget(payload, target, value)`) so schema-driven inputs read/write existing `Property` columns (`acreage`, `unit_count`, `construction_status`, `possession_date`, `rera_number`, `usp`, `overview`) and nested `modules_data` paths (`pricing_breakdown.*`, `safety.*`, `status_ownership.*`, `contact.*`) without breaking any existing consumer.
3. **Unify `evaluateBuilderCompleteness` & `validate_publish_completeness`:** Replace the remaining 15 hard-coded checks in `builderCompleteness.ts` and `properties.py:91-162` with schema-driven checks reading `is_required`, `storage_target`, and `validation` from `form_fields`.

### B. Composite System Sections (Keep Dedicated Widgets)
Sections: `project_location` (`LocationPicker`), `blocks` (`towers` table), `unit_configuration` (`unit_configurations` table), `phases` (`phases` table), `neighborhood` (`neighborhood_points` table), `media` (`MediaUploader`), `documents`, `amenities` (`outdoor_amenities` / `indoor_amenities` cards), `pricing` (`pricing_breakdown` calculator).
1. Keep these as **system widget renderers** keyed by `section_key` / `field_type` (`map_pin`, `table`, `image`, `file`), while allowing admins to rename section titles, reorder sections, toggle optional sections, and attach additional custom fields via `<DynamicFields />`.
2. Update `BuilderSummaryView.tsx` to read section titles/order from `activeSchemaSections` instead of static `SUMMARY_SECTIONS`.
