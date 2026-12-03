import asyncio
import datetime
import io
import re
from typing import Any, Dict, List, Optional
from urllib.parse import urlparse
from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app import models
from app.auth import get_current_user_optional
from app.config import settings
from app.database import get_db
from app.services.document_pipeline import _ocr_image_bytes, validate_magic_bytes
from app.services.geocoding import forward_geocode
from app.services.web_extractor import (
    EXTRACTION_FIELDS,
    detect_prompt_injection,
    extract_listing_fields,
    extract_visible_text_and_structured,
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
    DuckDuckGoSearchProvider,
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
    web_available = bool(settings.SEARXNG_URL and settings.LLM_TEXT_BASE_URL and settings.LLM_TEXT_MODEL)
    vision_available = bool(settings.LLM_VISION_BASE_URL and settings.LLM_VISION_MODEL)
    return {
        "mode": mode,
        "web_available": web_available,
        "vision_available": vision_available,
        "render_js_pages": settings.RENDER_JS_PAGES,
        "configured_models": {
            "text_model": settings.LLM_TEXT_MODEL or None,
            "vision_model": settings.LLM_VISION_MODEL or None,
            "embedding_model": settings.EMBEDDING_MODEL or None,
            "reranker_model": settings.RERANKER_MODEL or None,
        },
    }


def _check_job_owner(job: models.PropertyAnalysisJob, user: Optional[models.User]):
    if job.user_id is not None:
        if not user or (user.id != job.user_id and user.role != "admin"):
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
    use_ddg_if_no_searxng: bool = True,
) -> Dict[str, Any]:
    """
    Run SearXNG (or DuckDuckGo if enabled) on planned queries, filter to domains with policy == 'allow',
    fetch pages in parallel (falling back to search snippets for JS-only allowed hits), and merge
    quote-verified fields with source labels and conflict alternatives.
    """
    hits = []
    if settings.SEARXNG_URL:
        searx = SearXNGSearchProvider()
        res_lists = await asyncio.gather(
            *[searx.search(q, language="en", max_results=12) for q in queries],
            return_exceptions=True,
        )
        for rl in res_lists:
            if isinstance(rl, list):
                hits.extend(rl)
    elif use_ddg_if_no_searxng:
        ddg = DuckDuckGoSearchProvider()
        res_lists = await asyncio.gather(
            *[ddg.search(q, language="en", max_results=12) for q in queries],
            return_exceptions=True,
        )
        for rl in res_lists:
            if isinstance(rl, list):
                hits.extend(rl)

    seen_canon = set()
    allowed_hits = []
    for h in hits:
        if h.canonical_url in seen_canon:
            continue
        seen_canon.add(h.canonical_url)
        pol = get_domain_policy(h.url)
        if pol.get("policy") == "allow":
            allowed_hits.append(h)

    today_str = datetime.date.today().isoformat()
    candidate_hits = allowed_hits[: min(4, settings.FETCH_MAX_PAGES)]
    fetch_results = await asyncio.gather(
        *[fetch_safe_url(h.url) for h in candidate_hits],
        return_exceptions=True,
    )

    per_source_extractions: List[Dict[str, Any]] = []
    for h, fetched in zip(candidate_hits, fetch_results):
        vis_text = ""
        st: Dict[str, Any] = {}
        inj: List[str] = []
        if not isinstance(fetched, Exception) and getattr(fetched, "ok", False) and fetched.text:
            vis_text, st, inj = extract_visible_text_and_structured(fetched.text, url=fetched.final_url)

        if len(vis_text.strip()) < 200:
            snippet_text = f"{h.title or ''}. {h.snippet or ''}".strip(" .")
            if len(snippet_text) < 40:
                continue
            vis_text = snippet_text
            st = {}
            inj = detect_prompt_injection(vis_text)

        flds = await extract_listing_fields(vis_text, structured_data=st)
        per_source_extractions.append({
            "hit": h,
            "fields": flds,
            "injections": inj,
            "date": h.published_date or today_str,
        })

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
            "multiple_projects": True,
            "project_candidates": distinct_projects,
            "sources_checked": [
                {"domain": s["hit"].domain, "url": s["hit"].url, "tier": s["hit"].tier, "date": s["date"]}
                for s in per_source_extractions
            ],
        }

    merged: Dict[str, Dict[str, Any]] = {
        f: {"value": None, "quote": None, "confidence": 0.0} for f in EXTRACTION_FIELDS
    }
    sources_checked = []
    all_injections: List[str] = []

    for src in per_source_extractions:
        h = src["hit"]
        flds = src["fields"]
        pname = (flds.get("project_name") or {}).get("value")
        if selected_project and pname:
            if selected_project.strip().lower() not in str(pname).lower() and str(pname).lower() not in selected_project.strip().lower():
                continue

        sources_checked.append({"domain": h.domain, "url": h.url, "tier": h.tier, "date": src["date"]})
        all_injections.extend(src["injections"])

        for f in EXTRACTION_FIELDS:
            cand = flds.get(f) or {}
            c_val = cand.get("value")
            c_quote = cand.get("quote")
            if c_val is None or not c_quote:
                continue
            cur = merged[f]
            if cur.get("value") is None:
                entry = dict(cand)
                entry["source"] = "other_source"
                entry["source_label"] = "from other sources (unverified)"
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
                    })

    has_any = any((v or {}).get("value") is not None for v in merged.values())
    return {
        "multiple_projects": False,
        "has_any": has_any,
        "merged": merged,
        "sources_checked": sources_checked,
        "injections": all_injections,
    }


def _build_blocked_response(
    job: models.PropertyAnalysisJob,
    reason: str,
    pol: Dict[str, Any],
    diag: Dict[str, Any],
    proposed_name: Optional[str],
) -> Dict[str, Any]:
    return {
        "job_id": job.id,
        "status": "page_not_readable",
        "blocked": True,
        "reason": reason,
        "message": "This site doesn't allow us to read its pages automatically.",
        "source_url": job.source_url,
        "proposed_project_name": proposed_name,
        "proposed_project_label": "From the link (not read from the page)" if proposed_name else None,
        "domain_policy": pol,
        "fetch_diagnostics": diag,
        "extracted_fields": {},
    }


@router.post("/extract-link")
async def extract_from_link(
    payload: ExtractLinkRequest,
    db: Session = Depends(get_db),
    current_user: Optional[models.User] = Depends(get_current_user_optional),
):
    try:
        validate_and_resolve_url(payload.url)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=f"Invalid or blocked URL: {exc}")

    pol = get_domain_policy(payload.url)
    proposed_name = propose_project_name_from_url(payload.url)

    # Enforce domain policy: blocked or user_content_only domains are never auto-fetched.
    # If SearXNG is configured, automatically crawl allowed public sources (never bypassing the blocked site).
    if pol.get("policy") in ("blocked", "user_content_only"):
        reason = f"domain_policy_{pol['policy']}"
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
        slug_q = _slug_search_query(payload.url)
        if settings.SEARXNG_URL and slug_q:
            queries = [
                slug_q,
                f"{slug_q} RERA price possession",
                f"{slug_q} sq ft units floors amenities",
            ][: max(1, settings.SEARCH_MAX_QUERIES)]
            crawl = await _run_searxng_allowed_crawl(queries, selected_project=proposed_name, use_ddg_if_no_searxng=False)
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
                    "source_label": "from other sources (unverified)",
                    "extracted_fields": merged,
                    "sources_checked": crawl["sources_checked"],
                    "latitude": lat,
                    "longitude": lon,
                    "map_pin_source": pin_src,
                    "map_pin_label": pin_label,
                    "domain_policy": pol,
                    "fetch_diagnostics": diag,
                    "injection_flags": crawl["injections"],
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
        return _build_blocked_response(job, reason, pol, diag, proposed_name)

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
        slug_q = _slug_search_query(payload.url)
        if settings.SEARXNG_URL and slug_q:
            queries = [
                slug_q,
                f"{slug_q} RERA price possession",
                f"{slug_q} sq ft units floors amenities",
            ][: max(1, settings.SEARCH_MAX_QUERIES)]
            crawl = await _run_searxng_allowed_crawl(queries, selected_project=proposed_name, use_ddg_if_no_searxng=False)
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
                    "source_label": "from other sources (unverified)",
                    "extracted_fields": merged,
                    "sources_checked": crawl["sources_checked"],
                    "latitude": lat,
                    "longitude": lon,
                    "map_pin_source": pin_src,
                    "map_pin_label": pin_label,
                    "domain_policy": pol,
                    "fetch_diagnostics": diag,
                    "injection_flags": injections + crawl["injections"],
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
        return _build_blocked_response(job, reason, pol, diag, proposed_name)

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


@router.post("/extract-text")
async def extract_from_pasted_text(
    payload: ExtractTextRequest,
    db: Session = Depends(get_db),
    current_user: Optional[models.User] = Depends(get_current_user_optional),
):
    injections = detect_prompt_injection(payload.text)
    fields = await extract_listing_fields(payload.text)
    fields = _tag_fields_source(
        fields,
        source="user",
        source_label="from content you provided (unverified)",
    )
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


@router.post("/extract-pdf")
async def extract_from_pdf_upload(
    file: UploadFile = File(...),
    source_url: Optional[str] = Form(None),
    db: Session = Depends(get_db),
    current_user: Optional[models.User] = Depends(get_current_user_optional),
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


@router.post("/extract-screenshot")
async def extract_from_screenshot_upload(
    file: UploadFile = File(...),
    source_url: Optional[str] = Form(None),
    db: Session = Depends(get_db),
    current_user: Optional[models.User] = Depends(get_current_user_optional),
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


@router.post("/search-sources")
async def search_other_sources(
    payload: SearchSourcesRequest,
    db: Session = Depends(get_db),
    current_user: Optional[models.User] = Depends(get_current_user_optional),
):
    target_project = (payload.selected_project or payload.project_name).strip()
    loc = (payload.locality or "").strip()
    city = (payload.city or "").strip()
    builder = (payload.builder or "").strip()

    raw_queries = [
        f"{target_project} {loc} {city}".strip(),
        f"{target_project} {builder} RERA price possession".strip(),
        f"{target_project} {loc} sq ft units floors".strip(),
    ]
    queries = [q for q in raw_queries if q][: max(1, settings.SEARCH_MAX_QUERIES)]

    hits = []
    if settings.SEARXNG_URL:
        searx = SearXNGSearchProvider()
        res_lists = await asyncio.gather(
            *[searx.search(q, language="en", max_results=12) for q in queries],
            return_exceptions=True,
        )
        for rl in res_lists:
            if isinstance(rl, list):
                hits.extend(rl)
    else:
        ddg = DuckDuckGoSearchProvider()
        res_lists = await asyncio.gather(
            *[ddg.search(q, language="en", max_results=12) for q in queries],
            return_exceptions=True,
        )
        for rl in res_lists:
            if isinstance(rl, list):
                hits.extend(rl)

    # Keep only unique URLs on domains whose policy == "allow"
    seen_canon = set()
    allowed_hits = []
    for h in hits:
        if h.canonical_url in seen_canon:
            continue
        seen_canon.add(h.canonical_url)
        pol = get_domain_policy(h.url)
        if pol.get("policy") == "allow":
            allowed_hits.append(h)

    today_str = datetime.date.today().isoformat()
    candidate_hits = allowed_hits[: min(4, settings.FETCH_MAX_PAGES)]
    fetch_results = await asyncio.gather(
        *[fetch_safe_url(h.url) for h in candidate_hits],
        return_exceptions=True,
    )

    per_source_extractions: List[Dict[str, Any]] = []
    for h, fetched in zip(candidate_hits, fetch_results):
        vis_text = ""
        st: Dict[str, Any] = {}
        inj: List[str] = []
        if not isinstance(fetched, Exception) and getattr(fetched, "ok", False) and fetched.text:
            vis_text, st, inj = extract_visible_text_and_structured(fetched.text, url=fetched.final_url)

        if len(vis_text.strip()) < 200:
            snippet_text = f"{h.title or ''}. {h.snippet or ''}".strip(" .")
            if len(snippet_text) < 40:
                continue
            vis_text = snippet_text
            st = {}
            inj = detect_prompt_injection(vis_text)

        flds = await extract_listing_fields(vis_text, structured_data=st)
        per_source_extractions.append({
            "hit": h,
            "fields": flds,
            "injections": inj,
            "date": h.published_date or today_str,
        })

    # Detect if multiple distinct projects were found across sources
    distinct_projects: List[str] = []
    seen_norm = set()
    for src in per_source_extractions:
        pname = (src["fields"].get("project_name") or {}).get("value")
        if pname and isinstance(pname, str):
            norm = re.sub(r"\s+", " ", pname).strip().lower()
            if norm not in seen_norm:
                seen_norm.add(norm)
                distinct_projects.append(pname.strip())

    if len(distinct_projects) > 1 and not payload.selected_project:
        return {
            "status": "multiple_projects_found",
            "blocked": False,
            "message": "Multiple projects matched these search terms. Please choose which project to extract.",
            "project_candidates": distinct_projects,
            "sources_checked": [
                {"domain": s["hit"].domain, "url": s["hit"].url, "tier": s["hit"].tier, "date": s["date"]}
                for s in per_source_extractions
            ],
        }

    # Filter to selected project if specified, and merge with conflict/alternatives tracking
    merged: Dict[str, Dict[str, Any]] = {
        f: {"value": None, "quote": None, "confidence": 0.0} for f in EXTRACTION_FIELDS
    }
    sources_checked = []
    all_injections: List[str] = []

    for src in per_source_extractions:
        h = src["hit"]
        flds = src["fields"]
        pname = (flds.get("project_name") or {}).get("value")
        if payload.selected_project and pname:
            if payload.selected_project.strip().lower() not in str(pname).lower() and str(pname).lower() not in payload.selected_project.strip().lower():
                continue

        sources_checked.append({"domain": h.domain, "url": h.url, "tier": h.tier, "date": src["date"]})
        all_injections.extend(src["injections"])

        for f in EXTRACTION_FIELDS:
            cand = flds.get(f) or {}
            c_val = cand.get("value")
            c_quote = cand.get("quote")
            if c_val is None or not c_quote:
                continue
            cur = merged[f]
            if cur.get("value") is None:
                entry = dict(cand)
                entry["source"] = "other_source"
                entry["source_label"] = "from other sources (unverified)"
                entry["source_domain"] = h.domain
                entry["source_date"] = src["date"]
                entry["source_tier"] = h.tier
                entry["alternatives"] = []
                merged[f] = entry
            else:
                # Record disagreement in alternatives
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
                    })

    lat, lon, pin_src, pin_label = _geocode_from_fields(merged)

    job = models.PropertyAnalysisJob(
        user_id=current_user.id if current_user else None,
        source_type="search",
        source_url=payload.source_url,
        status="awaiting_confirmation",
        current_step="Extracted fields from other allowed sources; awaiting user confirmation",
        extracted_fields=merged,
        confirmed_fields={},
        latitude=lat,
        longitude=lon,
        injection_flags=all_injections,
        queries_run=queries,
    )
    db.add(job)
    db.commit()
    db.refresh(job)

    return {
        "job_id": job.id,
        "status": job.status,
        "blocked": False,
        "source_label": "from other sources (unverified)",
        "extracted_fields": merged,
        "sources_checked": sources_checked,
        "latitude": lat,
        "longitude": lon,
        "map_pin_source": pin_src,
        "map_pin_label": pin_label,
        "injection_flags": all_injections,
    }


@router.post("/{job_id}/confirm")
def confirm_job_details(
    job_id: int,
    payload: ConfirmDetailsRequest,
    db: Session = Depends(get_db),
    current_user: Optional[models.User] = Depends(get_current_user_optional),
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


@router.post("/{job_id}/run")
async def run_job_analysis(
    job_id: int,
    db: Session = Depends(get_db),
    current_user: Optional[models.User] = Depends(get_current_user_optional),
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
    current_user: Optional[models.User] = Depends(get_current_user_optional),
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
    current_user: Optional[models.User] = Depends(get_current_user_optional),
):
    job = db.query(models.PropertyAnalysisJob).filter(models.PropertyAnalysisJob.id == job_id).first()
    if not job:
        raise HTTPException(status_code=404, detail="Analysis job not found")
    _check_job_owner(job, current_user)
    job.status = "cancelled"
    job.current_step = "Cancelled by user"
    db.commit()
    return {"job_id": job.id, "status": "cancelled"}
