"""
Contextual Property Intelligence Engine (System A).
Generates deterministic, evidence-backed contextual analysis for individual property modules:
- neighbourhood (Accessibility pattern analysis)
- liveability (Environmental & lifestyle context)
- commute (Travel-pattern & transit analysis)
- master-plan (Spatial design & circulation intelligence)
- towers (Tower-level specification comparison)
- units (Architectural & cost intelligence)
- amenities (Amenity accessibility & distribution)
- sustainability (Infrastructure & environmental analysis)
- safety (Document & coverage verification)
"""

from typing import Dict, Any, List

def _data_gap_module(module: str, title: str, missing_msg: str) -> Dict[str, Any]:
    return {
        "module": module,
        "status": "data_gap",
        "title": title,
        "summary": f"Not provided: {missing_msg}",
        "findings": [],
        "disclosures": [],
        "limitations": [missing_msg],
        "recommendation": "Request verified builder documentation for this section.",
        "confidence": "Unavailable",
    }


def analyze_module_intelligence(property_obj: Any, module_key: str) -> Dict[str, Any]:
    key = module_key.lower().replace("-", "_").strip()
    data = property_obj.modules_data if hasattr(property_obj, 'modules_data') and property_obj.modules_data else {}

    if key in ["units", "unit_plans", "pricing"]:
        configs = data.get("configurations") or data.get("unit_configurations") or []
        base_rate = (data.get("pricing_breakdown") or {}).get("base_rate")
        if not configs or base_rate is None:
            return _data_gap_module("units", "Architectural & Pricing Intelligence", "Unit configurations and base rate have not been provided by the builder.")
        from app.services.calculators.pricing import calculate_pricing_intelligence
        pricing_intel = calculate_pricing_intelligence(configs, float(base_rate))
        return {
            "module": "units",
            "title": "Architectural & Pricing Intelligence",
            "summary": f"Derived from {len(configs)} builder-provided unit configuration(s) at base rate ₹{int(float(base_rate)):,}/sq ft.",
            "findings": [
                {
                    "label": f"{c.get('bhk', 'Unit')} BHK" if c.get("bhk") else (c.get("name") or "Unit"),
                    "value": f"SBU {c.get('sbu_sqft') or c.get('area') or 'N/A'} sq ft · Carpet {c.get('carpet_sqft') or c.get('carpet_area') or 'N/A'} sq ft",
                }
                for c in configs[:6] if isinstance(c, dict)
            ],
            "disclosures": pricing_intel.get("disclosures", []),
            "limitations": ["Comparison uses builder-entered base specifications."],
            "recommendation": "Verify final all-inclusive cost sheet with the builder.",
            "confidence": "Calculated from builder unit configurations",
            "calculation_details": pricing_intel,
        }

    elif key in ["neighbourhood", "neighborhood", "location"]:
        places = data.get("places") or data.get("neighborhood_points") or []
        findings = [
            {"label": p.get("category") or "Place", "value": f"{p.get('name', 'Place')} ({p.get('road_distance_km') or p.get('distance_km') or 'N/A'} km)"}
            for p in places[:6] if isinstance(p, dict)
        ]
        if not findings:
            return _data_gap_module("neighbourhood", "Neighbourhood Accessibility", "No nearby place records have been provided for this property.")
        return {
            "module": "neighbourhood",
            "title": "Neighbourhood Accessibility",
            "summary": f"{len(places)} nearby places recorded.",
            "findings": findings,
            "limitations": ["Builder-listed places should be cross-checked against live road routing."],
            "recommendation": "Review recorded distances against road-routed commute figures.",
            "confidence": "Calculated from recorded property places",
        }

    elif key in ["liveability", "livability", "environment"]:
        ratings = data.get("liveability_ratings", [])
        findings = [
            {"label": r.get("label") or r.get("category") or "Metric", "value": str(r.get("score") or r.get("value") or "Not provided")}
            for r in ratings[:6] if isinstance(r, dict)
        ]
        if not findings:
            return _data_gap_module("liveability", "Environmental & Liveability Telemetry", "No environmental or liveability telemetry recorded.")
        return {
            "module": "liveability",
            "title": "Environmental & Liveability Telemetry",
            "summary": f"{len(findings)} environmental/liveability metrics recorded.",
            "findings": findings,
            "limitations": [],
            "recommendation": "Verify live environmental readings for the property coordinates.",
            "confidence": "Recorded telemetry",
        }

    elif key in ["commute", "my_commute", "transit"]:
        routes = data.get("commute_routes") or data.get("destinations") or data.get("commute_hubs") or [
            p for p in (data.get("neighborhood_points") or []) if isinstance(p, dict) and p.get("point_type") == "commute"
        ]
        findings = [
            {"label": r.get("name", "Destination"), "value": f"{r.get('road_distance_km') or r.get('distance_km') or 'N/A'} km · {r.get('driving_minutes') or r.get('duration_mins') or 'N/A'} mins"}
            for r in routes[:6] if isinstance(r, dict)
        ]
        if not findings:
            return _data_gap_module("commute", "Workplace Commute & Transit", "No commute destinations recorded.")
        return {
            "module": "commute",
            "title": "Workplace Commute & Transit",
            "summary": f"{len(findings)} commute destinations recorded.",
            "findings": findings,
            "limitations": ["Travel times depend on live road routing when OSRM is available."],
            "recommendation": "Verify commute times during your regular travel window.",
            "confidence": "Derived from recorded commute destinations",
        }

    elif key in ["master_plan", "masterplan"]:
        mp = data.get("master_plan") or {}
        if not isinstance(mp, dict) or not any(mp.get(k) for k in ("acreage", "green_cover_pct", "towers_count", "podium_desc")):
            return _data_gap_module("master_plan", "Master Plan Spatial Design", "Master plan metrics have not been provided by the builder.")
        findings = []
        if mp.get("acreage") is not None:
            findings.append({"label": "Total Land Extent", "value": f"{mp['acreage']} Acres"})
        if mp.get("green_cover_pct") is not None:
            findings.append({"label": "Green Cover Ratio", "value": f"{mp['green_cover_pct']}% open space"})
        if mp.get("towers_count") is not None:
            findings.append({"label": "Towers Count", "value": f"{mp['towers_count']} tower(s)"})
        return {
            "module": "master_plan",
            "title": "Master Plan Spatial Design",
            "summary": f"Master plan derived from builder-entered project specifications ({len(findings)} field(s)).",
            "findings": findings,
            "limitations": ["Derived from builder-submitted master plan specifications."],
            "recommendation": "Cross-check against municipal sanctioned plan.",
            "confidence": "Builder provided",
        }

    elif key in ["towers", "blocks"]:
        towers = data.get("towers") or data.get("blocks") or []
        if not towers:
            return _data_gap_module("towers", "Tower-Level Specifications", "Tower and block schedules have not been provided by the builder.")
        findings = [
            {
                "label": f"Tower {t.get('tower_number') or t.get('name') or idx + 1}",
                "value": f"{t.get('floors', 'N/A')} floors · {t.get('units_count') or t.get('total_units') or 'N/A'} units",
            }
            for idx, t in enumerate(towers[:6]) if isinstance(t, dict)
        ]
        return {
            "module": "towers",
            "title": "Tower-Level Specifications",
            "summary": f"{len(towers)} tower(s)/block(s) recorded by the builder.",
            "findings": findings,
            "limitations": ["Verify structural schedule against RERA filing."],
            "recommendation": "Confirm lift count and floor density per tower.",
            "confidence": "Builder provided",
        }

    elif key in ["amenities", "facilities"]:
        amenities = getattr(property_obj, "amenities", None) or []
        indoor = data.get("indoor_amenities") or {}
        outdoor = data.get("outdoor_amenities") or {}
        if not amenities and not indoor and not outdoor:
            return _data_gap_module("amenities", "Amenities Analysis", "No indoor or outdoor amenities have been provided by the builder.")
        findings = [{"label": "Listed Amenities", "value": f"{len(amenities)} item(s)"}] if amenities else []
        if isinstance(outdoor, dict) and outdoor.get("clubhouseSqFt"):
            findings.append({"label": "Clubhouse Area", "value": f"{outdoor['clubhouseSqFt']} sq ft"})
        return {
            "module": "amenities",
            "title": "Amenities Analysis",
            "summary": "Amenities summary derived from builder-entered specifications.",
            "findings": findings,
            "limitations": ["Operational rules and maintenance fees are subject to RWA bylaws."],
            "recommendation": "Confirm handover schedule for all listed amenities.",
            "confidence": "Builder provided",
        }

    elif key in ["sustainability", "green"]:
        sust = data.get("sustainability")
        if not sust:
            return _data_gap_module("sustainability", "Sustainability Infrastructure", "No sustainability infrastructure details have been provided by the builder.")
        findings = (
            [{"label": str(k), "value": str(v)} for k, v in sust.items() if v]
            if isinstance(sust, dict)
            else [{"label": s.get("name", "Feature"), "value": str(s.get("details") or s.get("available"))} for s in sust[:6] if isinstance(s, dict)]
        )
        if not findings:
            return _data_gap_module("sustainability", "Sustainability Infrastructure", "No sustainability infrastructure details have been provided by the builder.")
        return {
            "module": "sustainability",
            "title": "Sustainability Infrastructure",
            "summary": f"{len(findings)} sustainability feature(s) recorded.",
            "findings": findings,
            "limitations": [],
            "recommendation": "Verify supporting engineering certifications.",
            "confidence": "Builder provided",
        }

    elif key in ["safety", "security"]:
        saf = data.get("safety")
        if not saf:
            return _data_gap_module("safety", "Safety & Compliance", "No safety or compliance details have been provided by the builder.")
        findings = (
            [{"label": str(k), "value": str(v)} for k, v in saf.items() if v]
            if isinstance(saf, dict)
            else [{"label": s.get("name", "Control"), "value": str(s.get("details") or s.get("available"))} for s in saf[:6] if isinstance(s, dict)]
        )
        if not findings:
            return _data_gap_module("safety", "Safety & Compliance", "No safety or compliance details have been provided by the builder.")
        return {
            "module": "safety",
            "title": "Safety & Compliance",
            "summary": f"{len(findings)} safety item(s) recorded.",
            "findings": findings,
            "limitations": [],
            "recommendation": "Confirm statutory Fire NOC and safety certificates.",
            "confidence": "Builder provided",
        }

    else:
        return _data_gap_module(key, f"{key.capitalize()} Module Intelligence", "No verified data available for this module.")
