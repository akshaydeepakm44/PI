import time
from typing import Any, Dict, List, Optional
from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel, Field

from app.services.rate_limiter import rate_limit_dep
from app.services.routing import calculate_osrm_route

router = APIRouter(prefix="/routing", tags=["Routing"], dependencies=[Depends(rate_limit_dep("geo"))])

_ROUTE_RATE: Dict[str, List[float]] = {}


def _check_route_rate(request: Optional[Request], limit: int = 60, window_s: int = 60) -> None:
    if request is None:
        return
    ip = (request.client.host if request.client else "unknown") or "unknown"
    now = time.time()
    recent = [t for t in _ROUTE_RATE.get(ip, []) if now - t < window_s]
    if len(recent) >= limit:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many routing requests. Please slow down.",
        )
    recent.append(now)
    _ROUTE_RATE[ip] = recent


class RouteRequest(BaseModel):
    origin_lat: float = Field(..., ge=-90.0, le=90.0)
    origin_lon: float = Field(..., ge=-180.0, le=180.0)
    dest_lat: float = Field(..., ge=-90.0, le=90.0)
    dest_lon: float = Field(..., ge=-180.0, le=180.0)
    destination_name: Optional[str] = "Destination"


@router.post("/route", response_model=Dict[str, Any])
def compute_route(req: RouteRequest, request: Request):
    _check_route_rate(request)
    res = calculate_osrm_route(
        origin_lat=req.origin_lat,
        origin_lon=req.origin_lon,
        dest_lat=req.dest_lat,
        dest_lon=req.dest_lon,
        destination_name=req.destination_name,
    )
    if res.get("status") == "error":
        raise HTTPException(status_code=502, detail=res.get("error_message", "Routing failed"))
    return res


@router.post("/point-metrics", response_model=Dict[str, Any])
def compute_point_metrics(req: RouteRequest, request: Request):
    """
    Compute road distance, driving time, and walking time using the configured router.
    Never guesses straight-line distances as routes; returns route_unavailable=True on failure.
    """
    _check_route_rate(request)
    try:
        res = calculate_osrm_route(
            origin_lat=req.origin_lat,
            origin_lon=req.origin_lon,
            dest_lat=req.dest_lat,
            dest_lon=req.dest_lon,
            destination_name=req.destination_name,
        )
        if res.get("status") != "success" or res.get("road_distance_km") is None or res.get("estimated_duration_mins") is None:
            return {
                "route_unavailable": True,
                "road_distance_km": None,
                "driving_minutes": None,
                "walking_minutes": None,
                "straight_line_distance_km": res.get("straight_line_distance_km"),
            }
        dist_km = float(res["road_distance_km"])
        driving_min = int(round(float(res["estimated_duration_mins"])))
        walking_min = int(round((dist_km / 4.8) * 60))
        return {
            "route_unavailable": False,
            "road_distance_km": round(dist_km, 2),
            "driving_minutes": driving_min,
            "walking_minutes": walking_min,
            "straight_line_distance_km": res.get("straight_line_distance_km"),
        }
    except Exception:
        return {
            "route_unavailable": True,
            "road_distance_km": None,
            "driving_minutes": None,
            "walking_minutes": None,
        }
