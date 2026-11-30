# Licenses & Attribution

## Libraries & Services
- **FastAPI / Starlette / Pydantic / SQLAlchemy / Alembic / httpx**: MIT / BSD-3-Clause
- **trafilatura** (`1.12.2`): Apache-2.0
- **extruct** (`0.17.0`): BSD-3-Clause
- **tldextract** (`5.1.3`): BSD-3-Clause
- **PyMuPDF / pdfplumber / pytesseract / Pillow**: AGPL-3.0 / MIT / Apache-2.0
- **SearXNG** (self-hosted container): AGPL-3.0 (internal search service only; forwards queries to configured external search engines whose terms apply; production deployments may swap in a licensed commercial search API via the `SearchProvider` interface).
- **Crawl4AI** (`RENDER_JS_PAGES=false` by default, isolated container): **Apache-2.0**
  - Attribution: Includes [Crawl4AI](https://github.com/unclecode/crawl4ai) (Apache License 2.0) for optional isolated JavaScript page rendering. Firecrawl (AGPL-3.0) is not used.

## Models (Configured via Environment Variables)
- **Text Extraction & Analysis LLM** (`LLM_TEXT_MODEL`): Open-weight instruct model served via OpenAI-compatible runtime (vLLM / Ollama), Apache-2.0 / respective open model license.
- **Vision-Language Model** (`LLM_VISION_MODEL`): Open vision-language instruct model (e.g. Qwen-VL family, Apache-2.0 / Qwen license).
- **Optional Embeddings / Reranker** (`EMBEDDING_MODEL`, `RERANKER_MODEL`): Open multilingual embedding/reranker models (MIT / Apache-2.0).
