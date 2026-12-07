# 03 — Backend Modules Inventory

> Complete inventory of routers, core services, deterministic engines, and agent/LLM modules in `apps/api/app/`.

---

## 1. API Routers (`apps/api/app/routers/`)

| Router File (Lines) | Prefix | Public Functions / Endpoints | Reads / Writes (DB, Cache, External APIs) | Frontend Caller(s) |
|---|---|---|---|---|
| [auth.py](file:///d:/Ref-Prop/apps/api/app/routers/auth.py) (85L) | `/auth` | `register`, `login`, `get_me`, `demo_login` | Reads/writes `User`; issues JWT | `LoginPage.tsx`, `RegisterPage.tsx`, `AuthContext.tsx` |
| [properties.py](file:///d:/Ref-Prop/apps/api/app/routers/properties.py) (587L) | `""` | `list_published_properties`, `get_property_detail`, `create_property`, `update_property`, `publish_property`, `unpublish_property`, `get_seller_property_detail`, `delete_property`, `list_seller_properties`, `get_seller_analytics` | Reads/writes `Property` (columns + `modules_data` JSON); reads `builder_schema.json` for `validate_publish_completeness`. Does **not** write to normalized tables (`PropertyPhase`, `Block`, `UnitType`, etc.) | `LandingPage`, `DirectoryPage`, `PropertyDetailPage`, `BuilderPage`, `BuilderReviewPage`, `SellerDashboard`, `SellerListingsPage`, `EditListingPage`, `NewListingPage` |
| [feature_intelligence.py](file:///d:/Ref-Prop/apps/api/app/routers/feature_intelligence.py) (673L) | `""` | `get_feature_intelligence`, `answer_feature_followup`, `get_advisor_read_endpoint`, `invalidate_cache`, `feature_intelligence_health` | Reads `Property`, `Document`, `ExtractedFact`; reads/writes `FeatureIntelligenceCacheEntry` & `FeatureIntelligenceJob`; calls `packet_builder`, `ai_feature_analyst`, `advisor_pipeline` | `SectionAIAnalysis.tsx`, `SectionAIAnalysisCard.tsx`, `AdvisorReadCard.tsx`, `StandoutAIAnalysis.tsx`, `AIAssistantChat.tsx` |
| [intelligence.py](file:///d:/Ref-Prop/apps/api/app/routers/intelligence.py) (311L) | `/intelligence` | `get_property_intelligence`, `refresh_property_intelligence`, `get_property_evidence_layer`, `get_property_ai_report`, `generate_property_ai_report_endpoint`, `compare_properties_endpoint`, `get_pricing_intelligence_endpoint`, `get_module_intelligence_endpoint` | Reads `Property`, `PropertyIntelligenceReport`, `Evidence`, `Amenity`; calls `pipeline`, `evidence`, `ai_analyst`, `comparator`, `calculators/*` | `AIPropertyIntelligenceCard.tsx`, `ComparePropertiesPage.tsx`, `ModuleIntelligencePanel.tsx` |
| [ai_placeholder.py](file:///d:/Ref-Prop/apps/api/app/routers/ai_placeholder.py) (77L) | `/intelligence` | `get_ai_intelligence_placeholder` | Legacy/fallback route (`GET /intelligence/properties/{id}`) | Legacy callers |
| [property_analysis.py](file:///d:/Ref-Prop/apps/api/app/routers/property_analysis.py) (1228L) | `/v1/property-analysis` | `get_property_analysis_config`, `extract_from_link`, `extract_from_pasted_text`, `extract_from_pdf_upload`, `describe_picture`, `extract_from_screenshot_upload`, `search_other_sources`, `run_agent_research`, `confirm_job_details`, `run_job_analysis`, `get_job_status`, `cancel_job` | Reads/writes `PropertyAnalysisJob`; calls `web_fetcher`, `web_extractor`, `web_search`, `agent.runner`, `web_analysis_pipeline`, `DeepSeekClient` | `PropertyAnalysisPage.tsx`, `LivePropertyAnalysis.tsx` |
| [documents.py](file:///d:/Ref-Prop/apps/api/app/routers/documents.py) (292L) | `""` | `upload_property_document`, `list_property_documents`, `download_document`, `retry_document_extraction`, `list_property_discrepancies`, `resolve_discrepancy`, `confirm_extracted_fact` | Reads/writes `Document`, `DocumentPage`, `ExtractedFact`, `Discrepancy`; calls `document_pipeline` | `PropertyDetailPage.tsx`, `BuilderPage.tsx` |
| [uploads.py](file:///d:/Ref-Prop/apps/api/app/routers/uploads.py) (229L) | `/uploads` | `upload_photo`, `upload_document`, `get_private_document`, `delete_uploaded_file` | Local filesystem storage (`uploads/`); validates extensions & sizes | `MediaUploader.tsx`, `BuilderPage.tsx` |
| [geocoding.py](file:///d:/Ref-Prop/apps/api/app/routers/geocoding.py) (187L) | `/geocoding` | `search_address`, `autocomplete_address`, `get_address_from_coordinates`, `suggest_nearby_places` | External Nominatim / Overpass HTTP APIs + `SimpleTTLCache` | `LocationPicker.tsx`, `BuilderPage.tsx` |
| [routing.py](file:///d:/Ref-Prop/apps/api/app/routers/routing.py) (89L) | `/routing` | `compute_route`, `compute_point_metrics` | External OSRM routing API + `compute_haversine_km` fallback (not Jio API) | `MyCommutePage.tsx` |
| [enquiries.py](file:///d:/Ref-Prop/apps/api/app/routers/enquiries.py) (123L) | `""` | `submit_enquiry`, `get_buyer_enquiries`, `get_seller_enquiries`, `reply_to_enquiry` | Reads/writes `Enquiry` | `PropertyDetailPage.tsx`, `BuyerEnquiriesPage.tsx`, `SellerEnquiriesPage.tsx` |
| [wishlists.py](file:///d:/Ref-Prop/apps/api/app/routers/wishlists.py) (70L) | `/wishlists` | `get_user_wishlist`, `add_to_wishlist`, `remove_from_wishlist` | Reads/writes `Wishlist` | `WishlistPage.tsx`, `PropertyDetailPage.tsx`, `DashboardPage.tsx` |
| [admin.py](file:///d:/Ref-Prop/apps/api/app/routers/admin.py) (594L) | `/admin` | `get_admin_overview`, `admin_list_properties`, `admin_update_listing_status`, `admin_list_research_jobs`, `admin_list_data_sources`, `admin_retry_research_job`, `admin_ping_live_data_sources`, `admin_list_quality_issues`, `admin_resolve_quality_issue`, `admin_list_audit_logs`, `admin_run_quality_audit`, `admin_operational_metrics`, domain policies & review queue | Reads/writes `Property`, `ResearchJob`, `DataSource`, `DataQualityIssue`, `AuditLog`, `DomainReviewQueue`, `Amenity`; checks SearXNG & external APIs | `AdminOverviewPage`, `AdminListingsPage`, `ResearchJobsPage`, `DataSourcesPage`, `DataQualityIssuesPage`, `AuditLogPage` |
| [admin_feedback.py](file:///d:/Ref-Prop/apps/api/app/routers/admin_feedback.py) (679L) | `/admin` | `upsert_admin_feedback`, `update_admin_feedback`, `delete_admin_feedback`, `list_admin_feedback`, `admin_feedback_summary`, `export_admin_feedback`, `admin_analysis_review_queue` | Reads/writes `AnalysisFeedback`, `PropertyAnalysisJob` (**7 unauthenticated/public endpoints** — Phase 0 §I) | `AdminAnalysisReviewPage.tsx`, `AdminFeedback.tsx` |

---

## 2. Core Services, AI, Web & Deterministic Engines (`apps/api/app/services/`)

### 2.1 AI, Packet & Advisor Services
| Module (Lines) | Purpose | Key Public Functions / Classes | Reads / Writes |
|---|---|---|---|
| [packet_builder.py](file:///d:/Ref-Prop/apps/api/app/services/packet_builder.py) | Assembles per-module deterministic calculation packet | `filter_by_allow_list`, `build_calculation_packet(property_dict, module, ...)` | Reads `Property` dict + `modules_data`; calls `engines/*`, `air_quality.fetch_air_quality_7d`, `overpass.fetch_nearby_pois`, `advisor_pipeline.generate_advisor_read` |
| [ai_feature_analyst.py](file:///d:/Ref-Prop/apps/api/app/services/ai_feature_analyst.py) (772L) | 2-step LLM generator + deterministic fallback for section tabs | `generate_feature_intelligence`, `build_fallback_intelligence`, `generate_calculation_fallback_findings`, `get_master_prompt`, `clean_json_response` | Reads `prompts/feature_master_prompt.md`; calls `DeepSeekClient`; validates via `finding_validator` |
| [advisor_pipeline.py](file:///d:/Ref-Prop/apps/api/app/services/advisor_pipeline.py) (655L) | Cross-engine candidate gathering & materiality scoring | `CandidateFinding`, `gather_candidates`, `score_and_select_findings`, `generate_advisor_read` | Calls `world/*`, `market/peer_engine`, `record/record_source`, `buyer/profile`, `config/advisor_weights` |
| [ai_analyst.py](file:///d:/Ref-Prop/apps/api/app/services/ai_analyst.py) (452L) | Full property intelligence report & personalized assessment | `generate_property_intelligence_report`, `build_personalized_assessment`, `validate_and_repair_citations`, `generate_deterministic_fallback_report` | Reads `Property`, `Amenity`, `Evidence`; calls `DeepSeekClient` |
| [comparator.py](file:///d:/Ref-Prop/apps/api/app/services/comparator.py) (218L) | Evidence-backed multi-property comparison | `compare_properties_evidence` | Reads `Property`, `Evidence`, `Amenity`, `overpass` |
| [finding_validator.py](file:///d:/Ref-Prop/apps/api/app/services/finding_validator.py) | Strict grounding & schema validator for AI findings/briefings | `validate_finding`, `validate_briefing`, `validate_fallback_payload` | Pure validation against calculation packet |
| [uniqueness_guard.py](file:///d:/Ref-Prop/apps/api/app/services/uniqueness_guard.py) (144L) | Shingle-similarity guard preventing repetitive boilerplate | `normalize_finding_text`, `shingle_similarity`, `check_findings_similarity`, `compute_distinct_finding_ratio` | Pure text analysis |
| [llm/deepseek_client.py](file:///d:/Ref-Prop/apps/api/app/services/llm/deepseek_client.py) (361L) | DeepSeek API client, budget & egress policy enforcement | `DeepSeekClient`, `JobUsage`, `enforce_egress_policy`, `get_admin_alerts` | External `api.deepseek.com` |

### 2.2 Web Analysis, Search, Fetch & Agent Services
| Module (Lines) | Purpose | Key Public Functions / Classes | Reads / Writes |
|---|---|---|---|
| [web_analysis_pipeline.py](file:///d:/Ref-Prop/apps/api/app/services/web_analysis_pipeline.py) (580L) | End-to-end link/property research orchestrator | `build_search_queries`, `run_web_analysis_job` | Updates `PropertyAnalysisJob`; calls `web_search`, `web_fetcher`, `web_extractor`, `air_quality`, `overpass`, `DeepSeekClient`, `web_analysis_validator` |
| [web_analysis_validator.py](file:///d:/Ref-Prop/apps/api/app/services/web_analysis_validator.py) (129L) | Validates sun geometry & web report grounding | `validate_sun_geometry`, `validate_web_analysis_report` | Pure validation against Evidence Ledger & engine numbers |
| [web_search.py](file:///d:/Ref-Prop/apps/api/app/services/web_search.py) (567L) | Multi-provider web search + domain tiering | `SearXNGSearchProvider`, `DeepSeekSearchProvider`, `CompositeSearchProvider`, `JobBudgetTracker`, `classify_domain_tier`, `get_domain_policy`, `check_searxng_health` | SearXNG / DeepSeek Search; reads source policy & `DomainReviewQueue` |
| [web_fetcher.py](file:///d:/Ref-Prop/apps/api/app/services/web_fetcher.py) (658L) | SSRF-safe HTTP + Crawl4AI JS-rendering + DeepSeek fetch | `SsrSafePageFetcher`, `DeepSeekPageFetcher`, `CompositePageFetcher`, `fetch_safe_url`, `render_js_page_with_crawl4ai`, `detect_block_markers` | External target URLs & Crawl4AI service |
| [web_extractor.py](file:///d:/Ref-Prop/apps/api/app/services/web_extractor.py) (1042L) | HTML -> text, prompt-injection guard, verbatim quote verifier | `detect_prompt_injection`, `extract_visible_text_and_structured`, `verify_quote_verbatim`, `extract_listing_fields` | Pure HTML/text + `DeepSeekClient` |
| [agent/runner.py](file:///d:/Ref-Prop/apps/api/app/services/agent/runner.py) (648L) | Multi-step autonomous property research agent | `PropertyResearchAgent`, `load_agent_master_prompt`, `verify_quote_in_text`, `is_result_relevant` | Calls `web_search`, `web_fetcher`, `DeepSeekClient` |
| [document_pipeline.py](file:///d:/Ref-Prop/apps/api/app/services/document_pipeline.py) (470L) | PDF/doc ingestion, SHA-256, page extraction & fact matching | `validate_magic_bytes`, `compute_sha256`, `extract_pages_from_file`, `verify_quote_on_page` | Writes `Document`, `DocumentPage`, `ExtractedFact`, `Discrepancy` |

### 2.3 Deterministic Engines & Support Services
| Module (Lines) | Purpose | Key Public Functions |
|---|---|---|
| [engines/pricing_engine.py](file:///d:/Ref-Prop/apps/api/app/services/engines/pricing_engine.py) (429L) | True cheque, marginal cost, usable foot, floor-rise conflict | `offer_skew`, `marginal_cost`, `usable_foot`, `parse_numeric_charge`, `check_floor_rise_conflict`, `true_cheque` |
| [engines/spatial_engine.py](file:///d:/Ref-Prop/apps/api/app/services/engines/spatial_engine.py) (371L) | Density/floor, unit count consistency, basement footprint | `density_per_floor`, `consistency`, `basement_footprint`, `straight_line_distances`, `solar_shadow` |
| [engines/solar_engine.py](file:///d:/Ref-Prop/apps/api/app/services/engines/solar_engine.py) (375L) & `world/solar_engine.py` (396L) | Solar azimuth/altitude, tower shadows, facade sunlight | `sun_pos`, `calculate_solar_seasons`, `calculate_tower_shadows`, `calculate_facade_sunlight`, `calculate_price_orientation_delta`, `calculate_central_green_shade` |
| [engines/commute_engine.py](file:///d:/Ref-Prop/apps/api/app/services/engines/commute_engine.py) (143L) | Annual commute hours & implied speed | `annual_commute_hours`, `implied_speed` |
| [engines/air_engine.py](file:///d:/Ref-Prop/apps/api/app/services/engines/air_engine.py) (221L) & `world/air_engine.py` (220L) | 7-day PM2.5 / AQI stats & cleanest/worst windows | `calculate_air_quality_metrics` |
| [engines/standout_engine.py](file:///d:/Ref-Prop/apps/api/app/services/engines/standout_engine.py) (361L) | Peer cohort standout metrics | `calculate_property_standout_metrics`, `compute_peer_cohort_analysis` |
| [engines/audit_engine.py](file:///d:/Ref-Prop/apps/api/app/services/engines/audit_engine.py) (91L) | Claim vs expected value ledger checks | `claim_ledger` |
| [engines/market/peer_engine.py](file:///d:/Ref-Prop/apps/api/app/services/engines/market/peer_engine.py) (225L) | Nearby peer cohort pricing & density benchmarks | `extract_market_metrics`, `compute_peer_engine_analysis` |
| [engines/world/map_engine.py](file:///d:/Ref-Prop/apps/api/app/services/engines/world/map_engine.py) (210L) | Haversine distance, bearing & compass direction | `haversine_distance_m`, `bearing_degrees`, `deg_to_compass`, `compute_map_engine_analysis` |
| [engines/world/terrain_engine.py](file:///d:/Ref-Prop/apps/api/app/services/engines/world/terrain_engine.py) (108L) | Site elevation & relative terrain delta | `compute_terrain_elevation_analysis` |
| [engines/record/record_source.py](file:///d:/Ref-Prop/apps/api/app/services/engines/record/record_source.py) (134L) | RERA/registration cross-check vs builder data | `lookup_registration`, `compare_record_with_builder_data` |
| [engines/buyer/profile.py](file:///d:/Ref-Prop/apps/api/app/services/engines/buyer/profile.py) (150L) | Buyer household & priority profile parser | `parse_buyer_profile` |
| [calculators/pricing.py](file:///d:/Ref-Prop/apps/api/app/services/calculators/pricing.py) (99L) & [module_intelligence.py](file:///d:/Ref-Prop/apps/api/app/services/calculators/module_intelligence.py) (214L) | Legacy pricing & module intelligence calculators | `calculate_pricing_intelligence`, `analyze_module_intelligence` |
| [air_quality.py](file:///d:/Ref-Prop/apps/api/app/services/air_quality.py) (158L), `cache.py` (56L), `circuit_breaker.py` (43L), `security.py` (31L) | Open-Meteo/official monitor AQI fetch, TTL cache, circuit breaker, SSRF URL check | `fetch_air_quality_7d`, `SimpleTTLCache`, `CircuitBreaker`, `validate_safe_external_url` |

---

## 3. Sequence Diagrams

### 3.1 (a) Buyer Opens an AI Analysis Tab
```mermaid
sequenceDiagram
    actor Buyer
    participant UI as SectionAIAnalysis.tsx
    participant API as feature_intelligence.py
    participant DB as FeatureIntelligenceCacheEntry
    participant PB as packet_builder.py
    participant ENG as Deterministic Engines & External APIs
    participant LLM as ai_feature_analyst.py (DeepSeek)
    participant VAL as finding_validator.py

    Buyer->>UI: Expands section & clicks "Get an analysis"
    UI->>API: GET /properties/{id}/feature-intelligence?module=...
    API->>DB: Lookup cached entry (by property hash + module)
    alt Cache Hit
        DB-->>API: Return cached JSON
    else Cache Miss
        API->>PB: build_calculation_packet(property, module)
        PB->>ENG: Run pricing/spatial/solar/commute/air/overpass
        ENG-->>PB: Deterministic metrics + CalcResult
        PB-->>API: Calculation packet
        API->>LLM: Step 1: Generate 2-3 findings (feature_master_prompt.md)
        LLM->>VAL: validate_finding(finding, packet)
        alt Validation Fails / LLM Unavailable
            LLM->>LLM: build_fallback_intelligence()
        else Validation Passes
            LLM->>LLM: Step 2: _generate_module_briefing_step()
            LLM->>VAL: validate_briefing()
        end
        LLM-->>API: Structured section JSON
        API->>DB: Store in FeatureIntelligenceCacheEntry
    end
    API-->>UI: 200 OK (briefing, findings, visual, questions)
    UI-->>Buyer: Renders SectionAIAnalysisCard + SectionAIAnalysisVisual
```

### 3.2 (b) User Submits a Property Link
```mermaid
sequenceDiagram
    actor User
    participant UI as PropertyAnalysisPage.tsx
    participant API as property_analysis.py
    participant FETCH as web_fetcher.py
    participant EXT as web_extractor.py
    participant DB as PropertyAnalysisJob
    participant PIPE as web_analysis_pipeline.py
    participant SRCH as web_search.py (SearXNG/DeepSeek)
    participant VAL as web_analysis_validator.py

    User->>UI: Pastes listing URL & clicks Extract
    UI->>API: POST /v1/property-analysis/extract-link
    API->>FETCH: fetch_safe_url(url) (SSRF check + HTTP / Crawl4AI)
    FETCH-->>API: FetchResult (HTML or blocked_reason)
    API->>EXT: extract_visible_text_and_structured() + extract_listing_fields()
    EXT-->>API: Extracted fields + verbatim quotes
    API->>DB: Create PropertyAnalysisJob (extracted_fields)
    API-->>UI: Return job_id + extracted preview
    User->>UI: Confirms details & clicks Run Analysis
    UI->>API: POST /v1/property-analysis/{job_id}/confirm & /run
    API->>PIPE: run_web_analysis_job(job)
    PIPE->>SRCH: build_search_queries() -> provider.search()
    SRCH-->>PIPE: Ranked URLs (filtered by domain policy)
    PIPE->>FETCH: Concurrent fetch_safe_url() up to FETCH_MAX_PAGES
    PIPE->>EXT: _extract_claims_from_excerpt() -> Evidence Ledger
    PIPE->>PIPE: _run_engines_on_pin() (AQI, Overpass, Solar, Peer)
    PIPE->>PIPE: _generate_llm_summary() (DeepSeekClient)
    PIPE->>VAL: validate_web_analysis_report(report, ledger, engine_nums)
    PIPE->>DB: Save report + research_log, status="completed"
    UI->>API: Poll GET /v1/property-analysis/{job_id}
    API-->>UI: Completed job + report
    UI-->>User: LivePropertyAnalysis + CoverageReportCard
```
