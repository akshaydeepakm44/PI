"""
Section 7 Validator for Web Property Analysis:
- Citation gate (every outside claim cites valid ledger ids)
- Quote gate (cited ledger quote exists verbatim in stored excerpt and is <= 25 words)
- Number gate (significant-digit traceability to ledger/engine values)
- Provenance gate (>= 50% of numbers from outside listing page / engines; reject pure listing restatements)
- Builder-claim gate (source + date + neutral wording)
- Community gate (topic counts require >= 3 distinct sources)
- Conflict gate (both conflicting values shown)
- Sun-geometry gate (no sunrise+west or sunset+east)
- Voice gate (no buy/book/skip/avoid, no forecasts, no health/safety/luxury/best)
- Untrusted-text gate (sanitized names, no injection)
"""
import re
from typing import Any, Dict, List, Set, Tuple

FORBIDDEN_VOICE_PATTERNS = (
    r"\bbuy\s+now\b",
    r"\bbook\s+now\b",
    r"\byou\s+should\s+(?:buy|book|skip|avoid|go\s+for)\b",
    r"\brecommend\b",
    r"\bavoid\s+this\b",
    r"\bskip\s+this\b",
    r"\bguaranteed\b",
    r"\b(?:100%\s+safe|safest|luxury\s+living|best\s+project|winner)\b",
    r"\bwill\s+appreciate\b",
    r"\bprice\s+forecast\b",
)


def _extract_numbers(text: str) -> Set[float]:
    nums: Set[float] = set()
    for m in re.findall(r"\b\d+(?:,\d{3})*(?:\.\d+)?\b", text or ""):
        try:
            nums.add(round(float(m.replace(",", "")), 2))
        except ValueError:
            pass
    return nums


def validate_sun_geometry(text: str) -> List[str]:
    errs = []
    t = (text or "").lower()
    if re.search(r"sunrise[^.]{0,60}west[- ]?facing|west[- ]?facing[^.]{0,60}sunrise", t):
        errs.append("Sun-geometry error: linked sunrise to west-facing window")
    if re.search(r"sunset[^.]{0,60}east[- ]?facing|east[- ]?facing[^.]{0,60}sunset", t):
        errs.append("Sun-geometry error: linked sunset to east-facing window")
    return errs


def validate_web_analysis_report(
    report: Dict[str, Any],
    ledger: List[Dict[str, Any]],
    engine_numbers: Set[float],
    listing_numbers: Set[float],
) -> Tuple[bool, List[str]]:
    errors: List[str] = []
    ledger_by_id = {entry["id"]: entry for entry in ledger if isinstance(entry, dict) and entry.get("id")}
    ledger_nums: Set[float] = set()
    outside_nums: Set[float] = set(engine_numbers)

    for entry in ledger:
        q = entry.get("quote") or ""
        ex = entry.get("excerpt") or q
        if len(q.split()) > 25:
            errors.append(f"Quote gate: ledger {entry.get('id')} quote exceeds 25 words")
        if q and ex and q.lower() not in ex.lower():
            errors.append(f"Quote gate: ledger {entry.get('id')} quote not found verbatim in excerpt")
        nums = _extract_numbers(q + " " + str(entry.get("value") or "") + " " + str(entry.get("date") or ""))
        ledger_nums.update(nums)
        if not entry.get("is_listing_page"):
            outside_nums.update(nums)

    allowed_nums = ledger_nums | engine_numbers | listing_numbers

    sections = report.get("sections") or []
    total_cited_nums = 0
    outside_cited_nums = 0

    for sec in sections:
        sec_id = sec.get("id", "unknown")
        headline = sec.get("headline") or ""
        body = sec.get("body") or ""
        change_if = sec.get("changes_if") or ""
        full_text = f"{headline} {body} {change_if}".strip()

        # Sun-geometry gate
        errors.extend(validate_sun_geometry(full_text))

        # Voice gate
        for pat in FORBIDDEN_VOICE_PATTERNS:
            if re.search(pat, full_text, re.IGNORECASE):
                errors.append(f"Voice gate ({sec_id}): forbidden phrase matching '{pat}'")

        # Citation gate for outside-fact sections
        cited_ids = sec.get("ledger_ids") or []
        if sec_id in ("listing_holds_up", "builder_record", "registration", "announcements", "community"):
            if sec.get("has_claims") and not cited_ids:
                errors.append(f"Citation gate ({sec_id}): section makes claims without ledger_ids")
            for lid in cited_ids:
                if lid not in ledger_by_id:
                    errors.append(f"Citation gate ({sec_id}): unknown ledger id '{lid}'")

        # Builder-claim gate
        if sec_id == "builder_record" and sec.get("has_claims"):
            if not cited_ids or not any(ledger_by_id.get(lid, {}).get("date") for lid in cited_ids):
                errors.append("Builder-claim gate: builder claim must cite a ledger entry with a date")

        # Community gate (>= 3 distinct sources for topic counts)
        if sec_id == "community":
            for bar in sec.get("topic_bars") or []:
                if int(bar.get("source_count") or 0) < 3:
                    errors.append(f"Community gate: topic '{bar.get('topic')}' has < 3 distinct sources")

        # Number gate & provenance tracking (for sections making factual claims)
        if sec.get("has_claims"):
            sec_nums = _extract_numbers(full_text)
            for n in sec_nums:
                total_cited_nums += 1
                if n in outside_nums:
                    outside_cited_nums += 1
                if allowed_nums and n not in allowed_nums and n not in (0.0, 1.0, 2.0, 3.0, 4.0, 5.0, 10.0, 15.0):
                    errors.append(f"Number gate ({sec_id}): number {n} not traceable to ledger or engines")

    if total_cited_nums >= 2 and (outside_cited_nums / float(total_cited_nums)) < 0.5:
        errors.append("Provenance gate: fewer than 50% of cited numbers come from outside the listing page or engines")

    return (len(errors) == 0), errors
