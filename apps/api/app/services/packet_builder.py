import json
import re
from typing import Any, Dict, List, Optional
from app.services.engines import (
    offer_skew,
    marginal_cost,
    usable_foot,
    true_cheque,
    check_floor_rise_conflict,
    density_per_floor,
    consistency,
    basement_footprint,
    straight_line_distances,
    annual_commute_hours,
    implied_speed,
    claim_ledger,
    calculate_solar_seasons,
    calculate_tower_shadows,
    calculate_facade_sunlight,
    calculate_price_orientation_delta,
    calculate_central_green_shade,
    calculate_air_quality_metrics,
    compute_peer_cohort_analysis,
    compute_map_engine_analysis,
    compute_terrain_elevation_analysis,
    compute_peer_engine_analysis,
    lookup_registration,
    compare_record_with_builder_data,
    ASSUMPTIONS_REGISTRY,
    CalcResult
)
from app.services.air_quality import fetch_air_quality_7d

# Strict ALLOW-LIST of permitted property fields.
# Anything not explicitly listed here (e.g. owner_x, seller_y, pan_z, aadhaar, bank) is dropped.
ALLOWED_PROPERTY_FIELDS = {
    "id",
    "property_id",
    "name",
    "property_type",
    "state",
    "city",
    "locality",
    "latitude",
    "longitude",
    "unit_count",
    "total_units",
    "floors",
    "site_acres",
    "acreage",
    "area",
    "area_unit",
    "declared_units_per_floor",
    "additional_charges",
    "maintenance_charges",
    "modules_data",
    "configurations",
    "unit_plans",
    "pricing_breakdown",
    "pricing_model",
    "transit_routes",
    "commute_hubs",
    "amenities",
    "utilities",
    "construction_status",
    "air_quality_index",
    "aqi",
    "liveability_ratings",
    "cycling_infrastructure",
    "outdoor_amenities",
}

ALLOWED_MODULES_DATA_KEYS = {
    "configurations",
    "unit_configurations",
    "pricing_breakdown",
    "towers",
    "master_plan",
    "commute_hubs",
    "commute_places",
    "tower_entrances",
    "clubhouse_coords",
    "tower_footprints",
    "green_space",
    "neighbourhood_places",
    "neighborhood_points",
    "liveability_ratings",
    "cycling_infrastructure",
    "indoor_amenities",
    "outdoor_amenities",
    "sustainability",
    "safety"
}

def filter_by_allow_list(data: Dict[str, Any]) -> Dict[str, Any]:
    """
    Safeguard: filters dictionary strictly by allow-list.
    Automatically rejects any key containing 'owner', 'seller', 'pan', 'aadhaar', or not allowed.
    """
    if not isinstance(data, dict):
        return {}

    clean = {}
    for k, v in data.items():
        k_lower = k.lower()
        # Explicit block for any pattern containing sensitive terms
        if any(term in k_lower for term in ["owner", "seller", "pan", "aadhaar", "bank", "contact", "phone", "email"]):
            continue
        if k in ALLOWED_PROPERTY_FIELDS:
            if k == "modules_data" and isinstance(v, dict):
                clean[k] = {
                    sub_k: sub_v for sub_k, sub_v in v.items()
                    if sub_k in ALLOWED_MODULES_DATA_KEYS
                }
            else:
                clean[k] = v
    return clean

def _make_claim_id(point_type: str, idx: int, name: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "_", (name or "item").lower()).strip("_")[:24] or "item"
    return f"bc_{point_type}_{idx}_{slug}"


def _extract_builder_claims(clean_prop: Dict[str, Any], md: Dict[str, Any], target_type: str) -> List[Dict[str, Any]]:
    """Extracts builder-submitted claims with stable claim_id and source='builder_claim'."""
    claims: List[Dict[str, Any]] = []
    pts = md.get("neighborhood_points") or []
    if isinstance(pts, list):
        for idx, pt in enumerate(pts):
            if not isinstance(pt, dict) or not pt.get("name"):
                continue
            ptype = (pt.get("point_type") or "neighbourhood").lower()
            if ptype != target_type:
                continue
            claims.append({
                "claim_id": _make_claim_id(target_type, idx, pt["name"]),
                "source": "builder_claim",
                "unverified": True,
                "point_type": ptype,
                "name": pt["name"],
                "category": pt.get("category") or ptype,
                "stated_distance_km": pt.get("road_distance_km") if pt.get("road_distance_km") is not None else pt.get("distance_km"),
                "stated_duration_mins": pt.get("driving_minutes") if pt.get("driving_minutes") is not None else pt.get("duration_mins"),
            })

    if target_type == "neighbourhood":
        np_legacy = md.get("neighbourhood_places") or {}
        if isinstance(np_legacy, dict):
            idx = len(claims)
            for cat, arr in np_legacy.items():
                if not isinstance(arr, list):
                    continue
                for item in arr:
                    if isinstance(item, (list, tuple)) and len(item) >= 1 and item[0]:
                        dist_val = None
                        if len(item) >= 3 and item[2]:
                            m = re.search(r"(\d+(?:\.\d+)?)", str(item[2]))
                            if m:
                                dist_val = float(m.group(1))
                        claims.append({
                            "claim_id": _make_claim_id("neighbourhood", idx, str(item[0])),
                            "source": "builder_claim",
                            "unverified": True,
                            "point_type": "neighbourhood",
                            "name": str(item[0]),
                            "category": str(cat),
                            "stated_distance_km": dist_val,
                            "stated_duration_mins": None,
                        })
                        idx += 1

    elif target_type == "commute":
        legacy_commute = md.get("commute_hubs") or md.get("commute_places") or clean_prop.get("commute_hubs") or clean_prop.get("transit_routes") or []
        if isinstance(legacy_commute, list):
            existing_names = {c["name"].lower() for c in claims}
            for idx, hub in enumerate(legacy_commute, start=len(claims)):
                if not isinstance(hub, dict) or not hub.get("name"):
                    continue
                if hub["name"].lower() in existing_names:
                    continue
                claims.append({
                    "claim_id": _make_claim_id("commute", idx, hub["name"]),
                    "source": "builder_claim",
                    "unverified": True,
                    "point_type": "commute",
                    "name": hub["name"],
                    "category": hub.get("subtitle") or hub.get("category") or "commute",
                    "stated_distance_km": float(hub["distance_km"]) if hub.get("distance_km") not in (None, "") else None,
                    "stated_duration_mins": float(hub["duration_mins"]) if hub.get("duration_mins") not in (None, "") else None,
                })

    elif target_type == "liveability":
        ratings = md.get("liveability_ratings") or clean_prop.get("liveability_ratings") or []
        if isinstance(ratings, list):
            for idx, r in enumerate(ratings):
                if not isinstance(r, dict):
                    continue
                label = r.get("label") or r.get("category")
                if not label:
                    continue
                claims.append({
                    "claim_id": _make_claim_id("liveability", idx, str(label)),
                    "source": "builder_claim",
                    "unverified": True,
                    "point_type": "liveability",
                    "name": str(label),
                    "category": str(r.get("verdict") or "rating"),
                    "stated_distance_km": None,
                    "stated_duration_mins": None,
                    "stated_value": r.get("score_text") or r.get("score") or r.get("value"),
                })
        cyc = md.get("cycling_infrastructure") or clean_prop.get("cycling_infrastructure")
        if isinstance(cyc, dict) and cyc:
            claims.append({
                "claim_id": _make_claim_id("liveability", len(claims), "cycling_infrastructure"),
                "source": "builder_claim",
                "unverified": True,
                "point_type": "liveability",
                "name": "Cycling Infrastructure",
                "category": "cycling",
                "stated_distance_km": round(float(cyc["trackLengthMeters"]) / 1000.0, 2) if cyc.get("trackLengthMeters") else None,
                "stated_duration_mins": None,
            })

    return claims


def build_calculation_packet(
    property_data: Dict[str, Any],
    module: str,
    assumptions_override: Optional[Dict[str, Any]] = None,
    peer_properties: Optional[List[Dict[str, Any]]] = None
) -> Dict[str, Any]:
    """
    Builds a compact calculation packet for a property and module.
    Only contains results, assumptions, data_gaps, and metadata.
    Raw property data is never sent to the LLM.
    """
    # 1. Filter property data strictly by allow-list
    module = (module or "").replace("-", "_")
    if module == "units":
        module = "pricing"
    clean_prop = filter_by_allow_list(property_data)
    property_id = clean_prop.get("id") or clean_prop.get("property_id")

    results: List[CalcResult] = []
    data_gaps: List[Dict[str, str]] = []
    assumptions_used: Dict[str, Any] = {}

    # D4: Admit active, buyer-visible, AI-tagged dynamic fields as unverified builder_claims
    raw_md = property_data.get("modules_data") if isinstance(property_data, dict) else None
    if isinstance(raw_md, dict) and isinstance(raw_md.get("dynamic_fields"), dict) and raw_md["dynamic_fields"]:
        try:
            from app.database import SessionLocal
            from app.services.form_schema_service import get_ai_tagged_dynamic_claims
            _db = SessionLocal()
            try:
                tagged_claims = get_ai_tagged_dynamic_claims(_db, raw_md)
            finally:
                _db.close()
            if tagged_claims:
                tag_to_modules = {
                    "surroundings_claim": {"neighbourhood"},
                    "commute_destination": {"commute"},
                    "livability_input": {"liveability", "sustainability"},
                    "orientation": {"master_plan"},
                    "pricing": {"pricing"},
                    "amenity": {"amenities"},
                }
                relevant_claims = [
                    c for c in tagged_claims
                    if module in tag_to_modules.get(c["ai_role_tag"], {module})
                ]
                clean_prop.setdefault("modules_data", {})["dynamic_fields"] = {
                    c["field_key"]: c["value"] for c in tagged_claims
                }
                if relevant_claims:
                    results.append(
                        CalcResult(
                            id="dynamic_builder_claims",
                            value={"claims": relevant_claims, "source": "builder_claim"},
                            unit="list",
                            formula_text="Active non-private dynamic fields tagged for this AI module",
                        )
                    )
        except Exception:
            pass

    md = clean_prop.get("modules_data", {}) or {}
    configs = md.get("configurations") or clean_prop.get("configurations") or clean_prop.get("unit_plans", []) or []
    pb = md.get("pricing_breakdown") or clean_prop.get("pricing_breakdown") or clean_prop.get("pricing_model", {}) or {}
    towers = md.get("towers") or clean_prop.get("towers", []) or []
    commute = list(md.get("commute_hubs") or md.get("commute_places") or clean_prop.get("transit_routes") or clean_prop.get("commute_hubs", []) or [])
    for pt in (md.get("neighborhood_points") or []):
        if isinstance(pt, dict) and (pt.get("point_type") or "").lower() == "commute" and pt.get("name"):
            commute.append({
                "name": pt["name"],
                "subtitle": pt.get("note") or pt.get("category") or "commute",
                "distance_km": pt.get("road_distance_km") if pt.get("road_distance_km") is not None else (pt.get("distance_km") or 0),
                "duration_mins": pt.get("driving_minutes") if pt.get("driving_minutes") is not None else (pt.get("duration_mins") or 0),
                "source": "builder_claim",
            })
    amenities = clean_prop.get("amenities", []) or []
    utilities = clean_prop.get("utilities", []) or []

    # =========================================================================
    # MODULE: PRICING (Unit plans and pricing)
    # =========================================================================
    if module == "pricing":
        for i, cfg in enumerate(configs):
            cfg_name = cfg.get("name", f"Unit {i+1}")
            price = cfg.get("price") or (cfg.get("price_cr", 0) * 10_000_000 if cfg.get("price_cr") else None)
            sba = cfg.get("sbu_sqft") or cfg.get("super_built_up_sqft")
            carpet = cfg.get("carpet_sqft") or cfg.get("carpet")
            balcony = cfg.get("balcony_sqft") or cfg.get("balcony")
            common_area = cfg.get("common_area_sqft") or cfg.get("common_area")
            res = usable_foot(
                price=price,
                sba=sba,
                carpet=carpet,
                balcony=balcony,
                common_area=common_area,
                base_rate=pb.get("base_rate")
            )
            res.id = f"usable_foot_{cfg_name.lower().replace(' ', '_')}"
            results.append(res)

        if len(configs) >= 2:
            c1, c2 = configs[0], configs[1]
            p1 = c1.get("price") or (c1.get("price_cr", 0) * 10_000_000)
            p2 = c2.get("price") or (c2.get("price_cr", 0) * 10_000_000)
            carpet1 = c1.get("carpet_sqft") or c1.get("carpet")
            carpet2 = c2.get("carpet_sqft") or c2.get("carpet")
            m_res = marginal_cost(
                price_a=p1,
                price_b=p2,
                carpet_a=carpet1,
                carpet_b=carpet2
            )
            results.append(m_res)

        # Check for conflicting sources in floor rise
        add_charges = clean_prop.get("additional_charges")
        conflict = check_floor_rise_conflict(add_charges, pb.get("floor_rise"))
        sample_sba = configs[0].get("sbu_sqft") or configs[0].get("super_built_up_sqft", 1300) if configs else 1300
        start_floor = pb.get("floor_rise_start_floor") or pb.get("start_floor") or 4
        c = configs[0] if configs else None
        p = (c.get("price") or (c.get("price_cr", 0) * 10_000_000)) if c else None

        max_floor = int(clean_prop["floors"]) if clean_prop.get("floors") else None
        if conflict:
            rate_pb = float(conflict["values"]["pricing_breakdown.floor_rise"])
            rate_ac = float(conflict["values"]["additional_charges"])
            data_gaps.append({
                "field": "floor_rise_rate",
                "module": "pricing",
                "needed_for": "offer_skew and true_cheque",
                "status": "conflict",
                "values": conflict["values"],
                "description": f"Floor rise appears as ₹{int(rate_ac)} and ₹{int(rate_pb)} per sq ft in builder documentation, which applies?"
            })

            # Do NOT compute a single unconfirmed offer_skew or true_cheque.
            # Instead, return labelled scenarios for each conflicting rate.
            for rate, rate_id in [(rate_pb, "scenario_floor_rise_rate_25"), (rate_ac, "scenario_floor_rise_rate_50")]:
                int_rate = int(rate)
                # Offer skew scenario (only when project has more floors than start_floor)
                if max_floor and max_floor > int(start_floor):
                    sk_scen = offer_skew(
                        floor_rise_per_sqft=rate,
                        start_floor=start_floor,
                        area_sqft=sample_sba,
                        floors_list=[int(start_floor) + 1, max_floor]
                    )
                    sk_scen.id = f"offer_skew_scenario_rate_{int_rate}"
                    sk_scen.status = "scenario"
                    sk_scen.assumptions = [rate_id]
                    results.append(sk_scen)

                # True cheque scenario
                if c:
                    tc_scen = true_cheque(
                        headline=p,
                        floor=12,
                        sba=sample_sba,
                        floor_rise=rate,
                        facing_premium=pb.get("facing_premium"),
                        view_premium=pb.get("view_premium"),
                        parking=pb.get("parking_charges") or pb.get("parking"),
                        corpus=pb.get("corpus_fund") or pb.get("corpus"),
                        maintenance_deposit=pb.get("maintenance_deposit"),
                        start_floor=start_floor,
                        assumptions_override=assumptions_override
                    )
                    tc_scen.id = f"true_cheque_scenario_rate_{int_rate}"
                    tc_scen.status = "scenario"
                    tc_scen.assumptions = [rate_id, "premiums_apply"]
                    results.append(tc_scen)
        else:
            raw_floor_rise = pb.get("floor_rise_per_sqft") or pb.get("floor_rise_rate") or pb.get("floor_rise")
            floor_rise = None
            if isinstance(raw_floor_rise, (int, float)):
                floor_rise = float(raw_floor_rise)
            elif isinstance(raw_floor_rise, str):
                m = re.search(r"(\d+(?:\.\d+)?)", raw_floor_rise)
                floor_rise = float(m.group(1)) if m else None

            if floor_rise is not None and max_floor and max_floor > int(start_floor):
                skew_res = offer_skew(
                    floor_rise_per_sqft=floor_rise,
                    start_floor=start_floor,
                    area_sqft=sample_sba,
                    floors_list=[int(start_floor) + 1, max_floor]
                )
                results.append(skew_res)

            if c and floor_rise is not None:
                target_floor = min(12, max_floor) if max_floor else 1
                t_res = true_cheque(
                    headline=p,
                    floor=target_floor,
                    sba=sample_sba,
                    floor_rise=floor_rise,
                    facing_premium=pb.get("facing_premium"),
                    view_premium=pb.get("view_premium"),
                    parking=pb.get("parking_charges") or pb.get("parking"),
                    corpus=pb.get("corpus_fund") or pb.get("corpus"),
                    maintenance_deposit=pb.get("maintenance_deposit"),
                    start_floor=start_floor,
                    assumptions_override=assumptions_override
                )
                results.append(t_res)

        lat = clean_prop.get("latitude")
        lon = clean_prop.get("longitude")
        if lat is not None and lon is not None and configs:
            plan_north = float(md.get("plan_north_bearing") or 0.0)
            po_res = calculate_price_orientation_delta(lat, lon, configs, plan_north)
            results.append(po_res)

    # =========================================================================
    # MODULE: MASTER PLAN (Master plan and towers)
    # =========================================================================
    elif module == "master_plan":
        declared_upf = clean_prop.get("declared_units_per_floor") or 10
        d_res = density_per_floor(
            blocks=towers,
            declared_units_per_floor=declared_upf
        )
        results.append(d_res)

        u_count = clean_prop.get("unit_count") or clean_prop.get("total_units")
        c_res = consistency(
            blocks=towers,
            declared_total_units=u_count
        )
        results.append(c_res)

        # Check for uncertain semantics in consistency
        if c_res.value and c_res.value.get("semantic_uncertain"):
            data_gaps.append({
                "field": "units_per_floor_semantic",
                "module": "master_plan",
                "needed_for": "consistency",
                "description": c_res.value.get("semantic_note", "Builder needs to clarify units_per_floor semantic")
            })

        site_acres = (
            (md.get("master_plan") or {}).get("acreage")
            or (md.get("master_plan") or {}).get("site_area_acres")
            or md.get("site_acres")
            or clean_prop.get("site_acres")
        )
        if site_acres is None and clean_prop.get("area"):
            try:
                raw_area = float(clean_prop["area"])
                a_unit = str(clean_prop.get("area_unit") or "").lower()
                if "acre" in a_unit:
                    site_acres = raw_area
                elif "sq m" in a_unit or "sqm" in a_unit:
                    site_acres = round(raw_area / 4046.8564, 4)
                elif "sq" in a_unit:
                    site_acres = round(raw_area / 43560.0, 4)
            except (TypeError, ValueError):
                site_acres = None
        b_res = basement_footprint(
            unit_count=u_count,
            site_acres=site_acres,
            assumptions_override=assumptions_override
        )
        if b_res.status == "implausible_input":
            data_gaps.append({
                "field": "site_acres",
                "module": "master_plan",
                "needed_for": "basement_footprint",
                "status": "implausible_input",
                "description": "Calculated site density or basement parking footprint exceeds plausibility thresholds; verified site acreage required from seller."
            })
        else:
            results.append(b_res)

        entrances = md.get("tower_entrances")
        clubhouse = md.get("clubhouse_coords")
        if entrances and clubhouse:
            s_res = straight_line_distances(tower_entrances=entrances, clubhouse_xy=clubhouse)
            results.append(s_res)
        else:
            data_gaps.append({
                "field": "tower_entrances_and_clubhouse_coords",
                "module": "master_plan",
                "needed_for": "straight_line_distances",
                "description": "Seller needs to supply coordinates of tower entrances and central clubhouse"
            })

        # Solar & Shadows analysis for master plan
        lat = clean_prop.get("latitude") or 17.447
        lon = clean_prop.get("longitude") or 78.318
        floors = clean_prop.get("floors") or 24
        solar_s_res = calculate_solar_seasons(lat, lon)
        results.append(solar_s_res)
        shadow_res = calculate_tower_shadows(lat, lon, floors, site_acres, assumptions_override)
        results.append(shadow_res)
        t_footprints = md.get("tower_footprints")
        shade_res = calculate_central_green_shade(lat, lon, t_footprints)
        results.append(shade_res)

    # =========================================================================
    # MODULE: COMMUTE (Neighbourhood and commute)
    # =========================================================================
    elif module == "commute":
        commute_claims = _extract_builder_claims(clean_prop, md, "commute")
        if commute_claims:
            results.append(CalcResult(
                id="builder_claims_commute",
                value={"source": "builder_claim", "unverified": True, "claims": commute_claims},
                formula_text="Builder-stated commute claims (unverified)",
                inputs={"claims_count": len(commute_claims)}
            ))
        if commute:
            for hub in commute:
                h_name = hub.get("name", "Destination")
                dist = float(hub.get("distance_km", 0))
                dur = float(hub.get("duration_mins", 0))
                
                s_res = implied_speed(distance_km=dist, minutes=dur)
                sanitized_name = h_name.lower().replace(' ', '_').replace('(', '').replace(')', '')
                s_res.id = f"implied_speed_{sanitized_name}"
                results.append(s_res)

                h_lower = h_name.lower()
                sub_lower = str(hub.get("subtitle", "")).lower()

                # Robust destination type classification
                if hub.get("destination_type"):
                    dest_type = hub.get("destination_type")
                elif "school of business" in h_lower or "business school" in h_lower or "isb" in h_lower or "college" in h_lower or "university" in h_lower or "campus" in sub_lower:
                    dest_type = "higher_education"
                elif "school" in h_lower or "academy" in h_lower or "vidyalaya" in h_lower:
                    dest_type = "school"
                elif "office" in sub_lower or "cyber city" in h_lower or "tech park" in h_lower or "it" in sub_lower:
                    dest_type = "office"
                else:
                    dest_type = "other"

                if dest_type in ["office", "school", "higher_education"]:
                    h_res = annual_commute_hours(
                        one_way_minutes=dur,
                        destination_type=dest_type,
                        assumptions_override=assumptions_override
                    )
                    h_res.id = f"annual_commute_hours_{sanitized_name}"
                    if h_res.value:
                        h_res.value["destination_name"] = h_name
                        h_res.value["distance_km"] = dist
                    results.append(h_res)
                else:
                    data_gaps.append({
                        "field": f"transit_frequency_{sanitized_name}",
                        "module": "commute",
                        "needed_for": "annual_commute_hours",
                        "status": "scenario_dependent",
                        "description": f"Destination '{h_name}' is recreational/transit infrastructure ({hub.get('subtitle', 'destination')}); annual transit depends on individual buyer usage and is not established."
                    })
        else:
            data_gaps.append({
                "field": "commute_hubs",
                "module": "commute",
                "needed_for": "annual_commute_hours and implied_speed",
                "description": "Seller needs to supply commute destinations with distances and durations"
            })

        # Also locate famous nearby areas & transit/landmark resources from persisted OSM surroundings
        c_lat = clean_prop.get("latitude")
        c_lon = clean_prop.get("longitude")
        if c_lat is not None and c_lon is not None:
            ov_commute = None
            research_c = getattr(property_data, "research", None) if not isinstance(property_data, dict) else None
            if research_c and getattr(research_c, "status", None) != "stale" and isinstance(getattr(research_c, "nearby_pois", None), dict):
                meta_c = research_c.source_metadata if isinstance(research_c.source_metadata, dict) else {}
                r_lat_c = meta_c.get("latitude")
                r_lon_c = meta_c.get("longitude")
                if r_lat_c is None or r_lon_c is None or (abs(float(r_lat_c) - float(c_lat)) <= 0.001 and abs(float(r_lon_c) - float(c_lon)) <= 0.001):
                    ov_commute = {"categories": research_c.nearby_pois, "attribution": meta_c.get("attribution") or "© OpenStreetMap contributors"}
            elif isinstance(property_data, dict) and isinstance(property_data.get("persisted_surroundings"), dict):
                ov_commute = property_data.get("persisted_surroundings")

            if ov_commute and isinstance(ov_commute.get("categories"), dict):
                nearby_resources = {}
                for cat, items in ov_commute["categories"].items():
                    if isinstance(items, list) and items:
                        nearby_resources[cat] = [
                            {
                                "name": it.get("name"),
                                "type": it.get("type"),
                                "distance_km": it.get("distance_km"),
                                "distance_label": "approx. straight-line distance",
                            }
                            for it in items[:4]
                            if it.get("name")
                        ]
                if nearby_resources:
                    results.append(CalcResult(
                        id="nearby_commute_resources",
                        value={
                            "attribution": ov_commute.get("attribution") or "© OpenStreetMap contributors",
                            "city": clean_prop.get("city"),
                            "locality": clean_prop.get("locality"),
                            "categories": nearby_resources,
                        },
                        formula_text="Persisted OpenStreetMap nearby transit & landmark resources within 5 km",
                        inputs={"latitude": c_lat, "longitude": c_lon}
                    ))

    # =========================================================================
    # MODULE: AMENITIES
    # =========================================================================
    elif module == "amenities":
        u_count = clean_prop.get("unit_count") or clean_prop.get("total_units") or 0
        amenities_list = clean_prop.get("amenities") or []
        md = clean_prop.get("modules_data") or {}
        indoor = clean_prop.get("indoor_amenities") or md.get("indoor_amenities") or {}
        outdoor = clean_prop.get("outdoor_amenities") or md.get("outdoor_amenities") or {}

        indoor_items = [
            k for k, v in indoor.items()
            if isinstance(v, dict) and v.get("available")
        ] if isinstance(indoor, dict) else []
        outdoor_items = [
            k for k, v in outdoor.items()
            if k not in ("notes", "clubhouseSqFt") and bool(v)
        ] if isinstance(outdoor, dict) else []
        ch_sqft = float(outdoor.get("clubhouseSqFt") or 0) if isinstance(outdoor, dict) and outdoor.get("clubhouseSqFt") else 0.0

        has_any_amenities = bool(amenities_list) or bool(indoor_items) or bool(outdoor_items) or ch_sqft > 0
        if has_any_amenities:
            sqft_per_home = round(ch_sqft / u_count, 2) if (u_count and ch_sqft > 0) else 0.0
            results.append(CalcResult(
                id="clubhouse_allocation",
                value={
                    "clubhouse_total_sqft": ch_sqft,
                    "total_units": u_count,
                    "sqft_per_home": sqft_per_home,
                    "clubhouse_amenities_count": len(indoor_items),
                    "podium_outdoor_amenities_count": len(outdoor_items),
                    "total_amenities_count": len(amenities_list) + len(indoor_items) + len(outdoor_items),
                },
                unit="sq ft / home",
                formula_text="Direct read from builder-entered indoor, outdoor, and clubhouse fields",
                inputs={"clubhouse_total_sqft": ch_sqft, "total_units": u_count}
            ))
        else:
            data_gaps.append({
                "field": "amenities",
                "module": "amenities",
                "needed_for": "amenities_audit",
                "description": "No indoor, outdoor, or clubhouse amenities have been provided by the builder yet."
            })

    # =========================================================================
    # MODULE: SUSTAINABILITY
    # =========================================================================
    elif module == "sustainability":
        u_count = clean_prop.get("unit_count") or clean_prop.get("total_units")
        green_stage = clean_prop.get("green_certification_stage")
        fire_noc_type = clean_prop.get("fire_noc_type")
        fire_noc_date = clean_prop.get("fire_noc_date")
        md = clean_prop.get("modules_data") or {}
        sust_data = clean_prop.get("sustainability") or md.get("sustainability") or {}
        safety_data = clean_prop.get("safety") or md.get("safety") or {}

        sust_items = {
            k: v for k, v in sust_data.items()
            if isinstance(v, str) and v.strip()
        } if isinstance(sust_data, dict) else {}
        safety_items = {
            k: v for k, v in safety_data.items()
            if (isinstance(v, bool) and v) or (isinstance(v, str) and v.strip())
        } if isinstance(safety_data, dict) else {}

        if green_stage or fire_noc_type or sust_items or safety_items:
            results.append(CalcResult(
                id="certification_audit",
                value={
                    "green_certification_stage": green_stage or "Not provided",
                    "fire_safety_noc_type": fire_noc_type or (safety_items.get("fireNocStatus") if isinstance(safety_items, dict) else None) or "Not provided",
                    "fire_safety_noc_date": fire_noc_date or "Not provided",
                    "construction_status": clean_prop.get("construction_status") or "Not provided",
                    "target_possession_date": clean_prop.get("possession_date") or "Not provided",
                    "unit_count": u_count,
                    "sustainability_features_count": len(sust_items),
                    "safety_features_count": len(safety_items),
                    "sustainability_features": sust_items,
                    "safety_features": safety_items,
                },
                unit="status",
                formula_text="Direct read from builder-entered certification, sustainability, and safety fields",
                inputs={"green_certification_stage": green_stage, "fire_noc_type": fire_noc_type}
            ))
        else:
            data_gaps.append({
                "field": "certification_and_sustainability",
                "module": "sustainability",
                "needed_for": "certification_audit",
                "missing_fields": ["green_certification_stage", "fire_noc_type", "sustainability", "safety"],
                "description": "Green certification, sustainability, and safety details have not been provided by the builder yet."
            })

    # =========================================================================
    # MODULE: NEIGHBOURHOOD (Spatial POIs & Terrain around confirmed pin)
    # =========================================================================
    elif module == "neighbourhood":
        neigh_claims = _extract_builder_claims(clean_prop, md, "neighbourhood")
        if neigh_claims:
            results.append(CalcResult(
                id="builder_claims_neighbourhood",
                value={"source": "builder_claim", "unverified": True, "claims": neigh_claims},
                formula_text="Builder-stated surroundings claims (unverified)",
                inputs={"claims_count": len(neigh_claims)}
            ))
        lat = clean_prop.get("latitude")
        lon = clean_prop.get("longitude")
        if lat is None or lon is None:
            data_gaps.append({
                "field": "coordinates",
                "module": "neighbourhood",
                "needed_for": "spatial_neighbourhood_analysis",
                "description": "Property latitude and longitude were not provided by the builder; cannot run OpenStreetMap or terrain analysis."
            })
        else:
            builder_places = clean_prop.get("transit_routes") or clean_prop.get("commute_hubs") or []
            map_analysis = compute_map_engine_analysis(lat, lon, builder_places)
            results.append(CalcResult(
                id="map_engine_analysis",
                value=map_analysis,
                formula_text="OpenStreetMap spatial routing, detour factor and accessibility audit",
                inputs={"latitude": lat, "longitude": lon}
            ))

            # Read persisted surroundings from PropertyResearch (never call live Overpass on a buyer request)
            ov = None
            research = getattr(property_data, "research", None) if not isinstance(property_data, dict) else None
            if research and getattr(research, "status", None) != "stale" and isinstance(getattr(research, "nearby_pois", None), dict):
                meta = research.source_metadata if isinstance(research.source_metadata, dict) else {}
                r_lat = meta.get("latitude")
                r_lon = meta.get("longitude")
                coords_match = (
                    r_lat is None or r_lon is None or
                    (abs(float(r_lat) - float(lat)) <= 0.001 and abs(float(r_lon) - float(lon)) <= 0.001)
                )
                if coords_match:
                    cat_scores = meta.get("category_scores")
                    if not isinstance(cat_scores, dict) and isinstance(research.poi_summary, dict):
                        cat_scores = {
                            k: v for k, v in research.poi_summary.items()
                            if isinstance(v, dict) and ("score" in v or "data_confidence" in v)
                        }
                    ov = {
                        "status": "success",
                        "categories": research.nearby_pois,
                        "category_scores": cat_scores or {},
                        "tier_counts": meta.get("tier_counts") or {},
                        "regional_sanity_downgraded": bool(meta.get("regional_sanity_downgraded")),
                        "total_pois": meta.get("total_pois") or sum(len(v) for v in research.nearby_pois.values() if isinstance(v, list)),
                        "attribution": meta.get("attribution") or "© OpenStreetMap contributors",
                    }
            elif isinstance(property_data, dict) and isinstance(property_data.get("persisted_surroundings"), dict):
                ov = property_data.get("persisted_surroundings")

            if ov and ov.get("total_pois", 0) > 0:
                total_p = ov.get("total_pois", 0)
                tiers = ov.get("tier_counts") or {}
                under_1km = tiers.get("under_1km", 0)
                compact_cats = {
                    cat: [
                        {
                            "place_id": it.get("place_id"),
                            "name": it.get("name"),
                            "distance_km": it.get("distance_km"),
                            "distance_label": "approx. straight-line distance",
                            "type": it.get("type"),
                        }
                        for it in items[:5]
                    ]
                    for cat, items in (ov.get("categories") or {}).items()
                    if items
                }
                results.append(CalcResult(
                    id="nearby_osm_pois",
                    value={
                        "attribution": ov.get("attribution") or "© OpenStreetMap contributors",
                        "total_pois": total_p,
                        "under_1km_count": under_1km,
                        "under_1km_pct": round((under_1km / total_p) * 100.0, 1) if total_p else 0.0,
                        "tier_counts": tiers,
                        "regional_sanity_downgraded": bool(ov.get("regional_sanity_downgraded")),
                        "category_scores": ov.get("category_scores") or {},
                        "categories": compact_cats,
                    },
                    formula_text="Persisted OpenStreetMap Overpass 5 km spatial POI discovery (straight-line distance)",
                    inputs={"latitude": lat, "longitude": lon, "radius_m": 5000}
                ))

                from app.services.engines.world.surroundings_engine import audit_surroundings_claims
                audit_res = audit_surroundings_claims(neigh_claims, ov)
                results.append(CalcResult(
                    id="surroundings_audit",
                    value=audit_res,
                    formula_text="Builder surroundings claim audit against persisted OpenStreetMap POIs",
                    inputs={"claims_count": len(neigh_claims)}
                ))
            else:
                data_gaps.append({
                    "field": "osm_pois",
                    "module": "neighbourhood",
                    "needed_for": "nearby_osm_pois",
                    "description": "Persisted OpenStreetMap surroundings data is not available for these coordinates yet."
                })

            terrain_analysis = compute_terrain_elevation_analysis(lat, lon)
            results.append(CalcResult(
                id="terrain_elevation_analysis",
                value=terrain_analysis,
                formula_text="Open elevation 30m DEM relative relief calculation",
                inputs={"latitude": lat, "longitude": lon}
            ))

    # =========================================================================
    # MODULE: LIVEABILITY (Air quality, noise, parks, cycling & outdoor life)
    # =========================================================================
    elif module == "liveability":
        liv_claims = _extract_builder_claims(clean_prop, md, "liveability")
        if liv_claims:
            results.append(CalcResult(
                id="builder_claims_liveability",
                value={"source": "builder_claim", "unverified": True, "claims": liv_claims},
                formula_text="Builder-stated liveability claims (unverified)",
                inputs={"claims_count": len(liv_claims)}
            ))
        lat = clean_prop.get("latitude")
        lon = clean_prop.get("longitude")
        if lat is None or lon is None:
            data_gaps.append({
                "field": "coordinates",
                "module": "liveability",
                "needed_for": "air_quality_and_liveability_analysis",
                "description": "Property latitude and longitude were not provided by the builder; cannot fetch Open-Meteo air quality telemetry."
            })
        else:
            builder_aqi = None
            raw_b_aqi = clean_prop.get("air_quality_index") or clean_prop.get("aqi")
            if raw_b_aqi is not None:
                try:
                    builder_aqi = float(raw_b_aqi)
                except Exception:
                    pass
            raw_aq = fetch_air_quality_7d(lat, lon)
            has_outdoor = bool(clean_prop.get("outdoor_amenities") or md.get("outdoor_amenities"))
            aq_res = calculate_air_quality_metrics(
                raw_aq,
                builder_listed_aqi=builder_aqi,
                has_outdoor_amenities=has_outdoor,
                assumptions_override=assumptions_override
            )
            results.append(aq_res)

        has_liv_ratings = bool(md.get("liveability_ratings") or clean_prop.get("liveability_ratings"))
        has_outdoor_any = bool(md.get("outdoor_amenities") or clean_prop.get("outdoor_amenities"))
        has_cycling = bool(md.get("cycling_infrastructure") or clean_prop.get("cycling_infrastructure"))
        if not has_liv_ratings and not has_outdoor_any and not has_cycling and not liv_claims:
            data_gaps.append({
                "field": "liveability_details",
                "module": "liveability",
                "needed_for": "daily_life_assessment",
                "description": "Builder has not provided outdoor amenities, cycling track, or noise/liveability ratings yet."
            })

    # =========================================================================
    # MODULE: STANDOUT (What stands out - Page-level peer cohort analysis)
    # =========================================================================
    elif module == "standout":
        standout_res = compute_peer_cohort_analysis(
            property_id=property_id or 1,
            property_data=clean_prop,
            peer_properties=peer_properties or [],
            assumptions_override=assumptions_override
        )
        results.append(standout_res)

    # =========================================================================
    # MODULE: ADVISOR_READ (Page-level Advisor's Read)
    # =========================================================================
    elif module in ["advisor_read", "advisor"]:
        from app.services.advisor_pipeline import generate_advisor_read
        lat = clean_prop.get("latitude")
        lon = clean_prop.get("longitude")
        raw_aq = fetch_air_quality_7d(lat, lon) if (lat is not None and lon is not None) else None
        adv_res = generate_advisor_read(
            property_data=clean_prop,
            peer_properties=peer_properties or [],
            raw_aq_data=raw_aq
        )
        results.append(CalcResult(
            id="advisor_read_analysis",
            value=adv_res,
            formula_text="Senior Advisor deterministic ranking and materiality scoring pipeline",
            inputs={"property_id": property_id}
        ))

    # =========================================================================
    # Harvest data gaps from missing inputs in all calculated results
    # =========================================================================
    for r in results:
        for missing in r.missing_inputs:
            data_gaps.append({
                "field": missing,
                "module": module,
                "needed_for": r.id,
                "description": f"The seller needs to supply the verified '{missing}' field"
            })
        for a_id in r.assumptions:
            if a_id in ASSUMPTIONS_REGISTRY:
                assump = ASSUMPTIONS_REGISTRY[a_id]
                assumptions_used[a_id] = {
                    "id": a_id,
                    "value": assump.value,
                    "unit": assump.unit,
                    "reason": assump.reason,
                    "source_note": assump.source_note
                }

    # Compact packet: results, assumptions, data_gaps only. No raw property data.
    packet = {
        "property_id": property_id,
        "module": module,
        "private_fields_removed": True,
        "results": [r.to_dict() for r in results],
        "assumptions": assumptions_used,
        "data_gaps": data_gaps
    }

    return packet
