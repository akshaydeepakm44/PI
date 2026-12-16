# 07 — Database-Driven Dynamic Form Design Proposal

## 1. Proposed Database Tables

### A. `form_sections`
| Column | Type | Notes |
|---|---|---|
| `id` | `Integer` PK | Auto-increment |
| `section_key` | `String(64)` UNIQUE NOT NULL | Stable slug (e.g. `project`, `scale_density`, `custom_legal`) |
| `title` | `String(120)` NOT NULL | Admin-editable display title |
| `description` | `Text` NULL | Optional section subtitle |
| `group_name` | `String(64)` NOT NULL | e.g. `project_info_1`, `project_info_2`, `unit_level_info` |
| `sort_order` | `Integer` NOT NULL DEFAULT 0 | Controls sidebar & form order |
| `is_active` | `Boolean` NOT NULL DEFAULT true | Soft toggle (never hard-delete if referenced) |
| `is_system` | `Boolean` NOT NULL DEFAULT false | Protects core sections from deletion |
| `created_at` / `updated_at` | `DateTime` | Audit timestamps |

### B. `form_fields`
| Column | Type | Notes |
|---|---|---|
| `id` | `Integer` PK | Auto-increment |
| `section_id` | `Integer` FK → `form_sections.id` | Section membership |
| `field_key` | `String(100)` UNIQUE NOT NULL | **Immutable** storage key after creation (prevents data loss) |
| `label` | `String(150)` NOT NULL | Admin-editable display label |
| `field_type` | `String(32)` NOT NULL | `text`, `email`, `number`, `area`, `select`, `date`, `image`, `radio`, `multi_select`, `textarea`, `map_pin`, `table` |
| `tooltip` | `Text` NULL | Help text / tooltip shown to builders |
| `placeholder` | `String(200)` NULL | Optional input placeholder |
| `is_required` | `Boolean` NOT NULL DEFAULT false | Enforced by dynamic publish completeness |
| `is_active` | `Boolean` NOT NULL DEFAULT true | Soft on/off toggle |
| `is_system` | `Boolean` NOT NULL DEFAULT false | Protects core `Property` column fields |
| `visibility` | `String(32)` NOT NULL DEFAULT `'public'` | `'public'` \| `'builder_private'` \| `'admin_only'` |
| `storage_target` | `String(128)` NOT NULL | e.g. `column:name` or `modules_data:dynamic_fields.<key>` |
| `ai_role_tag` | `String(64)` NULL | Semantic tag for `packet_builder.py` (see §5) |
| `validation_rules` | `JSON` NULL | e.g. `{"min": 0, "max_length": 500, "pattern": "..."}` |
| `sort_order` | `Integer` NOT NULL DEFAULT 0 | Drag-and-drop ordering within section |
| `created_at` / `updated_at` | `DateTime` | Audit timestamps |

### C. `form_field_options`
| Column | Type | Notes |
|---|---|---|
| `id` | `Integer` PK | Auto-increment |
| `field_id` | `Integer` FK → `form_fields.id` ON DELETE CASCADE | Parent `select` / `radio` / `multi_select` field |
| `option_value` | `String(100)` NOT NULL | Stable stored value |
| `option_label` | `String(150)` NOT NULL | Admin-editable display label |
| `sort_order` | `Integer` NOT NULL DEFAULT 0 | Option ordering |
| `is_active` | `Boolean` NOT NULL DEFAULT true | Soft toggle without breaking historical values |

### D. `form_schema_versions`
| Column | Type | Notes |
|---|---|---|
| `id` | `Integer` PK | Auto-increment |
| `version_number` | `Integer` UNIQUE NOT NULL | Monotonic integer (`1, 2, 3...`) |
| `snapshot_json` | `JSON` NOT NULL | Immutable published snapshot of sections + fields + options |
| `published_by` | `Integer` FK → `users.id` | Admin user ID |
| `published_at` | `DateTime` NOT NULL | Publish timestamp |
| `notes` | `Text` NULL | Change summary |

---

## 2. Preserving Existing Data & Schema Compatibility
1. **Key stability:** `field_key` is immutable once created; admins edit `label`, `tooltip`, `sort_order`, `is_required`, `is_active`, and `options`.
2. **Soft delete (`is_active = false`):** Deactivating a field hides it from new builder edits and publish completeness checks, while preserving existing values in `Property` columns / `modules_data` for historical listings.
3. **Schema version stamp:** Add `form_schema_version = Column(Integer, nullable=True)` on `models.Property` (stamped on save/publish) so renders and audits know which schema version a listing was authored under.

---

## 3. Seed Plan & Migration Plan
1. **Alembic migration:** Create `form_sections`, `form_fields`, `form_field_options`, `form_schema_versions`, and `properties.form_schema_version`.
2. **Idempotent seed script (`seed_form_schema.py`):** Seed all 16 sections and 35+ fields/options from `builder_schema.json` + `builderFieldRegistry.ts` + `BuilderPage.tsx` (marking existing required fields `is_required=true`, `is_system=true`, and mapping `storage_target` to existing columns/`modules_data` paths so **zero existing data needs migration**).
3. **Dual-read transition:** `validate_publish_completeness` and `builderCompleteness.ts` read from the active DB schema (falling back to `builder_schema.json` if DB tables are empty during rollout).

---

## 4. Proposed API Routes, Auth & Rate Limits
| Endpoint | Auth / Ownership | Rate Limit Class | Purpose |
|---|---|---|---|
| `GET /api/form-schema/active` | Public / Builder / Buyer (`allow_unauthenticated` read-only, excludes `admin_only` fields unless admin) | `RATE_LIMIT_READ` | Returns active `form_sections`, active `form_fields`, and active `options` + `version_number` |
| `GET /api/admin/form-schema` | `require_role(["admin"])` | `RATE_LIMIT_ADMIN` | Full schema including inactive sections/fields/options & draft edits |
| `POST /api/admin/form-schema/sections` / `PATCH /sections/{id}` / `PUT /sections/reorder` | `require_role(["admin"])` | `RATE_LIMIT_ADMIN` | Create, update, toggle, and drag-reorder sections |
| `POST /api/admin/form-schema/fields` / `PATCH /fields/{id}` / `PUT /fields/reorder` | `require_role(["admin"])` | `RATE_LIMIT_ADMIN` | Create, update label/tooltip/type/validation/toggle, and drag-reorder fields |
| `PUT /api/admin/form-schema/fields/{id}/options` | `require_role(["admin"])` | `RATE_LIMIT_ADMIN` | Replace/reorder/toggle options for `select`/`radio`/`multi_select` |
| `POST /api/admin/form-schema/publish` | `require_role(["admin"])` | `RATE_LIMIT_ADMIN` | Writes immutable `form_schema_versions` snapshot and invalidates schema cache |

---

## 5. AI Role Tags & `packet_builder.py` Integration
Standard `ai_role_tag` values on `form_fields`:
- `excluded_pii` / `excluded_private` (never enters `packet_builder`)
- `metadata_core`, `geo_coordinates`, `spatial_density`, `spatial_blocks`, `spatial_master_plan`
- `status_timeline`, `unit_pricing`, `amenities_clubhouse`, `sustainability`, `safety`, `liveability`, `surroundings_commute`, `legal_rera`

**How `packet_builder.py` reads by tag:**
Instead of only checking a static `ALLOWED_MODULES_DATA_KEYS` list, `filter_by_allow_list` loads active `form_fields` (cached with short TTL) where `visibility == 'public'` and `ai_role_tag` is non-null and not `excluded_*`. Any dynamic field with an approved `ai_role_tag` is grouped into `packet.tagged_fields[ai_role_tag]` (`{key, label, value, unit}`) so new admin-added fields automatically flow into the right AI module without exposing PII or private builder fields.
