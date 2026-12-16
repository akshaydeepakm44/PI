# 04 — Save Payload, Validation & Conflict Handling

## 1. Payload Built on Save (`BuilderPage.tsx:443-625`)
`buildPayload(overrideModules?)` (`apps/web/src/pages/seller/BuilderPage.tsx:443-528`) constructs:
- **Top-level keys:** `name`, `property_type`, `state` (`'India'`), `district`, `city`, `locality`, `address`, `latitude`, `longitude`, `area`, `area_unit`, `asking_price` (`derivedAskingPrice`), `total_price`, `description`, `seller_name`, `seller_contact`, `floors`, `towers`, `unit_count`, `possession_date`, `construction_status`, `rera_number`, `survey_number`, `usp`, `overview`, `acreage`, `photos`, `documents`, `site_plan_url`, `brochure_url`, `status`, `version`.
- **`modules_data` keys:** `pricing_basis`, `pricing_breakdown` (`pricing_basis`, `base_rate`, `floor_rise`, `facing_premium_dir`, `facing_premium_price`, `view_premium_type`, `view_premium_price`, `car_parking_type`, `car_parking_price`, `corpus_fund_basis`, `corpus_fund_amount`, `fsi_used`, `maintenance_deposit`), `phases`, `towers`, `unit_configurations`, `master_plan`, `master_plan_areas`, `open_space`, `offers`, `media_slots`, `outdoor_amenities`, `indoor_amenities`, `cycling_infrastructure`, `safety`, `sustainability`, `status_ownership`, `neighborhood_points`, `contact`, plus `...(overrideModules || {})`.
- **`handleSave` (`L530-625`):** First save (`!savedPropertyIdRef.current`) forces `status = 'draft'` and calls `POST /api/properties` (`L557`). Subsequent saves call `PUT /api/properties/${propId}` (`L563`) with `version = versionRef.current`. Autosave debounces 2000ms on `isDirty` (`L627-636`).

---

## 2. Backend `POST` / `PUT` Schemas & Endpoints (`properties.py`, `schemas.py`)
- Note: `apps/api/app/routers/builder.py:44-212` only serves `/builder/dashboard`, `/builder/application*`, and `GET /builder/properties`. All property writes live in `apps/api/app/routers/properties.py`.
- **`POST /properties` (`create_property`, `properties.py:280-360`):**
  - Accepts `schemas.PropertyCreate` (`schemas.py:215-216`, inheriting `PropertyBase` `L133-213`).
  - Explicitly constructs `models.Property(...)` (`L288-331`) and **omits `modules_data`, `rera_number`, `usp`, `overview`, and `acreage`**. Non-admin `status` is forced to `"draft"` (`L329`).
- **`PUT /properties/{property_id}` (`update_property`, `properties.py:363-456`):**
  - Accepts `schemas.PropertyUpdate` (`schemas.py:218-264`), where all fields are `Optional[...]`, including `acreage`, `rera_number`, `usp`, `overview`, `ownership_info`, `modules_data`, `version`.
  - Uses `prop_in.model_dump(exclude_unset=True)` (`L378`) and applies `setattr(prop, field, value)` (`L411-412`).
  - Non-admin sellers cannot change `status` via `PUT` (`L394`; `suspended` transitions return `403` at `L390-393`).
  - If `prop.status == "published"`, edits preserve `published_snapshot` via `_snapshot_property` (`L76-88`, which strips `seller_contact` and private `status_ownership` keys) and set `has_unpublished_changes = True` (`L399-403`).

---

## 3. Server-Side Validation & Publish Completeness
1. **Unit configuration validator (`schemas.py:187-213, 261-264`):** `validate_modules_data_units` / `validate_update_modules_data_units` enforce that `modules_data["unit_configurations"]` is a `list` of `dict`s and any non-empty `area` / `price` is a positive number (returns HTTP 422).
2. **Coordinate bounds (`schemas.py:142-143, 226-227`):** `latitude` ∈ `[-90, 90]`, `longitude` ∈ `[-180, 180]`.
3. **Publish gate (`validate_publish_completeness(prop)`, `properties.py:91-162`):**
   - Called only in `POST /properties/{property_id}/publish` (`L482`), returning HTTP 422 `{"message": ..., "missing": missing}` (`L483-487`).
   - Hard-codes checks for all 19 required items: `name`, `seller_name != "Builder"`, `property_type`, non-zero `latitude`/`longitude`, `city != "Not specified"`, `locality != "Not specified"`, `acreage > 0`, `unit_count > 0`, `construction_status != "Not provided"`, `possession_date != "Not provided"`, `towers` (`>= 1` with `floors > 0` & `unitsPerFloor > 0`), `unit_configurations` (`>= 1` with `bhk`, `area > 0`, `area_type`, `price > 0`), `pricing_basis`, `base_rate > 0`, `photos >= 1`, `contact_name`, `contact_channel != "contact@builder.local"`.

---

## 4. Versioning & 409 Conflict Handling
- Server increments `prop.version = (prop.version or 1) + 1` on `PUT` (`properties.py:414`), `publish` (`L495`), and `unpublish` (`L531`).
- `PUT` (`L379-386`) and `publish` (`L474-480`) reject stale `version` with `409 Conflict` containing `detail={"message": ..., "latest": PropertyOut}`.
- Frontend (`BuilderPage.tsx:604-611, 1193-1212`) catches 409, clears `isDirty`, stops autosave, and shows `conflict-warning-banner` with "Load latest values".

---

## 5. Behavior for Unknown Field Keys
- **Top-level keys:** `PropertyBase` and `PropertyUpdate` use Pydantic v2 default `extra="ignore"`. Unknown top-level keys in `POST`/`PUT` are **silently dropped** before reaching `update_data`.
- **`modules_data` keys:** Typed as `Optional[Dict[str, Any]] = None` (`schemas.py:181, 253`). Unknown keys inside `modules_data` are **dropped on `POST`** (since `create_property` omits `modules_data`), but **accepted and persisted as JSON on `PUT`** (`properties.py:412`). However, they are stripped from AI packets by `filter_by_allow_list` (`packet_builder.py:36-117`) and ignored by `PropertyDetailPage.tsx`.
