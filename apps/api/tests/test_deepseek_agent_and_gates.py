import json
import pytest
import httpx
from pydantic import BaseModel

from app.config import settings
from app.services.circuit_breaker import circuit_breaker
from app.services.fields_catalogue import (
    build_coverage_report,
    load_fields_catalogue,
    plan_queries_for_gaps,
)
from app.services.llm.deepseek_client import (
    DeepSeekClient,
    DeepSeekEgressBlockedError,
    DeepSeekError,
    DeepSeekPaymentRequiredError,
    DeepSeekUnavailableError,
    JobUsage,
    enforce_egress_policy,
    get_admin_alerts,
)
from app.services.web_fetcher import (
    CompositePageFetcher,
    DeepSeekPageFetcher,
    FetchResult,
    SsrSafePageFetcher,
)
from app.services.web_search import (
    CompositeSearchProvider,
    DeepSeekSearchProvider,
    JobBudgetTracker,
    SearchResult,
)
from app.services.agent.runner import PropertyResearchAgent


class _SampleSchema(BaseModel):
    project_name: str
    total_units: int


def _reset_cb():
    circuit_breaker._states.clear() if hasattr(circuit_breaker, "_states") else None


@pytest.mark.anyio
async def test_deepseek_missing_key_raises_unavailable(monkeypatch):
    _reset_cb()
    monkeypatch.setattr(settings, "DEEPSEEK_API_KEY", "")
    client = DeepSeekClient(api_key="")
    with pytest.raises(DeepSeekUnavailableError, match="Web analysis is not available yet"):
        await client.chat([{"role": "user", "content": "hi"}])


@pytest.mark.anyio
async def test_deepseek_retries_429_and_repairs_json(monkeypatch):
    _reset_cb()
    monkeypatch.setattr(settings, "DEEPSEEK_MAX_RETRIES", 2)
    calls = 0

    def handler(request: httpx.Request) -> httpx.Response:
        nonlocal calls
        calls += 1
        if calls == 1:
            return httpx.Response(429, json={"error": "rate limit"})
        if calls == 2:
            return httpx.Response(200, json={
                "choices": [{"message": {"content": "not valid json"}}],
                "usage": {"prompt_tokens": 10, "completion_tokens": 5},
            })
        return httpx.Response(200, json={
            "choices": [{"message": {"content": json.dumps({"project_name": "MVV Grand", "total_units": 120})}}],
            "usage": {"prompt_tokens": 20, "completion_tokens": 10, "prompt_tokens_details": {"cached_tokens": 5}},
        })

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as hc:
        client = DeepSeekClient(api_key="sk-test-fake", base_url="https://api.deepseek.com/v1", http_client=hc)
        usage = JobUsage()
        res = await client.chat(
            [{"role": "user", "content": "extract"}],
            json_mode=True,
            schema_cls=_SampleSchema,
            usage_tracker=usage,
        )
    assert res["parsed"]["project_name"] == "MVV Grand"
    assert res["parsed"]["total_units"] == 120
    assert calls == 3
    assert usage.calls == 2
    assert usage.cost_usd > 0


@pytest.mark.anyio
async def test_deepseek_402_stops_and_alerts_admin(monkeypatch):
    _reset_cb()
    before = len(get_admin_alerts())

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(402, json={"error": "payment required"})

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as hc:
        client = DeepSeekClient(api_key="sk-test-fake", base_url="https://api.deepseek.com/v1", http_client=hc)
        with pytest.raises(DeepSeekPaymentRequiredError):
            await client.chat([{"role": "user", "content": "hello"}])
    assert len(get_admin_alerts()) > before


@pytest.mark.anyio
async def test_deepseek_400_does_not_retry(monkeypatch):
    _reset_cb()
    monkeypatch.setattr(settings, "DEEPSEEK_MAX_RETRIES", 3)
    calls = 0

    def handler(request: httpx.Request) -> httpx.Response:
        nonlocal calls
        calls += 1
        return httpx.Response(400, json={"error": "bad request"})

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as hc:
        client = DeepSeekClient(api_key="sk-test-fake", base_url="https://api.deepseek.com/v1", http_client=hc)
        with pytest.raises(DeepSeekError, match="400"):
            await client.chat([{"role": "user", "content": "hello"}])
    assert calls == 1


def test_egress_policy_blocks_pii_and_unconsented_docs(monkeypatch):
    for bad in ("owner_name: John", "pan_number ABCDE1234F", "user_profile: data", "sk-1234567890abcdefghij"):
        with pytest.raises(DeepSeekEgressBlockedError):
            enforce_egress_policy([{"role": "user", "content": bad}])

    monkeypatch.setattr(settings, "PRIVATE_DOCS_TO_LLM", False)
    with pytest.raises(DeepSeekEgressBlockedError):
        enforce_egress_policy(
            [{"role": "user", "content": "clean project text"}],
            is_private_document=True,
            builder_consented=True,
        )

    monkeypatch.setattr(settings, "PRIVATE_DOCS_TO_LLM", True)
    with pytest.raises(DeepSeekEgressBlockedError):
        enforce_egress_policy(
            [{"role": "user", "content": "clean project text"}],
            is_private_document=True,
            builder_consented=False,
        )

    enforce_egress_policy(
        [{"role": "user", "content": "clean project text"}],
        is_private_document=True,
        builder_consented=True,
    )


@pytest.mark.anyio
async def test_search_provider_sets_need_content_false():
    seen_payloads = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen_payloads.append(json.loads(request.content.decode("utf-8")))
        return httpx.Response(200, json={
            "results": [
                {"url": "https://rera.ap.gov.in/project/mvv", "title": "MVV Grand", "content": "Madhurawada"},
            ]
        })

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as hc:
        provider = DeepSeekSearchProvider(api_key="sk-test-fake", base_url="https://api.deepseek.com/v1", http_client=hc)
        res = await provider.search('"MVV Grand" Madhurawada')
    assert len(seen_payloads) == 1
    assert seen_payloads[0]["need_content"] is False
    assert len(res) == 1


@pytest.mark.anyio
async def test_fetcher_blocks_non_allow_and_never_retries_404(monkeypatch):
    # Non-allow domain must never hit HTTP
    called = 0

    def handler(request: httpx.Request) -> httpx.Response:
        nonlocal called
        called += 1
        return httpx.Response(404, json={"detail": "not found"})

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as hc:
        ds_fetch = DeepSeekPageFetcher(api_key="sk-test-fake", base_url="https://api.deepseek.com/v1", http_client=hc)
        fallback_called = False

        class _FailIfCalledFallback(SsrSafePageFetcher):
            async def fetch(self, url: str) -> FetchResult:
                nonlocal fallback_called
                fallback_called = True
                return FetchResult(ok=True, final_url=url, text="mirror")

        comp = CompositePageFetcher(primary=ds_fetch, fallback=_FailIfCalledFallback())
        # Non-allow domain (99acres.com) -> blocked before HTTP
        r1 = await comp.fetch("https://www.99acres.com/some-project")
        assert not r1.ok
        assert r1.blocked_reason and r1.blocked_reason.startswith("domain_policy_")
        assert called == 0

        # Allow domain returning 404 -> must NEVER retry via fallback/mirror
        monkeypatch.setattr(
            "app.services.web_fetcher.get_domain_policy",
            lambda url: {"domain": "rera.ap.gov.in", "policy": "allow"},
        )
        r2 = await comp.fetch("https://rera.ap.gov.in/missing-page")
        assert not r2.ok
        assert r2.status_code == 404
        assert fallback_called is False


def test_fields_catalogue_16_groups_and_coverage_states():
    cat = load_fields_catalogue()
    assert len(cat["groups"]) == 16
    queries = plan_queries_for_gaps("MVV Grand", "Madhurawada", "Visakhapatnam", missing_keys=["rera_id", "possession_date"])
    assert len(queries) == 2
    assert all("location" not in q.lower() and "map" not in q.lower() for q in queries)

    cov = build_coverage_report(
        extracted_fields={"project_name": {"value": "MVV Grand", "source_domain": "rera.ap.gov.in", "quote": "MVV Grand"}},
        conflicts={"possession_date": [{"value": "Dec 2026", "source_domain": "a.in"}, {"value": "Mar 2027", "source_domain": "b.in"}]},
        budget_exhausted=True,
        blocked_domains=["99acres.com"],
        searched_groups=["identity", "status_timeline"],
    )
    assert cov["summary_label"] == "Core: 2 of 12"
    statuses = {f["status"] for g in cov["groups"] for f in g["fields"]}
    assert "found" in statuses
    assert "conflict" in statuses
    assert "not_searched_yet" in statuses


@pytest.mark.anyio
async def test_agent_loop_check_and_repair_cases(monkeypatch):
    # Allow rera.ap.gov.in and builder.com; keep portal.com non-allow
    def fake_policy(url: str, policy=None):
        if "rera.ap.gov.in" in url:
            return {"domain": "rera.ap.gov.in", "policy": "allow"}
        if "builder.com" in url:
            return {"domain": "builder.com", "policy": "allow"}
        return {"domain": "portal.com", "policy": "user_content_only"}

    monkeypatch.setattr("app.services.agent.runner.get_domain_policy", fake_policy)

    # Case (a),(b),(c),(d),(g): off-project skipped, unverified quote stripped, conflict preserved, portal skipped, repair fills gap
    class _MockSearch:
        def __init__(self):
            self.calls = 0

        async def search(self, query: str, **kwargs):
            self.calls += 1
            if self.calls == 1:
                return [
                    SearchResult(
                        url="https://portal.com/mvv-grand-madhurawada",
                        canonical_url="https://portal.com/mvv-grand-madhurawada",
                        domain="portal.com",
                        title="MVV Grand Madhurawada",
                        snippet="MVV Grand in Madhurawada",
                        tier="portal",
                        tier_rank=2,
                    ),
                    SearchResult(
                        url="https://rera.ap.gov.in/mvv-grand",
                        canonical_url="https://rera.ap.gov.in/mvv-grand",
                        domain="rera.ap.gov.in",
                        title="MVV Grand Madhurawada",
                        snippet="MVV Grand Madhurawada RERA",
                        tier="official",
                        tier_rank=6,
                    ),
                    SearchResult(
                        url="https://builder.com/strasbourg-hotel",
                        canonical_url="https://builder.com/strasbourg-hotel",
                        domain="builder.com",
                        title="Strasbourg Hotel",
                        snippet="Unrelated page",
                        tier="builder",
                        tier_rank=4,
                    ),
                ]
            return [
                SearchResult(
                    url="https://builder.com/mvv-grand-madhurawada",
                    canonical_url="https://builder.com/mvv-grand-madhurawada",
                    domain="builder.com",
                    title="MVV Grand Madhurawada",
                    snippet="MVV Grand Madhurawada specs",
                    tier="builder",
                    tier_rank=4,
                )
            ]

    class _MockFetcher:
        async def fetch(self, url: str) -> FetchResult:
            if "rera.ap.gov.in" in url:
                return FetchResult(
                    ok=True,
                    final_url=url,
                    status_code=200,
                    text="MVV Grand Madhurawada Visakhapatnam RERA ID P03280001234 possession Dec 2026.",
                )
            return FetchResult(
                ok=True,
                final_url=url,
                status_code=200,
                text="MVV Grand Madhurawada Visakhapatnam by MVV Builders possession Mar 2027 4 towers 240 units.",
            )

    async def fake_extract(url, text, proj, loc, city, missing):
        if "rera.ap.gov.in" in url:
            return {
                "project_name": {"value": "MVV Grand", "quote": "MVV Grand Madhurawada"},
                "rera_id": {"value": "P03280001234", "quote": "P03280001234"},
                "possession_date": {"value": "Dec 2026", "quote": "Dec 2026"},
                # Unverified quote -> CHECK must strip this!
                "total_towers": {"value": 99, "quote": "99 imaginary towers"},
            }
        return {
            "builder_name": {"value": "MVV Builders", "quote": "MVV Builders"},
            "possession_date": {"value": "Mar 2027", "quote": "Mar 2027"},
            "total_towers": {"value": 4, "quote": "4 towers"},
            "total_units": {"value": 240, "quote": "240 units"},
        }

    budget = JobBudgetTracker(max_searches=10, max_fetches=10)
    agent = PropertyResearchAgent(
        search_provider=_MockSearch(),
        page_fetcher=_MockFetcher(),
        budget=budget,
        extractor_fn=fake_extract,
    )
    res = await agent.run("MVV Grand", locality="Madhurawada", city="Visakhapatnam")

    assert res["status"] == "completed"
    assert res["ignored_irrelevant_count"] >= 1
    assert "portal.com" in res["coverage"]["waiting_review_domains"]
    assert res["extracted_fields"]["rera_id"]["value"] == "P03280001234"
    # Official tier beats builder on possession_date, and conflict is preserved
    assert "possession_date" in res["conflicts"]
    assert res["extracted_fields"]["total_towers"]["value"] == 4
    assert any(t["phase"] == "CHECK" for t in res["trace"])
    assert any(t["phase"] == "REPAIR" for t in res["trace"])
    assert res["trace"][-1]["phase"] == "REPORT"


@pytest.mark.anyio
async def test_agent_stops_on_budget_and_stall():
    class _EmptySearch:
        async def search(self, query: str, **kwargs):
            return []

    # Stall stop
    agent_stall = PropertyResearchAgent(
        search_provider=_EmptySearch(),
        budget=JobBudgetTracker(max_searches=12, max_fetches=15),
    )
    res_stall = await agent_stall.run("MVV Grand", locality="Madhurawada", city="Visakhapatnam")
    assert res_stall["stop_reason"] == "stalled_no_new_facts"

    # Budget stop
    shared_budget = JobBudgetTracker(max_searches=1, max_fetches=1)
    agent_budget = PropertyResearchAgent(
        search_provider=CompositeSearchProvider(primary=_EmptySearch(), fallback=_EmptySearch(), budget=shared_budget),
        budget=shared_budget,
    )
    res_budget = await agent_budget.run("MVV Grand", locality="Madhurawada", city="Visakhapatnam")
    assert res_budget["stop_reason"] == "budget_exhausted"
    assert res_budget["coverage"]["budget_exhausted"] is True


def test_search_sources_endpoint_uses_agent_and_reports_unavailable(monkeypatch, buyer_headers):
    from fastapi.testclient import TestClient
    from app.main import app

    called = {"agent": False}

    async def fake_run(self, **kwargs):
        called["agent"] = True
        return {
            "status": "search_unavailable",
            "message": "Web search is not available right now",
            "queries_run": ['"MVV Grand" Madhurawada'],
            "provider_status": [{"provider": "DeepSeekSearchProvider", "result_count": 0, "error_class": "ConnectError"}],
            "sources_checked": [],
            "extracted_fields": {},
            "conflicts": {},
            "coverage": build_coverage_report({}),
            "trace": [],
            "elapsed_seconds": 0.05,
        }

    monkeypatch.setattr("app.services.agent.runner.PropertyResearchAgent.run", fake_run)
    client = TestClient(app)
    resp = client.post(
        "/api/v1/property-analysis/search-sources",
        headers=buyer_headers,
        json={"project_name": "MVV Grand", "locality": "Madhurawada", "city": "Visakhapatnam"},
    )
    assert resp.status_code == 200
    body = resp.json()
    assert called["agent"] is True
    assert body["status"] == "search_unavailable"
    assert body["message"] == "Web search is not available right now"


@pytest.mark.anyio
async def test_reference_tier_never_fills_project_fields(monkeypatch):
    monkeypatch.setattr(
        "app.services.agent.runner.get_domain_policy",
        lambda url: {"domain": "en.wikipedia.org", "policy": "allow"},
    )

    class _WikiSearch:
        async def search(self, query: str, **kwargs):
            return [
                SearchResult(
                    url="https://en.wikipedia.org/wiki/MVV_Grand_Madhurawada",
                    canonical_url="https://en.wikipedia.org/wiki/MVV_Grand_Madhurawada",
                    domain="en.wikipedia.org",
                    title="MVV Grand Madhurawada",
                    snippet="MVV Grand in Madhurawada Visakhapatnam",
                    tier="reference",
                    tier_rank=1,
                )
            ]

    agent = PropertyResearchAgent(search_provider=_WikiSearch())
    res = await agent.run("MVV Grand", locality="Madhurawada", city="Visakhapatnam")
    assert res["extracted_fields"] == {}
    assert any(s["reason"] == "reference/other tier not used for project fields" for s in res["sources_checked"])


def test_source_policy_no_unreviewed_allow_and_queue_present():
    from app.services.web_search import load_source_policy

    pol = load_source_policy()
    for dom, entry in pol.get("domain_policies", {}).items():
        if entry.get("policy") == "allow":
            assert entry.get("reviewed_by"), f"{dom} allow missing reviewed_by"
            assert entry.get("terms_url"), f"{dom} allow missing terms_url"
    queued = {x["domain"] for x in pol.get("pending_review_queue", [])}
    assert {"rera.ap.gov.in", "mvvbuilders.com", "crisil.com", "icra.in", "careratings.com"}.issubset(queued)
