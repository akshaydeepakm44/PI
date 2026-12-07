import pytest

from app.services.agent.runner import PropertyResearchAgent
from app.services.fields_catalogue import (
    build_coverage_report,
    get_core_fields,
    get_extended_fields,
    get_important_fields,
)
from app.services.web_fetcher import FetchResult
from app.services.web_search import JobBudgetTracker, SearchResult, classify_domain_tier


def test_catalogue_priority_tiers_counts():
    assert len(get_core_fields()) == 12
    assert len(get_important_fields()) == 8
    assert len(get_extended_fields()) == 49


def test_builder_site_tier_classification():
    assert classify_domain_tier("https://www.silveroakbuilders.example/crest", builder_name="Silveroak Builders") == "builder"
    assert classify_domain_tier("https://randomsite.example/page", builder_name="Silveroak Builders") == "other"


def test_coverage_labels_and_never_blocked_on_unsearched():
    cov = build_coverage_report(
        extracted_fields={
            "project_name": {"value": "Silveroak Crest", "source_label": "from the link (not read from the page)"},
            "rera_id": {"value": "RERA-FICT-001", "source_domain": "rera.fict.gov.in", "quote": "RERA-FICT-001"},
        },
        blocked_domains=["blockedportal.example"],
        waiting_review_domains=[],
        searched_tiers=["core"],
        any_source_read=False,
    )
    assert cov["from_link_count"] == 1
    assert cov["tiers"]["core"]["total"] == 12
    assert cov["tiers"]["important"]["total"] == 8
    assert cov["tiers"]["extended"]["total"] == 49

    all_fields = [f for g in cov["groups"] for f in g["fields"]]
    by_key = {f["key"]: f for f in all_fields}
    assert by_key["project_name"]["status"] == "from_link"
    assert by_key["rera_id"]["status"] == "found"
    assert by_key["builder_name"]["status"] == "blocked_policy"
    assert "Blocked by site policy (blockedportal.example)" == by_key["builder_name"]["status_label"]
    # Extended / Important fields were NOT searched -> must be Not searched yet, NEVER Blocked
    assert by_key["launch_date"]["status"] == "not_searched_yet"
    assert by_key["launch_date"]["status_label"] == "Not searched yet"
    assert by_key["total_land_area_acres"]["status"] == "not_searched_yet"


@pytest.mark.anyio
async def test_agent_stops_early_when_all_sources_blocked_or_unreviewed(monkeypatch):
    def fake_policy(url: str, policy=None):
        if "blocked.example" in url:
            return {"domain": "blocked.example", "policy": "blocked"}
        return {"domain": "unreviewed.example", "policy": "user_content_only"}

    monkeypatch.setattr("app.services.agent.runner.get_domain_policy", fake_policy)

    class _Search:
        def __init__(self):
            self.calls = 0

        async def search(self, query: str, **kwargs):
            self.calls += 1
            return [
                SearchResult(
                    url="https://unreviewed.example/silveroak-crest-northridge",
                    canonical_url="https://unreviewed.example/silveroak-crest-northridge",
                    domain="unreviewed.example",
                    title="Silveroak Crest Northridge",
                    snippet="Silveroak Crest in Northridge Crescentia",
                    tier="builder",
                    tier_rank=3,
                ),
                SearchResult(
                    url="https://blocked.example/silveroak-crest-northridge",
                    canonical_url="https://blocked.example/silveroak-crest-northridge",
                    domain="blocked.example",
                    title="Silveroak Crest Northridge",
                    snippet="Silveroak Crest in Northridge Crescentia",
                    tier="portal",
                    tier_rank=2,
                ),
            ]

    s = _Search()
    agent = PropertyResearchAgent(search_provider=s, budget=JobBudgetTracker(max_searches=12, max_fetches=15))
    res = await agent.run("Silveroak Crest", locality="Northridge", city="Crescentia", builder="Silveroak Builders")

    assert res["status"] == "empty_read"
    assert res["empty_read_state"] is True
    assert res["stop_reason"] == "all_sources_blocked_or_unreviewed"
    assert len(res["what_you_can_do_now"]) == 3
    assert all(sc["date"] == "not read" for sc in res["sources_checked"])
    # Stopped after batch 1 without looping into repair rounds
    assert not any(t["phase"] == "REPAIR" for t in res["trace"])


@pytest.mark.anyio
async def test_agent_core_filled_vs_partly_filled(monkeypatch):
    monkeypatch.setattr(
        "app.services.agent.runner.get_domain_policy",
        lambda url: {"domain": "rera.fict.gov.in", "policy": "allow"},
    )

    class _Search:
        async def search(self, query: str, **kwargs):
            return [
                SearchResult(
                    url="https://rera.fict.gov.in/silveroak-crest",
                    canonical_url="https://rera.fict.gov.in/silveroak-crest",
                    domain="rera.fict.gov.in",
                    title="Silveroak Crest Northridge",
                    snippet="Silveroak Crest Northridge Crescentia",
                    tier="official",
                    tier_rank=5,
                )
            ]

    class _Fetcher:
        async def fetch(self, url: str) -> FetchResult:
            return FetchResult(
                ok=True,
                final_url=url,
                status_code=200,
                text=(
                    "Silveroak Crest by Silveroak Builders in Northridge, Crescentia, Plot 12 Main Road. "
                    "Price: Rs 95 L - 1.4 Cr, 2 & 3 BHK, 1450 sq ft super built-up, 180 units, "
                    "possession Dec 2027, RERA ID FICT-RERA-99, Under Construction."
                ),
            )

    async def extract_core(url, text, proj, loc, city, missing):
        return {
            "project_name": {"value": "Silveroak Crest", "quote": "Silveroak Crest"},
            "builder_name": {"value": "Silveroak Builders", "quote": "Silveroak Builders"},
            "locality": {"value": "Northridge", "quote": "Northridge"},
            "city": {"value": "Crescentia", "quote": "Crescentia"},
            "address": {"value": "Plot 12 Main Road", "quote": "Plot 12 Main Road"},
            "total_price_range_inr": {"value": "Rs 95 L - 1.4 Cr", "quote": "Rs 95 L - 1.4 Cr"},
            "bhk_types": {"value": ["2 BHK", "3 BHK"], "quote": "2 & 3 BHK"},
            "super_builtup_area_sqft_range": {"value": "1450 sq ft super built-up", "quote": "1450 sq ft super built-up"},
            "total_units": {"value": 180, "quote": "180 units"},
            "possession_date": {"value": "Dec 2027", "quote": "possession Dec 2027"},
            "rera_id": {"value": "FICT-RERA-99", "quote": "FICT-RERA-99"},
            "project_status": {"value": "Under Construction", "quote": "Under Construction"},
        }

    agent = PropertyResearchAgent(
        search_provider=_Search(),
        page_fetcher=_Fetcher(),
        budget=JobBudgetTracker(max_searches=12, max_fetches=15),
        extractor_fn=extract_core,
    )
    res = await agent.run("Silveroak Crest", locality="Northridge", city="Crescentia")
    assert res["status"] == "completed"
    assert res["coverage"]["tiers"]["core"]["filled"] == 12
    assert res["coverage"]["tiers"]["core"]["label"] == "Core: 12 of 12"
