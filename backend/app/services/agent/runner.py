"""
Real agentic research loop: UNDERSTAND -> PLAN -> ACT -> OBSERVE -> CHECK -> REPAIR -> REPORT.
Uses DeepSeekClient, CompositeSearchProvider, CompositePageFetcher, and fields_catalogue.
"""
import json
import logging
import os
import re
import time
from typing import Any, Callable, Dict, List, Optional

from app.config import settings
from app.services.fields_catalogue import (
    build_coverage_report,
    get_core_fields,
    get_extended_fields,
    get_field_map,
    get_important_fields,
    get_required_fields,
    plan_queries_for_gaps,
)
from app.services.llm.deepseek_client import (
    DeepSeekClient,
    DeepSeekPaymentRequiredError,
    DeepSeekUnavailableError,
    JobUsage,
)
from app.services.web_fetcher import CompositePageFetcher, FetchResult
from app.services.web_search import (
    CompositeSearchProvider,
    JobBudgetTracker,
    SearchResult,
    extract_domain_and_host,
    get_domain_policy,
)

logger = logging.getLogger(__name__)

PROMPT_PATH = os.path.join(
    os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
    "prompts",
    "agent_master.md",
)

WHITELISTED_TOOLS = frozenset({
    "search",
    "fetch",
    "fetch_page",
    "read_document",
    "ocr",
    "geocode",
    "ask_user",
    "extract_facts",
    "check_consistency",
    "query_builder",
    "finish",
})

MAX_AGENT_STEPS = 25
MAX_REPAIR_ROUNDS_PER_ISSUE = 3


def load_agent_master_prompt() -> str:
    if os.path.exists(PROMPT_PATH):
        with open(PROMPT_PATH, "r", encoding="utf-8") as f:
            return f.read()
    return "Operate in UNDERSTAND -> PLAN -> ACT -> OBSERVE -> CHECK -> REPAIR -> REPORT."


def _normalize_ws(text: str) -> str:
    return re.sub(r"\s+", " ", (text or "").strip().lower())


def verify_quote_in_text(quote: str, page_text: str) -> bool:
    q = _normalize_ws(quote)
    t = _normalize_ws(page_text)
    if len(q) < 4:
        return False
    return q in t


def is_result_relevant(
    title: str,
    snippet: str,
    url: str,
    project_name: str,
    locality: Optional[str] = None,
    city: Optional[str] = None,
    builder: Optional[str] = None,
) -> bool:
    hay = _normalize_ws(f"{title} {snippet} {url}")
    proj_tokens = [tok for tok in re.findall(r"[a-z0-9]+", (project_name or "").lower()) if len(tok) >= 3]
    if not proj_tokens:
        return False
    # Require distinctive project token overlap (>= 60% of tokens or at least 2 tokens for multi-word names)
    hits = sum(1 for tok in proj_tokens if tok in hay)
    min_hits = 1 if len(proj_tokens) == 1 else max(2, int(len(proj_tokens) * 0.6))
    if hits < min_hits:
        return False

    loc_tokens = []
    for loc_str in (locality or "", city or "", builder or ""):
        loc_tokens.extend(tok for tok in re.findall(r"[a-z0-9]+", loc_str.lower()) if len(tok) >= 3)
    if loc_tokens and not any(tok in hay for tok in loc_tokens):
        return False
    return True


def _check_value_plausibility(key: str, val: Any, fmap: Dict[str, Dict[str, Any]]) -> Optional[str]:
    fld = fmap.get(key)
    if not fld:
        return f"unknown_field:{key}"
    rule = fld.get("validation_rule")
    if rule == "percentage_0_100":
        try:
            num = float(str(val).replace("%", "").strip())
            if num < 0 or num > 100:
                return f"implausible_percentage:{key}={val}"
        except ValueError:
            return f"invalid_number:{key}={val}"
    elif rule == "positive_number":
        try:
            num = float(str(val).replace(",", "").strip())
            if num <= 0:
                return f"non_positive_number:{key}={val}"
        except ValueError:
            return f"invalid_number:{key}={val}"
    return None


class PropertyResearchAgent:
    """
    Executes the 7-phase property research loop with deterministic CHECK + REPAIR cycles
    and persists a structured step trace.
    """

    def __init__(
        self,
        llm_client: Optional[DeepSeekClient] = None,
        search_provider: Optional[CompositeSearchProvider] = None,
        page_fetcher: Optional[CompositePageFetcher] = None,
        budget: Optional[JobBudgetTracker] = None,
        extractor_fn: Optional[Callable[..., Any]] = None,
    ):
        self.budget = budget or JobBudgetTracker()
        self.llm = llm_client or DeepSeekClient()
        self.search_provider = search_provider or CompositeSearchProvider(budget=self.budget)
        self.page_fetcher = page_fetcher or CompositePageFetcher(budget=self.budget)
        self.extractor_fn = extractor_fn
        self.usage = JobUsage()

    async def _default_extract(
        self,
        url: str,
        page_text: str,
        project_name: str,
        locality: Optional[str],
        city: Optional[str],
        missing_keys: List[str],
    ) -> Dict[str, Dict[str, Any]]:
        if not self.llm.is_configured():
            return {}
        fmap = get_field_map()
        target_schema = {k: fmap[k]["label"] for k in missing_keys[:20] if k in fmap}
        prompt = (
            f"Extract factual fields for project '{project_name}' ({locality or ''}, {city or ''}) "
            f"from the page text below.\n"
            f"Target fields: {json.dumps(target_schema)}\n"
            f"Return JSON: {{\"facts\": {{\"<key>\": {{\"value\": ..., \"quote\": \"exact substring from page\"}}}}}}.\n"
            f"Only include fields explicitly supported by a verbatim quote in the text.\n\n"
            f"PAGE URL: {url}\nPAGE TEXT:\n{page_text[:12000]}"
        )
        res = await self.llm.chat(
            messages=[
                {"role": "system", "content": "Extract strictly grounded property facts with verbatim quotes as JSON."},
                {"role": "user", "content": prompt},
            ],
            use_deep=False,
            use_thinking=False,
            json_mode=True,
            usage_tracker=self.usage,
        )
        raw = res.get("content") or "{}"
        parsed = json.loads(raw) if isinstance(raw, str) else raw
        facts = parsed.get("facts") if isinstance(parsed, dict) else {}
        return facts if isinstance(facts, dict) else {}

    def _run_deterministic_check(
        self,
        project_name: str,
        locality: Optional[str],
        city: Optional[str],
        builder: Optional[str],
        fetched_pages: Dict[str, FetchResult],
        extracted_fields: Dict[str, Dict[str, Any]],
        conflicts: Dict[str, List[Dict[str, Any]]],
    ) -> Dict[str, Any]:
        """Deterministic CHECK phase: relevance, quote verification, plausibility, completeness."""
        fmap = get_field_map()
        issues: List[Dict[str, Any]] = []
        to_remove: List[str] = []

        for key, item in list(extracted_fields.items()):
            src_url = item.get("source_url") or ""
            quote = item.get("quote") or ""
            val = item.get("value")
            page = fetched_pages.get(src_url)

            if page is not None:
                if not is_result_relevant("", page.text[:800], src_url, project_name, locality, city, builder):
                    issues.append({"type": "off_project_source", "key": key, "url": src_url})
                    to_remove.append(key)
                    continue
                if not verify_quote_in_text(quote, page.text):
                    issues.append({"type": "unverified_quote", "key": key, "url": src_url})
                    to_remove.append(key)
                    continue

            plaus_err = _check_value_plausibility(key, val, fmap)
            if plaus_err:
                issues.append({"type": "implausible_value", "key": key, "detail": plaus_err})
                to_remove.append(key)

        for key in to_remove:
            extracted_fields.pop(key, None)
            if key in conflicts:
                valid_alts = [
                    alt for alt in conflicts[key]
                    if (
                        alt.get("source_url") not in fetched_pages
                        or verify_quote_in_text(alt.get("quote") or "", fetched_pages[alt["source_url"]].text)
                    )
                    and not _check_value_plausibility(key, alt.get("value"), fmap)
                ]
                if valid_alts:
                    valid_alts.sort(key=lambda a: a.get("tier_rank", 0), reverse=True)
                    extracted_fields[key] = valid_alts[0]
                    if len(valid_alts) <= 1:
                        conflicts.pop(key, None)
                    else:
                        conflicts[key] = valid_alts
                else:
                    conflicts.pop(key, None)

        required_keys = [f["key"] for f in get_required_fields()]
        missing_required = [k for k in required_keys if k not in extracted_fields and k not in conflicts]

        return {
            "passed": len(issues) == 0 and len(missing_required) == 0,
            "issues": issues,
            "missing_required": missing_required,
            "conflict_keys": list(conflicts.keys()),
        }

    async def run(
        self,
        project_name: str,
        locality: Optional[str] = None,
        city: Optional[str] = None,
        builder: Optional[str] = None,
        include_extended: bool = False,
        job: Optional[Any] = None,
        db: Optional[Any] = None,
    ) -> Dict[str, Any]:
        t_start = time.time()
        trace: List[Dict[str, Any]] = []
        extracted_fields: Dict[str, Dict[str, Any]] = {}
        conflicts: Dict[str, List[Dict[str, Any]]] = {}
        fetched_pages: Dict[str, FetchResult] = {}
        seen_urls = set()
        blocked_domains: List[str] = []
        waiting_review_domains: List[str] = []
        ignored_irrelevant_count = 0
        repair_counts: Dict[str, int] = {}
        searched_tiers: List[str] = ["core"]

        def log_step(
            step_num: int,
            phase: str,
            goal: str,
            action: str,
            observation_summary: str,
            check_result: Optional[str] = None,
            issue: Optional[str] = None,
            repair: Optional[str] = None,
            status: str = "ok",
        ) -> None:
            entry = {
                "step": step_num,
                "phase": phase,
                "goal": goal,
                "action": action,
                "observation_summary": observation_summary,
                "check_result": check_result,
                "issue": issue,
                "repair": repair,
                "status": status,
            }
            trace.append(entry)
            if job is not None:
                cur_log = list(getattr(job, "research_log", None) or [])
                cur_log.append(entry)
                job.research_log = cur_log
                if db is not None:
                    try:
                        db.commit()
                    except Exception:
                        db.rollback()

        if not (project_name or "").strip() or (not (locality or "").strip() and not (city or "").strip()):
            log_step(
                1,
                "UNDERSTAND",
                "Validate required confirmed entities",
                "validate_entities",
                "Missing project_name or (locality/city)",
                status="stopped_missing_entities",
            )
            return {
                "status": "needs_input",
                "message": "Please provide project name and locality or city.",
                "trace": trace,
                "coverage": build_coverage_report({}, budget_exhausted=False),
                "budget": self.budget.summary(),
            }

        step = 1
        # UNDERSTAND & PLAN (Core fields first)
        queries = plan_queries_for_gaps(project_name, locality, city, builder, missing_keys=None, tier="core", max_queries=4)
        log_step(
            step,
            "PLAN",
            "Build initial quoted-entity queries",
            f"plan_queries({len(queries)})",
            f"Planned {len(queries)} queries: {queries}",
        )

        consecutive_empty_rounds = 0
        stop_reason = "completed"
        fmap = get_field_map()
        all_keys = list(fmap.keys())
        queries_run: List[str] = []
        sources_checked: List[Dict[str, Any]] = []
        search_errors = 0
        total_raw_results = 0

        while step < MAX_AGENT_STEPS:
            if not self.budget.can_search() and not queries:
                stop_reason = "budget_exhausted"
                break

            if not queries:
                stop_reason = "no_more_queries"
                break

            round_new_facts = 0
            # ACT & OBSERVE: run batch of queries
            candidate_urls: List[SearchResult] = []
            for q in queries:
                if not self.budget.can_search():
                    stop_reason = "budget_exhausted"
                    break
                step += 1
                if step >= MAX_AGENT_STEPS:
                    stop_reason = "step_cap"
                    break
                queries_run.append(q)
                try:
                    results = await self.search_provider.search(q, max_results=6, builder_domain=None)
                    if getattr(self.search_provider, "budget", None) is not self.budget:
                        self.budget.record_search()
                    total_raw_results += len(results)
                except Exception as exc:
                    search_errors += 1
                    log_step(step, "ACT", f"Search: {q}", f"search({q})", f"Search failed: {exc}", status="error")
                    continue

                relevant = []
                for r in results:
                    if is_result_relevant(r.title, r.snippet, r.url, project_name, locality, city, builder):
                        relevant.append(r)
                    else:
                        ignored_irrelevant_count += 1
                candidate_urls.extend(relevant)
                log_step(
                    step,
                    "OBSERVE",
                    f"Filter search results for {q}",
                    f"search({q})",
                    f"{len(relevant)} relevant, {len(results) - len(relevant)} ignored as off-project",
                )

            # Fetch allowed URLs only
            for sr in candidate_urls:
                if sr.canonical_url in seen_urls:
                    continue
                seen_urls.add(sr.canonical_url)

                pol = get_domain_policy(sr.url)
                dom = pol.get("domain") or sr.domain
                if sr.tier == "reference":
                    sources_checked.append({"url": sr.url, "domain": dom, "tier": sr.tier, "date": sr.published_date or "not read", "status": "skipped", "reason": "reference/other tier not used for project fields"})
                    step += 1
                    log_step(
                        step,
                        "ACT",
                        f"Skip reference-tier domain {dom}",
                        f"skip_reference({sr.url})",
                        f"Skipped {dom}: reference tier cannot fill project fields",
                        status="skipped_reference",
                    )
                    continue

                if pol.get("policy") != "allow":
                    pol_state = pol.get("policy") or "user_content_only"
                    if pol_state == "blocked":
                        if dom and dom not in blocked_domains:
                            blocked_domains.append(dom)
                    else:
                        if dom and dom not in waiting_review_domains:
                            waiting_review_domains.append(dom)
                    sources_checked.append({"url": sr.url, "domain": dom, "tier": sr.tier, "date": sr.published_date or "not read", "status": "skipped", "reason": f"domain_policy_{pol_state}"})
                    step += 1
                    log_step(
                        step,
                        "ACT",
                        f"Check domain policy for {dom}",
                        f"skip_non_allow({sr.url})",
                        f"Skipped {dom}: domain_policy_{pol.get('policy')}",
                        status="skipped_policy",
                    )
                    continue

                if not self.budget.can_fetch():
                    stop_reason = "budget_exhausted"
                    break

                step += 1
                if step >= MAX_AGENT_STEPS:
                    stop_reason = "step_cap"
                    break

                fetched = await self.page_fetcher.fetch(sr.url)
                fetched_pages[sr.url] = fetched
                if not fetched.ok:
                    sources_checked.append({"url": sr.url, "domain": dom, "tier": sr.tier, "date": sr.published_date or "not read", "status": "skipped", "reason": fetched.blocked_reason or "fetch_blocked"})
                    log_step(
                        step,
                        "OBSERVE",
                        f"Fetch {sr.url}",
                        f"fetch_page({sr.url})",
                        f"Fetch failed/blocked: {fetched.blocked_reason}",
                        status="fetch_blocked",
                    )
                    continue
                sources_checked.append({"url": sr.url, "domain": dom, "tier": sr.tier, "date": sr.published_date or "n/a", "status": "read", "reason": "ok"})

                missing_keys = [k for k in all_keys if k not in extracted_fields]
                try:
                    if self.extractor_fn is not None:
                        raw_facts = await self.extractor_fn(sr.url, fetched.text, project_name, locality, city, missing_keys)
                    else:
                        raw_facts = await self._default_extract(sr.url, fetched.text, project_name, locality, city, missing_keys)
                except (DeepSeekPaymentRequiredError, DeepSeekUnavailableError) as exc:
                    stop_reason = f"llm_stopped:{exc}"
                    log_step(step, "ACT", "Extract facts", f"extract_facts({sr.url})", str(exc), status="stopped")
                    break
                except Exception as exc:
                    log_step(step, "ACT", "Extract facts", f"extract_facts({sr.url})", f"Extraction error: {exc}", status="error")
                    continue

                added_here = 0
                for key, fact_obj in (raw_facts or {}).items():
                    if key not in fmap or not isinstance(fact_obj, dict):
                        continue
                    val = fact_obj.get("value")
                    quote = fact_obj.get("quote") or ""
                    if val in (None, "", []):
                        continue

                    entry = {
                        "value": val,
                        "quote": quote,
                        "source_url": sr.url,
                        "source_domain": dom,
                        "tier": sr.tier,
                        "tier_rank": sr.tier_rank,
                    }
                    if key in extracted_fields:
                        existing = extracted_fields[key]
                        if _normalize_ws(str(existing["value"])) != _normalize_ws(str(val)):
                            alt_list = conflicts.setdefault(key, [existing])
                            alt_list.append(entry)
                            if sr.tier_rank > existing.get("tier_rank", 0):
                                extracted_fields[key] = entry
                    else:
                        extracted_fields[key] = entry
                        added_here += 1
                        round_new_facts += 1

                log_step(
                    step,
                    "OBSERVE",
                    f"Extract facts from {dom}",
                    f"extract_facts({sr.url})",
                    f"Extracted {added_here} new facts from {dom}",
                )

            if stop_reason.startswith("llm_stopped") or stop_reason in ("budget_exhausted", "step_cap"):
                break

            # Stop early without looping if relevant pages were found but NONE could be read
            if candidate_urls and not any(p.ok for p in fetched_pages.values()) and (blocked_domains or waiting_review_domains):
                stop_reason = "all_sources_blocked_or_unreviewed"
                break

            # CHECK phase
            step += 1
            check = self._run_deterministic_check(
                project_name, locality, city, builder, fetched_pages, extracted_fields, conflicts
            )
            log_step(
                step,
                "CHECK",
                "Verify relevance, quotes, plausibility, and completeness",
                "check_consistency()",
                f"issues={len(check['issues'])}, missing_required={len(check['missing_required'])}",
                check_result="passed" if check["passed"] else "needs_repair",
                issue=json.dumps(check["issues"]) if check["issues"] else None,
            )

            if check["passed"]:
                # Spend remaining budget on Important fields, and Extended only if requested
                missing_imp = [f["key"] for f in get_important_fields() if f["key"] not in extracted_fields]
                if missing_imp and "important" not in searched_tiers and self.budget.can_search():
                    searched_tiers.append("important")
                    queries = plan_queries_for_gaps(project_name, locality, city, builder, missing_keys=missing_imp, tier="important", max_queries=3)
                    if queries:
                        continue
                if include_extended:
                    missing_ext = [f["key"] for f in get_extended_fields() if f["key"] not in extracted_fields]
                    if missing_ext and "extended" not in searched_tiers and self.budget.can_search():
                        searched_tiers.append("extended")
                        queries = plan_queries_for_gaps(project_name, locality, city, builder, missing_keys=missing_ext, tier="extended", max_queries=3)
                        if queries:
                            continue
                stop_reason = "all_core_verified"
                break

            if round_new_facts == 0:
                consecutive_empty_rounds += 1
            else:
                consecutive_empty_rounds = 0

            if consecutive_empty_rounds >= 2:
                stop_reason = "stalled_no_new_facts"
                break

            # REPAIR phase: plan targeted gap queries up to MAX_REPAIR_ROUNDS_PER_ISSUE
            missing_req = check["missing_required"]
            issue_key = ",".join(missing_req[:3]) or "issues"
            repair_counts[issue_key] = repair_counts.get(issue_key, 0) + 1
            if repair_counts[issue_key] > MAX_REPAIR_ROUNDS_PER_ISSUE:
                stop_reason = "max_repair_rounds"
                break

            queries = plan_queries_for_gaps(
                project_name, locality, city, builder, missing_keys=missing_req, max_queries=3
            )
            step += 1
            log_step(
                step,
                "REPAIR",
                "Plan targeted follow-up queries for missing/invalid fields",
                f"query_builder({missing_req[:3]})",
                f"Queued {len(queries)} repair queries: {queries}",
                repair=f"round {repair_counts[issue_key]}",
            )

        # REPORT phase
        any_read = any(p.ok for p in fetched_pages.values())
        coverage = build_coverage_report(
            extracted_fields=extracted_fields,
            conflicts=conflicts,
            budget_exhausted=(stop_reason == "budget_exhausted"),
            blocked_domains=blocked_domains,
            waiting_review_domains=waiting_review_domains,
            searched_tiers=searched_tiers,
            any_source_read=any_read,
        )
        step += 1
        log_step(
            step,
            "REPORT",
            "Compile verified coverage report",
            f"finish({stop_reason})",
            coverage["summary_label"],
            status="completed",
        )

        all_providers_failed = (search_errors > 0 and total_raw_results == 0)
        empty_read_state = (stop_reason == "all_sources_blocked_or_unreviewed")
        final_status = (
            "search_unavailable"
            if all_providers_failed
            else ("empty_read" if empty_read_state else "completed")
        )
        provider_status = getattr(self.search_provider, "provider_status", [])

        return {
            "status": final_status,
            "empty_read_state": empty_read_state,
            "what_you_can_do_now": (
                [
                    "Ask an admin to review these sites",
                    "Paste the listing text",
                    "Upload the page as PDF or screenshots",
                ]
                if empty_read_state
                else []
            ),
            "message": "Web search is not available right now" if all_providers_failed else None,
            "stop_reason": stop_reason,
            "elapsed_seconds": round(time.time() - t_start, 2),
            "queries_run": queries_run,
            "sources_checked": sources_checked,
            "provider_status": provider_status,
            "ignored_irrelevant_count": ignored_irrelevant_count,
            "extracted_fields": extracted_fields,
            "conflicts": conflicts,
            "unresolved_issues": [t["issue"] for t in trace if t.get("issue")],
            "open_questions": [
                f"Confirm {k.replace('_', ' ')}: conflicting values found across sources."
                for k in conflicts.keys()
            ],
            "coverage_summary": coverage["summary_label"],
            "coverage": coverage,
            "trace": trace,
            "budget": self.budget.summary(),
            "usage": {
                "prompt_tokens": self.usage.prompt_tokens,
                "completion_tokens": self.usage.completion_tokens,
                "cached_tokens": self.usage.cached_tokens,
                "cost_usd": self.usage.cost_usd,
                "calls": self.usage.calls,
            },
        }
