import csv
import datetime
import hashlib
import io
import json
import os
import time
from collections import Counter, defaultdict
from typing import Any, Dict, List, Literal, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import desc
from sqlalchemy.orm import Session

from app import models
from app.auth import get_current_user_optional, hash_password
from app.database import get_db

router = APIRouter(prefix="/admin", tags=["Admin Feedback"])


def _get_open_reviewer(
    db: Session = Depends(get_db),
    current_user: Optional[models.User] = Depends(get_current_user_optional),
) -> models.User:
    if current_user is not None:
        return current_user
    reviewer = db.query(models.User).filter(models.User.email == "open-reviewer@example.com").first()
    if not reviewer:
        reviewer = models.User(
            email="open-reviewer@example.com",
            hashed_password=hash_password("OpenReview123!"),
            full_name="Open Reviewer",
            role="admin",
        )
        db.add(reviewer)
        db.commit()
        db.refresh(reviewer)
    return reviewer

ALLOWED_RATINGS = {"good", "average", "bad"}
ALLOWED_PROPER = {"yes", "partly", "no"}
ALLOWED_STATUS = {"new", "reviewed", "actioned"}
ALLOWED_TARGET_TYPES = {"section_analysis", "advisor_read", "standout", "property_analysis_demo", "comparison"}
ALLOWED_GENERATED_BY = {"llm", "calculation", "demo"}
ALLOWED_TAGS = {
    "Useful insight",
    "Repeats the data",
    "Too generic",
    "Wrong or unclear",
    "Missing a key fact",
    "Wrong tone",
    "Too long",
    "Good wording",
}

PRIVATE_KEY_SUBSTRINGS = (
    "owner",
    "seller_contact",
    "contact_phone",
    "phone",
    "email",
    "pan",
    "aadhaar",
    "user_profile",
    "buyer_profile",
    "personal_places",
    "hashed_password",
    "password",
    "token",
)

# Sliding window rate limit per admin user (writes per 60s)
_FEEDBACK_RATE_BUCKETS: Dict[int, List[float]] = defaultdict(list)
FEEDBACK_RATE_LIMIT_PER_MIN = int(os.getenv("ADMIN_FEEDBACK_RATE_LIMIT", "60"))


def _check_feedback_rate_limit(admin_id: int) -> None:
    now = time.time()
    bucket = [t for t in _FEEDBACK_RATE_BUCKETS[admin_id] if now - t < 60.0]
    if len(bucket) >= FEEDBACK_RATE_LIMIT_PER_MIN:
        raise HTTPException(status_code=429, detail="Admin feedback rate limit exceeded. Please retry in a minute.")
    bucket.append(now)
    _FEEDBACK_RATE_BUCKETS[admin_id] = bucket


def strip_private_fields(obj: Any) -> Any:
    """Recursively remove any private/PII/ownership/user-profile keys from a snapshot."""
    if isinstance(obj, dict):
        cleaned = {}
        for k, v in obj.items():
            kl = str(k).lower()
            if any(sub in kl for sub in PRIVATE_KEY_SUBSTRINGS):
                continue
            cleaned[k] = strip_private_fields(v)
        return cleaned
    if isinstance(obj, list):
        return [strip_private_fields(item) for item in obj]
    return obj


def compute_snapshot_hash(snapshot: Any) -> str:
    canonical = json.dumps(strip_private_fields(snapshot), sort_keys=True, ensure_ascii=False, default=str)
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()[:32]


class AdminFeedbackCreate(BaseModel):
    target_type: Literal["section_analysis", "advisor_read", "standout", "property_analysis_demo", "comparison"]
    target_key: str = Field(..., min_length=1, max_length=200)
    property_id: Optional[int] = None
    demo_sample: Optional[str] = Field(None, max_length=80)
    module: Optional[str] = Field(None, max_length=80)
    section: Optional[str] = Field(None, max_length=120)
    analytical_move: Optional[str] = Field(None, max_length=120)
    prompt_version: Optional[str] = Field(None, max_length=80)
    model_name: Optional[str] = Field(None, max_length=120)
    generated_by: Literal["llm", "calculation", "demo"] = "llm"
    content_hash: Optional[str] = Field(None, max_length=64)
    content_snapshot: Dict[str, Any] = Field(default_factory=dict)
    rating: Literal["good", "average", "bad"]
    proper: Optional[Literal["yes", "partly", "no"]] = None
    tags: List[str] = Field(default_factory=list)
    description: Optional[str] = Field(None, max_length=1500)
    preferred_version: Optional[str] = Field(None, max_length=1500)

    @field_validator("tags")
    @classmethod
    def validate_tags(cls, v: List[str]) -> List[str]:
        cleaned = []
        for t in v:
            ts = str(t).strip()[:60]
            if ts in ALLOWED_TAGS and ts not in cleaned:
                cleaned.append(ts)
        return cleaned


class AdminFeedbackUpdate(BaseModel):
    rating: Optional[Literal["good", "average", "bad"]] = None
    proper: Optional[Literal["yes", "partly", "no"]] = None
    tags: Optional[List[str]] = None
    description: Optional[str] = Field(None, max_length=1500)
    preferred_version: Optional[str] = Field(None, max_length=1500)
    status: Optional[Literal["new", "reviewed", "actioned"]] = None

    @field_validator("tags")
    @classmethod
    def validate_tags(cls, v: Optional[List[str]]) -> Optional[List[str]]:
        if v is None:
            return None
        cleaned = []
        for t in v:
            ts = str(t).strip()[:60]
            if ts in ALLOWED_TAGS and ts not in cleaned:
                cleaned.append(ts)
        return cleaned


def _serialize_feedback(fb: models.AnalysisFeedback, reviewer_name: Optional[str] = None, changed_since_reviewed: bool = False) -> Dict[str, Any]:
    return {
        "id": fb.id,
        "reviewer_id": fb.reviewer_id,
        "reviewer_name": reviewer_name or (fb.reviewer.full_name if fb.reviewer else "Admin"),
        "target_type": fb.target_type,
        "target_key": fb.target_key,
        "property_id": fb.property_id,
        "demo_sample": fb.demo_sample,
        "module": fb.module,
        "section": fb.section,
        "analytical_move": fb.analytical_move,
        "prompt_version": fb.prompt_version,
        "model_name": fb.model_name,
        "generated_by": fb.generated_by,
        "content_hash": fb.content_hash,
        "content_snapshot": fb.content_snapshot,
        "rating": fb.rating,
        "proper": fb.proper,
        "tags": fb.tags or [],
        "description": fb.description,
        "preferred_version": fb.preferred_version,
        "status": fb.status,
        "changed_since_reviewed": changed_since_reviewed,
        "created_at": fb.created_at.isoformat() if fb.created_at else None,
        "updated_at": fb.updated_at.isoformat() if fb.updated_at else None,
    }


def _safe_csv_cell(val: Any) -> str:
    s = "" if val is None else str(val)
    if s and s[0] in ("=", "+", "-", "@", "\t", "\r"):
        return "'" + s
    return s


@router.post("/feedback")
def upsert_admin_feedback(
    payload: AdminFeedbackCreate,
    db: Session = Depends(get_db),
    admin: models.User = Depends(_get_open_reviewer),
):
    _check_feedback_rate_limit(admin.id)

    clean_snapshot = strip_private_fields(payload.content_snapshot or {})
    c_hash = (payload.content_hash or "").strip() or compute_snapshot_hash(clean_snapshot)

    existing = (
        db.query(models.AnalysisFeedback)
        .filter(
            models.AnalysisFeedback.reviewer_id == admin.id,
            models.AnalysisFeedback.target_key == payload.target_key,
            models.AnalysisFeedback.content_hash == c_hash,
        )
        .first()
    )

    now = datetime.datetime.utcnow()
    if existing:
        existing.rating = payload.rating
        existing.proper = payload.proper
        existing.tags = payload.tags
        existing.description = payload.description
        existing.preferred_version = payload.preferred_version
        existing.content_snapshot = clean_snapshot
        existing.section = payload.section or existing.section
        existing.module = payload.module or existing.module
        existing.analytical_move = payload.analytical_move or existing.analytical_move
        existing.prompt_version = payload.prompt_version or existing.prompt_version
        existing.model_name = payload.model_name or existing.model_name
        existing.updated_at = now
        fb = existing
        action = "ADMIN_FEEDBACK_UPDATED"
    else:
        fb = models.AnalysisFeedback(
            reviewer_id=admin.id,
            target_type=payload.target_type,
            target_key=payload.target_key,
            property_id=payload.property_id,
            demo_sample=payload.demo_sample,
            module=payload.module,
            section=payload.section,
            analytical_move=payload.analytical_move,
            prompt_version=payload.prompt_version,
            model_name=payload.model_name,
            generated_by=payload.generated_by,
            content_hash=c_hash,
            content_snapshot=clean_snapshot,
            rating=payload.rating,
            proper=payload.proper,
            tags=payload.tags,
            description=payload.description,
            preferred_version=payload.preferred_version,
            status="new",
            created_at=now,
            updated_at=now,
        )
        db.add(fb)
        action = "ADMIN_FEEDBACK_CREATED"

    db.flush()
    db.add(
        models.AuditLog(
            user_id=admin.id,
            action=action,
            target_type="AnalysisFeedback",
            target_id=fb.id,
            details=f"Admin {admin.email} {action.lower()} on {payload.target_type}:{payload.target_key} (rating={payload.rating}).",
        )
    )
    db.commit()
    db.refresh(fb)
    return _serialize_feedback(fb, reviewer_name=admin.full_name)


@router.put("/feedback/{feedback_id}")
def update_admin_feedback(
    feedback_id: int,
    payload: AdminFeedbackUpdate,
    db: Session = Depends(get_db),
    admin: models.User = Depends(_get_open_reviewer),
):
    _check_feedback_rate_limit(admin.id)
    fb = db.query(models.AnalysisFeedback).filter(models.AnalysisFeedback.id == feedback_id).first()
    if not fb:
        raise HTTPException(status_code=404, detail="Feedback not found")

    is_content_edit = any(
        getattr(payload, field) is not None
        for field in ("rating", "proper", "tags", "description", "preferred_version")
    )
    if is_content_edit and fb.reviewer_id != admin.id:
        raise HTTPException(status_code=403, detail="You can only edit your own feedback content")

    if payload.rating is not None:
        fb.rating = payload.rating
    if payload.proper is not None:
        fb.proper = payload.proper
    if payload.tags is not None:
        fb.tags = payload.tags
    if payload.description is not None:
        fb.description = payload.description
    if payload.preferred_version is not None:
        fb.preferred_version = payload.preferred_version
    if payload.status is not None:
        fb.status = payload.status
    fb.updated_at = datetime.datetime.utcnow()

    db.add(
        models.AuditLog(
            user_id=admin.id,
            action="ADMIN_FEEDBACK_UPDATED",
            target_type="AnalysisFeedback",
            target_id=fb.id,
            details=f"Admin {admin.email} updated feedback #{fb.id} (status={fb.status}).",
        )
    )
    db.commit()
    db.refresh(fb)
    return _serialize_feedback(fb)


@router.delete("/feedback/{feedback_id}")
def delete_admin_feedback(
    feedback_id: int,
    db: Session = Depends(get_db),
    admin: models.User = Depends(_get_open_reviewer),
):
    _check_feedback_rate_limit(admin.id)
    fb = db.query(models.AnalysisFeedback).filter(models.AnalysisFeedback.id == feedback_id).first()
    if not fb:
        raise HTTPException(status_code=404, detail="Feedback not found")
    if fb.reviewer_id != admin.id:
        raise HTTPException(status_code=403, detail="You can only delete your own feedback")

    fb_target = f"{fb.target_type}:{fb.target_key}"
    db.delete(fb)
    db.add(
        models.AuditLog(
            user_id=admin.id,
            action="ADMIN_FEEDBACK_DELETED",
            target_type="AnalysisFeedback",
            target_id=feedback_id,
            details=f"Admin {admin.email} deleted feedback #{feedback_id} on {fb_target}.",
        )
    )
    db.commit()
    return {"deleted": True, "id": feedback_id}


def _apply_feedback_filters(
    query,
    target_type: Optional[str] = None,
    target_key: Optional[str] = None,
    section: Optional[str] = None,
    property_id: Optional[int] = None,
    rating: Optional[str] = None,
    reviewer_id: Optional[int] = None,
    tag: Optional[str] = None,
    generated_by: Optional[str] = None,
    status: Optional[str] = None,
    q: Optional[str] = None,
    date_from: Optional[str] = None,
    date_to: Optional[str] = None,
):
    if target_type:
        query = query.filter(models.AnalysisFeedback.target_type == target_type)
    if target_key:
        query = query.filter(models.AnalysisFeedback.target_key == target_key)
    if section:
        query = query.filter(models.AnalysisFeedback.section == section)
    if property_id is not None:
        query = query.filter(models.AnalysisFeedback.property_id == property_id)
    if rating:
        query = query.filter(models.AnalysisFeedback.rating == rating)
    if reviewer_id is not None:
        query = query.filter(models.AnalysisFeedback.reviewer_id == reviewer_id)
    if generated_by:
        query = query.filter(models.AnalysisFeedback.generated_by == generated_by)
    if status:
        query = query.filter(models.AnalysisFeedback.status == status)
    if date_from:
        try:
            dt_from = datetime.datetime.fromisoformat(date_from)
            query = query.filter(models.AnalysisFeedback.created_at >= dt_from)
        except ValueError:
            pass
    if date_to:
        try:
            dt_to = datetime.datetime.fromisoformat(date_to)
            query = query.filter(models.AnalysisFeedback.created_at <= dt_to)
        except ValueError:
            pass
    if q:
        like_pat = f"%{q.strip()}%"
        query = query.filter(
            (models.AnalysisFeedback.description.ilike(like_pat))
            | (models.AnalysisFeedback.preferred_version.ilike(like_pat))
            | (models.AnalysisFeedback.section.ilike(like_pat))
            | (models.AnalysisFeedback.target_key.ilike(like_pat))
        )
    return query


@router.get("/feedback")
def list_admin_feedback(
    target_type: Optional[str] = None,
    target_key: Optional[str] = None,
    section: Optional[str] = None,
    property_id: Optional[int] = None,
    rating: Optional[str] = None,
    reviewer_id: Optional[int] = None,
    tag: Optional[str] = None,
    generated_by: Optional[str] = None,
    status: Optional[str] = None,
    q: Optional[str] = None,
    date_from: Optional[str] = None,
    date_to: Optional[str] = None,
    current_content_hash: Optional[str] = None,
    page: int = Query(1, ge=1),
    page_size: int = Query(25, ge=1, le=200),
    db: Session = Depends(get_db),
    admin: models.User = Depends(_get_open_reviewer),
):
    query = _apply_feedback_filters(
        db.query(models.AnalysisFeedback),
        target_type=target_type,
        target_key=target_key,
        section=section,
        property_id=property_id,
        rating=rating,
        reviewer_id=reviewer_id,
        generated_by=generated_by,
        status=status,
        q=q,
        date_from=date_from,
        date_to=date_to,
    ).order_by(desc(models.AnalysisFeedback.updated_at))

    all_rows = query.all()
    if tag:
        all_rows = [r for r in all_rows if tag in (r.tags or [])]

    total = len(all_rows)
    start = (page - 1) * page_size
    sliced = all_rows[start : start + page_size]

    items = [
        _serialize_feedback(
            r,
            changed_since_reviewed=bool(current_content_hash and r.content_hash != current_content_hash),
        )
        for r in sliced
    ]
    return {"items": items, "total": total, "page": page, "page_size": page_size}


@router.get("/feedback/summary")
def admin_feedback_summary(
    db: Session = Depends(get_db),
    admin: models.User = Depends(_get_open_reviewer),
):
    rows = db.query(models.AnalysisFeedback).all()
    overall = Counter({"good": 0, "average": 0, "bad": 0})
    by_section: Dict[str, Counter] = defaultdict(lambda: Counter({"good": 0, "average": 0, "bad": 0}))
    by_move: Dict[str, Counter] = defaultdict(lambda: Counter({"good": 0, "average": 0, "bad": 0}))
    by_prompt: Dict[str, Counter] = defaultdict(lambda: Counter({"good": 0, "average": 0, "bad": 0}))
    tags_by_section: Dict[str, Counter] = defaultdict(Counter)

    reviewed_keys = set()
    for r in rows:
        overall[r.rating] += 1
        sec = r.section or r.module or "unspecified"
        mv = r.analytical_move or "unspecified"
        pv = r.prompt_version or "unknown"
        by_section[sec][r.rating] += 1
        by_move[mv][r.rating] += 1
        by_prompt[pv][r.rating] += 1
        for t in (r.tags or []):
            tags_by_section[sec][t] += 1
        reviewed_keys.add((r.property_id, r.module or r.section))

    total_analysis_results = db.query(models.AnalysisResult).count()
    reviewed_results = len({k for k in reviewed_keys if k[0] is not None})
    pct_reviewed = round((reviewed_results / float(total_analysis_results)) * 100.0, 1) if total_analysis_results > 0 else 0.0

    return {
        "total_feedback": len(rows),
        "overall": dict(overall),
        "by_section": {k: dict(v) for k, v in by_section.items()},
        "by_analytical_move": {k: dict(v) for k, v in by_move.items()},
        "by_prompt_version": {k: dict(v) for k, v in by_prompt.items()},
        "top_tags_per_section": {k: [{"tag": t, "count": c} for t, c in v.most_common(5)] for k, v in tags_by_section.items()},
        "total_analysis_items": total_analysis_results,
        "reviewed_items": reviewed_results,
        "percent_reviewed": pct_reviewed,
    }


@router.get("/feedback/export")
def export_admin_feedback(
    format: Literal["csv", "json"] = "json",
    section: Optional[str] = None,
    rating: Optional[str] = None,
    status: Optional[str] = None,
    db: Session = Depends(get_db),
    admin: models.User = Depends(_get_open_reviewer),
):
    rows = _apply_feedback_filters(
        db.query(models.AnalysisFeedback),
        section=section,
        rating=rating,
        status=status,
    ).order_by(desc(models.AnalysisFeedback.updated_at)).all()

    serialized = [_serialize_feedback(r) for r in rows]
    if format == "json":
        return Response(
            content=json.dumps({"items": serialized, "exported_at": datetime.datetime.utcnow().isoformat()}, indent=2),
            media_type="application/json",
            headers={"Content-Disposition": 'attachment; filename="analysis_feedback_export.json"'},
        )

    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow([
        "id", "reviewer_id", "reviewer_name", "target_type", "target_key", "property_id",
        "demo_sample", "module", "section", "analytical_move", "prompt_version", "model_name",
        "generated_by", "content_hash", "rating", "proper", "tags", "description",
        "preferred_version", "status", "created_at", "updated_at",
    ])
    for item in serialized:
        writer.writerow([
            item["id"],
            item["reviewer_id"],
            _safe_csv_cell(item["reviewer_name"]),
            item["target_type"],
            _safe_csv_cell(item["target_key"]),
            item["property_id"],
            _safe_csv_cell(item["demo_sample"]),
            _safe_csv_cell(item["module"]),
            _safe_csv_cell(item["section"]),
            _safe_csv_cell(item["analytical_move"]),
            _safe_csv_cell(item["prompt_version"]),
            _safe_csv_cell(item["model_name"]),
            item["generated_by"],
            item["content_hash"],
            item["rating"],
            item["proper"] or "",
            _safe_csv_cell("; ".join(item["tags"] or [])),
            _safe_csv_cell(item["description"]),
            _safe_csv_cell(item["preferred_version"]),
            item["status"],
            item["created_at"],
            item["updated_at"],
        ])
    return Response(
        content=buf.getvalue(),
        media_type="text/csv",
        headers={"Content-Disposition": 'attachment; filename="analysis_feedback_export.csv"'},
    )


DEMO_QUEUE_ITEMS = [
    {"demo_sample": "sample-a", "name": "Sample A (Demo): Lakeside Skyline", "section": "pricing", "findings_count": 3},
    {"demo_sample": "sample-b", "name": "Sample B (Demo): Metro Corridor Suites", "section": "commute", "findings_count": 3},
    {"demo_sample": "sample-c", "name": "Sample C (Demo): Green Park Enclave", "section": "master_plan", "findings_count": 3},
    {"demo_sample": "picture", "name": "Picture Sample (Demo): Brochure Upload", "section": "overview", "findings_count": 3},
]


@router.get("/analysis-queue")
def admin_analysis_review_queue(
    target_type: Optional[str] = None,
    section: Optional[str] = None,
    property_id: Optional[int] = None,
    rating: Optional[str] = None,
    unreviewed: bool = False,
    reviewer_id: Optional[int] = None,
    generated_by: Optional[str] = None,
    tag: Optional[str] = None,
    include_demo: bool = True,
    db: Session = Depends(get_db),
    admin: models.User = Depends(_get_open_reviewer),
):
    all_feedback = db.query(models.AnalysisFeedback).all()
    fb_by_prop_mod: Dict[tuple, List[models.AnalysisFeedback]] = defaultdict(list)
    fb_by_demo: Dict[str, List[models.AnalysisFeedback]] = defaultdict(list)
    for fb in all_feedback:
        if fb.demo_sample:
            fb_by_demo[fb.demo_sample].append(fb)
        elif fb.property_id is not None:
            fb_by_prop_mod[(fb.property_id, fb.module or fb.section or "")].append(fb)

    rating_score = {"good": 3.0, "average": 2.0, "bad": 1.0}
    cards: List[Dict[str, Any]] = []

    live_rows = (
        db.query(models.AnalysisResult, models.Property.name)
        .join(models.Property, models.Property.id == models.AnalysisResult.property_id)
        .order_by(desc(models.AnalysisResult.generated_at))
        .all()
    )
    for res, prop_name in live_rows:
        rj = res.result_json or {}
        gen_by = rj.get("generated_by") or ("llm" if rj.get("ai_summary_available") else "calculation")
        t_type = "advisor_read" if res.module == "advisor_read" else ("standout" if res.module == "standout" else ("comparison" if res.module == "comparison" else "section_analysis"))
        findings = rj.get("findings") or []
        fbs = fb_by_prop_mod.get((res.property_id, res.module), [])
        avg_r = round(sum(rating_score.get(f.rating, 2.0) for f in fbs) / len(fbs), 2) if fbs else None
        changed = any(f.content_hash != res.data_hash for f in fbs) if fbs else False

        cards.append({
            "id": f"live-{res.id}",
            "target_type": t_type,
            "property_id": res.property_id,
            "demo_sample": None,
            "is_demo": False,
            "property_or_sample_name": prop_name,
            "section": res.module,
            "generated_at": res.generated_at.isoformat() if res.generated_at else None,
            "generated_by": gen_by,
            "prompt_version": rj.get("prompt_version") or "v4.0.0-real-evidence",
            "findings_count": len(findings),
            "reviewed_count": len(fbs),
            "average_rating": avg_r,
            "changed_since_reviewed": changed,
            "ratings": [f.rating for f in fbs],
            "reviewer_ids": [f.reviewer_id for f in fbs],
            "tags": list({t for f in fbs for t in (f.tags or [])}),
            "link_path": f"/properties/{res.property_id}",
        })

    if include_demo:
        for d in DEMO_QUEUE_ITEMS:
            fbs = fb_by_demo.get(d["demo_sample"], [])
            avg_r = round(sum(rating_score.get(f.rating, 2.0) for f in fbs) / len(fbs), 2) if fbs else None
            cards.append({
                "id": f"demo-{d['demo_sample']}",
                "target_type": "property_analysis_demo",
                "property_id": None,
                "demo_sample": d["demo_sample"],
                "is_demo": True,
                "property_or_sample_name": d["name"],
                "section": d["section"],
                "generated_at": None,
                "generated_by": "demo",
                "prompt_version": "demo-fixture",
                "findings_count": d["findings_count"],
                "reviewed_count": len(fbs),
                "average_rating": avg_r,
                "changed_since_reviewed": False,
                "ratings": [f.rating for f in fbs],
                "reviewer_ids": [f.reviewer_id for f in fbs],
                "tags": list({t for f in fbs for t in (f.tags or [])}),
                "link_path": f"/property-analysis?sample={d['demo_sample']}",
            })

    # Filter cards
    filtered = []
    for c in cards:
        if target_type and c["target_type"] != target_type:
            continue
        if section and c["section"] != section:
            continue
        if property_id is not None and c["property_id"] != property_id:
            continue
        if generated_by and c["generated_by"] != generated_by:
            continue
        if unreviewed and c["reviewed_count"] > 0:
            continue
        if rating and rating not in c["ratings"]:
            continue
        if reviewer_id is not None and reviewer_id not in c["reviewer_ids"]:
            continue
        if tag and tag not in c["tags"]:
            continue
        filtered.append(c)

    return {"items": filtered, "total": len(filtered)}
