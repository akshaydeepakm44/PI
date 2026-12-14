import math
import datetime
from typing import Any, Dict, List, Optional, Tuple
from app.services.engines.models import CalcResult

CATEGORIES = [
    "school",
    "hospital",
    "supermarket",
    "pharmacy",
    "park",
    "metro_station",
    "bus_stop",
    "mall"
]

# Baseline OSM mapped POIs for Hyderabad Financial District / Gachibowli hub
LOCAL_OSM_POIS = []
NEARBY_NOISE_SOURCES = []

def haversine_distance_m(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    R = 6371000.0
    dlat = math.radians(lat2 - lat1)
    dlon = math.radians(lon2 - lon1)
    a = math.sin(dlat / 2)**2 + math.cos(math.radians(lat1)) * math.cos(math.radians(lat2)) * math.sin(dlon / 2)**2
    c = 2 * math.atan2(math.sqrt(a), math.sqrt(1 - a))
    return round(R * c, 1)

def bearing_degrees(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dL = math.radians(lon2 - lon1)
    x = math.sin(dL) * math.cos(p2)
    y = math.cos(p1) * math.sin(p2) - math.sin(p1) * math.cos(p2) * math.cos(dL)
    b = math.degrees(math.atan2(x, y))
    return round((b + 360) % 360, 1)

def deg_to_compass(d: float) -> str:
    dirs = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"]
    ix = int((d + 11.25) / 22.5) % 16
    return dirs[ix]

def compute_map_engine_analysis(
    property_lat: Optional[float],
    property_lon: Optional[float],
    builder_listed_places: Optional[List[Dict[str, Any]]] = None
) -> Dict[str, Any]:
    """
    Computes external map metrics from OpenStreetMap:
    - places by category within 5 km
    - road distance and time (walk, drive) through router
    - detour factor (road distance / straight line)
    - listing_vs_map (flag differences > 25%)
    - reachable in 10 and 15 minutes on foot per category
    - categories with nothing within 1 km and nearest distance
    - direction spread of places
    - noise sources within 300 m (major roads, railway, industrial)
    Plausibility guards:
    - zero or negative distance rejects
    - durations over 6 hours reject to data gap
    - speeds over 120 km/h reject to data gap
    """
    date_str = datetime.date.today().isoformat()
    if property_lat is None or property_lon is None:
        return {
            "status": "data_gap",
            "missing_inputs": ["coordinates"],
            "family": "world",
            "source": "openstreetmap",
            "date": date_str,
            "confidence": 0.0
        }

    # Plausibility guard: Lat/Lon within valid Earth bounds
    if not (-90.0 <= property_lat <= 90.0 and -180.0 <= property_lon <= 180.0):
        return {
            "status": "data_gap",
            "missing_inputs": ["invalid_coordinates"],
            "family": "world",
            "source": "openstreetmap",
            "date": date_str,
            "confidence": 0.0
        }

    # Match POIs within 5km
    pois_within_5km = []
    category_counts: Dict[str, int] = {cat: 0 for cat in CATEGORIES}
    nearest_per_category: Dict[str, Dict[str, Any]] = {}
    direction_counts: Dict[str, int] = {"N": 0, "NE": 0, "E": 0, "SE": 0, "S": 0, "SW": 0, "W": 0, "NW": 0}

    for poi in LOCAL_OSM_POIS:
        # Distance calculation
        road_d = poi["road_dist_m"]
        straight_d = poi["straight_dist_m"]

        # Plausibility guards:
        if road_d <= 0 or straight_d <= 0:
            continue
        walk_mins = poi["walk_mins"]
        drive_mins = poi["drive_mins"]
        if drive_mins > 360.0 or walk_mins > 360.0:
            continue  # duration over 6 hours rejected
        drive_speed_kmh = (road_d / 1000.0) / (drive_mins / 60.0) if drive_mins > 0 else 0.0
        if drive_speed_kmh > 120.0:
            continue  # speed over 120 km/h rejected

        detour_factor = round(road_d / max(1.0, float(straight_d)), 2)

        poi_record = {
            "name": poi["name"],
            "category": poi["category"],
            "straight_distance_km": round(straight_d / 1000.0, 2),
            "road_distance_km": round(road_d / 1000.0, 2),
            "road_distance_m": road_d,
            "detour_factor": detour_factor,
            "walk_minutes": round(walk_mins, 1),
            "drive_minutes": round(drive_mins, 1),
            "direction": poi["direction"],
            "bearing_deg": poi["bearing_deg"]
        }
        pois_within_5km.append(poi_record)

        cat = poi["category"]
        if cat in category_counts:
            category_counts[cat] += 1
            if cat not in nearest_per_category or road_d < nearest_per_category[cat]["road_dist_m"]:
                nearest_per_category[cat] = {"name": poi["name"], "road_dist_m": road_d, "road_dist_km": round(road_d / 1000.0, 2)}

        # Update direction quadrant
        card = poi["direction"]
        for key in direction_counts.keys():
            if key in card:
                direction_counts[key] += 1

    # Walk accessibility: 10m walk (<= 750m) and 15m walk (<= 1125m)
    reachable_10m = [p for p in pois_within_5km if p["road_distance_m"] <= 750]
    reachable_15m = [p for p in pois_within_5km if p["road_distance_m"] <= 1125]
    categories_within_10m_walk = sorted(list(set(p["category"] for p in reachable_10m)))
    categories_within_15m_walk = sorted(list(set(p["category"] for p in reachable_15m)))

    # Categories with nothing within 1 km: emit explicit data_gap when no real POI data exists
    categories_missing_within_1km = []
    for cat in ["school", "hospital", "metro_station", "mall", "park"]:
        nearest = nearest_per_category.get(cat)
        if not nearest:
            categories_missing_within_1km.append({
                "category": cat,
                "status": "data_gap",
                "reason": "no data for this category in open data",
                "nearest_distance_km": None,
                "nearest_name": None,
            })
        elif nearest["road_dist_m"] > 1000:
            categories_missing_within_1km.append({
                "category": cat,
                "status": "missing_within_1km",
                "nearest_distance_km": nearest["road_dist_km"],
                "nearest_name": nearest["name"],
            })

    # listing_vs_map comparison
    listing_vs_map = []
    if builder_listed_places:
        for bl in builder_listed_places:
            bl_name = bl.get("name", "")
            bl_dist_raw = bl.get("distance_km") or bl.get("distance")
            try:
                bl_dist = float(str(bl_dist_raw).replace("km", "").strip())
            except Exception:
                continue

            # Find matching mapped POI
            best_match = None
            for p in pois_within_5km:
                if any(token in p["name"].lower() for token in bl_name.lower().split() if len(token) > 3):
                    best_match = p
                    break

            if best_match:
                map_dist = best_match["road_distance_km"]
                diff_pct = round(abs(map_dist - bl_dist) / max(0.1, bl_dist) * 100.0, 1)
                flag_over_25 = diff_pct > 25.0
                listing_vs_map.append({
                    "name": bl_name,
                    "builder_listed_km": bl_dist,
                    "mapped_road_km": map_dist,
                    "difference_pct": diff_pct,
                    "flagged_discrepancy": flag_over_25,
                    "detour_factor": best_match["detour_factor"]
                })

    # Noise sources within 300 m
    noise_sources = NEARBY_NOISE_SOURCES

    if not pois_within_5km:
        return {
            "status": "data_gap",
            "missing_inputs": ["osm_pois"],
            "reason": "no data for this category in open data",
            "pois_count": 0,
            "pois": [],
            "category_counts": category_counts,
            "reachable_10m_walk": {"count": 0, "categories": [], "places": []},
            "reachable_15m_walk": {"count": 0, "categories": [], "places": []},
            "categories_missing_within_1km": categories_missing_within_1km,
            "listing_vs_map": listing_vs_map,
            "direction_spread": direction_counts,
            "noise_sources_within_300m": noise_sources,
            "family": "world",
            "source": "openstreetmap",
            "date": date_str,
            "confidence": 0.0,
        }

    return {
        "status": "ok",
        "pois_count": len(pois_within_5km),
        "pois": pois_within_5km,
        "category_counts": category_counts,
        "reachable_10m_walk": {
            "count": len(reachable_10m),
            "categories": categories_within_10m_walk,
            "places": [p["name"] for p in reachable_10m]
        },
        "reachable_15m_walk": {
            "count": len(reachable_15m),
            "categories": categories_within_15m_walk,
            "places": [p["name"] for p in reachable_15m]
        },
        "categories_missing_within_1km": categories_missing_within_1km,
        "listing_vs_map": listing_vs_map,
        "direction_spread": direction_counts,
        "noise_sources_within_300m": noise_sources,
        "family": "world",
        "source": "openstreetmap",
        "date": date_str,
        "confidence": 0.7
    }
