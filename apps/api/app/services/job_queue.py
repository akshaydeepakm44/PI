"""
Phase 5: Persistent PostgreSQL Job Queue with idempotency, exponential backoff retries,
per-module timeout, and dead-letter handling.
"""
import asyncio
import datetime
import logging
from typing import List, Optional

from sqlalchemy.orm import Session

from app import models
from app.services.freshness import compute_property_data_hash
from app.services.uniqueness_guard import check_findings_similarity

logger = logging.getLogger(__name__)

DEFAULT_MODULES = ["standout", "pricing", "master_plan", "commute", "amenities", "sustainability"]


def enqueue_property_analysis_jobs(
    db: Session,
    property_id: int,
    modules: Optional[List[str]] = None,
    timeout_seconds: int = 30,
) -> List[models.AnalysisJob]:
    """Idempotently enqueue analysis jobs for a property's current data_hash."""
    data_hash = compute_property_data_hash(db, property_id)
    prop = db.query(models.Property).filter(models.Property.id == property_id).first()
    if prop and prop.data_hash != data_hash:
        prop.data_hash = data_hash
        # Mark existing ready results as stale if hash changed
        db.query(models.AnalysisResult).filter(
            models.AnalysisResult.property_id == property_id,
            models.AnalysisResult.data_hash != data_hash,
            models.AnalysisResult.status == "ready",
        ).update({"status": "stale"}, synchronize_session=False)

    jobs: List[models.AnalysisJob] = []
    for mod in (modules or DEFAULT_MODULES):
        idem_key = f"{property_id}:{mod}:{data_hash[:16]}"
        existing = db.query(models.AnalysisJob).filter(models.AnalysisJob.idempotency_key == idem_key).first()
        if existing:
            jobs.append(existing)
            continue
        job = models.AnalysisJob(
            property_id=property_id,
            module=mod,
            idempotency_key=idem_key,
            status="queued",
            attempts=0,
            max_attempts=3,
            next_run_at=datetime.datetime.utcnow(),
            timeout_seconds=timeout_seconds,
            data_hash=data_hash,
        )
        db.add(job)
        jobs.append(job)

    db.commit()
    return jobs


def enqueue_property_research_job(
    db: Session,
    property_id: int,
    timeout_seconds: int = 45,
) -> Optional[models.AnalysisJob]:
    """Idempotently enqueue a worker job to populate/refresh PropertyResearch surroundings."""
    prop = db.query(models.Property).filter(models.Property.id == property_id).first()
    if not prop or prop.latitude is None or prop.longitude is None:
        return None

    data_hash = compute_property_data_hash(db, property_id)
    coord_sig = f"{round(float(prop.latitude), 4)}_{round(float(prop.longitude), 4)}"
    idem_key = f"{property_id}:property_research:{coord_sig}:{data_hash[:12]}"

    existing = db.query(models.AnalysisJob).filter(models.AnalysisJob.idempotency_key == idem_key).first()
    if existing and existing.status in ("queued", "running"):
        return existing

    # If research already exists, is not stale, and matches coordinates, don't enqueue duplicate
    existing_res = db.query(models.PropertyResearch).filter(
        models.PropertyResearch.property_id == property_id
    ).first()
    if existing_res and existing_res.status not in ("stale", "failed", "queued") and isinstance(existing_res.nearby_pois, dict):
        meta = existing_res.source_metadata if isinstance(existing_res.source_metadata, dict) else {}
        r_lat, r_lon = meta.get("latitude"), meta.get("longitude")
        if r_lat is not None and r_lon is not None:
            if abs(float(r_lat) - float(prop.latitude)) <= 0.001 and abs(float(r_lon) - float(prop.longitude)) <= 0.001:
                return existing

    if existing:
        existing.status = "queued"
        existing.next_run_at = datetime.datetime.utcnow()
        db.commit()
        return existing

    job = models.AnalysisJob(
        property_id=property_id,
        module="property_research",
        idempotency_key=idem_key,
        status="queued",
        attempts=0,
        max_attempts=3,
        next_run_at=datetime.datetime.utcnow(),
        timeout_seconds=timeout_seconds,
        data_hash=data_hash,
    )
    db.add(job)
    db.commit()
    return job


def run_analysis_job(db: Session, job: models.AnalysisJob) -> models.AnalysisJob:
    """Execute one persistent AnalysisJob with timeout, exponential backoff, and dead-letter."""
    from app.routers.feature_intelligence import property_model_to_dict
    from app.services.ai_feature_analyst import generate_feature_intelligence
    from app.services.pipeline import run_property_research

    prop = db.query(models.Property).filter(models.Property.id == job.property_id).first()
    if not prop:
        job.status = "dead_letter"
        job.error_message = "Property not found"
        job.finished_at = datetime.datetime.utcnow()
        db.commit()
        return job

    job.status = "running"
    job.attempts = (job.attempts or 0) + 1
    job.started_at = datetime.datetime.utcnow()
    db.commit()

    if job.module == "property_research":
        try:
            run_property_research(prop.id)
            job.status = "completed"
            job.error_message = None
            job.finished_at = datetime.datetime.utcnow()
        except Exception as exc:
            logger.warning("Property research job %s failed on attempt %s: %s", job.id, job.attempts, exc)
            job.error_message = str(exc)[:500]
            if (job.attempts or 0) >= (job.max_attempts or 3):
                job.status = "dead_letter"
                job.finished_at = datetime.datetime.utcnow()
            else:
                delay = 2 ** min(job.attempts or 1, 5)
                job.status = "queued"
                job.next_run_at = datetime.datetime.utcnow() + datetime.timedelta(seconds=delay)
        db.commit()
        return job

    prop_dict = property_model_to_dict(prop)

    try:
        coro = generate_feature_intelligence(prop_dict, job.module, property_id=prop.id)
        result = asyncio.run(asyncio.wait_for(coro, timeout=float(job.timeout_seconds or 30)))

        findings = result.get("findings") or []
        flagged, max_sim, _ = check_findings_similarity(
            db, prop.id, job.module, findings, property_names=[prop.name, prop.locality, prop.city]
        )

        ar = models.AnalysisResult(
            property_id=prop.id,
            module=job.module,
            data_hash=job.data_hash or compute_property_data_hash(db, prop.id),
            result_json=result,
            status="ready" if result.get("llm_status") != "unavailable" else "unavailable",
            model_name=str(result.get("generated_by") or ""),
            execution_time_ms=int(float(result.get("elapsed_seconds") or 0) * 1000),
            similarity_flagged=flagged,
            similarity_score=max_sim,
            generated_at=datetime.datetime.utcnow(),
        )
        db.add(ar)
        job.status = "completed"
        job.error_message = None
        job.finished_at = datetime.datetime.utcnow()
        db.commit()
        return job

    except Exception as exc:
        logger.warning("AnalysisJob id=%s attempt=%s failed: %s", job.id, job.attempts, exc)
        job.error_message = str(exc)
        if job.attempts >= (job.max_attempts or 3):
            job.status = "dead_letter"
            job.finished_at = datetime.datetime.utcnow()
        else:
            backoff_secs = (2 ** job.attempts) * 5
            job.status = "queued"
            job.next_run_at = datetime.datetime.utcnow() + datetime.timedelta(seconds=backoff_secs)
        db.commit()
        return job
