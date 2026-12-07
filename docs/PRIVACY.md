# Data Privacy & External AI Egress Policy

> **IMPORTANT — Legal Review Required:** Legal review of the external LLM provider's current Terms of Service and Privacy Policy is **required before production deployment**. No claim of zero data retention or specific data-storage jurisdiction is made here.

## Exact Payloads Sent to DeepSeek
When `DEEPSEEK_API_KEY` is configured and AI analysis or research is triggered, the backend sends only:
1. **Search queries (`/v1/tools/search`):** Confirmed `project_name`, `locality`, `city`, and optional `builder` name (plus catalogue query hints). Never personal user identifiers or postal codes.
2. **Allowed page URLs (`/v1/tools/fetch`):** Only URLs whose registered domain has `policy: "allow"` in `apps/api/app/config/source_policy.json` (and never `reference`-tier domains for project field extraction).
3. **Chat completions (`/chat/completions`):**
   - Publicly fetched text excerpts from `"allow"`-policy pages (up to 12,000 characters) for structured fact extraction.
   - Deterministic calculation packets derived from approved property metrics (for module findings/briefings).
   - Sanitized buyer follow-up questions alongside the relevant calculation packet.

## What Is Blocked by `enforce_egress_policy`
Before every outbound LLM call, `enforce_egress_policy` in `apps/api/app/services/llm/deepseek_client.py` rejects any payload containing:
- `owner_name`, `seller_contact`, `user_profile`, `personal_places`, `buyer_identity`
- PAN numbers, Aadhaar numbers, API keys, bearer tokens, or database credentials
- Private builder documents unless **both** `PRIVATE_DOCS_TO_LLM=true` **and** explicit per-upload `builder_consented=true` (`llm_consent` checkbox, off by default) are set.

## Local-Only Processing & Logging
- **Images & Scanned PDFs:** Processed locally via **Tesseract OCR + Poppler + PyMuPDF + Pillow**. Raw images are not sent to DeepSeek.
- **Server Tools Disabled:** `ENABLE_DEEPSEEK_SERVER_TOOLS=false` prevents the chat model from calling server-side web browsing behind the application's back.
- **Logs:** Outbound calls log only `job_id`, `model`, token counts, and payload character sizes — never secrets or personal data.
