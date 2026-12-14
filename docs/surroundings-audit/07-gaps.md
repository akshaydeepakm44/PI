# 07 — Target vs Current Gap Analysis

Audited on commit `f616d27` (`phase-1b2b-monorepo`).

---

## Target (a): Audit Builder Claims Against OSM (`confirmed` / `distance wrong` / `not found` / `ambiguous` / `omitted by builder`)

| Capability | Status | Current Behaviour & Gap |
|---|---|---|
| Read builder `neighborhood_points` | **Missing in AI** | `BuilderPage.tsx` saves to `modules_data.neighborhood_points`, but `packet_builder.py:502` only passes `transit_routes` / `commute_hubs` to `map_engine`. |
| Compare against real OSM POIs | **Missing / Broken** | `map_engine.py:18,90` uses `LOCAL_OSM_POIS = []` (dead fixture), so `listing_vs_map` is always `[]`. `overpass.py` fetches live POIs (`5000m`, `node` only) but never matches them against builder claims. |
| 5-state audit labels (`confirmed`, `distance wrong`, `not found`, `ambiguous`, `omitted by builder`) | **Partial / Missing** | `map_engine.py:173` only computes `flagged_discrepancy` (`diff_pct > 25%`). No `confirmed`, `not found`, `ambiguous` (multiple OSM matches), or `omitted by builder` (OSM POIs within 1–2 km not listed by builder) labels exist. |

**Files to change:** `apps/api/app/services/packet_builder.py`, `apps/api/app/services/engines/world/map_engine.py`, `apps/api/app/services/overpass.py`, `apps/api/app/services/finding_validator.py`, `apps/web/src/components/intelligence/SectionAIAnalysis.tsx`.

---

## Target (b): Discover Nearby Places by Category with Scoring Model & Data Confidence Level per Category

| Capability | Status | Current Behaviour & Gap |
|---|---|---|
| Overpass discovery by category | **Partial** | `overpass.py:135-144` queries `node` only (`out body 120`, `2.5s` timeout on `OVERPASS_MIRRORS[:2]`), missing `way`/`relation` parks, schools, hospitals, and malls. `geocoding.py:/nearby` queries `node+way` for 1 category at a time with no cache. |
| Category scoring model | **Missing** | `overpass.py` only outputs `tier_counts` (`under_1km`, `1_to_3km`, `3_to_5km`). No per-category score (e.g. nearest distance + count decay). |
| Data confidence level per category | **Missing** | Only a global string `coverage_disclaimer` exists (`overpass.py:258`); no per-category `confidence` (`high` / `medium` / `low`) based on OSM completeness/mirror health. |
| Validator & UI integration | **Broken / Partial** | `finding_validator.py:642-647` rejects `nearby_osm_pois` findings. `PropertyDetailPage.tsx` displays only builder `neighborhood_points`, not discovered OSM places. |

**Files to change:** `apps/api/app/services/overpass.py`, `apps/api/app/services/packet_builder.py`, `apps/api/app/services/finding_validator.py`, `apps/web/src/pages/buyer/PropertyDetailPage.tsx`, `apps/web/src/components/intelligence/SectionAIAnalysis.tsx`.

---

## Target (c): Two Commute Routes (Shortest by Distance & Fastest by Time) + Auto-Discovered Destinations, Drawn in Different Colours

| Capability | Status | Current Behaviour & Gap |
|---|---|---|
| Shortest-by-distance vs fastest-by-time | **Partial** | `routing.py:49,75-106` requests `alternatives=true` from OSRM, but neither selects shortest-by-distance vs fastest-by-time nor compares `distance` across alternatives. |
| Accurate duration in `point-metrics` | **Broken** | `routers/routing.py:75` reads `estimated_drive_min` (wrong key; `calculate_osrm_route` returns `estimated_duration_mins`), falling back to 25 km/h arithmetic. |
| Draw two routes in different colours | **Missing** | `PropertyMap.tsx:368-420` draws only one `activeRoute` polyline (`#2563eb`) and ignores `nearest_route_geometry`. |
| Auto-discovered destinations | **Missing / Hardcoded** | `packet_builder.py` emits a `commute_hubs` gap when empty. `commuteStore.ts` and `pipeline.py` hardcode 3 Visakhapatnam hubs regardless of property city. No city/coords-based OSM auto-discovery of stations, airports, or employment hubs. |

**Files to change:** `apps/api/app/services/routing.py`, `apps/api/app/routers/routing.py`, `apps/api/app/services/packet_builder.py`, `apps/web/src/components/common/PropertyMap.tsx`, `apps/web/src/pages/buyer/MyCommutePage.tsx`, `apps/web/src/services/commuteStore.ts`, `apps/web/src/pages/buyer/PropertyDetailPage.tsx`.

---

## Target (d): Livability Indicators from Open Data (Air, Noise Proxy, Green Space, Flood Proxy, Heat, Community Facilities)

| Indicator | Status | Current Behaviour & Gap |
|---|---|---|
| **Air** | **Partial** | `air_quality.py` + `air_engine.py` fetch 7-day Open-Meteo CAMS PM2.5/PM10/NO2/AQI. **Gaps**: `OFFICIAL_MONITORS` has only 3 hardcoded Hyderabad stations; `finding_validator.py:642` blocks `air_quality_metrics` findings; `packet_builder.py:583` strips builder liveability fields. |
| **Noise proxy** | **Missing / Stub** | `map_engine.py:19,184` has `NEARBY_NOISE_SOURCES = []`. No Overpass query for `highway=motorway\|trunk\|primary`, `railway=rail`, `landuse=industrial`, or `aeroway=aerodrome` within 300–500 m. |
| **Green space** | **Partial** | `overpass.py:141` fetches `node[leisure=park]` only; misses `way`/`relation` parks, `landuse=forest\|grass\|recreation_ground`, and green-cover/park-count metrics. |
| **Flood proxy** | **Fake / Missing** | `terrain_engine.py:45-92` does **not** call Open-Elevation; uses a synthetic sine/cosine formula centered on Hyderabad (`552.4 m`) and hardcoded `SE 420m` low point. No real DEM or OSM `waterway=*`/`natural=water` proximity check. |
| **Heat** | **Missing** | No Open-Meteo temperature / apparent-temperature / heat-index or urban-heat proxy exists in `apps/api`. |
| **Community facilities** | **Missing** | No OSM community/civic/social facility (`amenity=community_centre\|library\|place_of_worship\|sports_centre`) density or walkability metric (seed `Property 1` uses fake Google Maps / resident review strings). |

**Files to change:** `apps/api/app/services/air_quality.py`, `apps/api/app/services/engines/world/terrain_engine.py`, `apps/api/app/services/engines/world/map_engine.py`, `apps/api/app/services/overpass.py`, `apps/api/app/services/packet_builder.py`, `apps/api/app/services/finding_validator.py`, `apps/web/src/pages/buyer/PropertyDetailPage.tsx`.
