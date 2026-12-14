# 02 — Builder Inputs Feeding Surroundings, Livability & Commute

Audited on commit `f616d27` (`phase-1b2b-monorepo`).

---

## 1. Builder Fields Inventory

| Field Key | Where Stored (Column or `modules_data` Path) | Type | Required? | Example Value Shape | Used by UI? | Used by AI (`packet_builder.py`)? |
|---|---|---|---|---|---|---|
| `latitude` | `Property.latitude` (SQL column) | `float \| null` | Optional on draft; required for geo/AI | `17.808528` | Yes (`PropertyDetailPage`, `MyCommutePage`, `PropertyMap`) | **YES** — gates `overpass`, `map_engine`, `terrain_engine`, `air_quality` |
| `longitude` | `Property.longitude` (SQL column) | `float \| null` | Optional on draft; required for geo/AI | `83.377019` | Yes | **YES** — same as `latitude` |
| `city` | `Property.city` (SQL column) | `string \| null` | Optional | `"Visakhapatnam"` | Yes (header, `originCoords.city` in `SectionAIAnalysis.tsx:866`) | Allowed in `ALLOWED_PROPERTY_FIELDS`, not used in `neighbourhood`/`liveability`/`commute` calculations (`standout` peer cohort only) |
| `locality` | `Property.locality` (SQL column) | `string \| null` | Optional | `"Madhurwada"` | Yes (header, search, cards) | Allowed in `ALLOWED_PROPERTY_FIELDS`, not used in `neighbourhood`/`liveability`/`commute` calculations |
| `neighborhood_points` | `Property.modules_data.neighborhood_points` (`modules_data` JSON) | `Array<object>` (max 30 in `BuilderPage.tsx:2672`) | Optional | `[{"id":"1765...","name":"Rushikonda Beach","point_type":"neighbourhood"\|"liveability"\|"commute","category":"park","note":"Main gate","show_on_public_page":true,"source":"builder added","latitude":17.78,"longitude":83.38,"address":"...","route_unavailable":false,"road_distance_km":3.2,"driving_minutes":8,"walking_minutes":40,"created_at":"..."}]` | Yes (`PropertyDetailPage` splits by `point_type`) | **NO** — present in `ALLOWED_MODULES_DATA_KEYS` (`packet_builder.py:80`), but **never read** by `property_model_to_dict()` or `build_calculation_packet()` |
| `neighbourhood_places` | `Property.modules_data.neighbourhood_places` (`modules_data` JSON) | `Record<string, [name, subtitle, distStr][]>` | Optional (legacy/seed) | `{"Daily Needs": [["Ratnadeep", "Groceries", "1.2 km"]]}` | Yes (fallback when `neighborhood_points` empty) | **NO** — in `ALLOWED_MODULES_DATA_KEYS`, never read in `packet_builder.py` |
| `commute_hubs` | `Property.modules_data.commute_hubs` (`modules_data` JSON) | `Array<object>` | Optional (legacy/seed) | `[{"name":"DLF Cyber City","subtitle":"Office park","distance_km":"8.5","duration_mins":22}]` | Yes (`PropertyDetailPage:379` merges with `neighborhood_points`) | **YES** — read by `property_model_to_dict()` (`feature_intelligence.py:173`) and `packet_builder.py:137,341,502` |
| `transit_routes` | `Property.modules_data.transit_routes` (`modules_data` JSON / alias) | `Array<object>` | Optional (legacy alias) | Same shape as `commute_hubs` | No | **YES** — fallback for `commute_hubs` in `packet_builder.py:137,502` |
| `commute_places` | `Property.modules_data.commute_places` (`modules_data` JSON) | `Array<object>` | Optional (legacy) | `[{"name":"...","distance_km":5,"duration_mins":15}]` | Yes (`PropertyDetailPage.tsx:379`) | **NO** — stripped by `ALLOWED_MODULES_DATA_KEYS` |
| `liveability_ratings` | `Property.modules_data.liveability_ratings` (`modules_data` JSON) | `Array<object>` | Optional (legacy/seed) | `[{"category":"Parks","verdict":"Good","score_text":"4.1 / 5 · 128 ratings","stars":4,"source":"..."}]` | Yes (`PropertyDetailPage.tsx:783`) | **BROKEN** — not in `ALLOWED_PROPERTY_FIELDS` or `ALLOWED_MODULES_DATA_KEYS`; `packet_builder.py:583` checks `clean_prop.get("liveability_ratings")` which is always `None` |
| `cycling_infrastructure` | `Property.modules_data.cycling_infrastructure` (`modules_data` JSON) | `object` | Optional (`BuilderPage.tsx`) | `{"trackLengthMeters":1200,"dedicatedSeparatedTrack":true,"bicycleParkingBays":40,"surfaceType":"Asphalt"}` | Yes (`PropertyDetailPage.tsx:764-782`) | **BROKEN** — stripped by `filter_by_allow_list()`; `packet_builder.py:583` always sees `None` |
| `outdoor_amenities` | `Property.modules_data.outdoor_amenities` (`modules_data` JSON) | `object` | Optional (`BuilderPage.tsx`) | `{"clubhouseSqFt": 25000, ...}` | Yes (Amenities section) | **BROKEN in `liveability`** — `packet_builder.py:578,583` checks `clean_prop.get("outdoor_amenities")` (top-level), whereas `amenities` module checks `md.get("outdoor_amenities")` |
| `air_quality_index` / `aqi` | Top-level or `modules_data` | `number` | Optional | `35.0` | No (UI reads `property.air_quality.us_aqi`) | **BROKEN** — `air_quality_index` is not in `ALLOWED_PROPERTY_FIELDS`, so `packet_builder.py:569` always gets `None`; `advisor_pipeline.py:158` defaults `aqi` to `35.0` |

---

## 2. How the AI Uses These Fields

- **`filter_by_allow_list()` (`apps/api/app/services/packet_builder.py:87-109`)**: Filters top-level keys against `ALLOWED_PROPERTY_FIELDS` (`lines 36-66`) and `modules_data` against `ALLOWED_MODULES_DATA_KEYS` (`lines 68-85`), dropping keys containing `owner`, `seller`, `pan`, `aadhaar`, `bank`, `contact`, `phone`, `email`.
- **Neighbourhood (`packet_builder.py:491-552`)**: Uses `latitude` and `longitude` for Overpass & synthetic terrain; passes `transit_routes` / `commute_hubs` into `map_engine.py` (never `neighborhood_points`).
- **Livability (`packet_builder.py:557-590`)**: Uses `latitude` and `longitude` for Open-Meteo `fetch_air_quality_7d()`. Because `liveability_ratings`, `cycling_infrastructure`, `air_quality_index`, and top-level `outdoor_amenities` are stripped or checked at the wrong nesting level, `packet_builder.py:583-589` **always** emits the `liveability_details` data gap.
- **Commute (`packet_builder.py:340-392`)**: Reads `commute_hubs` / `transit_routes` (`name`, `distance_km`, `duration_mins`, `subtitle`, `destination_type`) into `implied_speed()` and `annual_commute_hours()`. Because `BuilderPage.tsx` writes to `modules_data.neighborhood_points` (`point_type: "commute"`) instead of `commute_hubs`, AI Commute sees **zero destinations** for new builder listings and emits a `commute_hubs` data gap.
