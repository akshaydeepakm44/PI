# 01 — End-to-End Data Flow: Surroundings, Livability & Commute

Audited on commit `f616d27` (`phase-1b2b-monorepo`).

There are **two parallel backend pipelines** plus **direct builder-to-UI rendering**:
1. **Direct Section Display** (`apps/web/src/pages/buyer/PropertyDetailPage.tsx`): Renders builder-entered `modules_data.neighborhood_points` (and legacy keys) directly, plus `property.air_quality` if present.
2. **Feature Intelligence AI Pipeline** (`GET /api/properties/{id}/feature-intelligence?module=...` in `apps/api/app/routers/feature_intelligence.py`): Called by `SectionAIAnalysis.tsx` (`neighbourhood`, `liveability`, `commute`). Note that `async_precompute_property_intelligence()` (`feature_intelligence.py:223-240`) precomputes `["pricing", "master_plan", "commute", "amenities", "sustainability"]`—it **does not precompute `neighbourhood` or `liveability`**.
3. **Legacy / Spatial Intelligence Pipeline** (`GET /api/intelligence/properties/{id}` in `apps/api/app/routers/intelligence.py`): Calls `run_property_research()` (`apps/api/app/services/pipeline.py`), and `POST /api/intelligence/properties/{id}/modules/{module}` calls `analyze_module_intelligence()` (`apps/api/app/services/calculators/module_intelligence.py`).

---

## 1. Surroundings (`neighbourhood`)

```mermaid
flowchart TD
  B["BuilderPage.tsx\nneighborhood_points (point_type='neighbourhood')"] -->|"POST/PUT /api/properties"| DB["Property.modules_data"]
  B -->|"GET /api/geocoding/nearby\nPOST /api/routing/point-metrics"| GEO["geocoding.py (Overpass)\nrouting.py (OSRM)"]
  DB -->|"Direct read: displayedPlaces()"| PD["PropertyDetailPage.tsx\nSurroundings Grid"]
  PD -->|"Click 'AI analysis'"| SA["SectionAIAnalysis.tsx\nsectionId='neighbourhood'"]
  SA -->|"GET /api/properties/{id}/feature-intelligence?module=neighbourhood"| FI["feature_intelligence.py\nget_feature_intelligence()"]
  FI --> PB["packet_builder.py\nbuild_calculation_packet(prop_dict, 'neighbourhood')"]
  PB -->|"Reads transit_routes/commute_hubs\n(ignores neighborhood_points)"| ME["map_engine.py\ncompute_map_engine_analysis()\nLOCAL_OSM_POIS = []"]
  PB -->|"5km node-only query"| OV["overpass.py\nfetch_nearby_pois()\n-> Nominatim fallback"]
  PB -->|"Synthetic formula (no API)"| TE["terrain_engine.py\ncompute_terrain_elevation_analysis()"]
  ME & OV & TE --> PKT["Compact Calculation Packet"]
  PKT --> LLM["ai_feature_analyst.py\nDeepSeek (deepseek-flash)"]
  LLM --> VAL["finding_validator.py\nvalidate_finding() & validate_briefing()"]
  VAL -->|"Rejects non-gap findings\n(IDs missing from prefix list)"| FB["build_fallback_intelligence()"]
  VAL -->|"Gap-only pass"| RESP["JSON + 24h DB Cache"]
  FB --> RESP
  RESP --> SA
```

- **Builder Input**: `BuilderPage.tsx:2670-2750` stores `neighborhood_points` (`point_type: 'neighbourhood'`) in `Property.modules_data`.
- **Direct UI**: `PropertyDetailPage.tsx:329-362` filters `neighborhood_points` or falls back to `modules_data.neighbourhood_places`.
- **AI Pipeline**: `feature_intelligence.py:306` -> `property_model_to_dict()` -> `packet_builder.py:491-552` -> `map_engine.py:42`, `overpass.py:121`, `terrain_engine.py:8` -> `ai_feature_analyst.py:548` -> `finding_validator.py:322` -> `SectionAIAnalysis.tsx:136-167`.

---

## 2. Livability (`liveability`)

```mermaid
flowchart TD
  B["BuilderPage.tsx\nneighborhood_points (point_type='liveability')\ncycling_infrastructure"] -->|"POST/PUT /api/properties"| DB["Property.modules_data"]
  DB -->|"Direct read (lines 732-796)"| PD["PropertyDetailPage.tsx\nLiveability Grid"]
  PD -->|"Click 'AI analysis'"| SA["SectionAIAnalysis.tsx\nsectionId='liveability'"]
  SA -->|"GET /api/properties/{id}/feature-intelligence?module=liveability"| FI["feature_intelligence.py\nget_feature_intelligence()"]
  FI --> PB["packet_builder.py\nbuild_calculation_packet(prop_dict, 'liveability')"]
  PB -->|"filter_by_allow_list() strips\nliveability_ratings, cycling_infrastructure,\nair_quality_index, outdoor_amenities"| GAP["Emits data_gap: liveability_details"]
  PB -->|"lat, lon"| AQ["air_quality.py\nfetch_air_quality_7d() -> Open-Meteo\n+ 3 hardcoded Hyderabad monitors"]
  AQ --> AE["air_engine.py\ncalculate_air_quality_metrics()"]
  AE & GAP --> PKT["Packet (hourly arrays popped\nbefore LLM prompt)"]
  PKT --> LLM["ai_feature_analyst.py\nDeepSeek (deepseek-flash)"]
  LLM --> VAL["finding_validator.py\nvalidate_finding()"]
  VAL -->|"Rejects non-gap findings\n(air_quality_metrics not in prefix list)"| FB["build_fallback_intelligence()"]
  VAL -->|"Gap-only pass"| RESP["JSON + 24h DB Cache"]
  FB --> RESP
  RESP --> SA
```

- **Builder Input**: `BuilderPage.tsx` saves `neighborhood_points` (`point_type: 'liveability'`) and `cycling_infrastructure` into `Property.modules_data`.
- **Direct UI**: `PropertyDetailPage.tsx:732-796` renders `property.air_quality?.us_aqi`, `liveabilityPoints`, `cycling_infrastructure`, and legacy `liveability_ratings`.
- **AI Pipeline**: `packet_builder.py:557-590` -> `air_quality.py:63` -> `air_engine.py:7` -> `ai_feature_analyst.py:635-730` -> `SectionAIAnalysis.tsx:168-189`.

---

## 3. Commute (`commute`)

```mermaid
flowchart TD
  B["BuilderPage.tsx\nneighborhood_points (point_type='commute')"] -->|"POST /api/routing/point-metrics"| RT1["routing.py:compute_point_metrics()\n(25 km/h fallback bug)"]
  B -->|"POST/PUT /api/properties"| DB["Property.modules_data"]
  DB -->|"Direct read: commutePlacesList()"| PD["PropertyDetailPage.tsx\nMy Commute Cards"]
  PD -->|"Click 'AI analysis'"| SA["SectionAIAnalysis.tsx\nsectionId='commute'"]
  SA -->|"GET /api/properties/{id}/feature-intelligence?module=commute"| FI["feature_intelligence.py\nget_feature_intelligence()"]
  FI --> PB["packet_builder.py\nbuild_calculation_packet(prop_dict, 'commute')\nReads commute_hubs/transit_routes ONLY"]
  PB -->|"If commute_hubs present"| CE["commute_engine.py\nimplied_speed() + annual_commute_hours()"]
  PB -->|"If empty (new builder listings)"| CGAP["Emits data_gap: commute_hubs"]
  CE --> LLM["ai_feature_analyst.py -> DeepSeek -> finding_validator.py"]
  CGAP --> FB["build_fallback_intelligence()"]
  LLM & FB --> SA

  MC["MyCommutePage.tsx\ncommuteStore.ts (DEFAULT_ANCHORS)"] -->|"POST /api/routing/route"| RT2["routing.py:compute_route()\n-> calculate_osrm_route() (OSRM)"]
  RT2 -->|"Single route_geometry"| MAP["PropertyMap.tsx\nLeaflet single polyline"]
```

- **Builder Input**: `BuilderPage.tsx:2678-2713` calls `POST /api/routing/point-metrics` and saves into `modules_data.neighborhood_points` (`point_type: 'commute'`).
- **Direct UI**: `PropertyDetailPage.tsx:369-381` combines `neighborhood_points` (`commute`) + legacy `commute_places` / `commute_hubs`.
- **AI Pipeline**: `feature_intelligence.py:173` & `packet_builder.py:137,340-392` read `commute_hubs` / `transit_routes` only (ignoring `neighborhood_points`).
- **Commute Explorer**: `MyCommutePage.tsx:215-255` calls `POST /api/routing/route` -> `routing.py:calculate_osrm_route()` and passes `routeGeometry` to `PropertyMap.tsx:368-420`.
