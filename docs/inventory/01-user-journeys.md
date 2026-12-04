# 01 — User Journeys by Role

> **Scope & Status Legend:** Step-by-step actual behaviour in the current codebase (building on [qa/PHASE0_AUDIT.md](file:///d:/Ref-Prop/qa/PHASE0_AUDIT.md) without repeating its summary).
> - **WORKS**: End-to-end wired from UI -> API -> DB/service -> UI response.
> - **PARTIAL**: Works with caveats, hardcoded/demo fallbacks, missing persistence, or unguarded endpoints.
> - **BROKEN**: Fails, no-ops, drops user input, or hits an unimplemented/blocked path.

---

## 1. Visitor (Unauthenticated Public User)

### 1.1 Landing & Directory Browse
| Step | Page / Route | User Action | API Call | DB / Service Effect | What User Sees | Status |
|---|---|---|---|---|---|---|
| 1 | `/` (`LandingPage.tsx`) | Opens portal | `propertyApi.listPublished()` -> `GET /properties` | Queries `Property` where `status == 'published'` (`properties.py:list_published_properties`) | Featured properties & hero search bar | **PARTIAL** (Landing falls back to demo/static cards if empty or offline; see Phase 0 §G) |
| 2 | `/directory` or `/projects` (`DirectoryPage.tsx`) | Filters by city, budget, BHK, search | `GET /properties?...` | Filters `Property` rows in `properties.py` | Filtered property grid | **WORKS** |
| 3 | `/map` (`InteractiveMapPage.tsx`) | Explores map pins | `GET /properties` | Reads `latitude`, `longitude`, `asking_price` | Leaflet map with property markers (`PropertyMap.tsx`) | **WORKS** |

### 1.2 Sign-Up & Login
| Step | Page / Route | User Action | API Call | DB / Service Effect | What User Sees | Status |
|---|---|---|---|---|---|---|
| 1 | `/register` (`RegisterPage.tsx`) | Submits name, email, password, role | `authApi.register()` -> `POST /auth/register` (`auth.py:register`) | Creates `User` row with hashed password; returns JWT | Redirects to dashboard/home; token stored via `AuthContext` | **WORKS** (Google sign-in & admin invite flow missing — Phase 0 §D) |
| 2 | `/login` (`LoginPage.tsx`) | Submits email & password or clicks demo role button | `POST /auth/login` or `POST /auth/demo-login` (`auth.py`) | Verifies password or returns demo user JWT | Logged-in session in `AuthContext.tsx`; however, `RoleGuard` in `App.tsx:57-59` is a pass-through so all routes are already open without login | **PARTIAL** |
| 3 | Any layout (`PublicLayout.tsx` / `AppLayout.tsx`) | Clicks "Sign out" | None in `PublicLayout.tsx` | `PublicLayout` navigates to `/` without calling `AuthContext.logout()` | User appears signed out by URL only; JWT remains in storage | **BROKEN** |

---

## 2. Buyer

### 2.1 Listing -> Property Detail -> 9-Section AI Analysis
| Step | Page / Route | User Action | API Call | DB / Service Effect | What User Sees | Status |
|---|---|---|---|---|---|---|
| 1 | `/properties/:id` (`PropertyDetailPage.tsx`) | Opens property detail page | `GET /properties/{id}`, `GET /properties/{id}/documents` | Reads `Property` + `modules_data` JSON + `Document` rows | 9 property sections (`neighbourhood`, `liveability`, `commute`, `master-plan`, `towers`, `units`, `amenities`, `sustainability`, `safety`), plus `AdvisorReadCard` and `StandoutAIAnalysis` | **WORKS** |
| 2 | `/properties/:id` (`SectionAIAnalysis.tsx`) | Expands a section & clicks "Get an analysis of this section" | `featureIntelligenceApi.getFeatureIntelligence(propertyId, module)` -> `GET /properties/{id}/feature-intelligence` (`feature_intelligence.py`) | Checks `FeatureIntelligenceCacheEntry` -> builds packet (`packet_builder.py`) -> runs deterministic engines + `DeepSeekClient` (`ai_feature_analyst.py`) -> validates findings (`finding_validator.py`) -> caches result | `SectionAIAnalysisCard.tsx` + `SectionAIAnalysisVisual.tsx` (charts/schematics, findings, builder questions, call CTA) | **PARTIAL** (9 UI sections map to 6 backend modules: `towers` shares `master_plan`, `safety` shares `sustainability`; `SectionAIAnalysis.tsx` also contains `SAMPLE_ANALYSES` fallback) |
| 3 | `/properties/:id` (`SectionAIAnalysisCard.tsx`) | Asks follow-up question in section | `POST /properties/{id}/feature-intelligence/followup` (`feature_intelligence.py:answer_feature_followup`) | Rate-limited via `check_followup_rate_limit`; calls `DeepSeekClient` | Inline advisor answer | **WORKS** |
| 4 | `/properties/:id` (`AdvisorReadCard.tsx`) | Views synthesized Advisor Read (with optional buyer profile) | `POST /properties/{id}/feature-intelligence/advisor` (`feature_intelligence.py:get_advisor_read_endpoint`) | Runs `advisor_pipeline.py:generate_advisor_read` across world/market/record/buyer/builder engines | Prioritized top findings & flip conditions | **WORKS** |

### 2.2 Wishlist, Compare, Commute & Enquiries
| Step | Page / Route | User Action | API Call | DB / Service Effect | What User Sees | Status |
|---|---|---|---|---|---|---|
| 1 | `/properties/:id` / `/wishlist` (`WishlistPage.tsx`) | Saves or removes property | `GET/POST/DELETE /wishlists/{property_id}` (`wishlists.py`) | Inserts/deletes `Wishlist` row for current user | Saved shortlist in `WishlistPage` / `DashboardPage` | **WORKS** (requires auth user; anonymous visitors fall back or fail) |
| 2 | `/compare` (`ComparePropertiesPage.tsx`) | Selects 2–3 properties & runs AI comparison | `POST /intelligence/compare` (`intelligence.py:compare_properties_endpoint`) | Calls `comparator.py:compare_properties_evidence` + `ai_analyst.py` | Side-by-side matrix & AI verdict | **WORKS** |
| 3 | `/commute` (`MyCommutePage.tsx`) | Adds destination & computes route | `POST /routing/route`, `POST /routing/point-metrics` (`routing.py`) | Calls OSRM (`calculate_osrm_route`) & haversine fallback (`compute_haversine_km`), NOT Jio API | Route polyline, distance, duration on `PropertyMap` | **PARTIAL** (OSRM used instead of Jio API — Phase 0 R10) |
| 4 | `/properties/:id` / `/buyer/enquiries` (`BuyerEnquiriesPage.tsx`) | Submits enquiry / "Ask builder" | `POST /enquiries`, `GET /buyer/enquiries` (`enquiries.py`) | Inserts `Enquiry` row | Confirmation toast & enquiry thread | **WORKS** |

### 2.3 Property Analysis from a Link / Text / PDF / Image
| Step | Page / Route | User Action | API Call | DB / Service Effect | What User Sees | Status |
|---|---|---|---|---|---|---|
| 1 | `/property-analysis` (`PropertyAnalysisPage.tsx`) | Pastes listing URL (or text/PDF/screenshot) | `POST /v1/property-analysis/extract-link` (or `extract-text`, `extract-pdf`, `extract-screenshot`) (`property_analysis.py`) | Creates `PropertyAnalysisJob` (`models.py`), fetches page via `web_fetcher.py` (`SsrSafePageFetcher` / `Crawl4AI` / `DeepSeekPageFetcher`), extracts fields via `web_extractor.py` | Extracted fields preview + source/block diagnostics | **PARTIAL** (`PropertyAnalysisPage.tsx` has 15 `rules-of-hooks` errors; blocked domains require `DomainReviewQueue` / policy checks) |
| 2 | `/property-analysis` (`LivePropertyAnalysis.tsx`) | Confirms extracted details & starts analysis | `POST /v1/property-analysis/{job_id}/confirm` then `POST /v1/property-analysis/{job_id}/run` | Runs `web_analysis_pipeline.py:run_web_analysis_job` (SearXNG/DeepSeek search -> fetch -> Evidence Ledger -> pin engines -> LLM summary -> `web_analysis_validator.py`) | Polls `GET /v1/property-analysis/{job_id}` and renders report + `CoverageReportCard` | **WORKS** (when SearXNG/DeepSeek keys are configured; degrades to pin-only fallback otherwise) |

---

## 3. Builder / Seller

### 3.1 Create, Edit, Draft, Autosave & Publish (`BuilderPage.tsx`)
| Step | Page / Route | User Action | API Call | DB / Service Effect | What User Sees | Status |
|---|---|---|---|---|---|---|
| 1 | `/builder` or `/builder/create` (`BuilderPage.tsx`) | Fills 3 section groups (`project_info_1`, `project_info_2`, `unit_level_info`, 17+ sub-tabs) & location picker (`LocationPicker.tsx`) | `GET /geocoding/autocomplete`, `GET /geocoding/nearby` (`geocoding.py`), `POST /uploads/photo`, `POST /uploads/document` (`uploads.py`) | Saves uploaded files to local disk; geocoding via external/Nominatim proxy | Populated form state across 84 `useState` hooks | **PARTIAL** (13 UI state fields — e.g. `landscapedGreenArea`, `totalBuiltUpArea`, `approachRoadWidth` — are **dropped** in `buildPayload()` and never sent to backend) |
| 2 | `/builder` (`BuilderPage.tsx`) | Clicks Save Draft or triggers autosave | `POST /properties` or `PUT /properties/{id}` (`properties.py:create_property`, `update_property`) | Writes `Property` columns + `modules_data` JSON blob; **never writes** to normalized tables (`PropertyPhase`, `Block`, `UnitType`, `Offer`, `Amenity`, `SustainabilityFeature`, `SafetyFeature`, `Media`) | Autosave timestamp (`savedAtLabel`) & version increment | **PARTIAL** (Normalized tables remain empty; everything lives in `Property.modules_data`) |
| 3 | `/builder` -> `summary` / `/builder/properties/:id/review` (`BuilderSummaryView.tsx`, `BuilderReviewPage.tsx`) | Reviews summary & clicks Publish | `POST /properties/{id}/publish` (`properties.py:publish_property`) | Validates `validate_publish_completeness` against `builder_schema.json` (`10` required sections); sets `status = 'published'` | Published confirmation or missing-fields checklist | **WORKS** |
| 4 | `/seller`, `/seller/listings`, `/seller/properties/:id/edit` (`SellerDashboard.tsx`, `SellerListingsPage.tsx`, `EditListingPage.tsx`) | Manages listings, views analytics & replies to enquiries | `GET /seller/properties`, `GET /seller/analytics`, `GET /seller/enquiries`, `POST /seller/enquiries/{id}/reply` | Reads/updates `Property` and `Enquiry` rows | Seller KPIs, listing table, enquiry replies | **WORKS** (`NewListingPage.tsx` and `EditListingPage.tsx` are legacy parallel editors alongside `BuilderPage.tsx`) |

---

## 4. Admin

### 4.1 Overview, Listing Moderation, Research Jobs & Data Sources
| Step | Page / Route | User Action | API Call | DB / Service Effect | What User Sees | Status |
|---|---|---|---|---|---|---|
| 1 | `/admin` (`AdminOverviewPage.tsx`) | Opens admin dashboard | `GET /admin/overview`, `GET /admin/metrics` (`admin.py`) | Aggregates counts from `Property`, `ResearchJob`, `DataQualityIssue`, `AuditLog` | Platform KPIs & operational metrics | **PARTIAL** (`RoleGuard` in `App.tsx` is a pass-through; backend `admin.py` checks role only on some routes) |
| 2 | `/admin/listings` (`AdminListingsPage.tsx`) | Approves or rejects a listing | `GET /admin/properties`, `PATCH /admin/properties/{id}/status` (`admin.py`) | Updates `Property.verification_status` / `status` & writes `AuditLog` | Updated listing status badge | **WORKS** |
| 3 | `/admin/jobs` (`ResearchJobsPage.tsx`) | Monitors & retries research jobs | `GET /admin/jobs`, `POST /admin/jobs/{id}/retry` (`admin.py`) | Re-queues `ResearchJob` | Job status table | **WORKS** |
| 4 | `/admin/data-sources` (`DataSourcesPage.tsx`) | Views domain policies, pings providers, approves domains | `GET /admin/sources`, `POST /admin/sources/live-check`, `GET /admin/domain-policies`, `PUT /admin/domain-policies/{domain}`, `GET /admin/domain-review-queue` (`admin.py`) | Updates `DataSource` / `DomainReviewQueue` / source policy | Provider health, domain policy table, review queue | **PARTIAL** (User reported admin sign-in banner when viewing domain policy queue if not logged in as admin) |
| 5 | `/admin/analysis-review` (`AdminAnalysisReviewPage.tsx`) | Reviews AI outputs & logs feedback | `GET /admin/analysis-queue`, `POST/PUT/DELETE /admin/feedback` (`admin_feedback.py`) | Writes `AnalysisFeedback` | Feedback queue & export | **PARTIAL** (`admin_feedback.py` has 7 **unauthenticated/public** endpoints — Phase 0 §I) |
| 6 | `/admin/quality-issues`, `/admin/audit-logs` (`DataQualityIssuesPage.tsx`, `AuditLogPage.tsx`) | Audits & resolves quality issues, views logs | `GET /admin/issues`, `POST /admin/issues/audit`, `PATCH /admin/issues/{id}/resolve`, `GET /admin/audit-logs` (`admin.py`) | Scans `Property` records, updates `DataQualityIssue`, reads `AuditLog` | Issue list & audit trail | **WORKS** |
