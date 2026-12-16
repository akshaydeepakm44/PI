# 03 — Builder Rendering Architecture

## 1. `apps/web/src/pages/seller/BuilderPage.tsx` (Hard-Coded vs Generic)

### A. State & Hydration (100% Hard-Coded per Field)
- **Individual `useState` hooks:** `Project Info 1` (`L96-166`), `Project Info 2` (`L171-243`), `Unit Level Info` (`L248-256`).
- **`localStorage` draft persistence:** Hard-coded serialization/hydration (`L817-1029`).
- **Property load mapping (`handleSelectProperty`):** Hard-coded field-by-field unpacking (`L689-777`).
- **Summary data adapter (`buildSummaryPropertyData`):** Maps local state into `PropertyOut` (`L375-425`).

### B. Sidebar Navigation (Hard-Coded)
- Lines `1278-1451` hard-code 3 collapsible groups + `Props Listed`:
  - `project_info_1`: `project`, `scale_density`, `status_ownership`, `phases`, `blocks`, `pricing`, `media`, `neighborhood`, `summary` (`L1280-1333`).
  - `project_info_2`: `open_space`, `indoor_amenities`, `master_plan_areas`, `sustainability`, `outdoor_amenities`, `cycling`, `safety_security` (`L1336-1387`).
  - `unit_level_info`: `unit_configuration` (`L1390-1425`).
  - `props_listed`: displays `existingProperties.length` badge (`L1428-1450`).
- `navigateToSection(sectionId)` (`L305-331`) hard-codes the mapping from `builderCompleteness.ts` section IDs to sidebar group + `activeSubItem`.

### C. Completion Ticks & Missing-Field Counts
- **Missing-field counts:** `completeness` memo (`L333-362`) calls `evaluateBuilderCompleteness(...)` (`apps/web/src/utils/builderCompleteness.ts:41-108`), which hard-codes all required field checks (`L47-95`) and reads `totalRequired` from `builderSchema.json` (`L97`).
- **Header pill & checklist:** Renders `{completeness.missing.length} missing ({completeness.completedCount}/{completeness.totalRequired})` (`L1161-1175`) and toggles `showMissingChecklist` (`L1214-1235`), where clicking a missing chip calls `navigateToSection(m.section)`.
- **Sidebar completion ticks:** `isSectionComplete(subId)` (`L1031-1047`) mixes `completeness.missing` checks (for required sections) with hard-coded boolean checks on local state (for optional sections). Rendered as `<CheckCircle>` in Groups 1 & 2 (`L1322-1324`, `L1376-1378`); Group 3 (`unit_configuration`, `L1410-1422`) omits the tick.

### D. Workspace Form Rendering (100% Hard-Coded)
- Every form screen is an `activeSubItem === '...'` JSX branch: `props_listed` (`1462`), `project` (`1557`), `scale_density` (`1734`), `status_ownership` (`1795`), `phases` (`1966`), `blocks` (`2152`), `pricing` (`2352`), `media` (`2561`), `neighborhood` (`2672`), `open_space` (`3002`), `indoor_amenities` (`3160`), `sustainability` (`3265`), `master_plan_areas` (`3339`), `unit_configuration` (`3435`), `outdoor_amenities` (`3697`), `cycling` (`3792`), `safety_security` (`3897`).

---

## 2. `BuilderSummaryView.tsx` & `BuilderReviewPage.tsx` (Partially Schema-Driven)

### A. Generic / Registry-Driven Parts (`BuilderSummaryView.tsx`)
- Iterates `SUMMARY_SECTIONS` (`builderFieldRegistry.ts:14-31`) at `L108-272`.
- Renders completeness bar (`completedCount`/`totalRequired`, `percent%`) and clickable missing-field chips (`L75-104`).
- Computes section status badge (`Complete` / `Incomplete (N missing)` / `Optional`) from `sec.required` + `completeness.missing` (`L110-115`).
- Generic 2-column grid iterates `BUILDER_FIELD_REGISTRY.filter(f => f.section === sec.id)` and calls `f.getValue(propertyData)` (`L143-153`).

### B. Hard-Coded Parts (`BuilderSummaryView.tsx` & `BuilderReviewPage.tsx`)
- `BuilderSummaryView.tsx` hard-codes a privacy banner for `status_ownership` (`L125-129`) and custom detail tables for `phases` (`156-179`), `blocks` (`181-206`), `unit_configuration` (`208-221`), `media` (`223-232`), `neighborhood` (`234-261`), and `documents` (`263-269`).
- `BuilderReviewPage.tsx` (`L27-54`) hard-codes field mapping into `evaluateBuilderCompleteness(...)` with fallback `totalRequired: 19` (`L29`), and `onEditSection` (`L100`) navigates to `/builder` without passing the target section.

---

## 3. What Must Change to Render From a DB Schema
1. **Replace per-field `useState` hooks** in `BuilderPage.tsx` with a single `values: Record<string, any>` state (plus `coreValues` vs `modules_data.dynamic_fields` or unified key-path mapping) driven by `GET /api/form-schema/active`.
2. **Build a generic `<DynamicFieldRenderer />`** supporting all target types (`text`, `email`, `number`, `area`, `select`, `date`, `image`, `radio`, `multi-select`, plus custom composite widgets for `map_pin`, `towers_table`, `unit_configurations_table`, `neighborhood_points_table`).
3. **Replace hard-coded sidebar groups, `isSectionComplete`, and `evaluateBuilderCompleteness`** with generic functions that iterate active `form_sections` + `form_fields` ordered by `sort_order`.
4. **Update `BuilderSummaryView.tsx`** to read active `form_sections` / `form_fields` (with `visibility` flag) instead of static `SUMMARY_SECTIONS` / `BUILDER_FIELD_REGISTRY`.
