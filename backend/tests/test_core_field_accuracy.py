import pytest

from app.services.agent.runner import PropertyResearchAgent, verify_quote_in_text
from app.services.web_extractor import _is_date_confirmed_in_quote
from app.services.web_fetcher import FetchResult
from app.services.web_search import JobBudgetTracker, SearchResult


@pytest.mark.anyio
async def test_core_field_accuracy_with_three_recorded_fixtures(monkeypatch):
    """
    Recorded fixtures (fictional builder, project, locality):
    1) Builder page with address, unit count, RERA number
    2) News page with possession date + conflicting unit count + bare unlabelled date
    3) Unrelated page -> produces 0 fields
    """
    def fake_policy(url: str, policy=None):
        if any(d in url for d in ("crestlinehomes.example", "bayviewherald.example", "unrelated-city.example")):
            return {"domain": url.split("/")[2], "policy": "allow"}
        return {"domain": "blocked.example", "policy": "blocked"}

    monkeypatch.setattr("app.services.agent.runner.get_domain_policy", fake_policy)

    class _FixtureSearch:
        async def search(self, query: str, **kwargs):
            return [
                SearchResult(
                    url="https://crestlinehomes.example/crestline-horizon-sunridge",
                    canonical_url="https://crestlinehomes.example/crestline-horizon-sunridge",
                    domain="crestlinehomes.example",
                    title="Crestline Horizon Sunridge Bayview",
                    snippet="Crestline Horizon by Crestline Homes in Sunridge, Bayview",
                    tier="builder",
                    tier_rank=3,
                ),
                SearchResult(
                    url="https://bayviewherald.example/crestline-horizon-sunridge",
                    canonical_url="https://bayviewherald.example/crestline-horizon-sunridge",
                    domain="bayviewherald.example",
                    title="Crestline Horizon Sunridge Bayview possession update",
                    snippet="Crestline Horizon in Sunridge Bayview possession Dec 2028",
                    tier="news",
                    tier_rank=4,
                ),
                SearchResult(
                    url="https://unrelated-city.example/strasbourg-plaza",
                    canonical_url="https://unrelated-city.example/strasbourg-plaza",
                    domain="unrelated-city.example",
                    title="Strasbourg Plaza Historic Tour",
                    snippet="Historic architecture in Strasbourg",
                    tier="news",
                    tier_rank=4,
                ),
            ]

    BUILDER_HTML = (
        "Crestline Horizon by Crestline Homes in Sunridge, Bayview. "
        "Site Address: Plot 44 Harbour Road, Sunridge. Total Units: 320 apartments. "
        "RERA Registration: BAY-RERA-2026-0042. Status: Under Construction."
    )
    NEWS_HTML = (
        "Crestline Horizon in Sunridge, Bayview has announced possession by Dec 2028. "
        "The project covers 340 apartments and was mentioned in 2024."
    )
    UNRELATED_HTML = "Strasbourg Plaza in France has 999 rooms and opened in 1998."

    class _FixtureFetcher:
        async def fetch(self, url: str) -> FetchResult:
            if "crestlinehomes.example" in url:
                return FetchResult(ok=True, final_url=url, status_code=200, text=BUILDER_HTML)
            if "bayviewherald.example" in url:
                return FetchResult(ok=True, final_url=url, status_code=200, text=NEWS_HTML)
            return FetchResult(ok=True, final_url=url, status_code=200, text=UNRELATED_HTML)

    async def fake_extract(url, text, proj, loc, city, missing):
        if "crestlinehomes.example" in url:
            return {
                "project_name": {"value": "Crestline Horizon", "quote": "Crestline Horizon"},
                "builder_name": {"value": "Crestline Homes", "quote": "Crestline Homes"},
                "address": {"value": "Plot 44 Harbour Road, Sunridge", "quote": "Plot 44 Harbour Road, Sunridge"},
                "total_units": {"value": 320, "quote": "Total Units: 320 apartments"},
                "rera_id": {"value": "BAY-RERA-2026-0042", "quote": "BAY-RERA-2026-0042"},
                "project_status": {"value": "Under Construction", "quote": "Status: Under Construction"},
            }
        if "bayviewherald.example" in url:
            return {
                "possession_date": {"value": "Dec 2028", "quote": "possession by Dec 2028"},
                "total_units": {"value": 340, "quote": "340 apartments"},
            }
        # Unrelated page must never contribute fields
        return {"total_units": {"value": 999, "quote": "999 rooms"}}

    agent = PropertyResearchAgent(
        search_provider=_FixtureSearch(),
        page_fetcher=_FixtureFetcher(),
        budget=JobBudgetTracker(max_searches=12, max_fetches=15),
        extractor_fn=fake_extract,
    )
    res = await agent.run("Crestline Horizon", locality="Sunridge", city="Bayview", builder="Crestline Homes")

    assert res["ignored_irrelevant_count"] >= 1
    assert not any(s["domain"] == "unrelated-city.example" for s in res["sources_checked"])
    ef = res["extracted_fields"]
    assert ef["address"]["value"] == "Plot 44 Harbour Road, Sunridge"
    assert verify_quote_in_text(ef["address"]["quote"], BUILDER_HTML)
    assert ef["rera_id"]["value"] == "BAY-RERA-2026-0042"
    assert ef["possession_date"]["value"] == "Dec 2028"
    # Conflicting unit counts (320 vs 340) preserved as alternatives
    assert "total_units" in res["conflicts"]
    assert len(res["conflicts"]["total_units"]) == 2
    assert all(f.get("value") != 999 for f in ef.values())
    # Bare date ("mentioned in 2024") stays unlabelled
    assert _is_date_confirmed_in_quote("mentioned in 2024", False) is False


@pytest.mark.anyio
async def test_early_stop_when_all_sources_blocked(monkeypatch):
    monkeypatch.setattr(
        "app.services.agent.runner.get_domain_policy",
        lambda url: {"domain": "blocked.example", "policy": "blocked"},
    )

    class _BlockedSearch:
        async def search(self, query: str, **kwargs):
            return [
                SearchResult(
                    url="https://blocked.example/crestline-horizon-sunridge",
                    canonical_url="https://blocked.example/crestline-horizon-sunridge",
                    domain="blocked.example",
                    title="Crestline Horizon Sunridge",
                    snippet="Crestline Horizon Sunridge Bayview",
                    tier="portal",
                    tier_rank=2,
                )
            ]

    agent = PropertyResearchAgent(search_provider=_BlockedSearch(), budget=JobBudgetTracker(max_searches=12, max_fetches=15))
    res = await agent.run("Crestline Horizon", locality="Sunridge", city="Bayview")
    assert res["status"] == "empty_read"
    assert res["empty_read_state"] is True
    assert res["stop_reason"] == "all_sources_blocked_or_unreviewed"
