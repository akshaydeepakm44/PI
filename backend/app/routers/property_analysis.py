import asyncio
import re
from typing import Any, Dict, Optional
from urllib.parse import urlparse
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app import models
from app.auth import get_current_user_optional
from app.config import settings
from app.database import get_db
from app.services.geocoding import forward_geocode
from app.services.web_extractor import extract_listing_fields, extract_visible_text_and_structured, detect_prompt_injection
from app.services.web_fetcher import fetch_safe_url, validate_and_resolve_url
from app.services.web_search import DuckDuckGoSearchProvider, SearXNGSearchProvider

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

    fetched = await fetch_safe_url(payload.url)
    visible_text = ""
    structured: Dict[str, Any] = {}
    injections = []
    final_url = fetched.final_url or payload.url

    if fetched.ok:
        visible_text, structured, injections = extract_visible_text_and_structured(fetched.text, url=final_url)

    # If direct fetch failed (e.g. 403) OR returned thin JS-shell HTML (<300 chars and no structured JSON-LD),
    # enrich from indexed search snippets via SearXNG -> DuckDuckGo -> URL slug so extraction always proceeds.
    has_structured = bool(structured and any(structured.values()))
    if (not fetched.ok) or (len(visible_text.strip()) < 300 and not has_structured):
        parsed = urlparse(payload.url)
        slug = re.sub(r"[-_/]+", " ", parsed.path or "").strip()
        slug = re.sub(r"\bnpxid\b.*$", "", slug, flags=re.I)
        slug = re.sub(r"\b(propertyDetails|te in|hi in|for sale|id [a-z0-9]+)\b", " ", slug, flags=re.I)
        slug = re.sub(r"\s+", " ", slug).strip()[:120]

        hits = []
        if slug:
            queries_to_try = [f"{slug} property India", f"{slug} price sq ft possession RERA"]
            if settings.SEARXNG_URL:
                searx = SearXNGSearchProvider()
                res_lists = await asyncio.gather(
                    *[searx.search(q, language="en", max_results=6) for q in queries_to_try],
                    return_exceptions=True,
                )
                for rl in res_lists:
                    if isinstance(rl, list):
                        hits.extend(rl)
            else:
                ddg = DuckDuckGoSearchProvider()
                res_lists = await asyncio.gather(
                    *[ddg.search(q, language="en", max_results=5) for q in queries_to_try],
                    return_exceptions=True,
                )
                for rl in res_lists:
                    if isinstance(rl, list):
                        hits.extend(rl)

        # Keep only hits relevant to the slug words (avoids off-topic regional results)
        slug_tokens = [t.lower() for t in slug.split() if len(t) >= 4]
        seen_hit_urls = set()
        relevant_hits = []
        for h in hits:
            if h.canonical_url in seen_hit_urls:
                continue
            seen_hit_urls.add(h.canonical_url)
            if any(tok in f"{h.title} {h.snippet} {h.url}".lower() for tok in slug_tokens):
                relevant_hits.append(h)
        if not relevant_hits:
            relevant_hits = hits[:3]

        # If original URL failed/timed out, skip the timed-out domain and fetch up to 4 alternate pages in parallel
        fetched_texts: list[str] = []
        if not fetched.ok and relevant_hits:
            orig_host = (parsed.netloc or "").lower().lstrip("www.")
            alt_candidates = [h for h in relevant_hits if orig_host not in (h.domain or "").lower()] or relevant_hits
            alt_results = await asyncio.gather(
                *[fetch_safe_url(cand.url) for cand in alt_candidates[:4]],
                return_exceptions=True,
            )
            fact_pat = re.compile(
                r"(?:rera|p0\d+|price|₹|rs\.?|inr|cr|crore|lakh|sq\.?\s*ft|sqft|builder|developer|possession|units|floors|amenities|bhk)",
                re.I,
            )
            for alt_fetch in alt_results:
                if isinstance(alt_fetch, Exception) or not getattr(alt_fetch, "ok", False):
                    continue
                if len(alt_fetch.text or "") > 300:
                    alt_vis, alt_st, alt_inj = extract_visible_text_and_structured(alt_fetch.text, url=alt_fetch.final_url)
                    if len(alt_vis.strip()) >= 200:
                        lines = [ln.strip() for ln in alt_vis.splitlines() if ln.strip()]
                        fact_lines = [ln for ln in lines if fact_pat.search(ln)]
                        compact = "\n".join((fact_lines[:30] + lines[:15]))[:2500]
                        fetched_texts.append(compact)
                        if not structured and alt_st:
                            structured = alt_st
                        injections.extend(alt_inj)
                        if len(fetched_texts) >= 3:
                            break

        # Put concise SearXNG snippets FIRST (often contain price, area, units, address), then fetched page bodies
        snippet_lines = [f"{h.title}. {h.snippet}" for h in relevant_hits if (h.title or h.snippet)]
        parts = []
        if snippet_lines:
            parts.append("\n".join(snippet_lines))
        if visible_text.strip():
            parts.append(visible_text.strip()[:4000])
        parts.extend(fetched_texts)
        if parts:
            visible_text = "\n\n".join(parts)
        elif slug:
            visible_text = f"Property listing URL: {payload.url}. Property details: {slug}."

    fields = await extract_listing_fields(visible_text, structured_data=structured)

    lat = None
    lon = None
    loc = (fields.get("locality") or {}).get("value")
    city = (fields.get("city") or {}).get("value")
    if loc or city:
        try:
            geos = forward_geocode(f"{loc or ''} {city or ''}".strip(), limit=1)
            if not geos and city:
                geos = forward_geocode(str(city).strip(), limit=1)
            if geos:
                lat = geos[0].get("latitude")
                lon = geos[0].get("longitude")
        except Exception:
            pass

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
        timings_ms={"fetch": fetched.timing_ms},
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
    job = models.PropertyAnalysisJob(
        user_id=current_user.id if current_user else None,
        source_type="text",
        source_url=payload.source_url,
        status="awaiting_confirmation",
        current_step="Extracted pasted text fields; awaiting user confirmation",
        extracted_fields=fields,
        confirmed_fields={},
        injection_flags=injections,
    )
    db.add(job)
    db.commit()
    db.refresh(job)
    return {
        "job_id": job.id,
        "status": job.status,
        "blocked": False,
        "extracted_fields": fields,
        "latitude": None,
        "longitude": None,
        "injection_flags": injections,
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
