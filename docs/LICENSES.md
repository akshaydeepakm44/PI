# Licenses & Attribution

## Libraries & Services
- **FastAPI / Starlette / Pydantic / SQLAlchemy / Alembic / httpx**: MIT / BSD-3-Clause
- **trafilatura** (`1.12.2`): Apache-2.0
- **extruct** (`0.17.0`): BSD-3-Clause
- **tldextract** (`5.1.3`): BSD-3-Clause
- **PyMuPDF / pdfplumber / pytesseract / Pillow**: AGPL-3.0 / MIT / Apache-2.0
- **SearXNG** (self-hosted container, pinned tag): AGPL-3.0 (internal search service only; SearXNG forwards queries to third-party search engines whose terms apply, and production use may need a licensed search API via the `SearchProvider` interface).
- **Crawl4AI** (`RENDER_JS_PAGES=false` by default, isolated container): **Apache-2.0**
  - Attribution: Includes [Crawl4AI](https://github.com/unclecode/crawl4ai) (Apache License 2.0) for optional isolated JavaScript page rendering. Firecrawl (AGPL-3.0) is not used.

## Models (Configured via Environment Variables)
- **DeepSeek API (`DEEPSEEK_MODEL_FAST`, `DEEPSEEK_MODEL_DEEP`):** Commercial API (`deepseek-flash` / `deepseek-v4-pro`) via `https://api.deepseek.com` (see `docs/PRIVACY.md` for data egress policy and required legal review before production).
- **OCR / Document Parsing:** Tesseract OCR (`tesseract-ocr` / `pytesseract`), Poppler (`poppler-utils`), PyMuPDF, and `pdfplumber` run locally for scanned PDFs and screenshots (no external vision model configured).
