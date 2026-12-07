"""
SSRF-safe HTTP/HTTPS page fetcher with:
- http/https only, ports 80 and 443 only
- DNS resolution & private/loopback/link-local/multicast/metadata blocking on every hop
- DNS rebinding defense (connects to validated IP with Host + TLS SNI)
- Max 3 redirects, re-validating every redirect target
- 10s timeout, 2 MB body limit, text/html & application/pdf only
- robots.txt & meta noindex respect, no cookies, no credentials
- 24h cache & per-domain rate limiting
"""
import asyncio
import ipaddress
import logging
import re
import socket
import time
from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from typing import Any, Dict, List, Optional, Tuple
from urllib.parse import urljoin, urlparse
from urllib.robotparser import RobotFileParser

import httpx

from app.config import settings
from app.services.circuit_breaker import circuit_breaker
from app.services.web_search import canonicalize_url, get_domain_policy

logger = logging.getLogger(__name__)

MAX_REDIRECTS = 3
MAX_BYTES = 2 * 1024 * 1024  # 2 MB
ERROR_SNIFF_BYTES = 64 * 1024
FETCH_TIMEOUT = 10.0
ALLOWED_CONTENT_TYPES = ("text/html", "application/pdf")

BLOCK_MARKER_PATTERNS: Tuple[Tuple[str, re.Pattern], ...] = (
    ("access_denied", re.compile(r"\baccess\s+denied\b", re.I)),
    ("verify_human", re.compile(r"verify\s+you\s+are\s+(?:a\s+)?human|are\s+you\s+a\s+robot", re.I)),
    ("captcha", re.compile(r"\bcaptcha\b|g-recaptcha|h-captcha|cf-turnstile", re.I)),
    ("cloudflare_challenge", re.compile(r"cf-browser-verification|cf_chl_opt|just\s+a\s+moment\.\.\.|checking\s+your\s+browser|attention\s+required!\s*\|\s*cloudflare", re.I)),
    ("bot_detection", re.compile(r"unusual\s+traffic|automated\s+requests|bot\s+detection|pardon\s+our\s+interruption", re.I)),
)

_PAGE_CACHE: Dict[str, Tuple[float, "FetchResult"]] = {}
_DOMAIN_LAST_FETCH: Dict[str, float] = {}
_ROBOTS_CACHE: Dict[str, Tuple[float, Optional[RobotFileParser]]] = {}
PAGE_CACHE_TTL = 86400
DOMAIN_MIN_INTERVAL = 0.5


@dataclass
class FetchResult:
    ok: bool
    final_url: str
    status_code: int = 0
    content_type: str = ""
    body_bytes: bytes = b""
    text: str = ""
    blocked_reason: Optional[str] = None
    timing_ms: int = 0
    block_markers: List[str] = field(default_factory=list)


def detect_block_markers(status_code: int, html_text: str) -> List[str]:
    markers: List[str] = []
    if status_code in (401, 403, 429):
        markers.append(f"http_{status_code}")
    text = html_text or ""
    for name, pat in BLOCK_MARKER_PATTERNS:
        if pat.search(text):
            markers.append(name)
    return markers


def detect_js_shell(raw_html: str, extracted_text_len: int) -> bool:
    if extracted_text_len >= 500:
        return False
    html = raw_html or ""
    script_tags = re.findall(r"<script\b[^>]*>.*?</script>", html, flags=re.I | re.S)
    script_bytes = sum(len(s) for s in script_tags)
    has_root_mount = bool(re.search(r'<div[^>]+id=["\'](?:root|__next|app)["\'][^>]*>\s*</div>', html, re.I))
    return len(script_tags) >= 3 or script_bytes >= 2000 or has_root_mount


def build_fetch_diagnostics(
    url: str,
    fetched: FetchResult,
    extracted_text_length: int = 0,
    embedded_data_types: Optional[List[str]] = None,
    domain_policy: Optional[str] = None,
) -> Dict[str, Any]:
    final_host = (urlparse(fetched.final_url or url).hostname or "").lower()
    markers = list(fetched.block_markers or detect_block_markers(fetched.status_code, fetched.text))
    if fetched.blocked_reason and fetched.blocked_reason.startswith("http_403") and "http_403" not in markers:
        markers.append("http_403")
    if fetched.blocked_reason and fetched.blocked_reason.startswith("http_429") and "http_429" not in markers:
        markers.append("http_429")
    emb_types = list(embedded_data_types or [])
    is_shell = detect_js_shell(fetched.text, extracted_text_length) if fetched.text else False
    preview = re.sub(r"\s+", " ", fetched.text or "").strip()[:200]
    diag = {
        "url": url,
        "final_host": final_host,
        "status_code": fetched.status_code,
        "bytes": len(fetched.body_bytes or b""),
        "content_type": fetched.content_type or "",
        "blocked_reason": fetched.blocked_reason,
        "block_marker_found": bool(markers),
        "block_markers": markers,
        "extracted_text_length": int(extracted_text_length),
        "is_js_shell": is_shell,
        "embedded_data_present": bool(emb_types),
        "embedded_data_types": emb_types,
        "domain_policy": domain_policy or get_domain_policy(fetched.final_url or url).get("policy"),
        "timing_ms": fetched.timing_ms,
        "text_preview": preview,
    }
    logger.info("fetch_diagnostics=%s", diag)
    return diag


def _is_forbidden_ip(ip_str: str) -> bool:
    ip = ipaddress.ip_address(ip_str)
    if isinstance(ip, ipaddress.IPv6Address) and ip.ipv4_mapped:
        ip = ip.ipv4_mapped
    return bool(
        ip.is_private
        or ip.is_loopback
        or ip.is_link_local
        or ip.is_multicast
        or ip.is_reserved
        or ip.is_unspecified
        or str(ip).startswith("169.254.")
    )


def validate_and_resolve_url(url: str) -> Tuple[str, int, str]:
    """
    Validate http/https, ports 80/443 only, resolve DNS and block all non-public IPs.
    Returns (hostname, port, validated_ip_str).
    """
    parsed = urlparse((url or "").strip())
    if parsed.scheme not in ("http", "https"):
        raise ValueError(f"Blocked URL scheme: {parsed.scheme or 'none'}")
    if not parsed.hostname:
        raise ValueError("Missing hostname")
    if parsed.username or parsed.password:
        raise ValueError("Credentials in URL are not allowed")

    port = parsed.port or (443 if parsed.scheme == "https" else 80)
    if port not in (80, 443):
        raise ValueError(f"Blocked port: {port}")

    host = parsed.hostname.lower().strip("[]")
    if host in ("localhost", "127.0.0.1", "::1", "0.0.0.0"):
        raise ValueError(f"Blocked loopback host: {host}")

    # Direct IP literal check
    try:
        ip_lit = ipaddress.ip_address(host)
        if _is_forbidden_ip(str(ip_lit)):
            raise ValueError(f"Blocked non-public IP literal: {host}")
        return host, port, str(ip_lit)
    except ValueError as exc:
        if "Blocked" in str(exc):
            raise

    try:
        infos = socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)
    except socket.gaierror as exc:
        raise ValueError(f"DNS resolution failed for {host}: {exc}") from exc

    validated_ip = None
    for info in infos:
        ip_str = info[4][0].split("%")[0]
        if _is_forbidden_ip(ip_str):
            raise ValueError(f"Blocked resolved non-public IP: {ip_str}")
        if validated_ip is None:
            validated_ip = ip_str

    if not validated_ip:
        raise ValueError(f"No valid public IP resolved for {host}")
    return host, port, validated_ip


async def _check_robots_allowed(url: str, user_agent: str, transport_fn=None) -> bool:
    parsed = urlparse(url)
    origin = f"{parsed.scheme}://{parsed.netloc}"
    now = time.time()
    cached = _ROBOTS_CACHE.get(origin)
    if cached and (now - cached[0]) < 3600:
        rp = cached[1]
        return True if rp is None else rp.can_fetch(user_agent, url)

    robots_url = f"{origin}/robots.txt"
    try:
        validate_and_resolve_url(robots_url)
        kwargs: Dict = {"timeout": 4.0, "follow_redirects": False}
        if transport_fn is not None:
            kwargs["transport"] = transport_fn
        async with httpx.AsyncClient(**kwargs) as client:
            r = await client.get(robots_url, headers={"User-Agent": user_agent})
            if r.status_code == 200 and len(r.content) < 200_000:
                rp = RobotFileParser()
                rp.parse(r.text.splitlines())
                _ROBOTS_CACHE[origin] = (now, rp)
                return rp.can_fetch(user_agent, url)
    except Exception:
        pass
    _ROBOTS_CACHE[origin] = (now, None)
    return True


def _has_noindex_meta(html_text: str) -> bool:
    return bool(re.search(r'<meta[^>]+name=["\']robots["\'][^>]+content=["\'][^"\']*noindex', html_text, re.IGNORECASE))


async def fetch_safe_url(
    url: str,
    user_agent: Optional[str] = None,
    transport_override=None,
    skip_cache: bool = False,
) -> FetchResult:
    t0 = time.time()
    ua = user_agent or settings.FETCH_USER_AGENT
    canon = canonicalize_url(url)

    if not skip_cache:
        cached = _PAGE_CACHE.get(canon)
        if cached and (time.time() - cached[0]) < PAGE_CACHE_TTL:
            return cached[1]

    if circuit_breaker.is_open("fetcher"):
        return FetchResult(ok=False, final_url=url, blocked_reason="circuit_breaker_open")

    current_url = url
    for hop in range(MAX_REDIRECTS + 1):
        try:
            host, port, validated_ip = validate_and_resolve_url(current_url)
        except ValueError as exc:
            return FetchResult(
                ok=False,
                final_url=current_url,
                blocked_reason=f"ssrf_blocked: {exc}",
                timing_ms=int((time.time() - t0) * 1000),
            )

        if transport_override is None:
            allowed = await _check_robots_allowed(current_url, ua)
            if not allowed:
                return FetchResult(
                    ok=False,
                    final_url=current_url,
                    blocked_reason="robots_disallow",
                    timing_ms=int((time.time() - t0) * 1000),
                )

        # Per-domain rate limit
        last_t = _DOMAIN_LAST_FETCH.get(host, 0.0)
        delta = time.time() - last_t
        if delta < DOMAIN_MIN_INTERVAL and transport_override is None:
            await asyncio.sleep(DOMAIN_MIN_INTERVAL - delta)
        _DOMAIN_LAST_FETCH[host] = time.time()

        parsed = urlparse(current_url)
        # DNS-rebinding defense: connect directly to validated_ip when using real network
        if transport_override is None:
            ip_host = f"[{validated_ip}]" if ":" in validated_ip else validated_ip
            target_url = f"{parsed.scheme}://{ip_host}:{port}{parsed.path or '/'}"
            if parsed.query:
                target_url += f"?{parsed.query}"
            headers = {"Host": parsed.netloc, "User-Agent": ua, "Accept": "text/html,application/pdf"}
            extensions = {"sni_hostname": host} if parsed.scheme == "https" else {}
        else:
            target_url = current_url
            headers = {"User-Agent": ua, "Accept": "text/html,application/pdf"}
            extensions = {}

        try:
            client_kwargs: Dict = {"timeout": FETCH_TIMEOUT, "follow_redirects": False}
            if transport_override is not None:
                client_kwargs["transport"] = transport_override
            async with httpx.AsyncClient(**client_kwargs) as client:
                async with client.stream("GET", target_url, headers=headers, extensions=extensions) as resp:
                    if resp.status_code in (301, 302, 303, 307, 308):
                        loc = resp.headers.get("location")
                        if not loc:
                            return FetchResult(ok=False, final_url=current_url, status_code=resp.status_code, blocked_reason="redirect_missing_location")
                        if hop == MAX_REDIRECTS:
                            return FetchResult(ok=False, final_url=current_url, status_code=resp.status_code, blocked_reason="redirect_limit_exceeded")
                        current_url = urljoin(current_url, loc)
                        continue

                    if resp.status_code in (401, 403, 429):
                        err_ctype = (resp.headers.get("content-type") or "").split(";")[0].strip().lower()
                        err_chunks = []
                        err_total = 0
                        async for ch in resp.aiter_bytes():
                            err_chunks.append(ch)
                            err_total += len(ch)
                            if err_total >= ERROR_SNIFF_BYTES:
                                break
                        err_bytes = b"".join(err_chunks)
                        err_text = err_bytes.decode("utf-8", errors="ignore")
                        markers = detect_block_markers(resp.status_code, err_text)
                        return FetchResult(
                            ok=False,
                            final_url=current_url,
                            status_code=resp.status_code,
                            content_type=err_ctype,
                            body_bytes=err_bytes,
                            text=err_text,
                            blocked_reason=f"http_{resp.status_code}_blocked",
                            timing_ms=int((time.time() - t0) * 1000),
                            block_markers=markers,
                        )
                    if resp.status_code >= 400:
                        return FetchResult(
                            ok=False,
                            final_url=current_url,
                            status_code=resp.status_code,
                            blocked_reason=f"http_{resp.status_code}",
                            timing_ms=int((time.time() - t0) * 1000),
                        )

                    ctype = (resp.headers.get("content-type") or "").split(";")[0].strip().lower()
                    if ctype and not any(ctype.startswith(a) for a in ALLOWED_CONTENT_TYPES):
                        return FetchResult(
                            ok=False,
                            final_url=current_url,
                            status_code=resp.status_code,
                            content_type=ctype,
                            blocked_reason=f"unsupported_content_type: {ctype}",
                            timing_ms=int((time.time() - t0) * 1000),
                        )

                    chunks = []
                    total_bytes = 0
                    async for chunk in resp.aiter_bytes():
                        total_bytes += len(chunk)
                        if total_bytes > MAX_BYTES:
                            return FetchResult(
                                ok=False,
                                final_url=current_url,
                                status_code=resp.status_code,
                                blocked_reason="body_too_large",
                                timing_ms=int((time.time() - t0) * 1000),
                            )
                        chunks.append(chunk)

                    raw_bytes = b"".join(chunks)
                    decoded = raw_bytes.decode("utf-8", errors="ignore") if "html" in ctype or not ctype else ""
                    if decoded and _has_noindex_meta(decoded):
                        return FetchResult(
                            ok=False,
                            final_url=current_url,
                            status_code=resp.status_code,
                            content_type=ctype,
                            body_bytes=raw_bytes,
                            blocked_reason="noindex",
                            timing_ms=int((time.time() - t0) * 1000),
                        )

                    markers = detect_block_markers(resp.status_code, decoded) if decoded else []
                    if markers:
                        return FetchResult(
                            ok=False,
                            final_url=current_url,
                            status_code=resp.status_code,
                            content_type=ctype,
                            body_bytes=raw_bytes,
                            text=decoded,
                            blocked_reason=f"block_marker_detected: {','.join(markers)}",
                            timing_ms=int((time.time() - t0) * 1000),
                            block_markers=markers,
                        )

                    res = FetchResult(
                        ok=True,
                        final_url=current_url,
                        status_code=resp.status_code,
                        content_type=ctype,
                        body_bytes=raw_bytes,
                        text=decoded,
                        timing_ms=int((time.time() - t0) * 1000),
                    )
                    circuit_breaker.record_success("fetcher")
                    _PAGE_CACHE[canon] = (time.time(), res)
                    return res
        except Exception as exc:
            circuit_breaker.record_failure("fetcher")
            return FetchResult(
                ok=False,
                final_url=current_url,
                blocked_reason=f"fetch_error: {exc}",
                timing_ms=int((time.time() - t0) * 1000),
            )

    return FetchResult(ok=False, final_url=current_url, blocked_reason="redirect_limit_exceeded")


async def render_js_page_with_crawl4ai(url: str) -> FetchResult:
    """
    Optional JS-rendered fetch via an isolated Crawl4AI container, strictly gated behind:
    - settings.RENDER_JS_PAGES == True
    - settings.CRAWL4AI_URL configured
    - domain policy == "allow" (never used on blocked / user_content_only domains)
    - SSRF validation (validate_and_resolve_url) + robots.txt + noindex + block marker checks
    Never used to bypass a block.
    """
    t0 = time.time()
    if not settings.RENDER_JS_PAGES:
        return FetchResult(ok=False, final_url=url, blocked_reason="render_js_disabled")
    if not (settings.CRAWL4AI_URL or "").strip():
        return FetchResult(ok=False, final_url=url, blocked_reason="crawl4ai_not_configured")

    pol = get_domain_policy(url)
    if pol.get("policy") != "allow":
        return FetchResult(
            ok=False,
            final_url=url,
            blocked_reason=f"domain_policy_{pol.get('policy')}_no_js_render",
        )

    try:
        validate_and_resolve_url(url)
    except ValueError as exc:
        return FetchResult(ok=False, final_url=url, blocked_reason=f"ssrf_blocked: {exc}")

    if not await _check_robots_allowed(url, settings.FETCH_USER_AGENT):
        return FetchResult(ok=False, final_url=url, blocked_reason="robots_disallow")

    endpoint = settings.CRAWL4AI_URL.rstrip("/") + "/crawl"
    try:
        async with httpx.AsyncClient(timeout=20.0) as client:
            resp = await client.post(
                endpoint,
                json={"urls": [url], "priority": 5},
                headers={"User-Agent": settings.FETCH_USER_AGENT},
            )
            resp.raise_for_status()
            data = resp.json()
        result_item = (data.get("results") or [{}])[0] if isinstance(data, dict) else {}
        html = result_item.get("html") or ""
        status_code = int(result_item.get("status_code") or 200)
        if _has_noindex_meta(html):
            return FetchResult(ok=False, final_url=url, status_code=status_code, blocked_reason="noindex")
        markers = detect_block_markers(status_code, html)
        if markers:
            return FetchResult(
                ok=False,
                final_url=url,
                status_code=status_code,
                text=html,
                body_bytes=html.encode("utf-8", errors="ignore"),
                blocked_reason=f"block_marker_detected: {','.join(markers)}",
                block_markers=markers,
                timing_ms=int((time.time() - t0) * 1000),
            )
        return FetchResult(
            ok=True,
            final_url=url,
            status_code=status_code,
            content_type="text/html",
            body_bytes=html.encode("utf-8", errors="ignore"),
            text=html,
            timing_ms=int((time.time() - t0) * 1000),
        )
    except Exception as exc:
        return FetchResult(
            ok=False,
            final_url=url,
            blocked_reason=f"crawl4ai_error: {exc}",
            timing_ms=int((time.time() - t0) * 1000),
        )


class PageFetcher(ABC):
    """Clean interface for fetching web pages with strict domain-policy enforcement."""

    @abstractmethod
    async def fetch(self, url: str) -> FetchResult:
        raise NotImplementedError


def _enforce_allow_policy(url: str) -> Optional[FetchResult]:
    pol = get_domain_policy(url)
    if pol.get("policy") != "allow":
        return FetchResult(
            ok=False,
            final_url=url,
            blocked_reason=f"domain_policy_{pol.get('policy')}",
        )
    return None


class SsrSafePageFetcher(PageFetcher):
    """Policy-gated wrapper around fetch_safe_url."""

    async def fetch(self, url: str) -> FetchResult:
        denied = _enforce_allow_policy(url)
        if denied is not None:
            return denied
        return await fetch_safe_url(url)


class DeepSeekPageFetcher(PageFetcher):
    """
    Calls DeepSeek POST {base}/v1/tools/fetch for allowed domains only.
    Never requests non-allow domains, and never retries 404/policy-blocked responses.
    """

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

    async def fetch(self, url: str) -> FetchResult:
        denied = _enforce_allow_policy(url)
        if denied is not None:
            return denied

        if not self.is_configured():
            return FetchResult(ok=False, final_url=url, blocked_reason="deepseek_not_configured")

        canon = canonicalize_url(url)
        now = time.time()
        cached = _PAGE_CACHE.get(f"ds:{canon}")
        if cached and (now - cached[0]) < PAGE_CACHE_TTL:
            return cached[1]

        endpoint = f"{self.base_url}/tools/fetch"
        if not self.base_url.endswith("/v1"):
            endpoint = f"{self.base_url}/v1/tools/fetch"

        t0 = time.time()
        try:
            headers = {
                "Authorization": f"Bearer {self.api_key}",
                "Content-Type": "application/json",
            }
            if self.http_client is not None:
                resp = await self.http_client.post(endpoint, json={"url": url}, headers=headers)
            else:
                async with httpx.AsyncClient(timeout=self.timeout_seconds) as client:
                    resp = await client.post(endpoint, json={"url": url}, headers=headers)

            if resp.status_code == 404:
                return FetchResult(
                    ok=False,
                    final_url=url,
                    status_code=404,
                    blocked_reason="http_404",
                    timing_ms=int((time.time() - t0) * 1000),
                )
            resp.raise_for_status()
            data = resp.json()
            page_status = int(data.get("status_code") or 200)
            if page_status == 404:
                return FetchResult(
                    ok=False,
                    final_url=data.get("url") or url,
                    status_code=404,
                    blocked_reason="http_404",
                    timing_ms=int((time.time() - t0) * 1000),
                )
            text = data.get("content") or data.get("text") or data.get("html") or ""
            content_type = data.get("content_type") or "text/html"
            markers = detect_block_markers(page_status, text)
            if markers:
                return FetchResult(
                    ok=False,
                    final_url=data.get("url") or url,
                    status_code=page_status,
                    content_type=content_type,
                    text=text,
                    body_bytes=text.encode("utf-8", errors="ignore"),
                    blocked_reason=f"block_marker_detected: {','.join(markers)}",
                    block_markers=markers,
                    timing_ms=int((time.time() - t0) * 1000),
                )
            res = FetchResult(
                ok=True,
                final_url=data.get("url") or url,
                status_code=page_status,
                content_type=content_type,
                text=text,
                body_bytes=text.encode("utf-8", errors="ignore"),
                timing_ms=int((time.time() - t0) * 1000),
            )
            _PAGE_CACHE[f"ds:{canon}"] = (now, res)
            return res
        except Exception as exc:
            return FetchResult(
                ok=False,
                final_url=url,
                blocked_reason=f"deepseek_fetch_error: {exc}",
                timing_ms=int((time.time() - t0) * 1000),
            )


class CompositePageFetcher(PageFetcher):
    """
    Defaults to DeepSeekPageFetcher and falls back to SsrSafePageFetcher on transport/unconfigured errors.
    NEVER falls back when blocked by domain policy, 404, robots.txt, noindex, or block markers.
    """

    def __init__(
        self,
        primary: Optional[PageFetcher] = None,
        fallback: Optional[PageFetcher] = None,
        budget: Optional[Any] = None,
    ):
        self.primary = primary or DeepSeekPageFetcher()
        self.fallback = fallback or SsrSafePageFetcher()
        self.budget = budget

    async def fetch(self, url: str) -> FetchResult:
        denied = _enforce_allow_policy(url)
        if denied is not None:
            return denied

        if self.budget is not None and not self.budget.can_fetch():
            return FetchResult(ok=False, final_url=url, blocked_reason="not_searched_budget")

        if getattr(self.primary, "is_configured", lambda: True)():
            res = await self.primary.fetch(url)
            if self.budget is not None:
                self.budget.record_fetch()
            if res.ok:
                return res
            reason = res.blocked_reason or ""
            # Never retry 404 or policy/robots/noindex/block-marker rejections via another provider/cache/mirror
            if (
                res.status_code == 404
                or reason == "http_404"
                or reason.startswith("domain_policy_")
                or reason in ("robots_disallow", "noindex")
                or reason.startswith("block_marker_detected")
            ):
                return res
        else:
            if self.budget is not None:
                self.budget.record_fetch()

        return await self.fallback.fetch(url)
