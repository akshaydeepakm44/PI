import asyncio
import datetime
import io
import re
import httpx
from typing import Any, Dict, List, Optional
from urllib.parse import urlparse
from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app import models
from app.auth import get_current_user
from app.services.rate_limiter import rate_limit_dep
from app.config import settings
from app.database import get_db
from app.services.document_pipeline import _ocr_image_bytes, validate_magic_bytes
from app.services.geocoding import forward_geocode
from app.services.web_extractor import (
    EXTRACTION_FIELDS,
    build_reconciliation_block,
    detect_prompt_injection,
    extract_listing_fields,
    extract_visible_text_and_structured,
    is_page_relevant,
    is_result_relevant,
    parse_url_slug_parts,
    propose_project_name_from_url,
)
from app.services.web_fetcher import (
    build_fetch_diagnostics,
    detect_js_shell,
    fetch_safe_url,
    render_js_page_with_crawl4ai,
    validate_and_resolve_url,
)
from app.services.web_search import (
    SearXNGSearchProvider,
    get_domain_policy,
)

router = APIRouter(prefix="/v1/property-analysis", tags=["Property Analysis"])


class ExtractLinkRequest(BaseModel):
    url: str = Field(..., min_length=8, max_length=1000)


class ExtractTextRequest(BaseModel):
    text: str = Field(..., min_length=20, max_length=50000)
    source_url: Optional[str] = Field(None, max_length=1000)


class ConfirmDetailsRequest(BaseModel):
    fields: Dict[str, Any]
    latitude: Optional[float] = Field(None, ge=-90.0, le=90.0)
    longitude: Optional[float] = Field(None, ge=-180.0, le=180.0)


class SearchSourcesRequest(BaseModel):
    project_name: str = Field(..., min_length=2, max_length=200)
    locality: Optional[str] = Field(None, max_length=200)
    city: Optional[str] = Field(None, max_length=200)
    builder: Optional[str] = Field(None, max_length=200)
    selected_project: Optional[str] = Field(None, max_length=200)
    source_url: Optional[str] = Field(None, max_length=1000)
    job_id: Optional[int] = None
    include_extended: bool = False


def _tag_fields_source(
    fields: Dict[str, Any],
    source: str,
    source_label: str,
    domain: Optional[str] = None,
    date: Optional[str] = None,
    tier: Optional[str] = None,
) -> Dict[str, Any]:
    out: Dict[str, Any] = {}
    for k, v in (fields or {}).items():
        if isinstance(v, dict):
            item = dict(v)
            if item.get("value") is not None:
                item["source"] = source
                item["source_label"] = source_label
                if domain:
                    item["source_domain"] = domain
                if date:
                    item["source_date"] = date
                if tier:
                    item["source_tier"] = tier
            out[k] = item
        else:
            out[k] = v
    return out


def _extract_geo_from_structured(structured: Dict[str, Any]) -> tuple[Optional[float], Optional[float], Optional[str]]:
    for item in (structured or {}).get("json-ld") or []:
        if not isinstance(item, dict):
            continue
        geo = item.get("geo")
        if isinstance(geo, dict):
            try:
                lat = float(geo.get("latitude"))
                lon = float(geo.get("longitude"))
                return lat, lon, "From page data (JSON-LD)"
            except (TypeError, ValueError):
                pass
    return None, None, None


def _geocode_from_fields(fields: Dict[str, Any]) -> tuple[Optional[float], Optional[float], Optional[str], Optional[str]]:
    loc = (fields.get("locality") or {}).get("value")
    city = (fields.get("city") or {}).get("value")
    if not (loc or city):
        return None, None, None, None
    try:
        query_str = f"{loc or ''} {city or ''}".strip()
        geos = forward_geocode(query_str, limit=1)
        if not geos and city:
            geos = forward_geocode(str(city).strip(), limit=1)
        if geos:
            matched = geos[0].get("display_name") or query_str
            return geos[0].get("latitude"), geos[0].get("longitude"), "geocoder", f"Geocoder: {matched}"
    except Exception:
        pass
    return None, None, None, None


@router.get("/config")
def get_property_analysis_config():
    mode = (settings.PROPERTY_ANALYSIS_MODE or "live").lower()
    if mode not in ("live", "demo", "off"):
        mode = "off"
    web_available = bool(settings.DEEPSEEK_API_KEY)
    return {
        "mode": mode,
        "web_available": web_available,
        "vision_available": False,
        "render_js_pages": settings.RENDER_JS_PAGES,
        "configured_models": {
            "fast_model": settings.DEEPSEEK_MODEL_FAST,
            "deep_model": settings.DEEPSEEK_MODEL_DEEP,
        },
        "unavailable_message": None if web_available else "Web analysis is not available yet",
    }


def _check_job_owner(job: models.PropertyAnalysisJob, user: Optional[models.User]):
    if not user or (user.role != "admin" and job.user_id != user.id):
        raise HTTPException(status_code=403, detail="Not authorized to access this analysis job")


def _slug_search_query(url: str) -> str:
    """Build a clean search query from a URL path for SearXNG ONLY (never passed as page text)."""
    parsed = urlparse((url or "").strip())
    slug = re.sub(r"[-_/]+", " ", parsed.path or "").strip()
    slug = re.sub(r"\bnpxid\b.*$", "", slug, flags=re.I)
    slug = re.sub(r"\b(propertyDetails|for sale|id [a-z0-9]+|html?)\b", " ", slug, flags=re.I)
    slug = re.sub(r"\s+", " ", slug).strip()[:120]
    return slug


async def _run_searxng_allowed_crawl(
    queries: List[str],
    selected_project: Optional[str] = None,
    project_name: Optional[str] = None,
    locality: Optional[str] = None,
    city: Optional[str] = None,
    builder: Optional[str] = None,
    db: Optional[Session] = None,
) -> Dict[str, Any]:
    """
    Run SearXNG on planned queries, apply result-level relevance gate before fetching,
    enqueue non-allowed relevant domains into DomainReviewQueue, fetch only allowed
    non-reference/non-other pages, apply page-level relevance gate, verify quotes,
    and merge fields with source labels, alternatives, and reconciliation.
    """
    if not (settings.SEARXNG_URL or "").strip():
        return {
            "search_unavailable": True,
            "multiple_projects": False,
            "has_any": False,
            "merged": {},
            "sources_checked": [],
            "ignored_count": 0,
            "relevant_count": 0,
            "read_count": 0,
            "waiting_review_domains": [],
            "reconciliation": {"rows": [], "impossible_flags": []},
            "injections": [],
        }

    t_search_start = datetime.datetime.utcnow()
    searx = SearXNGSearchProvider()
    res_lists = await asyncio.gather(
        *[searx.search(q, language="en", max_results=12) for q in queries],
        return_exceptions=True,
    )
    hits = []
    search_errors = 0
    for rl in res_lists:
        if isinstance(rl, list):
            hits.extend(rl)
        elif isinstance(rl, Exception):
            search_errors += 1
    search_ms = int((datetime.datetime.utcnow() - t_search_start).total_seconds() * 1000)

    if not hits and search_errors == len(queries):
        return {
            "search_unavailable": True,
            "multiple_projects": False,
            "has_any": False,
            "merged": {},
            "sources_checked": [],
            "ignored_count": 0,
            "relevant_count": 0,
            "read_count": 0,
            "waiting_review_domains": [],
            "reconciliation": {"rows": [], "impossible_flags": []},
            "injections": [],
        }

    today_str = datetime.date.today().isoformat()
    seen_canon = set()
    allowed_hits = []
    skipped_sources: List[Dict[str, Any]] = []
    waiting_review_domains: List[str] = []
    ignored_count = 0
    target_proj_for_gate = (project_name or selected_project or "").strip()

    for h in hits:
        if h.canonical_url in seen_canon:
            continue
        seen_canon.add(h.canonical_url)

        if target_proj_for_gate and not is_result_relevant(
            h.title, h.snippet, h.url, target_proj_for_gate, locality=locality, city=city, builder=builder
        ):
            ignored_count += 1
            continue

        pol = get_domain_policy(h.url)
        pol_status = pol.get("policy")
        dom = pol.get("domain") or h.domain

        if pol_status == "error" or not dom:
            skipped_sources.append({
                "domain": dom or "",
                "host": pol.get("host") or getattr(h, "host", ""),
                "url": h.url,
                "title": h.title or h.url,
                "date": h.published_date or today_str,
                "tier": h.tier,
                "status": "skipped",
                "reason": "domain error",
            })
            continue

        if pol_status == "allow":
            if h.tier in ("reference", "other"):
                skipped_sources.append({
                    "domain": dom,
                    "host": pol.get("host") or getattr(h, "host", ""),
                    "url": h.url,
                    "title": h.title or dom,
                    "date": h.published_date or today_str,
                    "tier": h.tier,
                    "status": "skipped",
                    "reason": "reference/other tier not used for project fields",
                })
                continue
            allowed_hits.append(h)
        else:
            if dom not in waiting_review_domains:
                waiting_review_domains.append(dom)
            if db is not None:
                try:
                    q_row = db.query(models.DomainReviewQueue).filter(models.DomainReviewQueue.domain == dom).first()
                    if q_row:
                        q_row.relevant_hits = (q_row.relevant_hits or 0) + 1
                        q_row.last_query = queries[0][:300] if queries else q_row.last_query
                    else:
                        db.add(models.DomainReviewQueue(
                            domain=dom,
                            relevant_hits=1,
                            last_query=queries[0][:300] if queries else None,
                            status="pending",
                        ))
                    db.flush()
                except Exception:
                    pass
            skipped_sources.append({
                "domain": dom,
                "host": pol.get("host") or getattr(h, "host", ""),
                "url": h.url,
                "title": h.title or dom,
                "date": h.published_date or today_str,
                "tier": h.tier,
                "status": "skipped",
                "reason": "blocked" if pol_status == "blocked" else "domain not allowed",
            })

    t_fetch_start = datetime.datetime.utcnow()
    candidate_hits = allowed_hits[: min(4, settings.FETCH_MAX_PAGES)]
    fetch_results = await asyncio.gather(
        *[fetch_safe_url(h.url) for h in candidate_hits],
        return_exceptions=True,
    )
    fetch_ms = int((datetime.datetime.utcnow() - t_fetch_start).total_seconds() * 1000)

    t_extract_start = datetime.datetime.utcnow()
    per_source_extractions: List[Dict[str, Any]] = []
    for h, fetched in zip(candidate_hits, fetch_results):
        if isinstance(fetched, Exception) or not getattr(fetched, "ok", False) or not fetched.text:
            blk_reason = getattr(fetched, "blocked_reason", None) if not isinstance(fetched, Exception) else None
            skipped_sources.append({
                "domain": h.domain,
                "host": getattr(h, "host", ""),
                "url": h.url,
                "title": h.title or h.domain,
                "date": h.published_date or today_str,
                "tier": h.tier,
                "status": "skipped",
                "reason": "blocked" if blk_reason else "no readable text",
            })
            continue

        vis_text, st, inj = extract_visible_text_and_structured(fetched.text, url=fetched.final_url)
        if len(vis_text.strip()) < 200:
            skipped_sources.append({
                "domain": h.domain,
                "host": getattr(h, "host", ""),
                "url": h.url,
                "title": h.title or h.domain,
                "date": h.published_date or today_str,
                "tier": h.tier,
                "status": "skipped",
                "reason": "no readable text",
            })
            continue

        if target_proj_for_gate and not is_page_relevant(vis_text, target_proj_for_gate, locality=locality, city=city):
            skipped_sources.append({
                "domain": h.domain,
                "host": getattr(h, "host", ""),
                "url": h.url,
                "title": h.title or h.domain,
                "date": h.published_date or today_str,
                "tier": h.tier,
                "status": "skipped",
                "reason": "not about this project",
            })
            continue

        flds = await extract_listing_fields(vis_text, structured_data=st)
        per_source_extractions.append({
            "hit": h,
            "fields": flds,
            "injections": inj,
            "date": h.published_date or today_str,
        })
    extract_ms = int((datetime.datetime.utcnow() - t_extract_start).total_seconds() * 1000)

    distinct_projects: List[str] = []
    seen_norm = set()
    for src in per_source_extractions:
        pname = (src["fields"].get("project_name") or {}).get("value")
        if pname and isinstance(pname, str):
            norm = re.sub(r"\s+", " ", pname).strip().lower()
            if norm not in seen_norm:
                seen_norm.add(norm)
                distinct_projects.append(pname.strip())

    if len(distinct_projects) > 1 and not selected_project:
        return {
            "search_unavailable": False,
            "multiple_projects": True,
            "project_candidates": distinct_projects,
            "sources_checked": [
                {
                    "domain": s["hit"].domain,
                    "url": s["hit"].url,
                    "title": s["hit"].title or s["hit"].domain,
                    "tier": s["hit"].tier,
                    "date": s["date"],
                    "status": "read",
                    "reason": None,
                }
                for s in per_source_extractions
            ] + skipped_sources,
        }

    merged: Dict[str, Dict[str, Any]] = {
        f: {"value": None, "quote": None, "confidence": 0.0} for f in EXTRACTION_FIELDS
    }
    read_sources = []
    selected_extractions = []
    all_injections: List[str] = []

    for src in per_source_extractions:
        h = src["hit"]
        flds = src["fields"]
        pname = (flds.get("project_name") or {}).get("value")
        if selected_project and pname:
            if selected_project.strip().lower() not in str(pname).lower() and str(pname).lower() not in selected_project.strip().lower():
                skipped_sources.append({
                    "domain": h.domain,
                    "url": h.url,
                    "title": h.title or h.domain,
                    "date": src["date"],
                    "tier": h.tier,
                    "status": "skipped",
                    "reason": "different project",
                })
                continue

        selected_extractions.append(src)
        read_sources.append({
            "domain": h.domain,
            "url": h.url,
            "title": h.title or h.domain,
            "tier": h.tier,
            "date": src["date"],
            "status": "read",
            "reason": None,
        })
        all_injections.extend(src["injections"])
        src_label = "from the builder, unverified" if h.tier == "builder" else "from other sources (unverified)"

        for f in EXTRACTION_FIELDS:
            cand = flds.get(f) or {}
            c_val = cand.get("value")
            c_quote = cand.get("quote")
            if c_val is None or not c_quote:
                continue
            cur = merged[f]
            if cur.get("value") is None:
                entry = dict(cand)
                entry["source"] = "builder_doc" if h.tier == "builder" else "other_source"
                entry["source_label"] = src_label
                entry["source_domain"] = h.domain
                entry["source_date"] = src["date"]
                entry["source_tier"] = h.tier
                entry["alternatives"] = []
                merged[f] = entry
            else:
                cur_norm = re.sub(r"\s+", " ", str(cur["value"])).strip().lower()
                cand_norm = re.sub(r"\s+", " ", str(c_val)).strip().lower()
                if cur_norm != cand_norm:
                    alts = cur.setdefault("alternatives", [])
                    alts.append({
                        "value": c_val,
                        "quote": c_quote,
                        "domain": h.domain,
                        "date": src["date"],
                        "tier": h.tier,
                        "source_label": src_label,
                    })

    reconciliation = build_reconciliation_block(selected_extractions)
    has_any = any((v or {}).get("value") is not None for v in merged.values())
    all_sources = read_sources + skipped_sources
    return {
        "search_unavailable": False,
        "multiple_projects": False,
        "has_any": has_any,
        "merged": merged,
        "sources_checked": all_sources,
        "ignored_count": ignored_count,
        "relevant_count": len(all_sources),
        "read_count": len(read_sources),
        "waiting_review_domains": waiting_review_domains,
        "reconciliation": reconciliation,
        "injections": all_injections,
        "step_timings_ms": {"search": search_ms, "fetch": fetch_ms, "extract": extract_ms},
    }


def _build_blocked_response(
    job: models.PropertyAnalysisJob,
    reason: str,
    pol: Dict[str, Any],
    diag: Dict[str, Any],
    proposed_parts: Optional[Dict[str, Any]],
) -> Dict[str, Any]:
    parts = proposed_parts or {}
    proposed_name = parts.get("project_name")
    is_gmaps = bool(parts.get("is_google_maps"))
    default_msg = (
        "Google Maps links cannot be scraped directly. Confirm the building name or coordinates below to search public sources and analyze the location."
        if is_gmaps
        else "This site doesn't allow us to read its pages automatically. We can still look for this project on other public sources, or you can paste or upload the listing."
    )
    return {
        "job_id": job.id,
        "status": "page_not_readable",
        "blocked": True,
        "reason": reason,
        "message": default_msg,
        "source_url": job.source_url,
        "proposed_project_name": proposed_name,
        "proposed_locality": parts.get("locality"),
        "proposed_city": parts.get("city"),
        "latitude": parts.get("latitude"),
        "longitude": parts.get("longitude"),
        "is_google_maps": is_gmaps,
        "proposed_split_uncertain": bool(parts.get("uncertain", False)),
        "proposed_project_label": parts.get("label") or ("From the link (not read from the page)" if (proposed_name or parts.get("locality") or parts.get("city")) else None),
        "domain_policy": pol,
        "fetch_diagnostics": diag,
        "extracted_fields": {},
    }


async def _resolve_google_maps_short_url(url: str) -> str:
    """Resolve maps.app.goo.gl / goo.gl short links to the target Google Maps URL."""
    parsed = urlparse((url or "").strip())
    host = (parsed.hostname or "").lower()
    if host not in ("maps.app.goo.gl", "goo.gl"):
        return url
    try:
        async with httpx.AsyncClient(follow_redirects=False, timeout=5.0) as client:
            resp = await client.head(url, headers={"User-Agent": "Mozilla/5.0"})
            loc = resp.headers.get("location")
            if not loc:
                resp = await client.get(url, headers={"User-Agent": "Mozilla/5.0"})
                loc = resp.headers.get("location")
            if loc:
                validate_and_resolve_url(loc)
                return loc
    except Exception:
        pass
    return url


@router.post("/extract-link", dependencies=[Depends(rate_limit_dep("scrape"))])
async def extract_from_link(
    payload: ExtractLinkRequest,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    try:
        validate_and_resolve_url(payload.url)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=f"Invalid or blocked URL: {exc}")

    effective_url = await _resolve_google_maps_short_url(payload.url)
    pol = get_domain_policy(effective_url)
    proposed_parts = parse_url_slug_parts(effective_url)
    proposed_name = proposed_parts.get("project_name")

    # Enforce domain policy: blocked or user_content_only domains are never auto-fetched.
    # If SearXNG is configured, automatically crawl allowed public sources (never bypassing the blocked site).
    if pol.get("policy") in ("blocked", "user_content_only") or proposed_parts.get("is_google_maps"):
        reason = "google_maps_url_parsed" if proposed_parts.get("is_google_maps") else f"domain_policy_{pol['policy']}"
        diag = {
            "url": payload.url,
            "final_host": (urlparse(payload.url).hostname or "").lower(),
            "status_code": 0,
            "bytes": 0,
            "content_type": "",
            "blocked_reason": reason,
            "block_marker_found": True,
            "block_markers": [reason],
            "extracted_text_length": 0,
            "is_js_shell": False,
            "embedded_data_present": False,
            "embedded_data_types": [],
            "domain_policy": pol.get("policy"),
            "timing_ms": 0,
            "text_preview": "",
        }
        slug_q = " ".join(p for p in [proposed_name, proposed_parts.get("locality"), proposed_parts.get("city")] if p) if proposed_parts.get("is_google_maps") else _slug_search_query(payload.url)
        if settings.SEARXNG_URL and slug_q:
            queries = [
                slug_q,
                f"{slug_q} RERA price possession",
                f"{slug_q} sq ft units floors amenities",
            ][: max(1, settings.SEARCH_MAX_QUERIES)]
            crawl = await _run_searxng_allowed_crawl(queries, selected_project=proposed_name)
            if not crawl.get("multiple_projects") and crawl.get("has_any"):
                merged = crawl["merged"]
                lat, lon, pin_src, pin_label = _geocode_from_fields(merged)
                job = models.PropertyAnalysisJob(
                    user_id=current_user.id if current_user else None,
                    source_type="link",
                    source_url=payload.url,
                    status="awaiting_confirmation",
                    current_step="Extracted fields from allowed public sources via SearXNG",
                    extracted_fields=merged,
                    confirmed_fields={},
                    latitude=lat,
                    longitude=lon,
                    injection_flags=crawl["injections"],
                    queries_run=queries,
                    timings_ms={"fetch": 0, "fetch_diagnostics": diag, "reconciliation": crawl.get("reconciliation")},
                )
                db.add(job)
                db.commit()
                db.refresh(job)
                return {
                    "job_id": job.id,
                    "status": job.status,
                    "blocked": False,
                    "source_url": job.source_url,
                    "source_label": "from other sources (unverified)",
                    "extracted_fields": merged,
                    "sources_checked": crawl["sources_checked"],
                    "reconciliation": crawl.get("reconciliation"),
                    "latitude": lat,
                    "longitude": lon,
                    "map_pin_source": pin_src,
                    "map_pin_label": pin_label,
                    "domain_policy": pol,
                    "fetch_diagnostics": diag,
                    "injection_flags": crawl["injections"],
                }

        if proposed_parts.get("is_google_maps") and (
            proposed_parts.get("latitude") is not None or proposed_name
        ):
            g_fields: Dict[str, Any] = {}
            if proposed_name:
                g_fields["project_name"] = {"value": proposed_name, "source": "google_maps_url", "confidence": 0.75}
            if proposed_parts.get("city"):
                g_fields["city"] = {"value": proposed_parts["city"], "source": "google_maps_url", "confidence": 0.75}
            if proposed_parts.get("locality"):
                g_fields["locality"] = {"value": proposed_parts["locality"], "source": "google_maps_url", "confidence": 0.75}
            lat = proposed_parts.get("latitude")
            lon = proposed_parts.get("longitude")
            job = models.PropertyAnalysisJob(
                user_id=current_user.id if current_user else None,
                source_type="link",
                source_url=payload.url,
                status="awaiting_confirmation",
                current_step="Parsed building location from Google Maps link",
                extracted_fields=g_fields,
                confirmed_fields={},
                latitude=lat,
                longitude=lon,
                timings_ms={"fetch": 0, "fetch_diagnostics": diag},
            )
            db.add(job)
            db.commit()
            db.refresh(job)
            return {
                "job_id": job.id,
                "status": job.status,
                "blocked": False,
                "source_url": job.source_url,
                "source_label": "From Google Maps link",
                "extracted_fields": g_fields,
                "sources_checked": [],
                "latitude": lat,
                "longitude": lon,
                "map_pin_source": "google_maps_url" if lat is not None else None,
                "map_pin_label": "Parsed from Google Maps link" if lat is not None else None,
                "domain_policy": pol,
                "fetch_diagnostics": diag,
                "injection_flags": [],
            }

        job = models.PropertyAnalysisJob(
            user_id=current_user.id if current_user else None,
            source_type="link",
            source_url=payload.url,
            status="page_not_readable",
            current_step="Domain policy restricts automated reading",
            blocked_reason=reason,
            extracted_fields={},
            confirmed_fields={},
            timings_ms={"fetch": 0, "fetch_diagnostics": diag},
        )
        db.add(job)
        db.commit()
        db.refresh(job)
        return _build_blocked_response(job, reason, pol, diag, proposed_parts)

    fetched = await fetch_safe_url(payload.url)
    visible_text = ""
    structured: Dict[str, Any] = {}
    injections: List[str] = []
    final_url = fetched.final_url or payload.url

    if fetched.ok and fetched.text:
        visible_text, structured, injections = extract_visible_text_and_structured(fetched.text, url=final_url)

    emb_types = (structured or {}).get("_embedded_types") or []
    diag = build_fetch_diagnostics(
        payload.url,
        fetched,
        extracted_text_length=len(visible_text.strip()),
        embedded_data_types=emb_types,
        domain_policy=pol.get("policy"),
    )

    # Optional Crawl4AI JS-rendering ONLY when:
    # - RENDER_JS_PAGES=True
    # - domain policy == "allow"
    # - page is a JS shell with NO block marker
    if (
        fetched.ok
        and diag["is_js_shell"]
        and not diag["block_marker_found"]
        and settings.RENDER_JS_PAGES
        and pol.get("policy") == "allow"
    ):
        rendered = await render_js_page_with_crawl4ai(final_url)
        if rendered.ok and rendered.text:
            r_vis, r_st, r_inj = extract_visible_text_and_structured(rendered.text, url=final_url)
            r_emb = (r_st or {}).get("_embedded_types") or []
            r_diag = build_fetch_diagnostics(
                payload.url,
                rendered,
                extracted_text_length=len(r_vis.strip()),
                embedded_data_types=r_emb,
                domain_policy=pol.get("policy"),
            )
            fetched = rendered
            visible_text, structured, injections = r_vis, r_st, r_inj
            diag = r_diag

    # Never pass URL slug or search snippets as page text.
    # If blocked, block marker found, JS shell, or extracted main text < 500 chars (unless rich embedded data >= 250 chars),
    # set job to page_not_readable and show the blocked state.
    has_rich_embedded = bool(emb_types) and len(visible_text.strip()) >= 250
    too_short = len(visible_text.strip()) < 500 and not has_rich_embedded
    if (not fetched.ok) or diag["block_marker_found"] or diag["is_js_shell"] or too_short:
        reason = fetched.blocked_reason or (
            "js_shell_render_needed" if diag["is_js_shell"] else "insufficient_readable_text"
        )
        slug_q = " ".join(p for p in [proposed_name, proposed_parts.get("locality"), proposed_parts.get("city")] if p) if proposed_parts.get("is_google_maps") else _slug_search_query(payload.url)
        if settings.SEARXNG_URL and slug_q:
            queries = [
                slug_q,
                f"{slug_q} RERA price possession",
                f"{slug_q} sq ft units floors amenities",
            ][: max(1, settings.SEARCH_MAX_QUERIES)]
            crawl = await _run_searxng_allowed_crawl(queries, selected_project=proposed_name)
            if not crawl.get("multiple_projects") and crawl.get("has_any"):
                merged = crawl["merged"]
                lat, lon, pin_src, pin_label = _geocode_from_fields(merged)
                job = models.PropertyAnalysisJob(
                    user_id=current_user.id if current_user else None,
                    source_type="link",
                    source_url=final_url,
                    status="awaiting_confirmation",
                    current_step="Extracted fields from allowed public sources via SearXNG",
                    extracted_fields=merged,
                    confirmed_fields={},
                    latitude=lat,
                    longitude=lon,
                    injection_flags=injections + crawl["injections"],
                    queries_run=queries,
                    timings_ms={"fetch": fetched.timing_ms, "fetch_diagnostics": diag, "reconciliation": crawl.get("reconciliation")},
                )
                db.add(job)
                db.commit()
                db.refresh(job)
                return {
                    "job_id": job.id,
                    "status": job.status,
                    "blocked": False,
                    "source_url": job.source_url,
                    "source_label": "from other sources (unverified)",
                    "extracted_fields": merged,
                    "sources_checked": crawl["sources_checked"],
                    "reconciliation": crawl.get("reconciliation"),
                    "latitude": lat,
                    "longitude": lon,
                    "map_pin_source": pin_src,
                    "map_pin_label": pin_label,
                    "domain_policy": pol,
                    "fetch_diagnostics": diag,
                    "injection_flags": injections + crawl["injections"],
                }

        if proposed_parts.get("is_google_maps") and (
            proposed_parts.get("latitude") is not None or proposed_name
        ):
            g_fields: Dict[str, Any] = {}
            if proposed_name:
                g_fields["project_name"] = {"value": proposed_name, "source": "google_maps_url", "confidence": 0.75}
            if proposed_parts.get("city"):
                g_fields["city"] = {"value": proposed_parts["city"], "source": "google_maps_url", "confidence": 0.75}
            if proposed_parts.get("locality"):
                g_fields["locality"] = {"value": proposed_parts["locality"], "source": "google_maps_url", "confidence": 0.75}
            lat = proposed_parts.get("latitude")
            lon = proposed_parts.get("longitude")
            job = models.PropertyAnalysisJob(
                user_id=current_user.id if current_user else None,
                source_type="link",
                source_url=payload.url,
                status="awaiting_confirmation",
                current_step="Parsed building location from Google Maps link",
                extracted_fields=g_fields,
                confirmed_fields={},
                latitude=lat,
                longitude=lon,
                timings_ms={"fetch": 0, "fetch_diagnostics": diag},
            )
            db.add(job)
            db.commit()
            db.refresh(job)
            return {
                "job_id": job.id,
                "status": job.status,
                "blocked": False,
                "source_url": job.source_url,
                "source_label": "From Google Maps link",
                "extracted_fields": g_fields,
                "sources_checked": [],
                "latitude": lat,
                "longitude": lon,
                "map_pin_source": "google_maps_url" if lat is not None else None,
                "map_pin_label": "Parsed from Google Maps link" if lat is not None else None,
                "domain_policy": pol,
                "fetch_diagnostics": diag,
                "injection_flags": [],
            }

        job = models.PropertyAnalysisJob(
            user_id=current_user.id if current_user else None,
            source_type="link",
            source_url=final_url,
            status="page_not_readable",
            current_step=f"Page not readable ({reason})",
            blocked_reason=reason,
            extracted_fields={},
            confirmed_fields={},
            injection_flags=injections,
            timings_ms={"fetch": fetched.timing_ms, "fetch_diagnostics": diag},
        )
        db.add(job)
        db.commit()
        db.refresh(job)
        return _build_blocked_response(job, reason, pol, diag, proposed_parts)

    fields = await extract_listing_fields(visible_text, structured_data=structured)
    final_host = (urlparse(final_url).hostname or "").lower()
    today_str = datetime.date.today().isoformat()
    fields = _tag_fields_source(
        fields,
        source="page",
        source_label="From the listing page",
        domain=final_host,
        date=today_str,
    )

    lat, lon, pin_src, pin_label = None, None, None, None
    s_lat, s_lon, s_label = _extract_geo_from_structured(structured)
    if s_lat is not None and s_lon is not None:
        lat, lon, pin_src, pin_label = s_lat, s_lon, "page data", s_label
    else:
        lat, lon, pin_src, pin_label = _geocode_from_fields(fields)

    job = models.PropertyAnalysisJob(
        user_id=current_user.id if current_user else None,
        source_type="link",
        source_url=final_url,
        status="awaiting_confirmation",
        current_step="Extracted listing fields; awaiting user confirmation",
        extracted_fields=fields,
        confirmed_fields={},
        latitude=lat,
        longitude=lon,
        injection_flags=injections,
        timings_ms={"fetch": fetched.timing_ms, "fetch_diagnostics": diag},
    )
    db.add(job)
    db.commit()
    db.refresh(job)
    return {
        "job_id": job.id,
        "status": job.status,
        "blocked": False,
        "source_url": job.source_url,
        "extracted_fields": fields,
        "latitude": lat,
        "longitude": lon,
        "map_pin_source": pin_src,
        "map_pin_label": pin_label,
        "domain_policy": pol,
        "fetch_diagnostics": diag,
        "injection_flags": injections,
    }


@router.post("/extract-text", dependencies=[Depends(rate_limit_dep("scrape"))])
async def extract_from_pasted_text(
    payload: ExtractTextRequest,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    injections = detect_prompt_injection(payload.text)
    fields = await extract_listing_fields(payload.text)
    fields = _tag_fields_source(
        fields,
        source="user",
        source_label="from content you provided (unverified)",
    )
    for meta in fields.values():
        if isinstance(meta, dict) and meta.get("value") is not None:
            meta.setdefault("confidence", "medium")
            meta["extraction_method"] = "tesseract_ocr"
    lat, lon, pin_src, pin_label = _geocode_from_fields(fields)
    job = models.PropertyAnalysisJob(
        user_id=current_user.id if current_user else None,
        source_type="text",
        source_url=payload.source_url,
        status="awaiting_confirmation",
        current_step="Extracted pasted text fields; awaiting user confirmation",
        extracted_fields=fields,
        confirmed_fields={},
        latitude=lat,
        longitude=lon,
        injection_flags=injections,
    )
    db.add(job)
    db.commit()
    db.refresh(job)
    return {
        "job_id": job.id,
        "status": job.status,
        "blocked": False,
        "source_label": "from content you provided (unverified)",
        "extracted_fields": fields,
        "latitude": lat,
        "longitude": lon,
        "map_pin_source": pin_src,
        "map_pin_label": pin_label,
        "injection_flags": injections,
    }


@router.post("/extract-pdf", dependencies=[Depends(rate_limit_dep("scrape"))])
async def extract_from_pdf_upload(
    file: UploadFile = File(...),
    source_url: Optional[str] = Form(None),
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    data = await file.read()
    ok, mime_or_err = validate_magic_bytes(data, "application/pdf")
    if not ok:
        raise HTTPException(status_code=400, detail=mime_or_err)

    extracted_pages: List[str] = []
    try:
        import fitz  # PyMuPDF
        doc = fitz.open(stream=data, filetype="pdf")
        for idx, page in enumerate(doc, start=1):
            txt = (page.get_text("text") or "").strip()
            if txt:
                extracted_pages.append(f"[[PAGE {idx}]]\n{txt}")
    except Exception as exc:
        raise HTTPException(status_code=422, detail=f"Failed to read PDF: {exc}")

    full_text = "\n\n".join(extracted_pages).strip()
    if len(full_text) < 20:
        raise HTTPException(
            status_code=422,
            detail="No readable text found in PDF (scanned PDF without OCR text layer).",
        )

    injections = detect_prompt_injection(full_text)
    fields = await extract_listing_fields(full_text)
    fields = _tag_fields_source(
        fields,
        source="user",
        source_label="from content you provided (unverified)",
    )
    for meta in fields.values():
        if isinstance(meta, dict) and meta.get("value") is not None:
            meta.setdefault("confidence", "medium")
            meta["extraction_method"] = "tesseract_ocr"
    lat, lon, pin_src, pin_label = _geocode_from_fields(fields)
    job = models.PropertyAnalysisJob(
        user_id=current_user.id if current_user else None,
        source_type="pdf",
        source_url=source_url,
        status="awaiting_confirmation",
        current_step="Extracted PDF fields; awaiting user confirmation",
        extracted_fields=fields,
        confirmed_fields={},
        latitude=lat,
        longitude=lon,
        injection_flags=injections,
    )
    db.add(job)
    db.commit()
    db.refresh(job)
    return {
        "job_id": job.id,
        "status": job.status,
        "blocked": False,
        "source_label": "from content you provided (unverified)",
        "extracted_fields": fields,
        "latitude": lat,
        "longitude": lon,
        "map_pin_source": pin_src,
        "map_pin_label": pin_label,
        "injection_flags": injections,
    }


@router.post("/describe-picture")
async def describe_picture():
    """No vision LLM is configured; picture description is unavailable while Tesseract OCR remains active."""
    return {
        "available": False,
        "message": "Picture analysis is not available yet",
    }


@router.post("/extract-screenshot", dependencies=[Depends(rate_limit_dep("scrape"))])
async def extract_from_screenshot_upload(
    file: UploadFile = File(...),
    source_url: Optional[str] = Form(None),
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    data = await file.read()
    ok, mime_or_err = validate_magic_bytes(data, file.content_type or "")
    if not ok or mime_or_err not in ("image/png", "image/jpeg"):
        raise HTTPException(status_code=400, detail="Upload must be a valid PNG or JPEG screenshot.")

    ocr_text, _ = _ocr_image_bytes(data)
    if len((ocr_text or "").strip()) < 20:
        raise HTTPException(
            status_code=422,
            detail="Could not read text from screenshot (OCR unavailable or image has too little text). Paste the listing text or upload a text PDF instead.",
        )

    injections = detect_prompt_injection(ocr_text)
    fields = await extract_listing_fields(ocr_text)
    fields = _tag_fields_source(
        fields,
        source="user",
        source_label="from content you provided (unverified)",
    )
    for meta in fields.values():
        if isinstance(meta, dict) and meta.get("value") is not None:
            meta.setdefault("confidence", "medium")
            meta["extraction_method"] = "tesseract_ocr"
    lat, lon, pin_src, pin_label = _geocode_from_fields(fields)
    job = models.PropertyAnalysisJob(
        user_id=current_user.id if current_user else None,
        source_type="picture",
        source_url=source_url,
        status="awaiting_confirmation",
        current_step="Extracted screenshot OCR fields; awaiting user confirmation",
        extracted_fields=fields,
        confirmed_fields={},
        latitude=lat,
        longitude=lon,
        injection_flags=injections,
    )
    db.add(job)
    db.commit()
    db.refresh(job)
    return {
        "job_id": job.id,
        "status": job.status,
        "blocked": False,
        "source_label": "from content you provided (unverified)",
        "extracted_fields": fields,
        "latitude": lat,
        "longitude": lon,
        "map_pin_source": pin_src,
        "map_pin_label": pin_label,
        "injection_flags": injections,
    }


@router.post("/search-sources", dependencies=[Depends(rate_limit_dep("scrape"))])
async def search_other_sources(
    payload: SearchSourcesRequest,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    target_project = (payload.selected_project or payload.project_name).strip()
    loc = (payload.locality or "").strip()
    city = (payload.city or "").strip()
    builder = (payload.builder or "").strip()

    if not target_project or (not loc and not city):
        raise HTTPException(
            status_code=422,
            detail="Please enter Project name and at least Locality or City before searching.",
        )

    from app.services.agent.runner import PropertyResearchAgent

    agent = PropertyResearchAgent()
    agent_res = await agent.run(
        project_name=target_project,
        locality=loc,
        city=city,
        builder=builder,
        include_extended=payload.include_extended,
        db=db,
    )
    queries = agent_res.get("queries_run") or [
        f'"{target_project}" {loc} {city}'.strip(),
    ]
    if agent_res.get("status") == "search_unavailable":
        return {
            "status": "search_unavailable",
            "blocked": False,
            "message": "Web search is not available right now",
            "queries_run": queries,
            "provider_status": agent_res.get("provider_status", []),
            "sources_checked": [],
            "ignored_count": 0,
            "relevant_count": 0,
            "read_count": 0,
            "waiting_review_domains": [],
            "reconciliation": {"rows": [], "impossible_flags": []},
            "extracted_fields": {},
        }

    raw_agent_fields = agent_res.get("extracted_fields") or {}
    merged: Dict[str, Any] = {f: {"value": None, "quote": None, "confidence": 0.0} for f in EXTRACTION_FIELDS}
    for k, v in raw_agent_fields.items():
        if isinstance(v, dict):
            merged[k] = {
                **v,
                "source": "other_source",
                "source_label": "from other sources (unverified)",
            }
    # Pre-fill link-derived fields if missing from allowed sources, clearly labelled
    if not merged.get("project_name", {}).get("value") and target_project:
        merged["project_name"] = {
            "value": target_project,
            "quote": None,
            "confidence": 0.0,
            "source_label": "from the link (not read from the page)",
        }
    if not merged.get("locality", {}).get("value") and loc:
        merged["locality"] = {
            "value": loc,
            "quote": None,
            "confidence": 0.0,
            "source_label": "from the link (not read from the page)",
        }
    if not merged.get("city", {}).get("value") and city:
        merged["city"] = {
            "value": city,
            "quote": None,
            "confidence": 0.0,
            "source_label": "from the link (not read from the page)",
        }

    sources_checked = agent_res.get("sources_checked", [])
    all_injections: List[str] = []
    conflicts_map = agent_res.get("conflicts") or {}
    reconciliation = {
        "rows": [
            {
                "field": k,
                "chosen_value": (merged.get(k) or {}).get("value"),
                "alternatives": alts,
            }
            for k, alts in conflicts_map.items()
        ],
        "impossible_flags": [],
    }
    center_lat, center_lon, _, center_label = _geocode_from_fields({
        "locality": {"value": loc},
        "city": {"value": city},
    })
    filled_count = sum(1 for f in EXTRACTION_FIELDS if (merged.get(f) or {}).get("value") is not None)
    waiting_review_domains = sorted({
        s.get("domain")
        for s in sources_checked
        if s.get("status") == "skipped" and str(s.get("reason", "")).startswith("domain_policy_") and s.get("domain")
    })

    job = models.PropertyAnalysisJob(
        user_id=current_user.id if current_user else None,
        source_type="search",
        source_url=payload.source_url,
        status="awaiting_confirmation",
        current_step="Extracted fields from other allowed sources; awaiting user confirmation",
        extracted_fields=merged,
        confirmed_fields={},
        latitude=None,
        longitude=None,
        injection_flags=all_injections,
        queries_run=queries,
        research_log=agent_res.get("trace") or [],
        timings_ms={"reconciliation": reconciliation, "elapsed_seconds": agent_res.get("elapsed_seconds")},
    )
    db.add(job)
    db.commit()
    db.refresh(job)

    coverage_report = agent_res.get("coverage")

    return {
        "job_id": job.id,
        "status": job.status,
        "empty_read_state": bool(agent_res.get("empty_read_state")),
        "what_you_can_do_now": agent_res.get("what_you_can_do_now") or [],
        "blocked": False,
        "source_label": "from other sources (unverified)",
        "queries_run": queries,
        "extracted_fields": merged,
        "filled_count": filled_count,
        "coverage": coverage_report,
        "trace": agent_res.get("trace") or [],
        "provider_status": agent_res.get("provider_status", []),
        "sources_checked": sources_checked,
        "ignored_count": agent_res.get("ignored_irrelevant_count", 0),
        "relevant_count": len(sources_checked),
        "read_count": sum(1 for s in sources_checked if s.get("status") == "read"),
        "waiting_review_domains": waiting_review_domains,
        "reconciliation": reconciliation,
        "latitude": None,
        "longitude": None,
        "map_center_lat": center_lat,
        "map_center_lon": center_lon,
        "map_pin_source": None,
        "map_pin_label": "Location not set" if center_lat is None else f"Centered on {center_label} — Location not set",
        "step_timings_ms": {"total_ms": int((agent_res.get("elapsed_seconds") or 0) * 1000)},
        "injection_flags": all_injections,
    }


@router.post("/agent-research", dependencies=[Depends(rate_limit_dep("scrape"))])
async def run_agent_research(
    payload: SearchSourcesRequest,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    if not (settings.DEEPSEEK_API_KEY or "").strip():
        return {
            "status": "unavailable",
            "message": "Web analysis is not available yet",
        }
    from app.services.agent.runner import PropertyResearchAgent

    agent = PropertyResearchAgent()
    result = await agent.run(
        project_name=(payload.selected_project or payload.project_name).strip(),
        locality=payload.locality,
        city=payload.city,
        builder=payload.builder,
        db=db,
    )
    return result


@router.post("/{job_id}/confirm")
def confirm_job_details(
    job_id: int,
    payload: ConfirmDetailsRequest,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    job = db.query(models.PropertyAnalysisJob).filter(models.PropertyAnalysisJob.id == job_id).first()
    if not job:
        raise HTTPException(status_code=404, detail="Analysis job not found")
    _check_job_owner(job, current_user)

    job.confirmed_fields = payload.fields
    job.latitude = payload.latitude
    job.longitude = payload.longitude
    job.status = "confirmed"
    job.current_step = "Details confirmed by user"
    db.commit()
    db.refresh(job)
    return {
        "job_id": job.id,
        "status": job.status,
        "confirmed_fields": job.confirmed_fields,
        "latitude": job.latitude,
        "longitude": job.longitude,
    }


@router.post("/{job_id}/run", dependencies=[Depends(rate_limit_dep("scrape"))])
async def run_job_analysis(
    job_id: int,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    job = db.query(models.PropertyAnalysisJob).filter(models.PropertyAnalysisJob.id == job_id).first()
    if not job:
        raise HTTPException(status_code=404, detail="Analysis job not found")
    _check_job_owner(job, current_user)
    if job.status not in ("confirmed", "completed"):
        raise HTTPException(status_code=400, detail="Job details must be confirmed before running analysis")

    from app.services.web_analysis_pipeline import run_web_analysis_job
    report = await run_web_analysis_job(db, job)
    return {
        "job_id": job.id,
        "status": job.status,
        "queries_run": job.queries_run,
        "evidence_ledger": job.evidence_ledger,
        "research_log": job.research_log,
        "timings_ms": job.timings_ms,
        "result": report,
    }


@router.get("/{job_id}")
def get_job_status(
    job_id: int,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    job = db.query(models.PropertyAnalysisJob).filter(models.PropertyAnalysisJob.id == job_id).first()
    if not job:
        raise HTTPException(status_code=404, detail="Analysis job not found")
    _check_job_owner(job, current_user)
    return {
        "job_id": job.id,
        "status": job.status,
        "current_step": job.current_step,
        "blocked_reason": job.blocked_reason,
        "queries_run": job.queries_run,
        "evidence_ledger": job.evidence_ledger,
        "research_log": job.research_log,
        "timings_ms": job.timings_ms,
        "result": job.result_json,
    }


@router.post("/{job_id}/cancel")
def cancel_job(
    job_id: int,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    job = db.query(models.PropertyAnalysisJob).filter(models.PropertyAnalysisJob.id == job_id).first()
    if not job:
        raise HTTPException(status_code=404, detail="Analysis job not found")
    _check_job_owner(job, current_user)
    job.status = "cancelled"
    job.current_step = "Cancelled by user"
    db.commit()
    return {"job_id": job.id, "status": "cancelled"}
