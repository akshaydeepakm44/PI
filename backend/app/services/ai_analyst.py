import re
import json
import time
import httpx
import logging
from typing import Dict, Any, List, Optional, Set
from pydantic import BaseModel, Field
from app.config import settings

logger = logging.getLogger(__name__)

SYSTEM_PROMPT = """You are the HI IN Property Intelligence Engine, an evidence-based real estate analyst acting strictly on behalf of a cautious, experienced property buyer.

YOUR ROLE:
You do not market or sell properties. You critically assess evidence, balance advantages against trade-offs, identify missing information, evaluate suitability for diverse buyer profiles, and formulate rigorous due-diligence questions.

CORE RULES:
1. STRICT EVIDENCE CITATION: Every factual claim, metric, or amenity you mention MUST reference its valid stable evidence ID from the provided evidence layer (e.g., ["EVID-SELLER-TOTAL-PRICE"], ["EVID-LOC-POI-HEALTHCARE"], ["EVID-ENV-AQI"], ["EVID-ROUTE-VISAKHAPATNAM"]).
2. ZERO HALLUCINATED NUMBERS: Never fabricate market transaction trends, square footage rates, crime rates, resale yields, or future capital appreciation. If comparable data is missing, state explicitly: "Available directory evidence is insufficient to verify whether the asking price is above or below fair market valuation."
3. DISTINGUISH SELLER CLAIMS FROM VERIFIED OBSERVATIONS: Clearly label seller statements (such as promises of 100% power backup, swimming pools, or possession dates) as unverified builder claims until backed by independent evidence.
4. ROAD ROUTING VS AIR DISTANCE: Never present Haversine straight-line distance as driving distance. OSRM driving duration is calculated on standard speed limits without live congestion.
5. ENVIRONMENTAL CONTEXT: Air quality from Copernicus CAMS represents an ~11km regional atmospheric grid cell reanalysis, not a sensor inside the apartment. Explain this limitation clearly.
6. RETURN CLEAN JSON: Respond ONLY with a valid JSON object matching the requested schema. No markdown fences outside the JSON, no conversational preamble.
"""

def clean_json_response(raw_text: str) -> Dict[str, Any]:
    """Cleans and extracts JSON dictionary from LLM response text."""
    text = raw_text.strip()
    # Strip markdown code blocks if present
    if text.startswith("```"):
        text = re.sub(r"^```(?:json)?\s*", "", text)
        text = re.sub(r"\s*```$", "", text)
    text = text.strip()

    # Find outermost curly braces
    start_idx = text.find("{")
    end_idx = text.rfind("}")
    if start_idx != -1 and end_idx != -1 and end_idx > start_idx:
        text = text[start_idx:end_idx + 1]

    return json.loads(text)


def build_personalized_assessment(evidence: Dict[str, Any], buyer_prefs: Dict[str, Any]) -> Dict[str, Any]:
    """
    Constructs an explicit, auditable buyer-personalized assessment
    grounded strictly in stated preferences and the evidence layer.
    Exposes criteria, weights, and transparent scoring heuristics.
    """
    items = evidence.get("items", {})
    price_item = items.get("EVID-SELLER-TOTAL-PRICE", {})
    price_val = price_item.get("value", 0) or 0
    budget_max = buyer_prefs.get("budget_max")
    intended_use = buyer_prefs.get("intended_use", "self_occupation")
    dest = buyer_prefs.get("preferred_commute_destination")
    tolerance = buyer_prefs.get("commute_tolerance_mins", 30)
    priorities = buyer_prefs.get("priorities", {})

    # 1. Budget Fit Evaluation
    budget_fit = "No budget limit specified"
    if budget_max:
        if price_val <= budget_max:
            savings = budget_max - price_val
            budget_fit = f"Within target budget: Asking quote of ₹{price_val:,.0f} is ₹{savings:,.0f} below buyer ceiling of ₹{budget_max:,.0f}."
        else:
            excess = price_val - budget_max
            budget_fit = f"Above target budget: Asking quote of ₹{price_val:,.0f} exceeds buyer ceiling of ₹{budget_max:,.0f} by ₹{excess:,.0f}."

    # 2. Commute Fit Evaluation
    commute_fit = "No specific commute anchor requested"
    routes = [it for k, it in items.items() if k.startswith("EVID-ROUTE-")]
    if dest:
        matched_route = None
        for r in routes:
            r_dest = r.get("value", {}).get("destination", "")
            if dest.lower() in r_dest.lower() or r_dest.lower() in dest.lower():
                matched_route = r.get("value")
                break
        if matched_route:
            dur = matched_route.get("estimated_duration_mins", 0)
            dist = matched_route.get("road_distance_km", 0)
            if dur <= tolerance:
                commute_fit = f"Commute to {matched_route.get('destination')} is within tolerance: ~{dur} mins driving ({dist} km) vs {tolerance} mins limit."
            else:
                commute_fit = f"Commute to {matched_route.get('destination')} exceeds tolerance: ~{dur} mins driving ({dist} km) vs {tolerance} mins limit."
        else:
            commute_fit = f"Target destination '{dest}' does not have a pre-computed road route in the standard regional network."

    # 3. Transparent Heuristic Decision Aid
    score_components = []
    total_weights = 0
    weighted_sum = 0

    if budget_max:
        b_weight = 30
        total_weights += b_weight
        b_score = 100 if price_val <= budget_max else max(20, int(100 - (abs(price_val - budget_max) / budget_max) * 100))
        weighted_sum += b_score * b_weight
        score_components.append({
            "dimension": "Budget Target Alignment",
            "weight_percent": b_weight,
            "component_score": b_score,
            "explanation": budget_fit
        })

    schools_prio = priorities.get("schools", 3)
    schools_weight = schools_prio * 5
    total_weights += schools_weight
    edu_item = items.get("EVID-LOC-POI-EDUCATION", {}).get("value", {})
    edu_count = (edu_item.get("count") or 0) if isinstance(edu_item, dict) else 0
    edu_score = min(100, edu_count * 20)
    weighted_sum += edu_score * schools_weight
    score_components.append({
        "dimension": f"Schools & Education (Stated Priority: {schools_prio}/5)",
        "weight_percent": schools_weight,
        "component_score": edu_score,
        "explanation": f"Mapped {edu_count} educational facilities within 5km radius."
    })

    transit_prio = priorities.get("transit", 3)
    transit_weight = transit_prio * 5
    total_weights += transit_weight
    trans_item = items.get("EVID-LOC-POI-TRANSPORT", {}).get("value", {})
    trans_count = (trans_item.get("count") or 0) if isinstance(trans_item, dict) else 0
    trans_score = min(100, trans_count * 25)
    weighted_sum += trans_score * transit_weight
    score_components.append({
        "dimension": f"Public Transit Access (Stated Priority: {transit_prio}/5)",
        "weight_percent": transit_weight,
        "component_score": trans_score,
        "explanation": f"Mapped {trans_count} public transit facilities within 5km."
    })

    env_prio = priorities.get("air_quality", 3)
    env_weight = env_prio * 5
    total_weights += env_weight
    aqi_item = items.get("EVID-ENV-AQI", {}).get("value", {})
    aqi_val = aqi_item.get("index_value") if isinstance(aqi_item, dict) else None
    if aqi_val is not None:
        aqi_score = max(20, 100 - int(aqi_val / 2))
    else:
        aqi_score = 50
    weighted_sum += aqi_score * env_weight
    score_components.append({
        "dimension": f"Environmental & Air Quality (Stated Priority: {env_prio}/5)",
        "weight_percent": env_weight,
        "component_score": aqi_score,
        "explanation": f"Copernicus CAMS AQI reading {aqi_val or 'N/A'}."
    })

    composite_score = round(weighted_sum / max(1, total_weights))

    return {
        "buyer_preferences_snapshot": buyer_prefs,
        "intended_use_evaluation": f"Evaluated for '{intended_use.replace('_', ' ').title()}' use.",
        "budget_evaluation": budget_fit,
        "commute_evaluation": commute_fit,
        "decision_aid_score": composite_score,
        "scoring_components": score_components,
        "score_methodology_disclaimer": "This decision aid score reflects your stated preferences evaluated against available directory data, NOT an objective appraisal or property rating."
    }


def validate_and_repair_citations(
    report_data: Dict[str, Any],
    evidence: Dict[str, Any],
    buyer_prefs: Optional[Dict[str, Any]] = None
) -> Dict[str, Any]:
    """
    Deterministically validates every cited evidence ID against the supplied evidence layer,
    verifies numerical values against ground truth measurements, prunes hallucinated citations,
    and applies buyer preference overlays.
    """
    items = evidence.get("items", {})
    valid_evidence_ids = set(items.keys())

    total_citations = 0
    valid_citations = 0
    pruned_citations = []

    def inspect_citations(obj: Any):
        nonlocal total_citations, valid_citations
        if isinstance(obj, dict):
            if "evidence_ids" in obj and isinstance(obj["evidence_ids"], list):
                filtered_ids = []
                for eid in obj["evidence_ids"]:
                    total_citations += 1
                    if eid in valid_evidence_ids:
                        valid_citations += 1
                        filtered_ids.append(eid)
                    else:
                        pruned_citations.append(eid)
                obj["evidence_ids"] = filtered_ids
            for v in obj.values():
                inspect_citations(v)
        elif isinstance(obj, list):
            for item in obj:
                inspect_citations(item)

    inspect_citations(report_data)

    # Numerical ground-truth validations
    numerical_corrections = []

    # 1. AQI validation
    env = report_data.get("environmental_assessment", {})
    if "aqi_reading" in env and "EVID-ENV-AQI" in items:
        true_aqi = items["EVID-ENV-AQI"].get("value", {})
        if isinstance(true_aqi, dict):
            expected_val = true_aqi.get("index_value")
            if expected_val is not None and env.get("aqi_reading") != expected_val:
                numerical_corrections.append(f"Corrected AQI from {env.get('aqi_reading')} to evidence value {expected_val}")
                env["aqi_reading"] = expected_val
                env["aqi_category"] = true_aqi.get("category", env.get("aqi_category"))

    # 2. Rate per sqft validation
    price_ctx = report_data.get("price_and_value_context", {})
    if "rate_per_sqft" in price_ctx and "EVID-CALC-RATE-SQFT" in items:
        true_rate = items["EVID-CALC-RATE-SQFT"].get("value")
        if isinstance(true_rate, (int, float)) and price_ctx.get("rate_per_sqft") != true_rate:
            numerical_corrections.append(f"Corrected Rate/sqft from {price_ctx.get('rate_per_sqft')} to calculated value {true_rate}")
            price_ctx["rate_per_sqft"] = true_rate

    # 3. Amenity filtering: only keep verified mapped amenities with count > 0
    loc = report_data.get("location_and_daily_life", {})
    if "amenity_breakdown" in loc and isinstance(loc["amenity_breakdown"], list):
        filtered_ab = [
            ab for ab in loc["amenity_breakdown"]
            if isinstance(ab, dict) and (ab.get("count") or 0) > 0 and bool(ab.get("closest_name"))
        ]
        loc["amenity_breakdown"] = filtered_ab
        if len(filtered_ab) == 0:
            loc["spatial_convenience_verdict"] = "Zero community amenities mapped in OpenStreetMap within a 5km radius."
            loc["summary"] = "No community-mapped facilities (transit, schools, healthcare, or daily needs) were found within a 5km radius in OpenStreetMap. Manual on-site inspection is required to determine actual neighborhood infrastructure."

    # 4. Enforce truthful Family profile evaluation when schools/clinics are absent
    edu_item = items.get("EVID-LOC-POI-EDUCATION", {}).get("value", {})
    health_item = items.get("EVID-LOC-POI-HEALTHCARE", {}).get("value", {})
    edu_count = edu_item.get("count", 0) if isinstance(edu_item, dict) else 0
    health_count = health_item.get("count", 0) if isinstance(health_item, dict) else 0
    if edu_count == 0 and health_count == 0:
        for p in report_data.get("buyer_suitability_profiles", []):
            if "family" in p.get("profile_name", "").lower():
                p["fit_score"] = 35
                p["fit_level"] = "Low"
                p["fit_rationale"] = "Zero schools or healthcare facilities are mapped within 5km in OpenStreetMap. Families must manually verify distance to functional schools and medical clinics before considering this location."
                p["key_tradeoffs"] = ["No corroborated schools or clinics nearby in open records; daily family logistics could involve significant unmapped travel."]
                p["evidence_ids"] = ["EVID-GAP-UNSURVEYED-POIS"] if "EVID-GAP-UNSURVEYED-POIS" in items else []

    # Apply personalized buyer evaluation if preferences are provided
    if buyer_prefs:
        report_data["personalized_buyer_assessment"] = build_personalized_assessment(evidence, buyer_prefs)

    report_data["evidence_citations_audit"] = {
        "total_citations_analyzed": total_citations,
        "valid_citations_verified": valid_citations,
        "hallucinated_citations_pruned": len(pruned_citations),
        "pruned_id_sample": pruned_citations[:5],
        "numerical_corrections_made": len(numerical_corrections),
        "numerical_corrections_sample": numerical_corrections[:3],
        "audit_pass": len(pruned_citations) == 0 or (valid_citations / max(1, total_citations)) >= 0.7
    }

    return report_data


def generate_deterministic_fallback_report(
    evidence: Dict[str, Any],
    buyer_prefs: Optional[Dict[str, Any]] = None
) -> Dict[str, Any]:
    """
    Non-narrative fallback when the model server is unavailable or fails validation twice.
    Returns plain calculated numbers and missing-data indicators only - never filler narrative.
    """
    items = evidence.get("items", {})
    plain_metrics = []
    for key, label in [
        ("EVID-SELLER-TOTAL-PRICE", "Asking price"),
        ("EVID-SELLER-AREA", "Area"),
        ("EVID-CALC-RATE-SQFT", "Calculated rate per sq ft"),
        ("EVID-ENV-AQI", "Regional US AQI"),
    ]:
        item = items.get(key)
        if item and item.get("value") is not None:
            val = item.get("value")
            if isinstance(val, dict):
                val = val.get("index_value")
            if val is not None:
                plain_metrics.append({"label": label, "value": val, "evidence_id": key})

    return {
        "executive_summary": "AI summary unavailable. Showing plain calculated figures only.",
        "plain_metrics": plain_metrics,
        "advantages": [],
        "tradeoffs": [],
        "missing_information": evidence.get("missing_evidence", []),
        "due_diligence_questions": [],
        "buyer_fit": [],
        "limitations": ["AI summary unavailable"],
        "confidence": "unavailable",
    }


async def generate_property_intelligence_report(
    evidence: Dict[str, Any],
    buyer_preferences: Optional[Dict[str, Any]] = None
) -> Dict[str, Any]:
    """
    Orchestrates the AI Property Intelligence Engine:
    1. Prepares structured evidence payload with stable IDs.
    2. Sends prompt to OpenAI-compatible LLM endpoint (Qwen3.8-27B).
    3. Parses and strictly validates all evidence citations deterministically.
    4. Seamlessly falls back to rule-based analyst engine if remote model fails or times out.
    """
    start_time = time.time()
    valid_ids = set(evidence.get("items", {}).keys())

    # Build prompt content
    user_prompt = f"""ANALYZE THE FOLLOWING PROPERTY ACCORDING TO THE STRICT EVIDENCE LAYER:

PROPERTY IDENTIFIERS:
Property ID: {evidence.get('property_id')}
Property Name: {evidence.get('property_name')}

EVIDENCE ITEMS (STABLE CITATION IDENTIFIERS):
{json.dumps(evidence.get('items', {}), indent=2)}

BUYER PREFERENCES (IF SPECIFIED):
{json.dumps(buyer_preferences or {}, indent=2)}

TASK:
Produce a comprehensive, rigorous Property Intelligence Report.
Every factual claim MUST cite valid IDs from the evidence items list above (in an array under "evidence_ids").
Do not invent numbers. Highlight trade-offs and due diligence questions.
Return ONLY valid JSON matching this structure:
{{
  "executive_assessment": {{
    "summary": "...",
    "evidence_backed_advantages": [{{"claim": "...", "evidence_ids": ["..."]}}],
    "disadvantages_and_tradeoffs": [{{"claim": "...", "evidence_ids": ["..."]}}],
    "ideal_buyer_summary": "...",
    "critical_unresolved_questions": ["..."]
  }},
  "location_and_daily_life": {{
    "summary": "...",
    "amenity_breakdown": [{{"category": "...", "count": 0, "closest_meters": 0, "closest_name": "...", "practical_utility": "...", "evidence_ids": ["..."]}}],
    "spatial_convenience_verdict": "...",
    "coverage_limitations_explained": "...",
    "evidence_ids": ["..."]
  }},
  "connectivity_and_commute": {{
    "summary": "...",
    "route_evaluations": [{{"destination": "...", "road_distance_km": 0, "straight_line_km": 0, "estimated_duration_mins": 0, "tortuosity_ratio": 0, "connectivity_verdict": "...", "evidence_ids": ["..."]}}],
    "traffic_uncertainty_note": "...",
    "evidence_ids": ["..."]
  }},
  "environmental_assessment": {{
    "summary": "...",
    "aqi_reading": 0,
    "aqi_category": "...",
    "who_pollutant_compliance": [{{"pollutant": "...", "concentration": 0, "unit": "...", "who_guideline": 0, "status": "...", "evidence_ids": ["..."]}}],
    "model_vs_hyperlocal_disclaimer": "...",
    "evidence_ids": ["..."]
  }},
  "price_and_value_context": {{
    "summary": "...",
    "rate_per_sqft": 0,
    "comparables_context": "...",
    "valuation_disclaimer": "...",
    "evidence_ids": ["..."]
  }},
  "buyer_suitability_profiles": [
    {{
      "profile_name": "First-Time Homebuyer",
      "fit_score": 75,
      "fit_level": "Moderate",
      "fit_rationale": "...",
      "key_tradeoffs": ["..."],
      "evidence_ids": ["..."]
    }}
  ],
  "due_diligence_checklist": [
    {{
      "topic": "...",
      "question_to_ask_seller": "...",
      "verification_source": "...",
      "evidence_gap_id": "..."
    }}
  ],
  "missing_evidence_audit": [
    {{
      "item_name": "...",
      "impact": "high",
      "why_it_matters": "...",
      "evidence_gap_id": "..."
    }}
  ]
}}
"""

    report_result = None
    token_usage = None
    generation_source = "remote_llm"

    try:
        base_url = getattr(settings, "AI_BASE_URL", settings.DEEPSEEK_BASE_URL)
        api_key = getattr(settings, "AI_API_KEY", settings.DEEPSEEK_API_KEY)
        model_name = getattr(settings, "AI_MODEL", settings.DEEPSEEK_MODEL_FAST)
        max_tokens = getattr(settings, "AI_MAX_TOKENS", settings.DEEPSEEK_MAX_TOKENS)
        timeout_s = getattr(settings, "AI_TIMEOUT_SECONDS", settings.DEEPSEEK_TIMEOUT_SECONDS)

        url = f"{base_url.rstrip('/')}/chat/completions"
        headers = {
            "Content-Type": "application/json",
            "Authorization": f"Bearer {api_key}"
        }
        payload = {
            "model": model_name,
            "messages": [
                {"role": "system", "content": SYSTEM_PROMPT},
                {"role": "user", "content": user_prompt}
            ],
            "max_tokens": max_tokens,
            "temperature": 0.2
        }

        async with httpx.AsyncClient(timeout=timeout_s) as client:
            resp = await client.post(url, headers=headers, json=payload)
            if resp.status_code == 200:
                data = resp.json()
                raw_content = data["choices"][0]["message"]["content"]
                token_usage = data.get("usage")
                report_result = clean_json_response(raw_content)
                logger.info(f"Successfully generated AI report using remote LLM ({model_name})")
            else:
                logger.warning(f"Remote AI server returned status {resp.status_code}: {resp.text}")
    except Exception as e:
        logger.warning(f"Remote LLM request failed or timed out: {e}. Falling back to deterministic analyst engine.")

    # Fallback if remote model failed or returned incomplete response
    if not report_result or "executive_assessment" not in report_result:
        generation_source = "deterministic_analyst_engine"
        report_result = generate_deterministic_fallback_report(evidence, buyer_preferences)

    # Perform citation validation
    validated_report = validate_and_repair_citations(report_result, evidence, buyer_preferences)

    execution_ms = int((time.time() - start_time) * 1000)

    return {
        "report": validated_report,
        "generation_source": generation_source,
        "model_name": getattr(settings, "AI_MODEL", settings.DEEPSEEK_MODEL_FAST) if generation_source == "remote_llm" else "Deterministic Buyer Analyst Rule Engine",
        "prompt_version": settings.AI_PROMPT_VERSION,
        "execution_time_ms": execution_ms,
        "token_usage": token_usage
    }
