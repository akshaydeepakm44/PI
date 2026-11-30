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
import re
import socket
import time
from dataclasses import dataclass
from typing import Dict, Optional, Tuple
from urllib.parse import urljoin, urlparse
from urllib.robotparser import RobotFileParser

import httpx

from app.config import settings
from app.services.circuit_breaker import circuit_breaker
from app.services.web_search import canonicalize_url

MAX_REDIRECTS = 3
MAX_BYTES = 2 * 1024 * 1024  # 2 MB
FETCH_TIMEOUT = 10.0
ALLOWED_CONTENT_TYPES = ("text/html", "application/pdf")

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
                        return FetchResult(
                            ok=False,
                            final_url=current_url,
                            status_code=resp.status_code,
                            blocked_reason=f"http_{resp.status_code}_blocked",
                            timing_ms=int((time.time() - t0) * 1000),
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
                            blocked_reason="noindex",
                            timing_ms=int((time.time() - t0) * 1000),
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
