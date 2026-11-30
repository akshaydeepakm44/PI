"""
Phase 5: Security utilities — SSRF-safe URL validation.
"""
import ipaddress
import socket
from urllib.parse import urlparse


def validate_safe_external_url(url: str) -> str:
    """Validate URL is http/https and does not resolve to loopback, private, or link-local IPs."""
    parsed = urlparse((url or "").strip())
    if parsed.scheme not in ("http", "https") or not parsed.hostname:
        raise ValueError("Invalid URL scheme or host")

    host = parsed.hostname.lower()
    if host in ("localhost", "127.0.0.1", "::1", "0.0.0.0"):
        raise ValueError("Blocked loopback host")

    try:
        infos = socket.getaddrinfo(host, None)
    except socket.gaierror as exc:
        raise ValueError(f"DNS resolution failed: {exc}") from exc

    for info in infos:
        ip_str = info[4][0]
        ip = ipaddress.ip_address(ip_str)
        if ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_multicast or ip.is_reserved:
            raise ValueError(f"Blocked non-public IP: {ip_str}")

    return url
