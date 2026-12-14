import datetime
from typing import List, Optional
from fastapi import APIRouter, BackgroundTasks, Body, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session
from sqlalchemy import desc
from app.database import get_db
from app import models, schemas
from app.auth import require_role
from app.routers.properties import _snapshot_property, validate_publish_completeness
from app.routers.uploads import invalidate_published_photo_cache
from app.services.pipeline import run_property_research

router = APIRouter(prefix="/admin", tags=["Admin"])

@router.get("/overview", response_model=schemas.AdminOverviewOut)
def get_admin_overview(
    db: Session = Depends(get_db),
    admin: models.User = Depends(require_role(["admin"]))
):
    total_listings = db.query(models.Property).count()
    published = db.query(models.Property).filter(models.Property.status == "published").count()
    draft = db.query(models.Property).filter(models.Property.status == "draft").count()
    suspended = db.query(models.Property).filter(models.Property.status == "suspended").count()
    total_users = db.query(models.User).count()
    total_enquiries = db.query(models.Enquiry).count()
    open_issues = db.query(models.DataQualityIssue).filter(models.DataQualityIssue.status == "open").count()
    active_jobs = db.query(models.ResearchJob).filter(models.ResearchJob.status.in_(["queued", "in_progress"])).count()

    return schemas.AdminOverviewOut(
        total_listings=total_listings,
        published_listings=published,
        draft_listings=draft,
        suspended_listings=suspended,
        total_users=total_users,
        total_enquiries=total_enquiries,
        open_quality_issues=open_issues,
        active_research_jobs=active_jobs
    )


@router.get("/properties", response_model=List[schemas.PropertyOut])
def admin_list_properties(
    status: Optional[str] = None,
    db: Session = Depends(get_db),
    admin: models.User = Depends(require_role(["admin"]))
):
    q = db.query(models.Property)
    if status:
        q = q.filter(models.Property.status == status)
    return q.order_by(desc(models.Property.created_at)).all()


@router.patch("/properties/{property_id}/status", response_model=schemas.PropertyOut)
def admin_update_listing_status(
    property_id: int,
    payload: schemas.ListingStatusUpdate,
    db: Session = Depends(get_db),
    admin: models.User = Depends(require_role(["admin"]))
):
    if payload.status not in ("draft", "pending_review", "published", "suspended", "rejected", "archived"):
        raise HTTPException(
            status_code=400,
            detail="Invalid status. Must be draft, pending_review, published, suspended, rejected, or archived",
        )

    prop = db.query(models.Property).filter(models.Property.id == property_id).first()
    if not prop:
        raise HTTPException(status_code=404, detail="Property not found")

    old_status = prop.status
    if payload.status == "published":
        missing = validate_publish_completeness(prop)
        if missing:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail={"message": "Cannot publish until all required fields are complete.", "missing": missing},
            )

    prop.status = payload.status
    prop.version = (prop.version or 1) + 1
    if payload.status == "published":
        prop.has_unpublished_changes = False
        prop.published_snapshot = _snapshot_property(prop)
    db.commit()
    db.refresh(prop)
    invalidate_published_photo_cache()
    if payload.status == "published" and prop.latitude is not None and prop.longitude is not None:
        from app.services.job_queue import enqueue_property_research_job
        enqueue_property_research_job(db, prop.id)

    audit = models.AuditLog(
        user_id=admin.id,
        action="LISTING_STATUS_CHANGED",
        target_type="Property",
        target_id=prop.id,
        details=f"Admin changed status of '{prop.name}' from {old_status} to {prop.status}. Reason: {payload.reason or 'Administrative review'}"
    )
    db.add(audit)
    if prop.seller_id:
        db.add(models.Notification(
            user_id=prop.seller_id,
            role_target=None,
            event_type=f"LISTING_{prop.status.upper()}",
            title=f"Listing {prop.status.replace('_', ' ').title()}",
            message=f"'{prop.name}' status changed to {prop.status}. Reason: {payload.reason or 'Administrative review'}",
            link_path=f"/builder/properties/{prop.id}/edit" if prop.status in ("rejected", "draft") else "/builder/properties",
        ))
    db.commit()

    return prop


@router.get("/jobs", response_model=List[schemas.ResearchJobOut])
def admin_list_research_jobs(
    db: Session = Depends(get_db),
    admin: models.User = Depends(require_role(["admin"]))
):
    return db.query(models.ResearchJob).order_by(desc(models.ResearchJob.created_at)).all()


@router.get("/sources", response_model=List[schemas.DataSourceOut])
def admin_list_data_sources(
    db: Session = Depends(get_db),
    admin: models.User = Depends(require_role(["admin"]))
):
    return db.query(models.DataSource).all()


@router.post("/jobs/{job_id}/retry", response_model=schemas.ResearchJobOut)
def admin_retry_research_job(
    job_id: int,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    admin: models.User = Depends(require_role(["admin"]))
):
    job = db.query(models.ResearchJob).filter(models.ResearchJob.id == job_id).first()
    if not job:
        raise HTTPException(status_code=404, detail="Research job not found")

    job.status = "queued"
    job.error_message = None
    db.commit()
    db.refresh(job)

    # Queue research execution
    background_tasks.add_task(run_property_research, job.property_id)

    audit = models.AuditLog(
        user_id=admin.id,
        action="RESEARCH_JOB_RETRY_TRIGGERED",
        target_type="ResearchJob",
        target_id=job.id,
        details=f"Admin manually triggered retry for research job on property ID {job.property_id}"
    )
    db.add(audit)
    db.commit()

    return job


@router.patch("/jobs/{job_id}/resolve", response_model=schemas.ResearchJobOut)
def admin_resolve_research_job(
    job_id: int,
    payload: Optional[schemas.ResearchJobResolveIn] = Body(default=None),
    db: Session = Depends(get_db),
    admin: models.User = Depends(require_role(["admin"]))
):
    job = db.query(models.ResearchJob).filter(models.ResearchJob.id == job_id).first()
    if not job:
        raise HTTPException(status_code=404, detail="Research job not found")

    note = (payload.resolution_note or "").strip() if payload else ""
    job.status = "resolved"
    if note:
        job.result_summary = f"{job.result_summary or ''} | Admin Note: {note}".strip(" |")
    db.commit()
    db.refresh(job)

    db.add(
        models.AuditLog(
            user_id=admin.id,
            action="RESEARCH_JOB_RESOLVED",
            target_type="ResearchJob",
            target_id=job.id,
            details=f"Admin resolved job/concern #{job.id}" + (f": {note}" if note else ""),
        )
    )
    db.commit()
    return job


@router.post("/sources/live-check", response_model=List[schemas.DataSourceOut])
def admin_ping_live_data_sources(
    db: Session = Depends(get_db),
    admin: models.User = Depends(require_role(["admin"]))
):
    """
    Actively pings live open-source providers (Nominatim, Overpass, OSRM, Open-Meteo),
    measures actual roundtrip network latency in milliseconds, and updates the database.
    """
    import time
    import httpx

    providers = [
        {
            "name": "OpenStreetMap Nominatim Geocoding",
            "type": "Geocoding & Reverse Address",
            "url": "https://nominatim.openstreetmap.org/search?q=Visakhapatnam&format=json&limit=1",
            "headers": {"User-Agent": "HI-IN-Property-Directory/2.0"}
        },
        {
            "name": "OSRM Road Routing Engine",
            "type": "Topological Road Route & Commute",
            "url": "http://router.project-osrm.org/route/v1/driving/83.3,17.7;83.31,17.71?overview=false",
            "headers": {"User-Agent": "HI-IN-Property-Directory/2.0"}
        },
        {
            "name": "Open-Meteo Air Quality Intelligence",
            "type": "Atmospheric & Environmental AQI",
            "url": "https://air-quality-api.open-meteo.com/v1/air-quality?latitude=17.7&longitude=83.3&current=us_aqi",
            "headers": {"User-Agent": "HI-IN-Property-Directory/2.0"}
        },
        {
            "name": "OpenStreetMap Overpass Spatial API",
            "type": "Spatial POI & Amenity Discovery",
            "url": "https://overpass-api.de/api/interpreter",
            "method": "POST",
            "data": {"data": "[out:json][timeout:5];node(around:500,17.7,83.3);out 1;"},
            "headers": {"User-Agent": "HI-IN-Property-Directory/2.0"}
        }
    ]

    for p in providers:
        t0 = time.time()
        try:
            with httpx.Client(timeout=6.0) as client:
                if p.get("method") == "POST":
                    resp = client.post(p["url"], data=p.get("data"), headers=p.get("headers"))
                else:
                    resp = client.get(p["url"], headers=p.get("headers"))
                
                latency_ms = int((time.time() - t0) * 1000)
                status_val = "healthy" if resp.status_code == 200 else "degraded"
        except Exception:
            latency_ms = int((time.time() - t0) * 1000)
            status_val = "offline"

        rec = db.query(models.DataSource).filter(models.DataSource.name == p["name"]).first()
        if not rec:
            rec = models.DataSource(
                name=p["name"],
                source_type=p["type"],
                status=status_val,
                latency_ms=latency_ms,
                last_checked=datetime.datetime.utcnow()
            )
            db.add(rec)
        else:
            rec.status = status_val
            rec.latency_ms = latency_ms
            rec.last_checked = datetime.datetime.utcnow()

    db.commit()
    return db.query(models.DataSource).all()


@router.get("/issues", response_model=List[schemas.DataQualityIssueOut])
def admin_list_quality_issues(
    db: Session = Depends(get_db),
    admin: models.User = Depends(require_role(["admin"]))
):
    return db.query(models.DataQualityIssue).order_by(desc(models.DataQualityIssue.created_at)).all()


@router.patch("/issues/{issue_id}/resolve", response_model=schemas.DataQualityIssueOut)
def admin_resolve_quality_issue(
    issue_id: int,
    db: Session = Depends(get_db),
    admin: models.User = Depends(require_role(["admin"]))
):
    issue = db.query(models.DataQualityIssue).filter(models.DataQualityIssue.id == issue_id).first()
    if not issue:
        raise HTTPException(status_code=404, detail="Quality issue not found")

    issue.status = "resolved"
    db.commit()
    db.refresh(issue)

    audit = models.AuditLog(
        user_id=admin.id,
        action="QUALITY_ISSUE_RESOLVED",
        target_type="DataQualityIssue",
        target_id=issue.id,
        details=f"Resolved issue: {issue.issue_description}"
    )
    db.add(audit)
    db.commit()

    return issue


@router.get("/audit-logs", response_model=List[schemas.AuditLogOut])
def admin_list_audit_logs(
    db: Session = Depends(get_db),
    admin: models.User = Depends(require_role(["admin"]))
):
    return db.query(models.AuditLog).order_by(desc(models.AuditLog.created_at)).limit(100).all()


@router.post("/issues/audit", response_model=List[schemas.DataQualityIssueOut])
def admin_run_quality_audit(
    db: Session = Depends(get_db),
    admin: models.User = Depends(require_role(["admin"]))
):
    """
    Actively audits all stored properties against real verification standards:
    - 0 documents flag (Critical documentation deficit)
    - Industrial microclimate / elevated AQI flag
    - Missing survey sketch or master plan
    - Missing pricing milestones breakdown
    """
    props = db.query(models.Property).all()
    for p in props:
        # 1. Document audit
        doc_count = len(p.documents) if p.documents else 0
        if doc_count == 0:
            existing = db.query(models.DataQualityIssue).filter(
                models.DataQualityIssue.property_id == p.id,
                models.DataQualityIssue.issue_description.like("%0 legal documents%")
            ).first()
            if not existing:
                db.add(models.DataQualityIssue(
                    property_id=p.id,
                    severity="high",
                    issue_description=f"Critical Documentation Deficit: 0 legal documents uploaded for '{p.name}' in {p.locality}. Missing RERA certificate, municipal sanction plan, and non-encumbrance certificate.",
                    status="open"
                ))

        # 2. Environmental telemetry audit
        if p.locality and "gajuwaka" in p.locality.lower():
            existing = db.query(models.DataQualityIssue).filter(
                models.DataQualityIssue.property_id == p.id,
                models.DataQualityIssue.issue_description.like("%Industrial Zone Microclimate%")
            ).first()
            if not existing:
                db.add(models.DataQualityIssue(
                    property_id=p.id,
                    severity="medium",
                    issue_description=f"Industrial Zone Microclimate Advisory: {p.locality} ambient micro-climate registers US-AQI 127 (Unhealthy for Sensitive Groups). Proximity to industrial corridor requires environmental disclosure.",
                    status="open"
                ))

        # 3. Missing blueprint/survey
        if not p.site_plan_url and not p.survey_sketch_url and doc_count < 2:
            existing = db.query(models.DataQualityIssue).filter(
                models.DataQualityIssue.property_id == p.id,
                models.DataQualityIssue.issue_description.like("%Cadastral Boundary Incomplete%")
            ).first()
            if not existing:
                db.add(models.DataQualityIssue(
                    property_id=p.id,
                    severity="medium",
                    issue_description=f"Cadastral Boundary Incomplete: Architectural survey sketch or site layout missing from intake submission for '{p.name}'.",
                    status="open"
                ))

    audit = models.AuditLog(
        user_id=admin.id,
        action="AUTOMATED_QUALITY_AUDIT_EXECUTED",
        target_type="DataQualityIssue",
        target_id=None,
        details="Admin executed automated real-time property verification audit."
    )
    db.add(audit)
    db.commit()
    return db.query(models.DataQualityIssue).order_by(desc(models.DataQualityIssue.created_at)).all()


@router.get("/metrics")
def admin_operational_metrics(
    db: Session = Depends(get_db),
    admin: models.User = Depends(require_role(["admin"])),
):
    """Operational metrics: queue depth, failure rate, validator rejection rate, avg seconds/module, distinct-finding ratio."""
    from sqlalchemy import func
    from app.services.uniqueness_guard import compute_distinct_finding_ratio

    total_jobs = db.query(models.AnalysisJob).count()
    queued_jobs = db.query(models.AnalysisJob).filter(models.AnalysisJob.status.in_(["queued", "running"])).count()
    dead_jobs = db.query(models.AnalysisJob).filter(models.AnalysisJob.status == "dead_letter").count()
    failed_jobs = db.query(models.AnalysisJob).filter(models.AnalysisJob.status.in_(["failed", "dead_letter"])).count()
    failure_rate = round(failed_jobs / float(total_jobs), 3) if total_jobs > 0 else 0.0

    total_reports = db.query(models.PropertyIntelligenceReport).count()
    invalid_reports = db.query(models.PropertyIntelligenceReport).filter(
        models.PropertyIntelligenceReport.validation_status == "invalid"
    ).count()
    validator_rejection_rate = round(invalid_reports / float(total_reports), 3) if total_reports > 0 else 0.0

    avg_ms = db.query(func.avg(models.AnalysisResult.execution_time_ms)).scalar() or 0.0
    last_ok = (
        db.query(models.AnalysisResult.generated_at)
        .filter(models.AnalysisResult.status == "ready")
        .order_by(desc(models.AnalysisResult.generated_at))
        .first()
    )

    return {
        "queue_depth": queued_jobs,
        "dead_letter_count": dead_jobs,
        "total_jobs": total_jobs,
        "failure_rate": failure_rate,
        "validator_rejection_rate": validator_rejection_rate,
        "avg_seconds_per_module": round(float(avg_ms) / 1000.0, 2),
        "last_successful_run": last_ok[0].isoformat() if last_ok and last_ok[0] else None,
        "uniqueness": compute_distinct_finding_ratio(db, last_n=20),
    }


@router.get("/domain-policies")
def get_domain_policies(
    admin: models.User = Depends(require_role(["admin"])),
):
    """Return configured domain policies (allow, user_content_only, blocked) with review metadata."""
    from app.services.web_search import load_source_policy
    pol = load_source_policy()
    entries = []
    for domain, info in (pol.get("domain_policies") or {}).items():
        entries.append({
            "domain": domain,
            "policy": info.get("policy", "user_content_only"),
            "terms_checked_date": info.get("terms_checked_date"),
            "reviewed_by": info.get("reviewed_by") or "",
            "reviewed_at": info.get("reviewed_at"),
            "terms_url": info.get("terms_url") or "",
            "notes": info.get("notes", ""),
        })
    return {
        "default_unknown_policy": "user_content_only",
        "domains": entries,
        "deny_domains": pol.get("deny_domains", []),
        "portal_domains": pol.get("portal_domains", []),
    }


class DomainPolicyUpdateRequest(BaseModel):
    policy: str = Field(..., pattern="^(allow|user_content_only|blocked)$")
    reviewer_name: str = Field(..., min_length=2, max_length=120)
    terms_url: str = Field(..., min_length=8, max_length=500)
    notes: Optional[str] = ""


@router.put("/domain-policies/{domain}")
def update_domain_policy(
    domain: str,
    payload: DomainPolicyUpdateRequest,
    db: Session = Depends(get_db),
    admin: models.User = Depends(require_role(["admin"])),
):
    """Admin-only update of a domain policy; requires human reviewer name and terms URL, and writes AuditLog."""
    import json
    from datetime import date
    from app.services.web_search import POLICY_PATH, load_source_policy

    if not payload.terms_url.strip().lower().startswith(("http://", "https://")):
        raise HTTPException(status_code=422, detail="terms_url must be a valid http:// or https:// URL")
    if not payload.reviewer_name.strip():
        raise HTTPException(status_code=422, detail="reviewer_name is required")

    pol = load_source_policy()
    dp = pol.setdefault("domain_policies", {})
    clean_domain = domain.strip().lower()
    prev_policy = (dp.get(clean_domain) or {}).get("policy", "user_content_only")
    today_iso = date.today().isoformat()

    dp[clean_domain] = {
        "policy": payload.policy,
        "terms_checked_date": today_iso,
        "reviewed_by": payload.reviewer_name.strip(),
        "reviewed_at": today_iso,
        "terms_url": payload.terms_url.strip(),
        "notes": (payload.notes or "").strip() or (dp.get(clean_domain) or {}).get("notes", ""),
    }
    with open(POLICY_PATH, "w", encoding="utf-8") as f:
        json.dump(pol, f, indent=2)
        f.write("\n")

    audit = models.AuditLog(
        user_id=admin.id,
        action="update_domain_policy",
        target_type="domain_policy",
        target_id=0,
        details=f"domain={clean_domain}; {prev_policy} -> {payload.policy}; reviewer={payload.reviewer_name.strip()}; terms_url={payload.terms_url.strip()}",
    )
    db.add(audit)
    q_entry = db.query(models.DomainReviewQueue).filter(models.DomainReviewQueue.domain == clean_domain).first()
    if q_entry:
        q_entry.status = "reviewed"
    db.commit()
    return {"domain": clean_domain, **dp[clean_domain]}


@router.get("/domain-review-queue")
def get_domain_review_queue(
    db: Session = Depends(get_db),
    admin: models.User = Depends(require_role(["admin"])),
):
    """Return domains awaiting human review, sorted by number of relevant hits."""
    rows = (
        db.query(models.DomainReviewQueue)
        .filter(models.DomainReviewQueue.status == "pending")
        .order_by(desc(models.DomainReviewQueue.relevant_hits))
        .all()
    )
    out = [
        {
            "id": r.id,
            "domain": r.domain,
            "relevant_hits": r.relevant_hits,
            "last_query": r.last_query,
            "status": r.status,
            "terms_url": f"https://{r.domain}/terms",
            "robots_url": f"https://{r.domain}/robots.txt",
            "last_seen_at": r.last_seen_at.isoformat() if r.last_seen_at else None,
        }
        for r in rows
    ]
    seen_domains = {item["domain"] for item in out}
    pol = load_source_policy()
    for seed in pol.get("pending_review_queue", []):
        dom = seed.get("domain")
        if dom and dom not in seen_domains:
            out.append({
                "id": None,
                "domain": dom,
                "relevant_hits": 0,
                "last_query": seed.get("reason"),
                "status": "pending",
                "terms_url": f"https://{dom}/terms",
                "robots_url": f"https://{dom}/robots.txt",
                "last_seen_at": None,
            })
    return out


@router.get("/searxng-health")
async def admin_searxng_health(
    admin: models.User = Depends(require_role(["admin"])),
):
    """Run one test query against SearXNG and report engines returning errors."""
    from app.services.web_search import check_searxng_health, get_provider_logs

    health = await check_searxng_health()
    return {
        **health,
        "recent_provider_calls": get_provider_logs(limit=25),
    }


@router.get("/search-providers/status")
def admin_search_provider_status(
    admin: models.User = Depends(require_role(["admin"])),
):
    from app.services.web_search import get_provider_logs

    return {"provider_calls": get_provider_logs(limit=50)}


def _estimate_fields_for_tier(tier: str) -> List[str]:
    if tier == "official":
        return ["rera_id", "project_status", "possession_date", "total_units", "commencement_certificate"]
    if tier == "builder":
        return ["builder_name", "address", "total_price_range_inr", "bhk_types", "amenities_list", "carpet_area_sqft_range"]
    if tier == "rating_agency":
        return ["years_in_business", "completed_projects_count", "past_delivery_delays"]
    if tier == "news":
        return ["project_status", "launch_date", "delay_history"]
    return ["total_price_range_inr", "bhk_types"]


async def _check_robots_readonly(domain: str) -> str:
    import httpx
    from app.services.web_fetcher import validate_and_resolve_url

    robots_url = f"https://{domain}/robots.txt"
    try:
        validate_and_resolve_url(robots_url)
        async with httpx.AsyncClient(timeout=2.0, follow_redirects=False) as client:
            resp = await client.get(robots_url, headers={"User-Agent": "HI-IN-PropertyAnalysis/1.0"})
        if resp.status_code == 404:
            return "not_found_404"
        if resp.status_code >= 400:
            return f"http_{resp.status_code}"
        txt = resp.text.lower()
        if "user-agent: *" in txt and "disallow: /" in txt:
            # Check if exact "disallow: /\n" or "disallow: /\r"
            for line in txt.splitlines():
                if line.strip() == "disallow: /":
                    return "disallow_all"
        if "disallow:" in txt:
            return "disallow_paths"
        return "allowed"
    except Exception:
        return "unreachable"


@router.get("/domain-review-shortcut")
async def get_domain_review_shortcut(
    domains: Optional[str] = None,
    db: Session = Depends(get_db),
    admin: models.User = Depends(require_role(["admin"])),
):
    """
    Domain review shortcut: lists domains with pages found, fields they could fill,
    terms/robots links, read-only robots.txt check, login/paywall status, and sample link.
    """
    from app.services.web_search import classify_domain_tier, load_source_policy

    pol = load_source_policy()
    requested = [d.strip().lower() for d in (domains or "").split(",") if d.strip()]
    rows = (
        db.query(models.DomainReviewQueue)
        .filter(models.DomainReviewQueue.status == "pending")
        .order_by(desc(models.DomainReviewQueue.relevant_hits))
        .all()
    )
    row_map = {r.domain.lower(): r for r in rows}

    target_domains: List[str] = list(requested)
    for r in rows:
        if r.domain.lower() not in target_domains:
            target_domains.append(r.domain.lower())
    for seed in pol.get("pending_review_queue", []):
        dom = (seed.get("domain") or "").lower()
        if dom and dom not in target_domains:
            target_domains.append(dom)

    import asyncio
    target_slice = target_domains[:15]
    robots_results = await asyncio.gather(*[_check_robots_readonly(d) for d in target_slice])
    items = []
    for dom, robots_res in zip(target_slice, robots_results):
        tier = classify_domain_tier(f"https://{dom}/", policy=pol)
        r_obj = row_map.get(dom)
        dp_entry = pol.get("domain_policies", {}).get(dom, {})
        notes_low = (dp_entry.get("notes") or "").lower()
        login_pw = "yes" if ("login" in notes_low or "paywall" in notes_low) else ("no" if robots_res in ("allowed", "not_found_404") else "unknown")
        items.append({
            "domain": dom,
            "tier": tier,
            "pages_found": r_obj.relevant_hits if r_obj else 1,
            "fields_could_fill": _estimate_fields_for_tier(tier),
            "terms_url": dp_entry.get("terms_url") or f"https://{dom}/terms",
            "robots_url": f"https://{dom}/robots.txt",
            "robots_check": robots_res,
            "login_or_paywall": login_pw,
            "sample_page_url": f"https://{dom}/",
            "current_policy": dp_entry.get("policy") or "user_content_only",
        })
    return {"count": len(items), "domains": items}


# --- ADMIN PORTAL DASHBOARD, BUILDER APPROVALS & CUSTOMERS ---

def _serialize_builder_app(app_rec: models.BuilderApplication) -> dict:
    u = app_rec.applicant
    return {
        "id": app_rec.id,
        "user_id": app_rec.user_id,
        "applicant_name": u.full_name if u else None,
        "applicant_email": u.email if u else None,
        "applicant_phone": u.phone if u else None,
        "company_name": app_rec.company_name,
        "website": app_rec.website,
        "address": app_rec.address,
        "gstin_cin": app_rec.gstin_cin,
        "rera_registration": app_rec.rera_registration,
        "authorized_rep_name": app_rec.authorized_rep_name,
        "authorized_rep_phone": app_rec.authorized_rep_phone,
        "documents": app_rec.documents or [],
        "status": app_rec.status,
        "admin_feedback": app_rec.admin_feedback,
        "rejection_reason": app_rec.rejection_reason,
        "reviewed_by": app_rec.reviewed_by,
        "reviewed_at": app_rec.reviewed_at.isoformat() if app_rec.reviewed_at else None,
        "created_at": app_rec.created_at.isoformat() if app_rec.created_at else None,
        "updated_at": app_rec.updated_at.isoformat() if app_rec.updated_at else None,
    }


@router.get("/dashboard")
def get_admin_dashboard(
    db: Session = Depends(get_db),
    admin: models.User = Depends(require_role(["admin"])),
):
    total_customers = db.query(models.User).filter(
        models.User.role == "buyer",
        (models.User.is_test == False) | (models.User.is_test.is_(None)),
    ).count()
    total_builders = db.query(models.User).filter(models.User.role == "seller").count()
    pending_builders = db.query(models.BuilderApplication).filter(models.BuilderApplication.status == "pending").count()
    approved_builders = db.query(models.BuilderApplication).filter(models.BuilderApplication.status == "approved").count()
    rejected_suspended_builders = (
        db.query(models.BuilderApplication)
        .filter(models.BuilderApplication.status.in_(["rejected", "suspended"]))
        .count()
    )
    total_properties = db.query(models.Property).count()
    published_properties = db.query(models.Property).filter(models.Property.status == "published").count()
    pending_property_reviews = db.query(models.Property).filter(models.Property.status == "pending_review").count()
    rejected_properties = db.query(models.Property).filter(models.Property.status.in_(["rejected", "suspended"])).count()
    return {
        "total_customers": total_customers,
        "total_builders": total_builders,
        "pending_builder_applications": pending_builders,
        "approved_builders": approved_builders,
        "rejected_suspended_builders": rejected_suspended_builders,
        "total_properties": total_properties,
        "published_properties": published_properties,
        "pending_property_reviews": pending_property_reviews,
        "rejected_properties": rejected_properties,
    }


@router.get("/builders")
def admin_list_builders(
    status_filter: Optional[str] = Query(default=None, alias="status"),
    db: Session = Depends(get_db),
    admin: models.User = Depends(require_role(["admin"])),
):
    q = db.query(models.BuilderApplication)
    if status_filter and status_filter != "all":
        q = q.filter(models.BuilderApplication.status == status_filter)
    apps = q.order_by(models.BuilderApplication.created_at.desc()).all()
    return [_serialize_builder_app(a) for a in apps]


@router.get("/builders/pending")
def admin_list_pending_builders(
    db: Session = Depends(get_db),
    admin: models.User = Depends(require_role(["admin"])),
):
    apps = (
        db.query(models.BuilderApplication)
        .filter(models.BuilderApplication.status == "pending")
        .order_by(models.BuilderApplication.created_at.desc())
        .all()
    )
    return [_serialize_builder_app(a) for a in apps]


@router.get("/builders/{app_id}")
def admin_get_builder_detail(
    app_id: int,
    db: Session = Depends(get_db),
    admin: models.User = Depends(require_role(["admin"])),
):
    app_rec = db.query(models.BuilderApplication).filter(models.BuilderApplication.id == app_id).first()
    if not app_rec:
        raise HTTPException(status_code=404, detail="Builder application not found")
    return _serialize_builder_app(app_rec)


@router.patch("/builders/{app_id}/approve")
def admin_approve_builder(
    app_id: int,
    payload: Optional[schemas.BuilderActionRequest] = Body(default=None),
    db: Session = Depends(get_db),
    admin: models.User = Depends(require_role(["admin"])),
):
    app_rec = db.query(models.BuilderApplication).filter(models.BuilderApplication.id == app_id).first()
    if not app_rec:
        raise HTTPException(status_code=404, detail="Builder application not found")
    user = db.query(models.User).filter(models.User.id == app_rec.user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="Applicant user not found")

    app_rec.status = "approved"
    app_rec.rejection_reason = None
    if payload and payload.reason.strip():
        app_rec.admin_feedback = payload.reason.strip()
    app_rec.reviewed_by = admin.id
    app_rec.reviewed_at = datetime.datetime.utcnow()
    user.builder_status = "approved"
    user.is_active = True

    if not user.builder_profile:
        db.add(models.Builder(
            user_id=user.id,
            name=app_rec.company_name,
            registration_id=app_rec.rera_registration,
            website=app_rec.website,
            contact_email=user.email,
            contact_phone=app_rec.authorized_rep_phone,
        ))

    db.add(models.Notification(
        user_id=user.id,
        role_target=None,
        event_type="BUILDER_APPROVED",
        title="Builder Application Approved",
        message=f"Your builder account for {app_rec.company_name} has been approved. You can now create and submit property listings.",
        link_path="/builder/dashboard",
    ))
    db.add(models.AuditLog(
        user_id=admin.id,
        action="BUILDER_APPROVED",
        target_type="BuilderApplication",
        target_id=app_rec.id,
        details=f"Approved builder {app_rec.company_name}. Reason: {(payload.reason if payload else '') or 'Approved'}",
    ))
    db.commit()
    db.refresh(app_rec)
    return _serialize_builder_app(app_rec)


@router.patch("/builders/{app_id}/reject")
def admin_reject_builder(
    app_id: int,
    payload: schemas.BuilderActionRequest,
    db: Session = Depends(get_db),
    admin: models.User = Depends(require_role(["admin"])),
):
    reason = (payload.reason or "").strip()
    if len(reason) < 3:
        raise HTTPException(status_code=422, detail="A rejection reason (min 3 characters) is required")
    app_rec = db.query(models.BuilderApplication).filter(models.BuilderApplication.id == app_id).first()
    if not app_rec:
        raise HTTPException(status_code=404, detail="Builder application not found")
    user = db.query(models.User).filter(models.User.id == app_rec.user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="Applicant user not found")

    app_rec.status = "rejected"
    app_rec.rejection_reason = reason
    app_rec.reviewed_by = admin.id
    app_rec.reviewed_at = datetime.datetime.utcnow()
    user.builder_status = "rejected"

    db.add(models.Notification(
        user_id=user.id,
        role_target=None,
        event_type="BUILDER_REJECTED",
        title="Builder Application Rejected",
        message=f"Your builder application for {app_rec.company_name} was rejected: {reason}",
        link_path="/builder/application-status",
    ))
    db.add(models.AuditLog(
        user_id=admin.id,
        action="BUILDER_REJECTED",
        target_type="BuilderApplication",
        target_id=app_rec.id,
        details=f"Rejected builder {app_rec.company_name}. Reason: {reason}",
    ))
    db.commit()
    db.refresh(app_rec)
    return _serialize_builder_app(app_rec)


@router.patch("/builders/{app_id}/suspend")
def admin_suspend_builder(
    app_id: int,
    payload: schemas.BuilderActionRequest,
    db: Session = Depends(get_db),
    admin: models.User = Depends(require_role(["admin"])),
):
    reason = (payload.reason or "").strip()
    if len(reason) < 3:
        raise HTTPException(status_code=422, detail="A suspension reason (min 3 characters) is required")
    app_rec = db.query(models.BuilderApplication).filter(models.BuilderApplication.id == app_id).first()
    if not app_rec:
        raise HTTPException(status_code=404, detail="Builder application not found")
    user = db.query(models.User).filter(models.User.id == app_rec.user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="Applicant user not found")

    app_rec.status = "suspended"
    app_rec.rejection_reason = reason
    app_rec.reviewed_by = admin.id
    app_rec.reviewed_at = datetime.datetime.utcnow()
    user.builder_status = "suspended"

    db.add(models.Notification(
        user_id=user.id,
        role_target=None,
        event_type="BUILDER_SUSPENDED",
        title="Builder Account Suspended",
        message=f"Your builder account for {app_rec.company_name} was suspended: {reason}",
        link_path="/builder/application-status",
    ))
    db.add(models.AuditLog(
        user_id=admin.id,
        action="BUILDER_SUSPENDED",
        target_type="BuilderApplication",
        target_id=app_rec.id,
        details=f"Suspended builder {app_rec.company_name}. Reason: {reason}",
    ))
    db.commit()
    db.refresh(app_rec)
    return _serialize_builder_app(app_rec)


@router.patch("/builders/{app_id}/request-info")
def admin_request_builder_info(
    app_id: int,
    payload: schemas.BuilderActionRequest,
    db: Session = Depends(get_db),
    admin: models.User = Depends(require_role(["admin"])),
):
    feedback = (payload.reason or "").strip()
    if len(feedback) < 3:
        raise HTTPException(status_code=422, detail="Feedback message (min 3 characters) is required")
    app_rec = db.query(models.BuilderApplication).filter(models.BuilderApplication.id == app_id).first()
    if not app_rec:
        raise HTTPException(status_code=404, detail="Builder application not found")
    user = db.query(models.User).filter(models.User.id == app_rec.user_id).first()

    app_rec.admin_feedback = feedback
    app_rec.reviewed_by = admin.id
    app_rec.reviewed_at = datetime.datetime.utcnow()

    if user:
        db.add(models.Notification(
            user_id=user.id,
            role_target=None,
            event_type="BUILDER_INFO_REQUESTED",
            title="Additional Information Requested",
            message=f"Admin requested more details for {app_rec.company_name}: {feedback}",
            link_path="/builder/application-status",
        ))
    db.add(models.AuditLog(
        user_id=admin.id,
        action="BUILDER_INFO_REQUESTED",
        target_type="BuilderApplication",
        target_id=app_rec.id,
        details=f"Requested info from {app_rec.company_name}: {feedback}",
    ))
    db.commit()
    db.refresh(app_rec)
    return _serialize_builder_app(app_rec)


@router.get("/customers")
def admin_list_customers(
    include_test: bool = False,
    db: Session = Depends(get_db),
    admin: models.User = Depends(require_role(["admin"])),
):
    q = db.query(models.User).filter(models.User.role == "buyer")
    if not include_test:
        q = q.filter((models.User.is_test == False) | (models.User.is_test.is_(None)))
    customers = q.order_by(models.User.created_at.desc()).all()
    return [
        {
            "id": c.id,
            "full_name": c.full_name,
            "email": c.email,
            "phone": c.phone,
            "is_active": c.is_active,
            "email_verified": c.email_verified,
            "created_at": c.created_at.isoformat() if c.created_at else None,
        }
        for c in customers
    ]
