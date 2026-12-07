"""
Live end-to-end agent test script (runs ONLY when LIVE_AGENT_TEST=1).
Not part of unit tests. Never prints API keys, passwords, or server addresses.
"""
import asyncio
import json
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "apps", "api"))

from app.services.agent.runner import PropertyResearchAgent


async def main() -> int:
    if os.getenv("LIVE_AGENT_TEST") != "1":
        print("Skipped: set LIVE_AGENT_TEST=1 to run the live PropertyResearchAgent test.")
        return 0

    if not (os.getenv("DEEPSEEK_API_KEY") or "").strip():
        print("Web analysis is not available yet (DEEPSEEK_API_KEY not set).")
        return 1

    agent = PropertyResearchAgent()
    res = await agent.run(
        project_name="MVV GV The Grand",
        locality="Madhurawada",
        city="Visakhapatnam",
    )

    cov = res.get("coverage") or {}
    tiers = cov.get("tiers") or {}
    trace = res.get("trace") or []
    repairs = [t for t in trace if t.get("phase") == "REPAIR" or t.get("repair")]
    usage = res.get("usage") or {}
    sources_checked = res.get("sources_checked") or []
    kept_count = len(sources_checked)
    ignored_count = res.get("ignored_irrelevant_count", 0)

    print("=== LIVE AGENT TEST RESULT ===")
    print("Status:", res.get("status"), "| Stop reason:", res.get("stop_reason"))
    print("Seconds:", res.get("elapsed_seconds"))
    print("Queries:", json.dumps(res.get("queries_run") or [], indent=2))
    print(f"Results kept: {kept_count} | Ignored off-project: {ignored_count}")
    print("Sources checked:", json.dumps(sources_checked, indent=2))
    print(
        "Coverage:",
        (tiers.get("core") or {}).get("label"),
        "|",
        (tiers.get("important") or {}).get("label"),
        "|",
        (tiers.get("extended") or {}).get("label"),
    )
    print("Core & Important fields filled (with sources and quotes):")
    for grp in cov.get("groups") or []:
        for fld in grp.get("fields") or []:
            if fld.get("priority_tier") in ("core", "important") and fld.get("value") not in (None, "", []):
                print(
                    f"  - [{fld.get('priority_tier')}] {fld.get('key')}: {fld.get('value')} "
                    f"(source={fld.get('source_domain')}, quote={fld.get('quote')!r})"
                )
    print("Repairs taken:", json.dumps(repairs, indent=2))
    print("Step trace summary:")
    for t in trace:
        print(f"  [{t.get('step')}] {t.get('phase')} | {t.get('action')} -> {t.get('observation_summary')} ({t.get('status')})")
    print("Budget:", json.dumps(res.get("budget")))
    print("Usage (calls & cost):", json.dumps(usage))
    return 0


if __name__ == "__main__":
    raise SystemExit(asyncio.run(main()))
