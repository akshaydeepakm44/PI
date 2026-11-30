"""
Phase 4: Similarity Guard & Distinct-Finding Ratio across properties.
Masks numbers, prices, dates, and place/property names, then computes 3-word shingle
Jaccard similarity against findings from other properties.
"""
import logging
import re
from typing import Any, Dict, List, Optional, Set, Tuple

from sqlalchemy.orm import Session

from app import models
from app.config import settings

logger = logging.getLogger(__name__)


def normalize_finding_text(text: str, extra_names: Optional[List[str]] = None) -> str:
    s = (text or "").lower()
    if extra_names:
        for name in extra_names:
            if name and len(name.strip()) > 2:
                s = re.sub(re.escape(name.strip().lower()), "<PLACE>", s)
    s = re.sub(r"₹\s*[\d,.]+\s*(?:cr|l|lakhs?|crores?|k)?", "<PRICE>", s)
    s = re.sub(r"\b\d{1,2}[/-]\d{1,2}[/-]\d{2,4}\b", "<DATE>", s)
    s = re.sub(r"\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+\d{4}\b", "<DATE>", s)
    s = re.sub(r"\b\d+(?:\.\d+)?%?\b", "<NUM>", s)
    s = re.sub(r"[^a-z0-9<> ]+", " ", s)
    s = re.sub(r"\s+", " ", s).strip()
    return s


def _shingles(text: str, k: int = 3) -> Set[str]:
    tokens = text.split()
    if len(tokens) < k:
        return {" ".join(tokens)} if tokens else set()
    return {" ".join(tokens[i : i + k]) for i in range(len(tokens) - k + 1)}


def shingle_similarity(a: str, b: str, k: int = 3) -> float:
    sa = _shingles(a, k)
    sb = _shingles(b, k)
    if not sa or not sb:
        return 0.0
    return len(sa & sb) / float(len(sa | sb))


def _is_data_gap(finding: Dict[str, Any]) -> bool:
    metric = str(finding.get("metric") or "").lower()
    claim = str(finding.get("claim") or "").lower()
    return "gap" in metric or "missing" in claim or "not provided" in claim or "needs data" in claim


def check_findings_similarity(
    db: Session,
    property_id: int,
    module: str,
    findings: List[Dict[str, Any]],
    property_names: Optional[List[str]] = None,
    threshold: Optional[float] = None,
) -> Tuple[bool, float, List[Dict[str, Any]]]:
    """
    Compare non-gap findings for `property_id` against stored AnalysisResult rows of OTHER properties.
    Returns (flagged, max_similarity, details).
    """
    thresh = threshold if threshold is not None else settings.SIMILARITY_THRESHOLD
    other_results = (
        db.query(models.AnalysisResult)
        .filter(
            models.AnalysisResult.property_id != property_id,
            models.AnalysisResult.module == module,
            models.AnalysisResult.status == "ready",
        )
        .order_by(models.AnalysisResult.generated_at.desc())
        .limit(50)
        .all()
    )

    other_norms: List[Tuple[int, str]] = []
    for res in other_results:
        rj = res.result_json or {}
        for f in (rj.get("findings") or []):
            if isinstance(f, dict) and not _is_data_gap(f):
                txt = f"{f.get('claim', '')} {f.get('why', '')}"
                other_norms.append((res.property_id, normalize_finding_text(txt)))

    max_sim = 0.0
    flagged_details: List[Dict[str, Any]] = []
    for f in findings:
        if not isinstance(f, dict) or _is_data_gap(f):
            continue
        norm_cur = normalize_finding_text(f"{f.get('claim', '')} {f.get('why', '')}", property_names)
        for other_pid, other_norm in other_norms:
            sim = shingle_similarity(norm_cur, other_norm)
            if sim > max_sim:
                max_sim = sim
            if sim >= thresh:
                flagged_details.append({
                    "claim": f.get("claim"),
                    "matched_property_id": other_pid,
                    "similarity": round(sim, 3),
                })

    if flagged_details:
        logger.warning(
            "Similarity guard flagged property=%s module=%s max_sim=%.3f matches=%d",
            property_id, module, max_sim, len(flagged_details),
        )
    return bool(flagged_details), round(max_sim, 3), flagged_details


def compute_distinct_finding_ratio(db: Session, last_n: int = 20) -> Dict[str, Any]:
    """Admin report: distinct normalized non-gap findings / total non-gap findings across last N properties."""
    recent_pids = [
        r[0]
        for r in db.query(models.AnalysisResult.property_id)
        .distinct()
        .limit(last_n)
        .all()
    ]
    if not recent_pids:
        return {"properties_checked": 0, "total_findings": 0, "distinct_findings": 0, "distinct_ratio": 1.0}

    rows = (
        db.query(models.AnalysisResult)
        .filter(models.AnalysisResult.property_id.in_(recent_pids), models.AnalysisResult.status == "ready")
        .all()
    )
    total = 0
    unique_set: Set[str] = set()
    for r in rows:
        for f in ((r.result_json or {}).get("findings") or []):
            if isinstance(f, dict) and not _is_data_gap(f):
                total += 1
                unique_set.add(normalize_finding_text(f"{f.get('claim', '')} {f.get('why', '')}"))

    ratio = round(len(unique_set) / float(total), 3) if total > 0 else 1.0
    return {
        "properties_checked": len(recent_pids),
        "total_findings": total,
        "distinct_findings": len(unique_set),
        "distinct_ratio": ratio,
    }
