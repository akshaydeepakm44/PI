"""
SearchProvider interface and SearXNG implementation.
Note: SearXNG is internal-only and forwards queries to third-party search engines whose terms apply;
production deployments may replace SearXNGSearchProvider with a licensed search API via SearchProvider.
"""
import hashlib
import json
import os
import time
from abc import ABC, abstractmethod
from dataclasses import dataclass
from typing import Any, Dict, List, Optional
from urllib.parse import parse_qsl, unquote, urlencode, urlparse, urlunparse

import httpx
import tldextract
from bs4 import BeautifulSoup

from app.config import settings
from app.services.circuit_breaker import circuit_breaker

POLICY_PATH = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "config", "source_policy.json")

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


def classify_domain_tier(url: str, builder_domain: Optional[str] = None, policy: Optional[Dict[str, Any]] = None) -> str:
    pol = policy or load_source_policy()
    ext = tldextract.extract(url)
    domain = f"{ext.domain}.{ext.suffix}".lower() if ext.suffix else ext.domain.lower()
    host = (urlparse(url).hostname or "").lower()

    for deny in pol.get("deny_domains", []):
        if host == deny or host.endswith("." + deny) or domain == deny:
            return "ignored"

    allow = pol.get("allow_domains", [])
    if allow and not any(host == a or host.endswith("." + a) or domain == a for a in allow):
        # Allow list configured and domain not in it -> still check official/news or mark ignored
        pass

    for off in pol.get("official_domains", []):
        if host == off or host.endswith("." + off) or domain == off:
            return "official"
    for nw in pol.get("news_domains", []):
        if host == nw or host.endswith("." + nw) or domain == nw:
            return "news"
    if builder_domain and (host == builder_domain or host.endswith("." + builder_domain) or domain == builder_domain):
        return "builder"
    for pt in pol.get("portal_domains", []):
        if host == pt or host.endswith("." + pt) or domain == pt:
            return "portal"


def get_domain_policy(url: str, policy: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    """
    Return domain policy dict:
    {"domain": str, "policy": "allow"|"user_content_only"|"blocked", "terms_checked_date": str|None, "notes": str}
    """
    pol = policy or load_source_policy()
    ext = tldextract.extract(url or "")
    domain = f"{ext.domain}.{ext.suffix}".lower() if ext.suffix else ext.domain.lower()
    host = (urlparse(url or "").hostname or "").lower()

    for deny in pol.get("deny_domains", []):
        if host == deny or host.endswith("." + deny) or domain == deny:
            return {
                "domain": domain or host,
                "policy": "blocked",
                "terms_checked_date": None,
                "notes": "Domain is in deny_domains.",
            }

    domain_policies = pol.get("domain_policies", {})
    for candidate in (host, domain):
        if candidate and candidate in domain_policies:
            entry = domain_policies[candidate]
            return {
                "domain": candidate,
                "policy": entry.get("policy", "user_content_only"),
                "terms_checked_date": entry.get("terms_checked_date"),
                "notes": entry.get("notes", ""),
            }

    for pt in pol.get("portal_domains", []):
        if host == pt or host.endswith("." + pt) or domain == pt:
            return {
                "domain": domain or host,
                "policy": "user_content_only",
                "terms_checked_date": None,
                "notes": "Portal domain defaults to user_content_only until human confirms permission or licensed data access.",
            }

    return {
        "domain": domain or host,
        "policy": "allow",
        "terms_checked_date": None,
        "notes": "Default allow subject to robots.txt, noindex, and rate limits.",
    }
    for cm in pol.get("community_domains", []):
        if host == cm or host.endswith("." + cm) or domain == cm:
            return "community"
    return "portal"


def get_domain_policy(url: str, policy: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    """
    Return domain policy dict:
    {"domain": str, "policy": "allow"|"user_content_only"|"blocked", "terms_checked_date": str|None, "notes": str}
    """
    pol = policy or load_source_policy()
    ext = tldextract.extract(url or "")
    domain = f"{ext.domain}.{ext.suffix}".lower() if ext.suffix else ext.domain.lower()
    host = (urlparse(url or "").hostname or "").lower()

    for deny in pol.get("deny_domains", []):
        if host == deny or host.endswith("." + deny) or domain == deny:
            return {
                "domain": domain or host,
                "policy": "blocked",
                "terms_checked_date": None,
                "notes": "Domain is in deny_domains.",
            }

    domain_policies = pol.get("domain_policies", {})
    for candidate in (host, domain):
        if candidate and candidate in domain_policies:
            entry = domain_policies[candidate]
            return {
                "domain": candidate,
                "policy": entry.get("policy", "user_content_only"),
                "terms_checked_date": entry.get("terms_checked_date"),
                "notes": entry.get("notes", ""),
            }

    for pt in pol.get("portal_domains", []):
        if host == pt or host.endswith("." + pt) or domain == pt:
            return {
                "domain": domain or host,
                "policy": "user_content_only",
                "terms_checked_date": None,
                "notes": "Portal domain defaults to user_content_only until human confirms permission or licensed data access.",
            }

    return {
        "domain": domain or host,
        "policy": "allow",
        "terms_checked_date": None,
        "notes": "Default allow subject to robots.txt, noindex, and rate limits.",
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
            tier = classify_domain_tier(canon, builder_domain=builder_domain, policy=policy)
            if tier == "ignored":
                continue

            title = (item.get("title") or "").strip()[:300]
            snippet = (item.get("content") or item.get("snippet") or "").strip()[:500]
            c_hash = hashlib.sha256(f"{title.lower()}|{snippet.lower()[:160]}".encode("utf-8")).hexdigest()[:16]
            if c_hash in seen_hashes and snippet:
                continue

            seen_urls.add(canon)
            seen_hashes.add(c_hash)
            ext = tldextract.extract(canon)
            dom = f"{ext.domain}.{ext.suffix}".lower() if ext.suffix else (urlparse(canon).hostname or "")
            parsed.append(
                SearchResult(
                    url=raw_url,
                    canonical_url=canon,
                    domain=dom,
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


class DuckDuckGoSearchProvider(SearchProvider):
    """Fallback public web search via DuckDuckGo HTML when SearXNG is not running."""

    def __init__(self, timeout_seconds: float = 10.0):
        self.timeout_seconds = timeout_seconds
        self._parser = SearXNGSearchProvider(base_url="")

    @staticmethod
    def _unwrap_ddg_url(raw_href: str) -> str:
        href = (raw_href or "").strip()
        if href.startswith("//"):
            href = "https:" + href
        parsed = urlparse(href)
        if "duckduckgo.com" in parsed.netloc and parsed.path.startswith("/l/"):
            qs = dict(parse_qsl(parsed.query))
            if qs.get("uddg"):
                return unquote(qs["uddg"])
        return href

    async def search(
        self,
        query: str,
        categories: Optional[List[str]] = None,
        time_range: Optional[str] = None,
        language: str = "en",
        max_results: int = 10,
        builder_domain: Optional[str] = None,
    ) -> List[SearchResult]:
        cache_key = hashlib.sha256(f"ddg|{query.strip().lower()}|{time_range or ''}".encode("utf-8")).hexdigest()
        now = time.time()
        cached = _SEARCH_CACHE.get(cache_key)
        if cached and (now - cached[0]) < SEARCH_CACHE_TTL_SECONDS:
            return cached[1][:max_results]

        headers = {
            "User-Agent": settings.FETCH_USER_AGENT,
            "Accept-Language": "en-IN,en;q=0.9",
        }
        async with httpx.AsyncClient(timeout=self.timeout_seconds, follow_redirects=True) as client:
            resp = await client.post("https://html.duckduckgo.com/html/", data={"q": query.strip()[:250]}, headers=headers)
            resp.raise_for_status()

        soup = BeautifulSoup(resp.text, "html.parser")
        raw_hits: List[Dict[str, Any]] = []
        for res_div in soup.select(".result"):
            a = res_div.select_one("a.result__a")
            if not a or not a.get("href"):
                continue
            target_url = self._unwrap_ddg_url(a["href"])
            if not target_url.startswith("http"):
                continue
            snip_el = res_div.select_one(".result__snippet")
            raw_hits.append({
                "url": target_url,
                "title": a.get_text(" ", strip=True),
                "content": snip_el.get_text(" ", strip=True) if snip_el else "",
            })

        results = self._parser.parse_results(raw_hits, max_results=max_results, builder_domain=builder_domain)
        _SEARCH_CACHE[cache_key] = (now, results)
        return results
