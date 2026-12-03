import asyncio
import json
from types import SimpleNamespace

import pytest

from app.config import settings
from app.routers.admin import DomainPolicyUpdateRequest, get_domain_review_queue, update_domain_policy
from app.routers.property_analysis import _run_searxng_allowed_crawl
from app.services.web_extractor import (
    builder_quote_is_valid,
    extract_listing_fields,
    is_page_relevant,
    is_result_relevant,
    value_matches_quote,
)
from app.services.web_fetcher import FetchResult
from app.services.web_search import (
    SearchResult,
    SearXNGSearchProvider,
    classify_domain_tier,
    extract_domain_and_host,
    get_domain_policy,
)


def test_domain_parsing_cases_and_empty_domain():
    cases = [
        ("https://www1.example-portal.com/path", ("example-portal.com", "www1.example-portal.com")),
        ("https://image.example-docs.com/s/abc", ("example-docs.com", "image.example-docs.com")),
        ("https://sub.example.co.in/x", ("example.co.in", "sub.example.co.in")),
        ("https://example.in/page", ("example.in", "example.in")),
        ("HTTPS://SUB.EXAMPLE-NEWS.COM/Article", ("example-news.com", "sub.example-news.com")),
    ]
    for url, expected in cases:
        assert extract_domain_and_host(url) == expected

    empty_pol = get_domain_policy("not-a-domain")
    assert empty_pol["domain"] == ""
    assert empty_pol["policy"] == "error"


def test_tier_classification_no_portal_default():
    assert classify_domain_tier("https://en.wikipedia.org/wiki/Something") == "reference"
    assert classify_domain_tier("https://www.crisil.com/rating") == "rating_agency"
    assert classify_domain_tier("https://www.thehindu.com/news") == "news"
    assert classify_domain_tier("https://unknown-blog.example.org/post") == "other"


def test_relevance_gate_drops_unrelated_results_and_page_gate(monkeypatch):
    assert is_result_relevant(
        "Strasbourg Cathedral Travel Guide",
        "Architecture and rock collecting in France",
        "https://en.wikipedia.org/wiki/Strasbourg",
        "Silveroak Crest",
        locality="Northridge",
        city="Crescentia",
    ) is False

    assert is_result_relevant(
        "Silveroak Crest Apartments in Northridge, Crescentia",
        "3 BHK homes by Silveroak Developers",
        "https://www.thehindu.com/silveroak-crest",
        "Silveroak Crest",
        locality="Northridge",
        city="Crescentia",
    ) is True

    unrelated_page = "Silveroak Crest is mentioned in passing, but this article is entirely about Oldtown Harbor and Southvale."
    assert is_page_relevant(unrelated_page, "Silveroak Crest", locality="Northridge", city="Crescentia") is False

    async def fake_fetch_safe_url(url: str):
        if "thehindu.com" in url:
            return FetchResult(
                ok=True,
                status_code=200,
                final_url=url,
                text="<html><body><p>" + ("Silveroak Crest is an unrelated travel story in Oldtown Harbor. " * 6) + "</p></body></html>",
            )
        return FetchResult(
            ok=True,
            status_code=200,
            final_url=url,
            text="<html><body><p>" + ("Silveroak Crest in Northridge, Crescentia is an encyclopedia note. " * 6) + "</p></body></html>",
        )

    async def fake_search(self, query: str, **kwargs):
        return [
            SearchResult(
                title="Strasbourg Cathedral",
                url="https://en.wikipedia.org/wiki/Strasbourg",
                canonical_url="https://en.wikipedia.org/wiki/Strasbourg",
                snippet="Rock collecting and supermarket in Strasbourg",
                domain="en.wikipedia.org",
                tier="reference",
                tier_rank=1,
            ),
            SearchResult(
                title="Silveroak Crest Northridge Crescentia",
                url="https://en.wikipedia.org/wiki/Silveroak_Crest",
                canonical_url="https://en.wikipedia.org/wiki/Silveroak_Crest",
                snippet="Encyclopedia entry for Silveroak Crest Northridge",
                domain="en.wikipedia.org",
                tier="reference",
                tier_rank=1,
            ),
            SearchResult(
                title="Silveroak Crest Northridge Crescentia",
                url="https://www.thehindu.com/silveroak-crest",
                canonical_url="https://www.thehindu.com/silveroak-crest",
                snippet="Silveroak Crest in Northridge Crescentia",
                domain="thehindu.com",
                tier="news",
                tier_rank=4,
            ),
            SearchResult(
                title="Silveroak Crest Northridge Crescentia Review",
                url="https://unreviewed-crestline.example/silveroak",
                canonical_url="https://unreviewed-crestline.example/silveroak",
                snippet="Silveroak Crest in Northridge Crescentia",
                domain="unreviewed-crestline.example",
                tier="other",
                tier_rank=1,
            ),
        ]

    from app.services.web_search import load_source_policy as _orig_load_policy

    def _test_policy():
        pol = dict(_orig_load_policy())
        dp = dict(pol.get("domain_policies") or {})
        dp["thehindu.com"] = {"policy": "allow", "reviewed_by": "test_fixture", "terms_url": "https://thehindu.com/terms"}
        dp["en.wikipedia.org"] = {"policy": "allow", "reviewed_by": "test_fixture", "terms_url": "https://en.wikipedia.org/terms"}
        dp["wikipedia.org"] = {"policy": "allow", "reviewed_by": "test_fixture", "terms_url": "https://wikipedia.org/terms"}
        pol["domain_policies"] = dp
        return pol

    monkeypatch.setattr("app.services.web_search.load_source_policy", _test_policy)
    monkeypatch.setattr(settings, "SEARXNG_URL", "http://searxng.internal:8080")
    monkeypatch.setattr(settings, "DEEPSEEK_API_KEY", "")
    monkeypatch.setattr("app.routers.property_analysis.fetch_safe_url", fake_fetch_safe_url)
    monkeypatch.setattr(SearXNGSearchProvider, "search", fake_search)

    res = asyncio.run(_run_searxng_allowed_crawl(
        ['"Silveroak Crest" Northridge Crescentia'],
        project_name="Silveroak Crest",
        locality="Northridge",
        city="Crescentia",
    ))

    assert res["ignored_count"] == 1
    assert "unreviewed-crestline.example" in res["waiting_review_domains"]
    reasons = {s["domain"]: s["reason"] for s in res["sources_checked"]}
    assert reasons.get("wikipedia.org") == "reference/other tier not used for project fields"
    assert reasons.get("thehindu.com") == "not about this project"
    assert res["has_any"] is False


def test_extraction_gates_reject_ionian_vs_bylonian_and_unlabelled_builder(monkeypatch):
    assert value_matches_quote("Ionian styles", "bylonian styles") is False
    assert builder_quote_is_valid("Ionian styles", "bylonian styles") is False
    assert builder_quote_is_valid("Silveroak Developers", "Developed by Silveroak Developers in Northridge") is True

    monkeypatch.setattr(settings, "DEEPSEEK_API_KEY", "sk-test-fake")
    monkeypatch.setattr(settings, "DEEPSEEK_MODEL_FAST", "deepseek-flash")

    class FakeResp:
        def raise_for_status(self):
            return None

        def json(self):
            return {
                "choices": [{
                    "message": {
                        "content": json.dumps({
                            "builder": {"value": "Ionian styles", "quote": "bylonian styles", "confidence": 0.9},
                            "possession_date": {"value": "2028", "quote": "since 2028", "label_in_quote": False, "confidence": 0.8},
                        })
                    }
                }]
            }

    class FakeClient:
        def __init__(self, *a, **kw):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *a):
            return False

        async def post(self, *a, **kw):
            return FakeResp()

    monkeypatch.setattr("app.services.web_extractor.httpx.AsyncClient", FakeClient)
    page = "The facade borrows from bylonian styles and has stood since 2028 in Northridge."
    fields = asyncio.run(extract_listing_fields(page))
    assert fields["builder"]["value"] is None
    assert fields["possession_date"]["value"] is None
