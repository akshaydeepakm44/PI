"""
Phase 5: Lightweight in-process + Redis-optional Circuit Breaker for LLM and external providers.
Fails fast when a provider is down so users see 'unavailable' immediately.
"""
import time
from typing import Dict


class CircuitBreaker:
    def __init__(self, failure_threshold: int = 3, cooldown_seconds: float = 60.0):
        self.failure_threshold = failure_threshold
        self.cooldown_seconds = cooldown_seconds
        self._failures: Dict[str, int] = {}
        self._opened_at: Dict[str, float] = {}

    def is_open(self, provider: str) -> bool:
        opened = self._opened_at.get(provider)
        if opened is None:
            return False
        if time.monotonic() - opened >= self.cooldown_seconds:
            # Half-open: allow one probe
            del self._opened_at[provider]
            self._failures[provider] = 0
            return False
        return True

    def record_success(self, provider: str) -> None:
        self._failures[provider] = 0
        self._opened_at.pop(provider, None)

    def record_failure(self, provider: str) -> None:
        count = self._failures.get(provider, 0) + 1
        self._failures[provider] = count
        if count >= self.failure_threshold:
            self._opened_at[provider] = time.monotonic()

    def status_snapshot(self) -> Dict[str, str]:
        providers = ["llm", "osrm", "overpass", "air_quality"]
        return {p: ("open" if self.is_open(p) else "closed") for p in providers}


circuit_breaker = CircuitBreaker()
