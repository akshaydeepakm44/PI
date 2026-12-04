"""
Centralized Rate Limiter & Login Failure Throttling.

Uses Redis when REDIS_URL is configured and reachable; falls back to a
thread-safe in-memory sliding-window store otherwise (logging a warning in
production). Client IP extraction respects TRUSTED_PROXY_COUNT only.
"""
import logging
import math
import threading
import time
from typing import Dict, List, Optional, Tuple

from fastapi import HTTPException, Request, status

from app.config import settings

logger = logging.getLogger(__name__)

_UNIT_SECONDS = {
    "s": 1,
    "sec": 1,
    "second": 1,
    "seconds": 1,
    "m": 60,
    "min": 60,
    "minute": 60,
    "minutes": 60,
    "h": 3600,
    "hr": 3600,
    "hour": 3600,
    "hours": 3600,
    "d": 86400,
    "day": 86400,
    "days": 86400,
}


def parse_rate_limit(spec: str) -> Tuple[int, int]:
    """Parse '10/minute' or '120/60s' into (max_requests, window_seconds)."""
    raw = (spec or "120/minute").strip().lower()
    if "/" not in raw:
        return int(raw), 60
    count_str, unit_str = raw.split("/", 1)
    limit = max(1, int(count_str.strip()))
    unit_str = unit_str.strip()
    if unit_str in _UNIT_SECONDS:
        return limit, _UNIT_SECONDS[unit_str]
    # Support e.g. '60s'
    if unit_str.endswith("s") and unit_str[:-1].isdigit():
        return limit, max(1, int(unit_str[:-1]))
    return limit, 60


def get_client_ip(request: Optional[Request]) -> str:
    """
    Extract client IP safely. Only trusts X-Forwarded-For when
    TRUSTED_PROXY_COUNT > 0, peeling that many proxy hops from the right.
    """
    if request is None:
        return "unknown"
    trusted_hops = int(getattr(settings, "TRUSTED_PROXY_COUNT", 0) or 0)
    if trusted_hops > 0:
        xff = request.headers.get("x-forwarded-for") or request.headers.get("X-Forwarded-For")
        if xff:
            parts = [p.strip() for p in xff.split(",") if p.strip()]
            if parts:
                idx = max(0, len(parts) - trusted_hops)
                return parts[idx]
    return (request.client.host if request.client else "unknown") or "unknown"


def _get_limit_spec(limit_class: str) -> str:
    mapping = {
        "default": settings.RATE_LIMIT_DEFAULT,
        "auth": settings.RATE_LIMIT_AUTH,
        "uploads": settings.RATE_LIMIT_UPLOADS,
        "llm": settings.RATE_LIMIT_LLM,
        "scrape": settings.RATE_LIMIT_SCRAPE,
        "geo": settings.RATE_LIMIT_GEO,
    }
    return mapping.get(limit_class, settings.RATE_LIMIT_DEFAULT)


class RateLimiterBackend:
    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._memory: Dict[str, List[float]] = {}
        self._redis_client = None
        self._redis_checked = False
        self._warned_memory_in_prod = False

    def _get_redis(self):
        if self._redis_checked:
            return self._redis_client
        self._redis_checked = True
        redis_url = (getattr(settings, "REDIS_URL", "") or "").strip()
        if not redis_url:
            self._warn_if_prod()
            return None
        try:
            import redis
            client = redis.from_url(redis_url, socket_connect_timeout=0.2, socket_timeout=0.2)
            client.ping()
            self._redis_client = client
            return client
        except Exception:
            self._redis_client = None
            self._warn_if_prod()
            return None

    def _warn_if_prod(self) -> None:
        if not self._warned_memory_in_prod and getattr(settings, "APP_ENV", "dev") == "production":
            logger.warning("Rate limiter using in-memory store in production (REDIS_URL unavailable or unset).")
            self._warned_memory_in_prod = True

    def reset(self) -> None:
        """Clear in-memory counters (used by tests)."""
        with self._lock:
            self._memory.clear()

    def check_and_hit(self, key: str, limit: int, window_s: int) -> Tuple[bool, int]:
        """
        Check whether `key` is within `limit` per `window_s` and record a hit.
        Returns (allowed, retry_after_seconds).
        """
        r = self._get_redis()
        if r is not None:
            try:
                now = time.time()
                pipe = r.pipeline()
                rkey = f"rl:{key}"
                pipe.zremrangebyscore(rkey, 0, now - window_s)
                pipe.zcard(rkey)
                pipe.zadd(rkey, {f"{now}:{id(pipe)}": now})
                pipe.expire(rkey, window_s)
                _, current_count, _, _ = pipe.execute()
                if current_count >= limit:
                    oldest = r.zrange(rkey, 0, 0, withscores=True)
                    retry_after = max(1, math.ceil(window_s - (now - oldest[0][1]))) if oldest else window_s
                    return False, retry_after
                return True, 0
            except Exception:
                pass

        now = time.time()
        cutoff = now - window_s
        with self._lock:
            hits = [t for t in self._memory.get(key, []) if t > cutoff]
            if len(hits) >= limit:
                retry_after = max(1, math.ceil(window_s - (now - hits[0])))
                self._memory[key] = hits
                return False, retry_after
            hits.append(now)
            self._memory[key] = hits
            return True, 0

    def peek_count(self, key: str, window_s: int) -> Tuple[int, int]:
        """Return (count_in_window, retry_after_seconds) without recording a hit."""
        now = time.time()
        cutoff = now - window_s
        with self._lock:
            hits = [t for t in self._memory.get(key, []) if t > cutoff]
            self._memory[key] = hits
            if not hits:
                return 0, 0
            retry_after = max(1, math.ceil(window_s - (now - hits[0])))
            return len(hits), retry_after

    def record_only(self, key: str, window_s: int) -> None:
        now = time.time()
        cutoff = now - window_s
        with self._lock:
            hits = [t for t in self._memory.get(key, []) if t > cutoff]
            hits.append(now)
            self._memory[key] = hits

    def clear_key(self, key: str) -> None:
        r = self._get_redis()
        if r is not None:
            try:
                r.delete(f"rl:{key}")
            except Exception:
                pass
        with self._lock:
            self._memory.pop(key, None)


rate_limiter = RateLimiterBackend()


def enforce_rate_limit(request: Optional[Request], limit_class: str) -> None:
    if request is None:
        return
    ip = get_client_ip(request)
    spec = _get_limit_spec(limit_class)
    limit, window_s = parse_rate_limit(spec)
    allowed, retry_after = rate_limiter.check_and_hit(f"{limit_class}:{ip}", limit, window_s)
    if not allowed:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Rate limit exceeded. Please try again later.",
            headers={"Retry-After": str(retry_after)},
        )


def rate_limit_dep(limit_class: str):
    """FastAPI dependency factory for route-level rate limiting."""
    def _dep(request: Request) -> None:
        request.state.route_rate_limited = True
        enforce_rate_limit(request, limit_class)
    return _dep


def check_login_throttle(email: str, request: Optional[Request]) -> None:
    ip = get_client_ip(request)
    norm_email = (email or "").strip().lower()

    # 1. Per-account + IP throttle
    ip_key = f"login_fail:{norm_email}:{ip}"
    ip_limit = int(getattr(settings, "LOGIN_FAILURE_LIMIT", 5) or 5)
    ip_window_s = int(getattr(settings, "LOGIN_FAILURE_WINDOW_SECONDS", 300) or 300)
    count, retry_after = rate_limiter.peek_count(ip_key, ip_window_s)
    if count >= ip_limit:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many failed login attempts. Please try again later.",
            headers={"Retry-After": str(retry_after)},
        )

    # 2. Per-account across all IPs throttle
    acct_key = f"login_fail_acct:{norm_email}"
    acct_limit = int(getattr(settings, "LOGIN_ACCOUNT_FAILURE_LIMIT", 20) or 20)
    acct_window_s = int(getattr(settings, "LOGIN_ACCOUNT_FAILURE_WINDOW_SECONDS", 3600) or 3600)
    acct_count, acct_retry = rate_limiter.peek_count(acct_key, acct_window_s)
    if acct_count >= acct_limit:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many failed login attempts. Please try again later.",
            headers={"Retry-After": str(acct_retry)},
        )


def record_login_failure(email: str, request: Optional[Request]) -> None:
    ip = get_client_ip(request)
    norm_email = (email or "").strip().lower()
    ip_window_s = int(getattr(settings, "LOGIN_FAILURE_WINDOW_SECONDS", 300) or 300)
    acct_window_s = int(getattr(settings, "LOGIN_ACCOUNT_FAILURE_WINDOW_SECONDS", 3600) or 3600)
    rate_limiter.record_only(f"login_fail:{norm_email}:{ip}", ip_window_s)
    rate_limiter.record_only(f"login_fail_acct:{norm_email}", acct_window_s)


def clear_login_failures(email: str, request: Optional[Request]) -> None:
    ip = get_client_ip(request)
    norm_email = (email or "").strip().lower()
    rate_limiter.clear_key(f"login_fail:{norm_email}:{ip}")
    rate_limiter.clear_key(f"login_fail_acct:{norm_email}")


def enforce_llm_budget(request: Optional[Request], user_id: Optional[int] = None) -> None:
    """
    Enforce daily LLM call budgets on cache-miss paths:
      - LLM_DAILY_BUDGET_GLOBAL
      - LLM_DAILY_PER_IP (for anonymous or per-IP callers)
      - LLM_DAILY_PER_USER (when authenticated)
    """
    day_window = 86400
    global_limit = int(getattr(settings, "LLM_DAILY_BUDGET_GLOBAL", 500) or 500)
    ok_g, retry_g = rate_limiter.check_and_hit("llm_daily:global", global_limit, day_window)
    if not ok_g:
        logger.warning("LLM daily global budget exceeded (%s)", global_limit)
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Daily AI analysis budget exceeded. Please try again tomorrow.",
            headers={"Retry-After": str(retry_g)},
        )

    if user_id is not None:
        user_limit = int(getattr(settings, "LLM_DAILY_PER_USER", 100) or 100)
        ok_u, retry_u = rate_limiter.check_and_hit(f"llm_daily:user:{user_id}", user_limit, day_window)
        if not ok_u:
            logger.warning("LLM daily per-user budget exceeded for user_id=%s (%s)", user_id, user_limit)
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="Daily AI analysis budget exceeded for your account. Please try again tomorrow.",
                headers={"Retry-After": str(retry_u)},
            )
    else:
        ip = get_client_ip(request)
        ip_limit = int(getattr(settings, "LLM_DAILY_PER_IP", 20) or 20)
        ok_ip, retry_ip = rate_limiter.check_and_hit(f"llm_daily:ip:{ip}", ip_limit, day_window)
        if not ok_ip:
            logger.warning("LLM daily per-IP budget exceeded for ip=%s (%s)", ip, ip_limit)
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="Daily anonymous AI analysis budget exceeded. Please sign in or try again tomorrow.",
                headers={"Retry-After": str(retry_ip)},
            )
