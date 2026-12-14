# 03 — External API Calls (OSM, Overpass, Nominatim, Photon, OSRM, Open-Meteo)

This document lists every external geospatial and environmental HTTP call in `apps/api/app/`, including query text, radius, timeout, retry, cache TTL, rate limiting, fallback, and endpoint host.

---

## Summary Table

| Provider | Function & File | Endpoint Host | Timeout | Retries / Mirrors | Cache TTL | Rate Limit | Fallback |
|---|---|---|---|---|---|---|---|
| **Overpass API** | `fetch_nearby_pois()` (`apps/api/app/services/overpass.py:121`) | `https://overpass-api.de/api/interpreter`, `https://lz4.overpass-api.de/api/interpreter` (public demo servers; 2 more mirrors in `OVERPASS_MIRRORS` are sliced off by `[:2]`) | `2.5s` HTTP (`[timeout:12]` Overpass QL) | Loops `OVERPASS_MIRRORS[:2]` (2 mirrors, 1 try each) | `43200s` (12h) in `poi_cache` | None | Falls back to `fetch_nominatim_fallback_pois()` |
| **Overpass API (Builder Suggest)** | `suggest_nearby_places()` (`apps/api/app/routers/geocoding.py:139`) | `https://overpass-api.de/api/interpreter` (hardcoded single public host) | `8.0s` HTTP (`[timeout:8]`) | None | None | `_check_geo_rate`: 60 req / 60s per IP (`rate_limit_dep("geo")`) | Returns `results: []` |
| **Nominatim (POI Fallback)** | `fetch_nominatim_fallback_pois()` (`overpass.py:58`) | `https://nominatim.openstreetmap.org/search` (public OSM server) | `8.0s` | 11 sequential queries (`bus stop`, `railway station`, `school`, `college`, `hospital`, `clinic`, `supermarket`, `market`, `park`, `restaurant`, `bank`), `limit=4` each | Cached via parent `poi_cache` (12h) if elements > 0 | **None** (`nominatim_limiter` is NOT called here!) | Returns `[]` |
| **Nominatim (Forward Geocode)** | `forward_geocode()` (`apps/api/app/services/geocoding.py:11`) | `https://nominatim.openstreetmap.org/search` | `10.0s` | Up to 3 sequential calls (exact, locality+`Visakhapatnam`, query+`Visakhapatnam`) | `86400s` (24h) in `geocoding_cache` | `nominatim_limiter.wait()` (`1.1s` min interval) | Returns `[]` |
| **Nominatim (Reverse Geocode)** | `reverse_geocode()` (`geocoding.py:99`) | `https://nominatim.openstreetmap.org/reverse` | `10.0s` | None | `86400s` (24h) in `geocoding_cache` | `nominatim_limiter.wait()` (`1.1s`) | Returns `None` |
| **Photon (Autocomplete)** | `autocomplete_address()` (`routers/geocoding.py:53`) | `settings.AUTOCOMPLETE_GEOCODE_URL` or `https://photon.komoot.io/api` (public server) | `5.0s` | None | `300s` (5m) in `_AUTOCOMPLETE_CACHE` | `_check_geo_rate`: 60 req / 60s per IP | Returns `results: []` |
| **OSRM (Driving Route)** | `calculate_osrm_route()` (`apps/api/app/services/routing.py:24`) | `http://router.project-osrm.org/route/v1/driving` (public OSRM demo server, HTTP) | `3.5s` | If `len(routes) < 2`, 1 extra call with perpendicular midpoint waypoint | `43200s` (12h) in `route_cache` | `_check_route_rate`: 60 req / 60s per IP | Returns `status: "unavailable"`, `road_distance_km: None`, `route_geometry: []` |
| **Open-Meteo Air Quality** | `fetch_air_quality_7d()` (`apps/api/app/services/air_quality.py:63`) | `https://air-quality-api.open-meteo.com/v1/air-quality` (public API) | `10.0s` | None | `3600s` (1h) in `air_quality_cache` | None | Returns `None` -> `air_engine` returns `status="data_gap"` |
| **Open Elevation** | `compute_terrain_elevation_analysis()` (`terrain_engine.py:8`) | **NONE** (no network call) | N/A | N/A | N/A | N/A | Synthetic math formula (`552.4 + ...`) |

---

## 2. Exact Query Details

### Overpass Query (`overpass.py:135-144`)
- **Radius:** `max_radius_m` (default `5000` m)
- **Query:**
```overpass
[out:json][timeout:12];
(
  node(around:{max_radius_m},{lat_r},{lon_r})["amenity"~"school|college|university|hospital|clinic|pharmacy|bank|atm|restaurant|cafe|marketplace"];
  node(around:{max_radius_m},{lat_r},{lon_r})["shop"~"supermarket|convenience|grocery|mall"];
  node(around:{max_radius_m},{lat_r},{lon_r})["highway"~"bus_stop"];
  node(around:{max_radius_m},{lat_r},{lon_r})["railway"~"station"];
  node(around:{max_radius_m},{lat_r},{lon_r})["leisure"~"park|fitness_centre"];
);
out body 120;
```
- **Limitation:** Queries `node` only (misses `way`/`relation` parks, schools, hospitals, malls), caps at `120` elements total, and uses `timeout=2.5s` HTTP client timeout on `OVERPASS_MIRRORS[:2]`.

### Builder Suggest Overpass Query (`routers/geocoding.py:148-153`)
- **Radius:** `radius_m` (`200`–`10000`, default `2000` m)
- **Query:**
```overpass
[out:json][timeout:8];
(node{tag_filter}(around:{radius_m},{lat},{lon});
way{tag_filter}(around:{radius_m},{lat},{lon}););
out center 15;
```

### OSRM Request (`routing.py:44-50`)
- **URL:** `http://router.project-osrm.org/route/v1/driving/{origin_lon},{origin_lat};{dest_lon},{dest_lat}`
- **Params:** `overview=full`, `geometries=geojson`, `steps=false`, `alternatives=true`
- **Alternative attempt:** If `len(routes) < 2`, computes an orthogonal midpoint (`offset_factor = 0.12 if straight_km < 30 else 0.04`) and calls `OSRM_BASE_URL/{orig};{alt_pt};{dest}`.

### Open-Meteo Air Quality Request (`air_quality.py:81-87`)
- **URL:** `https://air-quality-api.open-meteo.com/v1/air-quality`
- **Params:** `latitude={round(lat,3)}`, `longitude={round(lon,3)}`, `hourly=pm2_5,pm10,nitrogen_dioxide,us_aqi`, `past_days=7`, `forecast_days=0`.

### Cache Implementation Note (`apps/api/app/services/cache.py:5-55`)
- All 4 caches (`geocoding_cache`, `poi_cache`, `route_cache`, `air_quality_cache`) are **in-process Python `dict` (`SimpleTTLCache`)**, not Redis. Multi-worker deployments do not share cache entries, and restarts clear all cached geo/OSRM/AQ responses.
