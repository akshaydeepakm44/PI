# 08 — Existing Test Coverage & What It Misses

This document inventories existing backend and frontend tests for Surroundings, Livability, and Commute, and identifies critical coverage gaps.

---

## 1. Existing Backend Tests (`apps/api/tests/`)

| Test File | What It Covers | What It Misses / Masks |
|---|---|---|
| `test_engines.py` | Unit tests for `annual_commute_hours`, `implied_speed`, `straight_line_distances`, `compute_map_engine_analysis` (with monkeypatched `LOCAL_OSM_POIS`), `compute_terrain_elevation_analysis`. | Monkeypatches `LOCAL_OSM_POIS` and `NEARBY_NOISE_SOURCES`, masking that both are `[]` in production. Asserts against synthetic `terrain_engine.py` values instead of real DEM data. |
| `test_air_engine.py` | Unit tests for `calculate_air_quality_metrics` (`pm2_5` plausibility guards, cleanest/worst 3h windows, `data_gap` on missing records). | Does not test `fetch_air_quality_7d()` HTTP mapping or `OFFICIAL_MONITORS` distance validity outside Hyderabad. |
| `test_packet_builder.py` | Tests `filter_by_allow_list` and `commute_hubs` gap detection. | Does not test `neighbourhood` or `liveability` packets end-to-end; misses that `neighborhood_points`, `liveability_ratings`, and `cycling_infrastructure` are ignored/stripped by `packet_builder.py`. |
| `test_validator.py` & `test_validator_distinctive.py` | Tests `validate_finding()` on pricing/commute/solar findings, number rounding, banned words, and `golden_bad_findings.json`. | Does not test `validate_finding()` on `neighbourhood` (`nearby_osm_pois`, `map_engine_analysis`) or `liveability` (`air_quality_metrics`) packets—missing that the derived-result prefix allow-list (`finding_validator.py:642`) rejects them. |
| `test_builder_step5_geo_routing.py` | Tests `/api/geocoding/autocomplete`, `/api/geocoding/nearby`, and `/api/routing/point-metrics` with mocked `calculate_osrm_route`. | Mocks `calculate_osrm_route` returning `estimated_drive_min` (which doesn't match real `calculate_osrm_route`'s `estimated_duration_mins` key!), hiding the 25 km/h fallback bug in `routers/routing.py:75`. |
| `test_builder_step3_roundtrip.py` | Verifies `modules_data.neighborhood_points` persists on property create/update. | Does not verify that `packet_builder` or `feature_intelligence` actually reads `neighborhood_points`. |
| `test_advisor_pipeline.py` | Tests `generate_advisor_read()` with monkeypatched `LOCAL_OSM_POIS` and `NEARBY_NOISE_SOURCES`. | Masks hardcoded `"Raidurg Metro Station"` (`6.8 km`) and synthetic terrain output in production. |
| `test_empty_module_intelligence.py` & `test_phase3.py` | Empty-state module tests and `SectionAIAnalysis` / `feature_intelligence` integration. | Does not test live Overpass `way` queries, Nominatim fallback rate limiting, or OSRM alternative route selection. |

---

## 2. Existing Frontend Tests (`apps/web/src/__tests__/`)

| Test File | What It Covers | What It Misses |
|---|---|---|
| `PropertyDetailBuilderData.test.tsx` | Verifies `PropertyDetailPage` renders `neighborhood_points` (`neighbourhood`, `liveability`, `commute`), `cycling_infrastructure`, and `liveability_ratings`. | Does not test `SectionAIAnalysis` live fetch for `neighbourhood` or `liveability`, nor `MyCommutePage`. |
| `NeighbourhoodCommuteAdvisor.test.tsx` | Tests `SectionAIAnalysis` in `VITE_AI_ANALYSIS_MODE=demo` for `neighbourhood` and `commute` sample cards. | Stubs `demo` mode only; does not test live API responses, empty `commute` state, or `PropertyMap` rendering. |
| `SectionAIAnalysis.test.tsx` | Tests `SectionAIAnalysis` live-mode rendering and error/not_available states. | Does not test `air_quality_strip` or `listed_vs_road` mapping with real `packet_builder` payloads. |
| `BuilderSummaryView.test.tsx` | Tests builder summary rendering of `neighborhood_points`. | Does not test `MyCommutePage`, `PropertyMap` dual-route rendering, or `commuteStore` default-anchor leakage across cities. |
