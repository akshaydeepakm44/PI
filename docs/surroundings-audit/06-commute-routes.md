# 06 — Commute Routes Audit

Audited on commit `f616d27` (`phase-1b2b-monorepo`).

---

## 1. How Routes Are Requested

1. **Interactive Commute Route (`POST /api/routing/route` in `apps/api/app/routers/routing.py:37-49`)**:
   - Triggered by `MyCommutePage.tsx:222` and `RoadConnectivityCard.tsx:100` (`routingApi.computeRoute()`).
   - Request body (`RouteRequest`): `{origin_lat, origin_lon, dest_lat, dest_lon, destination_name}`.
   - Calls `calculate_osrm_route()` (`apps/api/app/services/routing.py:24`) against `http://router.project-osrm.org/route/v1/driving/{origin_lon},{origin_lat};{dest_lon},{dest_lat}` with `overview=full`, `geometries=geojson`, `steps=false`, `alternatives=true` (`3.5s` timeout).
2. **Builder Point Metrics (`POST /api/routing/point-metrics` in `apps/api/app/routers/routing.py:52-89`)**:
   - Triggered by `BuilderPage.tsx:2678` when a builder adds a `neighborhood_point`.
   - Calls `calculate_osrm_route()`.
   - **Bug (`routing.py:75`)**: Reads `res.get("estimated_drive_min")`, whereas `calculate_osrm_route()` returns `"estimated_duration_mins"`. Because `estimated_drive_min` is always `None`, `point-metrics` always falls back to `(dist_km / 25.0) * 60` (25 km/h) and `(dist_km / 4.8) * 60` (walking).
3. **Background Research Pipeline (`apps/api/app/services/pipeline.py:129-140`)**:
   - Calls `calculate_osrm_route()` for 3 hardcoded Visakhapatnam `KEY_REGIONAL_ANCHORS` and saves `route_geometry` to `PropertyResearch.connectivity_data`.

---

## 2. Alternatives & Shortest-by-Distance Availability

- `calculate_osrm_route()` (`routing.py:49, 75-123`) sends `alternatives=true` to the public OSRM `driving` service:
  - `routes[0]` (OSRM's primary/fastest route) is returned as `road_distance_km`, `estimated_duration_mins`, `route_geometry`.
  - If `len(routes) >= 2`, `routes[1]` is returned as `nearest_road_distance_km`, `nearest_duration_mins`, `nearest_route_geometry`.
  - If OSRM returns only 1 route, `routing.py:81-100` generates an orthogonal midpoint (`offset_factor = 0.12` if `< 30 km`, else `0.04`) and makes a second OSRM request.
- **No shortest-by-distance selection**: OSRM returns routes ordered by duration/weight (fastest first), not shortest distance, and `routing.py` never compares `distance` across returned alternatives to label one as "shortest by distance" vs "fastest by time".
- **Ignored by UI**: Neither `MyCommutePage.tsx` nor `PropertyMap.tsx` reads or renders `nearest_route_geometry`, `nearest_road_distance_km`, or `nearest_duration_mins`.

---

## 3. What `PropertyMap.tsx` Draws

In `apps/web/src/components/common/PropertyMap.tsx:368-420`:
- Draws **one single active route** (`activeRoute`, from `routeGeometry` prop or `routes[0]`):
  - Outer glow `L.polyline` (`#93c5fd`, `weight: 8`, `opacity: 0.5`)
  - Inner `L.polyline` (`#2563eb`, `weight: 5`, `opacity: 0.95`)
  - Destination `L.marker` at `route_geometry[last]` (`#2563eb` circle) with popup (`road_distance_km`, `estimated_duration_mins`, `tortuosity_ratio`).
- No support for drawing two simultaneous routes in different colours or toggling fastest vs. shortest.

---

## 4. How Destinations Are Chosen & Empty-Destination Behaviour

- **On `PropertyDetailPage.tsx` (`My Commute`, lines 369–381, 816–869)**:
  - Displays builder-entered `neighborhood_points` (`point_type === 'commute'`) + legacy `commute_places` / `commute_hubs`.
  - When builder lists **no destinations**: `commutePlacesList` is `[]`, so the destination cards grid renders empty; `SectionAIAnalysis.tsx` (`commute`) hits `packet_builder.py:386-392`, gets `data_gaps: [commute_hubs]` and `results: []`, and falls back to `"Not enough data provided in this section yet to generate an analysis."` (`SectionAIAnalysis.tsx:252-255`).
- **On `MyCommutePage.tsx` (`commuteStore.ts:17-36`)**:
  - Destinations come from `localStorage` (`hi_in_saved_commute_destinations`) + `POPULAR_HUBS` chips + Photon/Nominatim search.
  - When the user/builder has **no saved destinations**, `getSavedCommutes()` returns 3 hardcoded Visakhapatnam `DEFAULT_ANCHORS` (`Rushikonda IT SEZ`, `Visakhapatnam Airport`, `Visakhapatnam Railway Station`), even if the property is in Hyderabad or Goa.

---

## 5. Distinguishing Builder-Listed vs Auto-Added Destinations

- Currently, `BuilderPage.tsx:2698` sets `source: 'builder added'` on `neighborhood_points` items, while `PropertyDetailPage.tsx:370-380` strips `source` when building `commutePlacesList` (only keeping `name`, `category`, `subtitle`, `duration_mins`, `distance_km`).
- To distinguish them cleanly in the redesign:
  1. Preserve/add `origin_source: 'builder' | 'osm_auto' | 'user_custom'` (and `osm_id` / `place_id` for auto-discovered hubs) on each commute destination item in `packet_builder.py` and `PropertyDetailPage.tsx`.
  2. Display an explicit badge on cards (`Builder-listed` vs `Auto-discovered (OSM)` vs `Your destination`), and audit builder-listed distances against OSRM rather than mixing them silently.
