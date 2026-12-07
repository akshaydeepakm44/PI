"""
SearchProvider interface and SearXNG implementation.
Note: SearXNG is internal-only and forwards queries to third-party search engines whose terms apply;
production deployments may replace SearXNGSearchProvider with a licensed search API via SearchProvider.
"""
import hashlib
import json
import os
import re
import time
from abc import ABC, abstractmethod
from dataclasses import dataclass
from typing import Any, Dict, List, Optional, Tuple
from urllib.parse import parse_qsl, unquote, urlencode, urlparse, urlunparse

import httpx
import tldextract
from bs4 import BeautifulSoup

from app.config import settings
from app.services.circuit_breaker import circuit_breaker

POLICY_PATH = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "config", "source_policy.json")
_TLD_EXTRACTOR = tldextract.TLDExtract(suffix_list_urls=())


def extract_domain_and_host(url: str) -> Tuple[str, str]:
    """
    Extract (registered_domain, host) using offline tldextract suffix list.
    Handles uppercase hosts, multi-level TLDs (.co.in, .in), and subdomains.
    Returns ("", host) if no valid registered domain can be extracted.
    """
    raw = (url or "").strip()
    if not raw:
        return "", ""
    if "://" not in raw:
        raw = "https://" + raw
    parsed = urlparse(raw)
    host = (parsed.hostname or "").strip().rstrip(".").lower()
    if not host or "." not in host:
        return "", host
    ext = _TLD_EXTRACTOR(host)
    reg = (getattr(ext, "top_domain_under_public_suffix", "") or "").lower()
    if not reg and ext.domain and ext.suffix:
        reg = f"{ext.domain}.{ext.suffix}".lower()
    elif not reg and ext.domain and "." in host:
        reg = host
    return reg, host

TRACKING_PARAMS = {
    "utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content",
    "fbclid", "gclid", "mc_cid", "mc_eid", "ref", "source", "yclid",
}


def load_source_policy() -> Dict[str, Any]:
    with open(POLICY_PATH, "r", encoding="utf-8") as f:
        return json.load(f)


def canonicalize_url(raw_url: str) -> str:
    parsed = urlparse((raw_url or "").strip())
    if not parsed.scheme or not parsed.netloc:
        return raw_url
    q = [(k, v) for k, v in parse_qsl(parsed.query, keep_blank_values=True) if k.lower() not in TRACKING_PARAMS and not k.lower().startswith("utm_")]
    clean_path = parsed.path.rstrip("/") or "/"
    return urlunparse((parsed.scheme.lower(), parsed.netloc.lower(), clean_path, parsed.params, urlencode(q), ""))


_BUILDER_GENERIC_WORDS = {
    "builders", "builder", "developers", "developer", "constructions", "construction",
    "homes", "housing", "infra", "infratech", "properties", "property", "realty",
    "group", "projects", "estates", "ventures", "india", "limited", "ltd", "pvt",
}


def _domain_matches_builder(domain: str, host: str, builder_name: Optional[str]) -> bool:
    if not builder_name:
        return False
    tokens = [
        t for t in re.findall(r"[a-z0-9]+", builder_name.lower())
        if len(t) >= 3 and t not in _BUILDER_GENERIC_WORDS
    ]
    if not tokens:
        return False
    target = f"{domain} {host}".lower()
    return any(tok in target for tok in tokens)


def classify_domain_tier(
    url: str,
    builder_domain: Optional[str] = None,
    policy: Optional[Dict[str, Any]] = None,
    builder_name: Optional[str] = None,
) -> str:
    pol = policy or load_source_policy()
    domain, host = extract_domain_and_host(url)
    if not domain:
        return "other"

    for deny in pol.get("deny_domains", []):
        if host == deny or host.endswith("." + deny) or domain == deny:
            return "ignored"

    for off in pol.get("official_domains", []):
        if host == off or host.endswith("." + off) or domain == off:
            return "official"
    for ra in pol.get("rating_agency_domains", []):
        if host == ra or host.endswith("." + ra) or domain == ra:
            return "rating_agency"
    for nw in pol.get("news_domains", []):
        if host == nw or host.endswith("." + nw) or domain == nw:
            return "news"
    if builder_domain and (host == builder_domain or host.endswith("." + builder_domain) or domain == builder_domain):
        return "builder"
    if _domain_matches_builder(domain, host, builder_name):
        return "builder"
    for pt in pol.get("portal_domains", []):
        if host == pt or host.endswith("." + pt) or domain == pt:
            return "portal"
    for cm in pol.get("community_domains", []):
        if host == cm or host.endswith("." + cm) or domain == cm:
            return "community"
    for ref in pol.get("reference_domains", []):
        if host == ref or host.endswith("." + ref) or domain == ref:
            return "reference"
    return "other"


def get_domain_policy(url: str, policy: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    """
    Return domain policy dict:
    {"domain": str, "host": str, "policy": "allow"|"user_content_only"|"blocked"|"error", "terms_checked_date": str|None, "reviewed_by": str|None, "notes": str}
    """
    pol = policy or load_source_policy()
    domain, host = extract_domain_and_host(url)
    if not domain:
        return {
            "domain": "",
            "host": host,
            "policy": "error",
            "terms_checked_date": None,
            "reviewed_by": None,
            "notes": "Empty or invalid domain.",
        }

    for deny in pol.get("deny_domains", []):
        if host == deny or host.endswith("." + deny) or domain == deny:
            return {
                "domain": domain,
                "host": host,
                "policy": "blocked",
                "terms_checked_date": None,
                "reviewed_by": "policy_default",
                "notes": "Domain is in deny_domains.",
            }

    domain_policies = pol.get("domain_policies", {})
    for candidate in (host, domain):
        if candidate and candidate in domain_policies:
            entry = domain_policies[candidate]
            return {
                "domain": domain,
                "host": host,
                "policy": entry.get("policy", "user_content_only"),
                "terms_checked_date": entry.get("terms_checked_date"),
                "reviewed_by": entry.get("reviewed_by"),
                "notes": entry.get("notes", ""),
            }

    for pt in pol.get("portal_domains", []):
        if host == pt or host.endswith("." + pt) or domain == pt:
            return {
                "domain": domain,
                "host": host,
                "policy": "user_content_only",
                "terms_checked_date": None,
                "reviewed_by": None,
                "notes": "Portal domain defaults to user_content_only until human confirms permission or licensed data access.",
            }

    return {
        "domain": domain,
        "host": host,
        "policy": "user_content_only",
        "terms_checked_date": None,
        "reviewed_by": None,
        "notes": "Unknown domain defaults to user_content_only until a human reviews its terms and robots rules.",
    }


@dataclass
class SearchResult:
    url: str
    canonical_url: str
    domain: str
    title: str
    snippet: str
    tier: str
    tier_rank: int
    published_date: Optional[str] = None
    engine: Optional[str] = None
    content_hash: str = ""
    host: str = ""


class SearchProvider(ABC):
    @abstractmethod
    async def search(
        self,
        query: str,
        categories: Optional[List[str]] = None,
        time_range: Optional[str] = None,
        language: str = "en",
        max_results: int = 10,
        builder_domain: Optional[str] = None,
    ) -> List[SearchResult]:
        raise NotImplementedError


# 24h in-memory cache keyed by normalized query+categories+time_range+language
_SEARCH_CACHE: Dict[str, tuple] = {}
SEARCH_CACHE_TTL_SECONDS = 86400


class SearXNGSearchProvider(SearchProvider):
    """Calls internal SearXNG /search?format=json with normalization, deduplication, and tier policy."""

    def __init__(self, base_url: Optional[str] = None, timeout_seconds: float = 5.0):
        self.base_url = (base_url if base_url is not None else settings.SEARXNG_URL).rstrip("/")
        self.timeout_seconds = timeout_seconds

    def parse_results(
        self,
        raw_results: List[Dict[str, Any]],
        max_results: int = 10,
        builder_domain: Optional[str] = None,
        builder_name: Optional[str] = None,
    ) -> List[SearchResult]:
        policy = load_source_policy()
        tiers_map = policy.get("tiers", {})
        seen_urls = set()
        seen_hashes = set()
        parsed: List[SearchResult] = []

        for item in raw_results:
            raw_url = item.get("url") or ""
            if not raw_url.startswith(("http://", "https://")):
                continue
            canon = canonicalize_url(raw_url)
            if canon in seen_urls:
                continue
            tier = classify_domain_tier(canon, builder_domain=builder_domain, policy=policy, builder_name=builder_name)
            if tier == "ignored":
                continue

            title = (item.get("title") or "").strip()[:300]
            snippet = (item.get("content") or item.get("snippet") or "").strip()[:500]
            c_hash = hashlib.sha256(f"{title.lower()}|{snippet.lower()[:160]}".encode("utf-8")).hexdigest()[:16]
            if c_hash in seen_hashes and snippet:
                continue

            seen_urls.add(canon)
            seen_hashes.add(c_hash)
            dom, host = extract_domain_and_host(canon)
            if not dom:
                continue
            parsed.append(
                SearchResult(
                    url=raw_url,
                    canonical_url=canon,
                    domain=dom,
                    host=host,
                    title=title,
                    snippet=snippet,
                    tier=tier,
                    tier_rank=int(tiers_map.get(tier, 1)),
                    published_date=item.get("publishedDate") or item.get("pubdate"),
                    engine=item.get("engine"),
                    content_hash=c_hash,
                )
            )

        parsed.sort(key=lambda r: r.tier_rank, reverse=True)
        return parsed[:max_results]

    async def search(
        self,
        query: str,
        categories: Optional[List[str]] = None,
        time_range: Optional[str] = None,
        language: str = "en",
        max_results: int = 10,
        builder_domain: Optional[str] = None,
    ) -> List[SearchResult]:
        if not self.base_url:
            raise RuntimeError("SEARXNG_URL is not configured")
        if circuit_breaker.is_open("searxng"):
            raise RuntimeError("SearXNG circuit breaker open")

        cats = ",".join(categories or ["general"])
        cache_key = hashlib.sha256(f"{query.strip().lower()}|{cats}|{time_range or ''}|{language}".encode("utf-8")).hexdigest()
        now = time.time()
        cached = _SEARCH_CACHE.get(cache_key)
        if cached and (now - cached[0]) < SEARCH_CACHE_TTL_SECONDS:
            return cached[1][:max_results]

        params: Dict[str, Any] = {
            "q": query.strip()[:250],
            "format": "json",
            "categories": cats,
            "language": language or "en",
        }
        if time_range:
            params["time_range"] = time_range

        try:
            async with httpx.AsyncClient(timeout=self.timeout_seconds) as client:
                resp = await client.get(f"{self.base_url}/search", params=params)
                resp.raise_for_status()
                data = resp.json()
            circuit_breaker.record_success("searxng")
        except Exception as exc:
            circuit_breaker.record_failure("searxng")
            raise RuntimeError(f"SearXNG search failed: {exc}") from exc

        results = self.parse_results(data.get("results", []), max_results=max_results, builder_domain=builder_domain)
        _SEARCH_CACHE[cache_key] = (now, results)
        return results


class JobBudgetTracker:
    """Tracks per-job search, fetch, and LLM cost budgets."""

    def __init__(
        self,
        max_searches: Optional[int] = None,
        max_fetches: Optional[int] = None,
    ):
        self.max_searches = max_searches if max_searches is not None else int(settings.AGENT_MAX_SEARCHES_PER_JOB)
        self.max_fetches = max_fetches if max_fetches is not None else int(settings.AGENT_MAX_FETCHES_PER_JOB)
        self.searches_used: int = 0
        self.fetches_used: int = 0
        self.cost_usd: float = 0.0

    def can_search(self) -> bool:
        return self.searches_used < self.max_searches

    def can_fetch(self) -> bool:
        return self.fetches_used < self.max_fetches

    def record_search(self, cost_usd: float = 0.0) -> None:
        self.searches_used += 1
        self.cost_usd = round(self.cost_usd + cost_usd, 6)

    def record_fetch(self, cost_usd: float = 0.0) -> None:
        self.fetches_used += 1
        self.cost_usd = round(self.cost_usd + cost_usd, 6)

    def summary(self) -> Dict[str, Any]:
        return {
            "searches_used": self.searches_used,
            "max_searches": self.max_searches,
            "fetches_used": self.fetches_used,
            "max_fetches": self.max_fetches,
            "cost_usd": self.cost_usd,
        }


class DeepSeekSearchProvider(SearchProvider):
    """Calls DeepSeek /v1/tools/search with need_content=False (snippets/URLs only)."""

    def __init__(
        self,
        api_key: Optional[str] = None,
        base_url: Optional[str] = None,
        timeout_seconds: Optional[float] = None,
        http_client: Optional[httpx.AsyncClient] = None,
    ):
        self.api_key = (api_key if api_key is not None else settings.DEEPSEEK_API_KEY).strip()
        self.base_url = (base_url if base_url is not None else settings.DEEPSEEK_BASE_URL).rstrip("/")
        self.timeout_seconds = float(timeout_seconds or settings.DEEPSEEK_TIMEOUT_SECONDS or 15.0)
        self.http_client = http_client

    def is_configured(self) -> bool:
        return bool(self.api_key)

    async def search(
        self,
        query: str,
        categories: Optional[List[str]] = None,
        time_range: Optional[str] = None,
        language: str = "en",
        max_results: int = 10,
        builder_domain: Optional[str] = None,
    ) -> List[SearchResult]:
        if not self.is_configured():
            raise RuntimeError("DEEPSEEK_API_KEY is not configured")
        if circuit_breaker.is_open("deepseek_search"):
            raise RuntimeError("DeepSeek search circuit breaker open")

        cats = ",".join(categories or ["general"])
        cache_key = hashlib.sha256(
            f"ds|{query.strip().lower()}|{cats}|{time_range or ''}|{language}".encode("utf-8")
        ).hexdigest()
        now = time.time()
        cached = _SEARCH_CACHE.get(cache_key)
        if cached and (now - cached[0]) < SEARCH_CACHE_TTL_SECONDS:
            return cached[1][:max_results]

        endpoint = f"{self.base_url}/tools/search"
        if not self.base_url.endswith("/v1") and "api.deepseek.com" not in self.base_url:
            endpoint = f"{self.base_url}/v1/tools/search"
        elif "api.deepseek.com" in self.base_url and not self.base_url.endswith("/v1"):
            endpoint = f"{self.base_url}/v1/tools/search"

        payload = {
            "query": query.strip()[:128],
            "count": max_results,
            "need_content": False,
        }
        headers = {
            "Authorization": f"Bearer {self.api_key}",
            "Content-Type": "application/json",
        }

        try:
            if self.http_client is not None:
                resp = await self.http_client.post(endpoint, json=payload, headers=headers)
            else:
                async with httpx.AsyncClient(timeout=self.timeout_seconds) as client:
                    resp = await client.post(endpoint, json=payload, headers=headers)
            resp.raise_for_status()
            data = resp.json()
            circuit_breaker.record_success("deepseek_search")
        except Exception as exc:
            circuit_breaker.record_failure("deepseek_search")
            raise RuntimeError(f"DeepSeek search failed: {exc}") from exc

        raw_items = data.get("results") or data.get("data") or []
        helper = SearXNGSearchProvider()
        results = helper.parse_results(
            raw_items,
            max_results=max_results,
            builder_domain=builder_domain,
            builder_name=kwargs.get("builder_name") if "kwargs" in locals() else None,
        )
        _SEARCH_CACHE[cache_key] = (now, results)
        return results


_PROVIDER_LOGS: List[Dict[str, Any]] = []


def get_provider_logs(limit: int = 50) -> List[Dict[str, Any]]:
    return list(_PROVIDER_LOGS[-limit:])


async def check_searxng_health(query: str = "MVV GV The Grand Madhurawada Visakhapatnam") -> Dict[str, Any]:
    """Run one test query against SearXNG and report unresponsive/errored engines."""
    base = (settings.SEARXNG_URL or "").rstrip("/")
    if not base:
        return {"healthy": False, "result_count": 0, "unresponsive_engines": [], "error": "SEARXNG_URL not configured"}
    try:
        async with httpx.AsyncClient(timeout=8.0) as client:
            resp = await client.get(f"{base}/search", params={"q": query, "format": "json", "language": "en"})
            resp.raise_for_status()
            data = resp.json()
        results = data.get("results") or []
        unresponsive = data.get("unresponsive_engines") or []
        return {
            "healthy": len(results) > 0,
            "result_count": len(results),
            "unresponsive_engines": unresponsive,
            "error": None if len(results) > 0 else "zero_results",
        }
    except Exception as exc:
        return {
            "healthy": False,
            "result_count": 0,
            "unresponsive_engines": [],
            "error": type(exc).__name__,
        }


class CompositeSearchProvider(SearchProvider):
    """
    Primary DeepSeekSearchProvider (with need_content=False) and SearXNGSearchProvider fallback.
    Enforces per-job search budget and logs per-provider call outcomes (names, counts, error classes).
    """

    def __init__(
        self,
        primary: Optional[SearchProvider] = None,
        fallback: Optional[SearchProvider] = None,
        budget: Optional[JobBudgetTracker] = None,
    ):
        self.primary = primary or DeepSeekSearchProvider()
        self.fallback = fallback or SearXNGSearchProvider()
        self.budget = budget
        self.provider_status: List[Dict[str, Any]] = []

    def _log_provider(self, provider_name: str, result_count: int, error_class: Optional[str] = None) -> None:
        entry = {
            "provider": provider_name,
            "result_count": result_count,
            "error_class": error_class,
            "ts": int(time.time()),
        }
        self.provider_status.append(entry)
        _PROVIDER_LOGS.append(entry)
        if len(_PROVIDER_LOGS) > 200:
            del _PROVIDER_LOGS[:-200]

    async def search(
        self,
        query: str,
        categories: Optional[List[str]] = None,
        time_range: Optional[str] = None,
        language: str = "en",
        max_results: int = 10,
        builder_domain: Optional[str] = None,
    ) -> List[SearchResult]:
        if self.budget is not None and not self.budget.can_search():
            raise RuntimeError("not_searched_budget: search budget exhausted for job")

        last_err: Optional[Exception] = None
        if getattr(self.primary, "is_configured", lambda: True)():
            p_name = type(self.primary).__name__
            try:
                res = await self.primary.search(
                    query,
                    categories=categories,
                    time_range=time_range,
                    language=language,
                    max_results=max_results,
                    builder_domain=builder_domain,
                )
                self._log_provider(p_name, len(res), None if res else "zero_results")
                if res:
                    if self.budget is not None:
                        self.budget.record_search()
                    return res
            except Exception as exc:
                last_err = exc
                self._log_provider(p_name, 0, type(exc).__name__)

        f_name = type(self.fallback).__name__
        try:
            res = await self.fallback.search(
                query,
                categories=categories,
                time_range=time_range,
                language=language,
                max_results=max_results,
                builder_domain=builder_domain,
            )
            self._log_provider(f_name, len(res), None if res else "zero_results")
            if self.budget is not None:
                self.budget.record_search()
            return res
        except Exception as exc:
            self._log_provider(f_name, 0, type(exc).__name__)
            if last_err is not None:
                raise RuntimeError(f"Web search is not available right now (primary: {type(last_err).__name__}; fallback: {type(exc).__name__})") from exc
            raise RuntimeError(f"Web search is not available right now ({type(exc).__name__})") from exc
