"""
DeepSeek API client with:
- OpenAI-compatible chat completions (deepseek-flash / deepseek-v4-pro)
- JSON mode + Pydantic schema validation (max 2 repair retries on invalid JSON/schema)
- Thinking disabled for extraction & composition; enabled only for agent check/repair
- Retry 408, 429, 5xx with exponential backoff + jitter; stop & alert on 402; no retry on other 4xx
- Client-side rate limiter, circuit breaker, per-job token & cost counters, per-user daily quota
- Strict data egress filter blocking private fields, personal places, unconsented private docs, and secrets
"""
import asyncio
import datetime
import json
import logging
import random
import re
import time
from dataclasses import dataclass
from typing import Any, Dict, List, Optional, Type

import httpx
from pydantic import BaseModel, ValidationError

from app.config import settings
from app.services.circuit_breaker import circuit_breaker

logger = logging.getLogger(__name__)


class DeepSeekError(RuntimeError):
    pass


class DeepSeekUnavailableError(DeepSeekError):
    pass


class DeepSeekPaymentRequiredError(DeepSeekError):
    pass


class DeepSeekQuotaExceededError(DeepSeekError):
    pass


class DeepSeekEgressBlockedError(DeepSeekError):
    pass


FORBIDDEN_EGRESS_KEYS = (
    "owner_name",
    "seller_contact",
    "seller_phone",
    "seller_email",
    "pan_number",
    "aadhaar",
    "user_profile",
    "personal_places",
    "buyer_identity",
    "buyer_email",
    "buyer_phone",
    "private_document_unconsented",
)

_SECRET_PATTERNS = (
    re.compile(r"\bsk-[A-Za-z0-9]{16,}\b"),
    re.compile(r"\bBearer\s+[A-Za-z0-9._\-]{16,}\b", re.I),
    re.compile(r"\b[A-Z]{5}[0-9]{4}[A-Z]\b"),  # Indian PAN pattern
    re.compile(r"\b\d{4}\s?\d{4}\s?\d{4}\b(?=.*aadhaar)", re.I),
)


def _scan_egress_obj(obj: Any, path: str = "") -> Optional[str]:
    if isinstance(obj, dict):
        for k, v in obj.items():
            kl = str(k).lower()
            if any(fk in kl for fk in FORBIDDEN_EGRESS_KEYS):
                return f"forbidden_key:{k}"
            if kl == "is_private_doc" and v is True and not obj.get("llm_consent"):
                return "private_document_without_consent"
            hit = _scan_egress_obj(v, f"{path}.{k}")
            if hit:
                return hit
    elif isinstance(obj, list):
        for i, item in enumerate(obj):
            hit = _scan_egress_obj(item, f"{path}[{i}]")
            if hit:
                return hit
    elif isinstance(obj, str):
        low = obj.lower()
        for fk in ("owner_name", "seller_contact", "user_profile", "personal_places", "buyer_identity"):
            if f'"{fk}"' in low or f"'{fk}'" in low or f"{fk}:" in low:
                return f"forbidden_marker:{fk}"
        for rx in _SECRET_PATTERNS:
            if rx.search(obj):
                return "secret_or_pii_pattern"
    return None


def enforce_egress_policy(
    messages: List[Dict[str, Any]],
    *,
    is_private_document: bool = False,
    builder_consented: bool = False,
) -> None:
    """
    Enforce data egress rules at the LLM client boundary.
    Logs payload sizes only (never content) and raises DeepSeekEgressBlockedError on violation.
    """
    total_chars = sum(len(json.dumps(m, default=str)) for m in (messages or []))
    if is_private_document and (not settings.PRIVATE_DOCS_TO_LLM or not builder_consented):
        logger.warning("Egress blocked: private_document_without_consent size_chars=%d", total_chars)
        raise DeepSeekEgressBlockedError("Private document cannot be sent to external LLM without consent.")

    violation = _scan_egress_obj(messages)
    if violation:
        logger.warning("Egress blocked: reason=%s size_chars=%d", violation, total_chars)
        raise DeepSeekEgressBlockedError(f"Payload blocked by data egress policy ({violation}).")


@dataclass
class JobUsage:
    prompt_tokens: int = 0
    completion_tokens: int = 0
    cached_tokens: int = 0
    cost_usd: float = 0.0
    calls: int = 0


# In-memory per-user daily quota & per-job usage trackers
_USER_DAILY_COUNTS: Dict[str, int] = {}
_RATE_LIMIT_TIMESTAMPS: List[float] = []
_ADMIN_ALERTS: List[Dict[str, Any]] = []


def get_admin_alerts() -> List[Dict[str, Any]]:
    return list(_ADMIN_ALERTS)


def _estimate_cost_usd(model: str, prompt_tok: int, completion_tok: int, cached_tok: int) -> float:
    uncached = max(0, prompt_tok - cached_tok)
    if "pro" in (model or "").lower():
        return round((cached_tok * 0.022 + uncached * 0.66 + completion_tok * 1.98) / 1_000_000.0, 6)
    return round((cached_tok * 0.003 + uncached * 0.15 + completion_tok * 0.60) / 1_000_000.0, 6)


class DeepSeekClient:
    """OpenAI-compatible DeepSeek client with retries, rate limiting, quotas, and egress filtering."""

    def __init__(
        self,
        api_key: Optional[str] = None,
        base_url: Optional[str] = None,
        http_client: Optional[httpx.AsyncClient] = None,
    ):
        self.api_key = (api_key if api_key is not None else settings.DEEPSEEK_API_KEY).strip()
        self.base_url = (base_url if base_url is not None else settings.DEEPSEEK_BASE_URL).rstrip("/")
        self.http_client = http_client

    def is_configured(self) -> bool:
        return bool(self.api_key)

    @staticmethod
    def _check_rate_limit(max_per_minute: int = 60) -> None:
        now = time.time()
        while _RATE_LIMIT_TIMESTAMPS and (now - _RATE_LIMIT_TIMESTAMPS[0]) > 60.0:
            _RATE_LIMIT_TIMESTAMPS.pop(0)
        if len(_RATE_LIMIT_TIMESTAMPS) >= max_per_minute:
            raise DeepSeekQuotaExceededError("Client-side DeepSeek rate limit reached.")
        _RATE_LIMIT_TIMESTAMPS.append(now)

    @staticmethod
    def _check_user_quota(user_id: Optional[int]) -> None:
        if user_id is None:
            return
        day_key = f"{user_id}:{datetime.date.today().isoformat()}"
        cur = _USER_DAILY_COUNTS.get(day_key, 0)
        if cur >= settings.DEEPSEEK_DAILY_USER_QUOTA:
            raise DeepSeekQuotaExceededError("Daily DeepSeek quota exceeded for user.")
        _USER_DAILY_COUNTS[day_key] = cur + 1

    async def chat(
        self,
        messages: List[Dict[str, Any]],
        *,
        use_deep: bool = False,
        use_thinking: bool = False,
        json_mode: bool = False,
        schema_cls: Optional[Type[BaseModel]] = None,
        tools: Optional[List[Dict[str, Any]]] = None,
        job_id: Optional[int] = None,
        user_id: Optional[int] = None,
        usage_tracker: Optional[JobUsage] = None,
        is_private_document: bool = False,
        builder_consented: bool = False,
        max_tokens: Optional[int] = None,
    ) -> Dict[str, Any]:
        if not self.is_configured():
            raise DeepSeekUnavailableError("Web analysis is not available yet")
        if circuit_breaker.is_open("deepseek"):
            raise DeepSeekUnavailableError("DeepSeek circuit breaker is open")

        enforce_egress_policy(
            messages,
            is_private_document=is_private_document,
            builder_consented=builder_consented,
        )
        self._check_user_quota(user_id)
        self._check_rate_limit()

        model = settings.DEEPSEEK_MODEL_DEEP if use_deep else settings.DEEPSEEK_MODEL_FAST
        thinking_enabled = bool(use_thinking and settings.DEEPSEEK_ENABLE_THINKING_FOR_AGENT)
        logger.info(
            "DeepSeek request job_id=%s model=%s thinking=%s json_mode=%s",
            job_id,
            model,
            thinking_enabled,
            json_mode,
        )

        endpoint = f"{self.base_url}/chat/completions"
        if not self.base_url.endswith("/v1") and "api.deepseek.com" not in self.base_url:
            endpoint = f"{self.base_url}/v1/chat/completions"

        headers = {
            "Authorization": f"Bearer {self.api_key}",
            "Content-Type": "application/json",
        }

        cur_messages = list(messages)
        json_repair_attempts = 0
        max_json_repairs = 2

        while True:
            payload: Dict[str, Any] = {
                "model": model,
                "messages": cur_messages,
                "temperature": settings.DEEPSEEK_TEMPERATURE,
                "max_tokens": max_tokens or settings.DEEPSEEK_MAX_TOKENS,
                "thinking": {"type": "enabled" if thinking_enabled else "disabled"},
            }
            if json_mode or schema_cls is not None:
                payload["response_format"] = {"type": "json_object"}
            if tools:
                payload["tools"] = tools

            resp_json = await self._post_with_retries(endpoint, headers, payload)

            usage = resp_json.get("usage") or {}
            pt = int(usage.get("prompt_tokens") or 0)
            ct = int(usage.get("completion_tokens") or 0)
            cached = int((usage.get("prompt_tokens_details") or {}).get("cached_tokens") or 0)
            cost = _estimate_cost_usd(model, pt, ct, cached)
            if usage_tracker is not None:
                usage_tracker.prompt_tokens += pt
                usage_tracker.completion_tokens += ct
                usage_tracker.cached_tokens += cached
                usage_tracker.cost_usd = round(usage_tracker.cost_usd + cost, 6)
                usage_tracker.calls += 1

            choice = (resp_json.get("choices") or [{}])[0]
            msg = choice.get("message") or {}
            content = msg.get("content") or ""
            tool_calls = msg.get("tool_calls") or []

            if tool_calls or (not json_mode and schema_cls is None):
                return {
                    "model": model,
                    "content": content,
                    "tool_calls": tool_calls,
                    "usage": {"prompt_tokens": pt, "completion_tokens": ct, "cached_tokens": cached, "cost_usd": cost},
                }

            # Parse & validate JSON
            try:
                clean = content.strip()
                if clean.startswith("```json"):
                    clean = clean[7:].strip()
                elif clean.startswith("```"):
                    clean = clean[3:].strip()
                if clean.endswith("```"):
                    clean = clean[:-3].strip()
                parsed_obj = json.loads(clean)
                if schema_cls is not None:
                    validated = schema_cls.model_validate(parsed_obj)
                    parsed_obj = validated.model_dump()
                return {
                    "model": model,
                    "content": content,
                    "parsed": parsed_obj,
                    "tool_calls": [],
                    "usage": {"prompt_tokens": pt, "completion_tokens": ct, "cached_tokens": cached, "cost_usd": cost},
                }
            except (json.JSONDecodeError, ValidationError) as err:
                if json_repair_attempts >= max_json_repairs:
                    raise DeepSeekError(f"Invalid JSON/schema after {max_json_repairs} retries: {err}") from err
                json_repair_attempts += 1
                cur_messages.append({"role": "assistant", "content": content})
                cur_messages.append({
                    "role": "user",
                    "content": f"Your response failed JSON/schema validation: {err}. Return strictly valid JSON matching the schema.",
                })

    async def _post_with_retries(
        self,
        endpoint: str,
        headers: Dict[str, str],
        payload: Dict[str, Any],
    ) -> Dict[str, Any]:
        max_retries = max(0, int(settings.DEEPSEEK_MAX_RETRIES))
        timeout = float(settings.DEEPSEEK_TIMEOUT_SECONDS)

        for attempt in range(max_retries + 1):
            try:
                if self.http_client is not None:
                    resp = await self.http_client.post(endpoint, headers=headers, json=payload)
                else:
                    async with httpx.AsyncClient(timeout=timeout) as client:
                        resp = await client.post(endpoint, headers=headers, json=payload)

                status_code = getattr(resp, "status_code", 200)
                if status_code == 402:
                    alert = {
                        "type": "billing_402",
                        "message": "DeepSeek API returned 402 Payment Required; stopping requests.",
                        "timestamp": datetime.datetime.utcnow().isoformat(),
                    }
                    _ADMIN_ALERTS.append(alert)
                    logger.error(alert["message"])
                    circuit_breaker.record_failure("deepseek")
                    raise DeepSeekPaymentRequiredError(alert["message"])

                if status_code in (408, 429) or status_code >= 500:
                    if attempt < max_retries:
                        backoff = (2 ** attempt) * 0.5 + random.uniform(0.0, 0.3)
                        await asyncio.sleep(backoff)
                        continue
                    circuit_breaker.record_failure("deepseek")
                    resp.raise_for_status()

                if 400 <= status_code < 500:
                    # Do not retry other 4xx
                    resp.raise_for_status()

                circuit_breaker.record_success("deepseek")
                return resp.json()
            except DeepSeekPaymentRequiredError:
                raise
            except httpx.HTTPStatusError as exc:
                if exc.response.status_code in (408, 429) or exc.response.status_code >= 500:
                    circuit_breaker.record_failure("deepseek")
                raise DeepSeekError(f"DeepSeek HTTP {exc.response.status_code}") from exc
            except (httpx.TimeoutException, httpx.TransportError) as exc:
                if attempt < max_retries:
                    backoff = (2 ** attempt) * 0.5 + random.uniform(0.0, 0.3)
                    await asyncio.sleep(backoff)
                    continue
                circuit_breaker.record_failure("deepseek")
                raise DeepSeekUnavailableError(f"DeepSeek transport error: {exc}") from exc

        raise DeepSeekUnavailableError("DeepSeek request exhausted retries")
