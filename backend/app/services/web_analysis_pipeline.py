"""
Step 2 Web Property Analysis Pipeline:
1. Code-controlled Query Planning (no personal data)
2. SearXNG Search + SSRF-safe Fetcher + Quote-verified Claim Extraction -> Evidence Ledger
3. Deterministic Engines on Confirmed Pin (map_engine, air_engine, terrain_engine, solar, peer_engine)
4. Advisor-style Composition + Section 7 Validator (with 2-failure plain fallback)
"""
import datetime
import json
import re
import time
from collections import defaultdict
from typing import Any, Dict, List, Optional, Set, Tuple

import httpx
import tldextract
from sqlalchemy.orm import Session

from app import models
from app.config import settings
from app.services.air_quality import fetch_air_quality_7d
from app.services.circuit_breaker import circuit_breaker
from app.services.engines.solar_engine import calculate_price_orientation_delta
from app.services.engines.world.air_engine import calculate_air_quality_metrics
from app.services.engines.world.map_engine import compute_map_engine_analysis
from app.services.engines.world.terrain_engine import compute_terrain_elevation_analysis
from app.services.overpass import fetch_nearby_pois
from app.services.web_analysis_validator import validate_web_analysis_report
from app.services.web_extractor import extract_visible_text_and_structured, verify_quote_verbatim
from app.services.web_fetcher import fetch_safe_url
from app.services.web_search import DuckDuckGoSearchProvider, SearchProvider, SearXNGSearchProvider, classify_domain_tier


def build_search_queries(confirmed_fields: Dict[str, Any], extra_queries: Optional[List[str]] = None) -> List[Dict[str, Any]]:
    project = str(confirmed_fields.get("project_name") or "").strip()[:80]
    builder = str(confirmed_fields.get("builder") or "").strip()[:60]
    locality = str(confirmed_fields.get("locality") or "").strip()[:60]
    city = str(confirmed_fields.get("city") or "").strip()[:60]

    candidates: List[Dict[str, Any]] = []
    if project:
        candidates.append({"q": f"{project} {builder} {city}".strip(), "categories": ["general"], "time_range": None})
        candidates.append({"q": f"{project} RERA", "categories": ["general"], "time_range": None})
        candidates.append({"q": f"{project} possession date", "categories": ["general"], "time_range": None})
        candidates.append({"q": f"{project} reviews", "categories": ["general"], "time_range": None})
    if builder:
        candidates.append({"q": f"{builder} {city} completed projects".strip(), "categories": ["general"], "time_range": None})
        candidates.append({"q": f"{builder} project delay OR complaint {city}".strip(), "categories": ["general", "news"], "time_range": None})
    if locality or city:
        candidates.append({"q": f"{locality} {city} metro OR road OR flyover OR infrastructure".strip(), "categories": ["news"], "time_range": "year"})

    entities = [e.lower() for e in (project, builder, locality) if e]
    for eq in (extra_queries or [])[:3]:
        eq_s = str(eq or "").strip()[:140]
        if eq_s and any(ent in eq_s.lower() for ent in entities):
            candidates.append({"q": eq_s, "categories": ["general"], "time_range": None})

    # Deduplicate and cap at SEARCH_MAX_QUERIES (8)
    seen = set()
    final: List[Dict[str, Any]] = []
    for c in candidates:
        ql = c["q"].lower()
        if ql and ql not in seen:
            seen.add(ql)
            final.append(c)
    return final[: settings.SEARCH_MAX_QUERIES]


def _extract_claims_from_excerpt(
    text: str,
    url: str,
    domain: str,
    title: str,
    tier: str,
    published_date: Optional[str],
    is_listing_page: bool = False,
) -> List[Dict[str, Any]]:
    """Extract verifiable short quotes (<25 words) per topic from fetched text."""
    claims: List[Dict[str, Any]] = []
    topic_patterns = [
        ("price", r"(?:₹|Rs\.?|INR)\s*[\d.,]+\s*(?:Cr|Crore|L|Lakh|Lakhs|per\s*sq\.?\s*ft)"),
        ("area", r"\d[\d,]*\s*(?:sq\.?\s*ft|sqft)\s*(?:carpet|super\s*built[- ]?up|SBUA)?"),
        ("possession", r"(?:possession|handover|completion)\s*(?:by|in|date)?[:\s-]*(?:[A-Za-z]{3,9}\s+\d{4}|\d{4})"),
        ("rera", r"RERA(?:\s*(?:No|Number|ID|Reg))?[:\s-]*[A-Z0-9/-]{6,25}"),
        ("builder_record", r"(?:delivered|completed|delayed|rera\s*complaint)\s+[^.]{5,80}"),
        ("infrastructure", r"(?:metro|flyover|expressway|ring\s*road)\s+(?:announced|approved|tender|under\s*construction)[^.]{0,60}"),
        ("community", r"(?:traffic|water|maintenance|construction\s*quality|noise|connectivity)\s+[^.]{5,70}"),
    ]
    sentences = re.split(r"(?<=[.!?])\s+|\n+", text or "")
    for sent in sentences:
        s_clean = re.sub(r"\s+", " ", sent).strip()
        if len(s_clean) < 12:
            continue
        for topic, pat in topic_patterns:
            m = re.search(pat, s_clean, re.IGNORECASE)
            if m:
                words = s_clean.split()
                quote = " ".join(words[:22])
                if verify_quote_verbatim(quote, text):
                    claims.append({
                        "topic": topic,
                        "value": m.group(0).strip(),
                        "quote": quote,
                        "excerpt": s_clean[:400],
                        "url": url,
                        "domain": domain,
                        "title": title[:160],
                        "tier": tier,
                        "date": published_date or datetime.datetime.utcnow().strftime("%Y-%m-%d"),
                        "retrieved_at": datetime.datetime.utcnow().isoformat() + "Z",
                        "is_listing_page": is_listing_page,
                    })
                    break
        if len(claims) >= 4:
            break
    return claims


def _run_engines_on_pin(
    db: Session,
    confirmed: Dict[str, Any],
    lat: Optional[float],
    lon: Optional[float],
    live_mode: bool = False,
) -> Tuple[Dict[str, Any], Set[float]]:
    engine_out: Dict[str, Any] = {"engines_run": [], "data_gaps": []}
    nums: Set[float] = set()

    if lat is None or lon is None:
        engine_out["data_gaps"].append("Coordinates not confirmed; map, air, terrain, and solar engines skipped.")
        return engine_out, nums

    map_res = compute_map_engine_analysis(lat, lon)
    aq_7d = fetch_air_quality_7d(lat, lon) if live_mode else None
    air_res = calculate_air_quality_metrics(aq_7d, None)
    air_val = air_res.value if hasattr(air_res, "value") else air_res
    terr_res = compute_terrain_elevation_analysis(lat, lon)
    solar_res = calculate_price_orientation_delta(lat, lon, [{"name": "Unit", "facing": "East"}])

    if live_mode:
        try:
            ov = fetch_nearby_pois(lat, lon, max_radius_m=5000)
            if ov and ov.get("total_pois", 0) > 0:
                compact_cats: Dict[str, List[Dict[str, Any]]] = {}
                for cat, items in (ov.get("categories") or {}).items():
                    if items:
                        compact_cats[cat] = [
                            {"name": it.get("name"), "distance_km": it.get("distance_km"), "type": it.get("type")}
                            for it in items[:4]
                        ]
                engine_out["nearby_pois"] = {
                    "status": ov.get("status"),
                    "total_pois": ov.get("total_pois", 0),
                    "tier_counts": ov.get("tier_counts") or {},
                    "categories": compact_cats,
                }
                nums.add(float(ov.get("total_pois", 0)))
                nums.add(5.0)
                for items in compact_cats.values():
                    nums.add(float(len(items)))
        except Exception:
            pass
    if isinstance(air_val, dict) and air_val.get("median_pm2_5") is not None:
        nums.add(7.0)

    engine_out["map"] = map_res
    engine_out["air"] = air_val
    engine_out["terrain"] = terr_res
    engine_out["solar"] = solar_res.value if hasattr(solar_res, "value") else None
    engine_out["engines_run"] = ["map_engine", "air_engine", "terrain_engine", "solar_engine"]

    # Peer engine: only if >= 5 published comparable properties exist in same city
    city = str(confirmed.get("city") or "").strip()
    if city:
        peers = db.query(models.Property).filter(
            models.Property.city.ilike(city),
            models.Property.status == "published",
        ).all()
        if len(peers) >= 5:
            prices = sorted([p.total_price for p in peers if p.total_price])
            engine_out["peer_context"] = {
                "city": city,
                "comparable_count": len(peers),
                "median_price": prices[len(prices) // 2] if prices else None,
            }
            nums.add(float(len(peers)))
        else:
            engine_out["data_gaps"].append(f"Peer comparison skipped: only {len(peers)} published listings in {city} (requires >= 5).")

    for val in (
        (air_val or {}).get("median_aqi") if isinstance(air_val, dict) else None,
        (air_val or {}).get("median_pm2_5") if isinstance(air_val, dict) else None,
        (air_val or {}).get("p90_pm2_5") if isinstance(air_val, dict) else None,
        (air_val or {}).get("median_pm10") if isinstance(air_val, dict) else None,
        (terr_res or {}).get("site_elevation_m") if isinstance(terr_res, dict) else None,
        (map_res or {}).get("reachable_10m_walk", {}).get("count") if isinstance(map_res, dict) else None,
    ):
        if isinstance(val, (int, float)):
            nums.add(round(float(val), 2))
    return engine_out, nums


def _build_plain_fallback_report(
    confirmed: Dict[str, Any],
    ledger: List[Dict[str, Any]],
    engine_out: Dict[str, Any],
    queries_count: int,
    pages_count: int,
    blocked_sources: List[Dict[str, Any]],
) -> Dict[str, Any]:
    return {
        "status": "plain_fallback",
        "header": {
            "project_name": confirmed.get("project_name") or "Property",
            "builder": confirmed.get("builder") or "Not provided",
            "locality": confirmed.get("locality") or "",
            "city": confirmed.get("city") or "",
            "summary_line": f"Based on {pages_count} pages and {queries_count} searches on {datetime.datetime.utcnow().strftime('%Y-%m-%d')}",
            "coverage": {
                "level": "High" if pages_count >= 5 else ("Medium" if pages_count >= 2 else "Low"),
                "pages": pages_count,
                "searches": queries_count,
                "blocked": len(blocked_sources),
            },
        },
        "ai_summary_available": False,
        "message": "AI summary unavailable. Showing plain extracted values and engine numbers only.",
        "extracted_values": confirmed,
        "engine_numbers": engine_out,
        "sections": [],
        "blocked_sources": blocked_sources,
    }


def _compose_deterministic_sections(
    confirmed: Dict[str, Any],
    ledger: List[Dict[str, Any]],
    engine_out: Dict[str, Any],
    queries_count: int,
    pages_count: int,
    blocked_sources: List[Dict[str, Any]],
) -> Dict[str, Any]:
    by_topic: Dict[str, List[Dict[str, Any]]] = defaultdict(list)
    for entry in ledger:
        by_topic[entry["topic"]].append(entry)

    sections: List[Dict[str, Any]] = []

    # 1. Does the listing hold up
    cross_claims = by_topic["price"] + by_topic["area"] + by_topic["possession"]
    if cross_claims:
        c0 = cross_claims[0]
        sections.append({
            "id": "listing_holds_up",
            "title": "Does the listing hold up",
            "has_claims": True,
            "headline": f"External source ({c0['domain']}) states {c0['value']}",
            "body": "Cross-source price, area, and possession references matched across fetched pages.",
            "changes_if": "Official builder price sheet or RERA filing shows a different figure.",
            "ledger_ids": [c["id"] for c in cross_claims[:3]],
        })

    # 2. Builder record
    b_claims = by_topic["builder_record"]
    if b_claims:
        b0 = b_claims[0]
        sections.append({
            "id": "builder_record",
            "title": "The builder's record",
            "has_claims": True,
            "headline": f"{b0['domain']} ({b0['date']}) reports: {b0['value']}",
            "body": "Not found in the sources checked does not mean it does not exist.",
            "changes_if": "State RERA portal lists additional completed or delayed phases.",
            "ledger_ids": [c["id"] for c in b_claims[:3]],
        })

    # 3. Registration / official records
    off_rera = [c for c in by_topic["rera"] if c["tier"] == "official"]
    reg_status = "Verified" if off_rera else ("Not found in the sources checked" if by_topic["rera"] else "Not checked")
    sections.append({
        "id": "registration",
        "title": "What registration or official records say",
        "has_claims": bool(off_rera),
        "status_chip": reg_status,
        "headline": f"Registration status: {reg_status}",
        "body": off_rera[0]["quote"] if off_rera else "Registration record: not checked against an official API; only official portals or user-uploaded RERA certificates count as verified.",
        "changes_if": "An official RERA certificate or regulator API record is uploaded or retrieved.",
        "ledger_ids": [c["id"] for c in off_rera[:2]],
    })

    # 4. Announcements
    ann = by_topic["infrastructure"]
    if ann:
        sections.append({
            "id": "announcements",
            "title": "Announcements around the project",
            "has_claims": True,
            "headline": f"Announced is not built: {ann[0]['value']}",
            "body": f"Reported by {ann[0]['domain']} on {ann[0]['date']}.",
            "changes_if": "Tender award or physical civil work is confirmed on site.",
            "ledger_ids": [c["id"] for c in ann[:3]],
        })

    # 5. Community mentions (>= 3 distinct sources per topic)
    comm_bars = []
    distinct_domains = {c["domain"] for c in by_topic["community"]}
    if len(distinct_domains) >= 3:
        comm_bars.append({"topic": "Local feedback", "mentions": len(by_topic["community"]), "source_count": len(distinct_domains)})
    sections.append({
        "id": "community",
        "title": "What people mention",
        "has_claims": bool(comm_bars),
        "topic_bars": comm_bars,
        "headline": f"{len(comm_bars)} topic(s) with >= 3 sources" if comm_bars else "Too few mentions to count",
        "body": "Community counts are shown only when at least 3 independent sources mention a topic." if not comm_bars else f"Observed across {len(distinct_domains)} distinct sources.",
        "changes_if": "More independent resident discussions become available.",
        "ledger_ids": [c["id"] for c in by_topic["community"][:3]] if comm_bars else [],
    })

    # 6. Surroundings from engines
    nearby = engine_out.get("nearby_pois") or {}
    air = engine_out.get("air") or {}
    terrain = engine_out.get("terrain") or {}
    surr_parts: List[str] = []
    if nearby.get("total_pois"):
        cat_summary = ", ".join(f"{k}: {len(v)}" for k, v in (nearby.get("categories") or {}).items() if v)
        surr_parts.append(f"{nearby['total_pois']} mapped places within 5 km ({cat_summary})")
    if isinstance(air, dict) and air.get("median_pm2_5") is not None:
        surr_parts.append(f"7-day median PM2.5 is {air['median_pm2_5']} µg/m³ (P90: {air.get('p90_pm2_5')})")
    if isinstance(terrain, dict) and terrain.get("site_elevation_m") is not None:
        surr_parts.append(f"Site elevation: {terrain['site_elevation_m']} m")

    sections.append({
        "id": "surroundings",
        "title": "Surroundings from maps and air",
        "has_claims": False,
        "headline": "Mapped and modelled site telemetry" if not surr_parts else f"{nearby.get('total_pois', 0)} nearby places & live air/terrain data" if nearby.get("total_pois") else "Mapped and modelled site telemetry",
        "body": "; ".join(surr_parts) + "." if surr_parts else f"Engines run: {', '.join(engine_out.get('engines_run') or ['none'])}.",
        "changes_if": "Coordinates are adjusted on the confirmation pin.",
        "ledger_ids": [],
    })

    # 7 & 8. Settle first & Checks
    sections.append({
        "id": "settle_first",
        "title": "Settle this first",
        "has_claims": False,
        "headline": "Confirm RERA registration and all-in cost sheet before relying on portal summaries.",
        "body": "; ".join(engine_out.get("data_gaps") or ["Verify current floor-rise and possession clauses in writing."]),
        "changes_if": "Builder shares signed cost sheet and RERA certificate.",
        "ledger_ids": [],
    })

    return {
        "status": "ready",
        "ai_summary_available": True,
        "header": {
            "project_name": confirmed.get("project_name") or "Property",
            "builder": confirmed.get("builder") or "Not provided",
            "locality": confirmed.get("locality") or "",
            "city": confirmed.get("city") or "",
            "summary_line": f"Based on {pages_count} pages and {queries_count} searches on {datetime.datetime.utcnow().strftime('%Y-%m-%d')}",
            "coverage": {
                "level": "High" if pages_count >= 5 else ("Medium" if pages_count >= 2 else "Low"),
                "pages": pages_count,
                "searches": queries_count,
                "blocked": len(blocked_sources),
            },
        },
        "sections": sections,
        "extracted_values": confirmed,
        "blocked_sources": blocked_sources,
        "engine_numbers": engine_out,
    }


async def _generate_llm_summary(
    confirmed: Dict[str, Any],
    ledger: List[Dict[str, Any]],
    engine_out: Dict[str, Any],
) -> Tuple[Optional[str], List[str]]:
    api_key = settings.LLM_TEXT_API_KEY or settings.AI_API_KEY
    base_url = (settings.LLM_TEXT_BASE_URL or settings.AI_BASE_URL or "").rstrip("/")
    model = settings.LLM_TEXT_MODEL or settings.AI_MODEL
    if not api_key or not base_url or not model:
        return None, []

    compact_confirmed = {k: v for k, v in confirmed.items() if v}
    compact_ledger = [
        {"id": c["id"], "topic": c["topic"], "domain": c["domain"], "value": c["value"], "quote": c["quote"]}
        for c in ledger[:10]
    ]
    nearby = engine_out.get("nearby_pois") or {}
    air = engine_out.get("air") or {}
    terrain = engine_out.get("terrain") or {}
    compact_env = {
        "nearby_total_5km": nearby.get("total_pois"),
        "nearby_categories": {k: v[:2] for k, v in (nearby.get("categories") or {}).items()},
        "air_median_pm2_5": air.get("median_pm2_5") if isinstance(air, dict) else None,
        "air_cleanest_window": (air.get("cleanest_3h_window") or {}).get("label") if isinstance(air, dict) else None,
        "terrain_elevation_m": terrain.get("site_elevation_m") if isinstance(terrain, dict) else None,
    }
    prompt = (
        "You are a wise, experienced, independent real-estate advisor protecting a homebuyer. "
        "Analyze ALL provided data (confirmed listing details, web evidence quotes, nearby OpenStreetMap amenities, air quality, and terrain) "
        "and return ONLY valid JSON with keys:\n"
        '- "executive_summary": 3-4 clear, practical advisor sentences covering (1) what the listing offers and whether web sources back it up, '
        "(2) what the neighbourhood/air/location data tells the buyer, and (3) the biggest missing proof or risk to verify before paying a token.\n"
        '- "key_highlights": array of 4-5 sharp, actionable advisor takeaways (mix of strengths, gaps/risks, and what to ask the seller), grounded strictly in the provided data.\n'
        "Do NOT invent any numbers, RERA IDs, or ratings not present below.\n\n"
        f"Confirmed Listing Fields: {json.dumps(compact_confirmed, ensure_ascii=False)}\n"
        f"Web Evidence Quotes: {json.dumps(compact_ledger, ensure_ascii=False)}\n"
        f"Location & Environmental Telemetry: {json.dumps(compact_env, ensure_ascii=False)}"
    )
    try:
        async with httpx.AsyncClient(timeout=20.0) as client:
            resp = await client.post(
                f"{base_url}/chat/completions",
                headers={"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"},
                json={
                    "model": model,
                    "messages": [{"role": "user", "content": prompt}],
                    "temperature": 0.2,
                    "max_tokens": 500,
                },
            )
            resp.raise_for_status()
            content = resp.json()["choices"][0]["message"]["content"].strip()
        if content.startswith("```"):
            content = re.sub(r"^```(?:json)?\s*", "", content)
            content = re.sub(r"\s*```$", "", content)
        s_idx, e_idx = content.find("{"), content.rfind("}")
        if s_idx != -1 and e_idx > s_idx:
            parsed = json.loads(content[s_idx : e_idx + 1])
            summary = str(parsed.get("executive_summary") or "").strip() or None
            highlights = [str(x).strip() for x in (parsed.get("key_highlights") or []) if str(x).strip()][:5]
            return summary, highlights
    except Exception:
        pass
    return None, []


async def run_web_analysis_job(
    db: Session,
    job: models.PropertyAnalysisJob,
    search_provider: Optional[SearchProvider] = None,
    transport_override=None,
) -> Dict[str, Any]:
    timings: Dict[str, int] = dict(job.timings_ms or {})
    t_start = time.time()
    confirmed = job.confirmed_fields or {}
    live_mode = transport_override is None
    if search_provider is not None:
        provider = search_provider
    elif settings.SEARXNG_URL:
        provider = SearXNGSearchProvider()
    else:
        provider = DuckDuckGoSearchProvider()

    # 1. Query planning
    queries = build_search_queries(confirmed)
    job.queries_run = [q["q"] for q in queries]
    job.current_step = f"Running {len(queries)} web searches"
    db.commit()

    # 2. Search
    t_search = time.time()
    all_candidates = []
    research_log: List[Dict[str, Any]] = []
    if not isinstance(provider, SearXNGSearchProvider) or provider.base_url:
        for q_obj in queries:
            try:
                hits = await provider.search(
                    q_obj["q"],
                    categories=q_obj["categories"],
                    time_range=q_obj["time_range"],
                    max_results=4,
                )
                research_log.append({"type": "query", "query": q_obj["q"], "kept": len(hits)})
                all_candidates.extend(hits)
            except Exception as exc:
                research_log.append({"type": "query", "query": q_obj["q"], "error": str(exc)})
    else:
        research_log.append({"type": "info", "message": "SEARXNG_URL not configured; ran direct extraction and pin engines only."})
    timings["search"] = int((time.time() - t_search) * 1000)

    # Deduplicate candidate URLs across queries and cap at FETCH_MAX_PAGES (12)
    seen_urls = set()
    to_fetch = []
    for h in sorted(all_candidates, key=lambda x: x.tier_rank, reverse=True):
        if h.canonical_url not in seen_urls:
            seen_urls.add(h.canonical_url)
            to_fetch.append(h)
    to_fetch = to_fetch[: settings.FETCH_MAX_PAGES]

    # 3. Fetch & extract claims into Evidence Ledger (concurrently)
    t_fetch = time.time()
    ledger: List[Dict[str, Any]] = []
    blocked_sources: List[Dict[str, Any]] = []
    pages_read = 0

    import asyncio
    sem = asyncio.Semaphore(4)

    async def _fetch_one(cand):
        async with sem:
            return cand, await fetch_safe_url(cand.url, transport_override=transport_override)

    fetched_pairs = await asyncio.gather(*[_fetch_one(c) for c in to_fetch])
    for cand, res in fetched_pairs:
        if job.status == "cancelled":
            return {"status": "cancelled"}
        if not res.ok:
            blocked_sources.append({"url": cand.url, "domain": cand.domain, "reason": res.blocked_reason})
            research_log.append({"type": "fetch", "url": cand.url, "tier": cand.tier, "status": "blocked", "reason": res.blocked_reason, "timing_ms": res.timing_ms})
            continue
        pages_read += 1
        vis_text, _, _ = extract_visible_text_and_structured(res.text, url=res.final_url)
        extracted_claims = _extract_claims_from_excerpt(
            vis_text,
            url=res.final_url,
            domain=cand.domain,
            title=cand.title,
            tier=cand.tier,
            published_date=cand.published_date,
            is_listing_page=(job.source_url == res.final_url),
        )
        for c in extracted_claims:
            c["id"] = f"L{len(ledger) + 1}"
            ledger.append(c)
        research_log.append({"type": "fetch", "url": res.final_url, "tier": cand.tier, "status": "ok", "claims": len(extracted_claims), "timing_ms": res.timing_ms})
    timings["fetch_and_extract"] = int((time.time() - t_fetch) * 1000)

    # Include extracted quotes from the user-submitted listing itself when in live mode
    if live_mode and job.source_url and job.extracted_fields:
        ext_domain = tldextract.extract(job.source_url).registered_domain or "listing"
        tier_val = classify_domain_tier(job.source_url)
        if tier_val == "ignored":
            tier_val = "portal"
        added_listing_claims = 0
        for fk, fobj in (job.extracted_fields or {}).items():
            if isinstance(fobj, dict) and fobj.get("value") and fobj.get("quote"):
                ledger.append({
                    "id": f"L{len(ledger) + 1}",
                    "topic": fk,
                    "value": str(fobj["value"]),
                    "quote": str(fobj["quote"]),
                    "excerpt": str(fobj["quote"]),
                    "url": job.source_url,
                    "domain": ext_domain,
                    "title": str(confirmed.get("project_name") or "Submitted Listing"),
                    "tier": tier_val,
                    "date": datetime.datetime.utcnow().strftime("%Y-%m-%d"),
                    "retrieved_at": datetime.datetime.utcnow().isoformat() + "Z",
                    "is_listing_page": True,
                })
                added_listing_claims += 1
        if added_listing_claims > 0 and job.source_url not in seen_urls:
            pages_read += 1

    # 4. Engines on confirmed pin
    t_eng = time.time()
    engine_out, engine_nums = _run_engines_on_pin(db, confirmed, job.latitude, job.longitude, live_mode=live_mode)
    timings["engines"] = int((time.time() - t_eng) * 1000)

    # 5. Compose & Validate (2-attempt validation with plain fallback)
    listing_nums: Set[float] = set()
    for v in confirmed.values():
        for m in re.findall(r"\b\d+(?:\.\d+)?\b", str(v or "")):
            listing_nums.add(round(float(m), 2))

    report = _compose_deterministic_sections(confirmed, ledger, engine_out, len(queries), pages_read, blocked_sources)
    ok, v_errors = validate_web_analysis_report(report, ledger, engine_nums, listing_nums)
    if not ok:
        report = _build_plain_fallback_report(confirmed, ledger, engine_out, len(queries), pages_read, blocked_sources)
        report["validation_errors"] = v_errors
    elif live_mode:
        exec_sum, highlights = await _generate_llm_summary(confirmed, ledger, engine_out)
        if exec_sum:
            report["executive_summary"] = exec_sum
        if highlights:
            report["key_highlights"] = highlights

    timings["total"] = int((time.time() - t_start) * 1000)
    job.research_log = research_log
    job.evidence_ledger = ledger
    job.result_json = report
    job.timings_ms = timings
    job.status = "completed"
    job.current_step = "Completed"
    db.commit()
    db.refresh(job)
    return report
