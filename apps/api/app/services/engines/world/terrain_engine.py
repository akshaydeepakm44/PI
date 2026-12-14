import math
import datetime
from typing import Any, Dict, List, Optional
from app.services.engines.models import CalcResult

MANDATORY_DISCLAIMER = "terrain-derived, not a flood or drainage assessment"

def compute_terrain_elevation_analysis(
    property_lat: Optional[float],
    property_lon: Optional[float],
    elevation_data: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    """
    Computes site elevation statistics relative to a 1 km ring when real DEM elevation data is supplied.
    Mandatory disclaimer: 'terrain-derived, not a flood or drainage assessment'.
    Plausibility guards:
    - requires valid latitude and longitude coordinates, otherwise returns status='data_gap'.
    - requires real elevation_data with site_elevation_m and ring_samples; never fabricates terrain.
    - checks that elevation values fall within valid geographical range (-50m to 9000m).
    """
    date_str = datetime.date.today().isoformat()
    if property_lat is None or property_lon is None:
        return {
            "status": "data_gap",
            "missing_inputs": ["latitude", "longitude"],
            "disclaimer": MANDATORY_DISCLAIMER,
            "family": "world",
            "source": "open-elevation",
            "date": date_str,
            "confidence": 0.0
        }

    # Plausibility check for coordinates
    if not (-90.0 <= property_lat <= 90.0 and -180.0 <= property_lon <= 180.0):
        return {
            "status": "data_gap",
            "missing_inputs": ["invalid_coordinates"],
            "disclaimer": MANDATORY_DISCLAIMER,
            "family": "world",
            "source": "open-elevation",
            "date": date_str,
            "confidence": 0.0
        }

    if not elevation_data or elevation_data.get("site_elevation_m") is None or not elevation_data.get("ring_samples"):
        return {
            "status": "data_gap",
            "missing_inputs": ["elevation_dem"],
            "reason": "Real DEM elevation data not supplied; terrain analysis withheld.",
            "disclaimer": MANDATORY_DISCLAIMER,
            "family": "world",
            "source": "open-elevation",
            "date": date_str,
            "confidence": 0.0
        }

    site_elevation_m = float(elevation_data["site_elevation_m"])
    ring_samples = elevation_data["ring_samples"]
    all_elevs = [float(s["elevation_m"]) for s in ring_samples if s.get("elevation_m") is not None]
    if not all_elevs or not (-50.0 <= site_elevation_m <= 9000.0) or any(not (-50.0 <= e <= 9000.0) for e in all_elevs):
        return {
            "status": "data_gap",
            "missing_inputs": ["valid_elevation_dem"],
            "reason": "Supplied elevation values failed plausibility bounds (-50m to 9000m).",
            "disclaimer": MANDATORY_DISCLAIMER,
            "family": "world",
            "source": "open-elevation",
            "date": date_str,
            "confidence": 0.0
        }

    mean_ring_elevation = round(sum(all_elevs) / len(all_elevs), 1)
    delta_vs_mean = round(site_elevation_m - mean_ring_elevation, 1)

    sorted_all = sorted(all_elevs + [site_elevation_m])
    rank = sorted_all.index(site_elevation_m) + 1
    total_samples = len(sorted_all)
    percentile = round(((rank - 1) / max(1, total_samples - 1)) * 100.0, 1)

    nearest_low_point = elevation_data.get("nearest_low_point")
    flow_accumulation_distance_m = elevation_data.get("flow_accumulation_path_distance_m")

    return {
        "status": "ok",
        "site_elevation_m": round(site_elevation_m, 1),
        "mean_1km_ring_elevation_m": mean_ring_elevation,
        "relative_elevation_delta_m": delta_vs_mean,
        "percentile_in_1km_ring": percentile,
        "nearest_low_point": nearest_low_point,
        "flow_accumulation_path_distance_m": flow_accumulation_distance_m,
        "flow_accumulation_within_500m": (flow_accumulation_distance_m is not None and flow_accumulation_distance_m <= 500),
        "disclaimer": MANDATORY_DISCLAIMER,
        "family": "world",
        "source": "open-elevation",
        "date": date_str,
        "confidence": 0.7
    }
