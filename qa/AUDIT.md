# Phase 0: Codebase Audit — Fake Data, Simulators, Canned AI & Schema Gaps

**Audit Date:** 2026-11-27  
**Scope:** Read-only audit of `backend/` and `frontend/` prior to Phase 1–7 changes.

---

## 1. Seed Data & Startup Mutations

| File & Lines | What It Fakes / Mutates | Who Sees It | Plan |
|---|---|---|---|
| `backend/app/config.py:15` | `DEMO_MODE: bool` defaults to `"true"` when env var is unset. | All API consumers & seeded DB | Default `DEMO_MODE` to `false` in production/staging compose; keep explicit opt-in only. |
| `backend/app/main.py:25-30` | Automatically calls `seed_database(db)` at import/startup whenever `settings.DEMO_MODE` is `True`. | All users on startup | **Delete** automatic startup seeding from `main.py`. Move to explicit `scripts/dev_seed.py --i-understand-this-is-fake`. |
| `backend/app/seed.py:6-554` | Seeds 3 demo users (`seller@hi-in.demo`, `buyer@hi-in.demo`, `admin@hi-in.demo`) and hardcoded Hyderabad properties (`Ramky Kingston Park Orbit`, etc.). | Buyers, sellers, directory | **Replace** with `scripts/dev_seed.py` guarded by `--i-understand-this-is-fake`, marking rows `is_test=True`, refusing staging/prod. |
| `backend/app/seed.py:45-75` | **Startup mutation:** queries existing `Ramky Kingston%` rows and mutates `ramky.modules_data` in-place via `copy.deepcopy` + `flag_modified`, and deletes legacy properties (`db.query(models.Property).delete()`) if Ramky is absent. | Existing DB rows | **Delete** completely. Never mutate or delete existing property rows from startup code. |

---

## 2. Hardcoded Metrics, Ratings, AQI, Noise, Commute, Prices & Certifications

| File & Lines | What It Fakes | Who Sees It | Plan |
|---|---|---|---|
| `frontend/src/pages/buyer/PropertyDetailPage.tsx:46-105` | `PLACES_DATA`: hardcoded nearby places and straight-line distances (`Jubilee Hills Checkpost`, `Oakridge International`, `Ratnadeep Supermarket`, etc.) labelled `"Static client data for Ramky Kingston Park Orbit"`. | Buyers on every `/properties/:id` page | **Replace** with real `property_research.nearby_pois` / `commute_places` from PostgreSQL; show `"Not provided"` if empty. |
| `frontend/src/pages/buyer/PropertyDetailPage.tsx:107-114` | `LIVEABILITY_DATA`: hardcoded ratings & telemetry (`4.1 / 5 · 128 ratings`, `3.6 / 5 · 74 ratings`, `62 dB daytime TSPCB noise monitor`, `AQI 94 · Live from CPCB · updated hourly`). | Buyers on `/properties/:id` | **Delete** hardcoded array. Render Air Quality / Noise / Walkability cards only when real provider or builder data exists. |
| `frontend/src/pages/buyer/PropertyDetailPage.tsx:116-122` | `COMMUTE_DESTINATIONS`: hardcoded 5 Hyderabad destinations with fixed km and minutes (`DLF Cyber City 5.7 km / 22 mins`, `RGIA 31.7 km / 32 mins`). | Buyers on `/properties/:id` | **Replace** with property's real `commute_places` + OSRM routing results. |
| `frontend/src/pages/buyer/PropertyDetailPage.tsx:124-140+` | `TOWERS_DATA`, `UNITS_DATA`, `SUSTAINABILITY_DATA`, `SAFETY_DATA`: hardcoded tower counts, unit sizes/prices, and amenity lists. | Buyers on `/properties/:id` | **Replace** with normalized DB tables (`blocks`, `unit_types`, `sustainability_features`, `safety_features`). |
| `frontend/src/pages/buyer/PropertyDetailPage.tsx:933-946` | Hardcoded `IGBC Platinum Pre-certified` banner and `alert('IGBC Platinum Pre-Certification ID: GH22P1488. Verified compliance.')`. | Buyers on `/properties/:id` | **Delete** hardcoded banner/alert. Show certification only from builder entry or confirmed document fact (`green_certification_stage`). |
| `frontend/src/pages/buyer/PropertyDetailPage.tsx:995-1008` | Hardcoded `Telangana State Fire Services NOC` banner and `alert('Telangana Fire Safety NOC Ref: TSFS-2024-HYD-0418. Validated.')`. | Buyers on `/properties/:id` | **Delete** hardcoded banner/alert. Show Fire NOC only from builder entry or confirmed document fact. |

---

## 3. Frontend Simulators, Demo Fixtures & Canned Text

| File & Lines | What It Fakes | Who Sees It | Plan |
|---|---|---|---|
| `frontend/src/services/mockAssistantSimulator.ts` | Entire file is a rule-based keyword simulator (`simulateAssistantResponse`, `getInitialDemoMessages`, `SUGGESTED_QUESTIONS`) with fake async delays. | Buyers on `/assistant` and `AIAssistantChat` | **Delete** simulator; wire `AIAssistantChat` to real backend evidence-grounded Q&A endpoint. |
| `frontend/src/services/preferenceAssistantSimulator.ts` | Entire file simulates global preference matching (`simulateGlobalAssistantResponse`, `getGlobalInitialMessages`) client-side. | Users opening `GlobalAIAssistantWidget` | **Delete** simulator; either call real backend search/Q&A endpoint or remove widget (and keep suppressed on property pages). |
| `frontend/src/components/assistant/GlobalAIAssistantWidget.tsx:26-36` | Uses `getGlobalInitialMessages()` demo greeting and `simulateGlobalAssistantResponse`. | Portal visitors (except `/properties/:id`) | **Replace** with real backend endpoint or remove; ensure single assistant per property page. |
| `frontend/src/demo/sampleAnalyses.ts` | Hardcoded `SAMPLE_STANDOUT`, `SAMPLE_ADVISOR_READ_GENERAL`, `SAMPLE_ADVISOR_READ_FOR_YOU`, and `SAMPLE_ANALYSES` (9 sections) for Hyderabad. | Users when `VITE_AI_ANALYSIS_MODE=demo` (which is the fallback default!) | **Gate** strictly behind `VITE_AI_ANALYSIS_MODE=demo`; ensure production build (`vite build`) excludes it and CI fails if `"Sample analysis"` or `demo/` appears in prod bundle. |
| `frontend/src/components/intelligence/precomputedRoutes.ts` & `precomputedRoutes.json` | Hardcoded Hyderabad OSRM polylines (`dlf_primary`, `oak_primary`, `stadium_primary`, `isb_primary`, `rgia_primary`). | Users in `SectionAIAnalysisVisual.tsx` | **Gate** behind demo mode or **delete** from live path; live path uses real OSRM routes per property coordinates. |
| `frontend/src/demo/propertyAnalysis/fixtures.ts` | Fictional Sample A/B/C fixtures for `/property-analysis` demo. | Users when `VITE_PROPERTY_ANALYSIS_DEMO=true` | **Keep** strictly behind `VITE_PROPERTY_ANALYSIS_DEMO=true` (isolated under `src/demo/propertyAnalysis/`). |

---

## 4. Fake Latency Timers & Demo Defaults in Intelligence Components

| File & Lines | What It Fakes | Who Sees It | Plan |
|---|---|---|---|
| `frontend/src/components/intelligence/AdvisorReadCard.tsx:65, 93-104` | Defaults `VITE_AI_ANALYSIS_MODE || 'demo'` and runs a hardcoded `setTimeout(..., 500)` returning `SAMPLE_ADVISOR_READ_*`. | Buyers on `/properties/:id` | Default mode to `'live'` in production; **delete** fake `500ms` timer in live path and call real backend. |
| `frontend/src/components/intelligence/SectionAIAnalysis.tsx:64, 80-95` | Defaults `VITE_AI_ANALYSIS_MODE || 'demo'` and runs a hardcoded `setTimeout(..., 1500)` returning `SAMPLE_ANALYSES[sectionId]`. | Buyers on `/properties/:id` | Default mode to `'live'` in production; **delete** `1500ms` fake timer in live path. |
| `frontend/src/components/intelligence/StandoutAIAnalysis.tsx:26, 41-48, 56-62` | Defaults `VITE_AI_ANALYSIS_MODE || 'demo'`, runs `setTimeout(..., 1500)` returning `SAMPLE_STANDOUT`, and has hardcoded fallback `worth_weighing_default` text (`"Data completeness blocks additional comparison"`). | Buyers on `/properties/:id` | Default mode to `'live'`; **delete** `1500ms` fake timer and hardcoded fallback prose. |
| `frontend/src/pages/buyer/PropertyAnalysisPage.tsx:587` | `setTimeout` ticks over 7 seconds for the simulated `/property-analysis` demo. | Demo users on `/property-analysis` | Keep only behind `VITE_PROPERTY_ANALYSIS_DEMO=true` (explicitly labelled simulated demo). |

---

## 5. Backend Canned / Template Analysis Text & Fallback Narrative

| File & Lines | What It Fakes | Who Sees It | Plan |
|---|---|---|---|
| `backend/app/services/ai_analyst.py:267-395, 883-898` | `generate_deterministic_fallback_report()` writes template prose and a hardcoded fallback advantage if the list is sparse (`line 393`), when remote LLM fails or times out. | API callers of `/api/intelligence/*` | **Replace** narrative fallback with `"AI summary unavailable"` + plain calculated numbers only; never write filler narrative. |
| `backend/app/services/ai_feature_analyst.py:142-377, 489-705` | `build_fallback_intelligence()` returns deterministic fallback payload (`llm_status: "unavailable"`). Also accepts `simulate_unavailable` flag. | API callers of `/api/feature-intelligence/*` | Ensure fallback emits **zero** narrative/filler (numbers + `"AI summary unavailable"` only) and remove any fake/filler strings. |
| `backend/app/services/comparator.py:86-120+` | Generates canned comparative prose sentences (`"Unit Rate Spread: ..."`, `"Commute to ..."`). | Buyers on `/compare` | Keep strictly factual calculated numbers or explicitly label calculated comparison, removing any assumptions/filler. |
| `backend/app/services/advisor_pipeline.py:214` | Contains template explanatory prose (`"Spherical solar geometry demonstrates that..."`). | Buyers via Advisor pipeline | Ensure every finding is composed from verified property-specific evidence or plain calculated facts, checked by the similarity guard. |

---

## 6. Synthetic Geometry & Guessed Speeds

| File & Lines | What It Fakes | Who Sees It | Plan |
|---|---|---|---|
| `backend/app/services/routing.py:24-50` | `generate_topological_route_geometry()`: fabricates a synthetic 10-step **sine-wave curve** (`math.sin(ratio * math.pi) * 0.0018`) pretending to be a Visakhapatnam road path. | Buyers & comparison routes when OSRM fails | **Delete** `generate_topological_route_geometry`. |
| `backend/app/services/routing.py:130-135, 162-189` | When OSRM fails or lacks a secondary route: fabricates `road_distance_km = straight_km * 1.28`, `duration_mins` at a **fixed 28.0 km/h**, and `nearest_road_distance_km = road_distance_km * 0.92` using synthetic geometry. | Buyers & AI packets | **Delete** fallback math & fixed 28 km/h guess. Return `status: "unavailable"` / `"Route unavailable"` when OSRM fails. |
| `frontend/src/components/intelligence/SectionAIAnalysisVisual.tsx:1158-1184, 1281-1377` | `baseDestinations` hardcodes 5 Hyderabad commutes (`DLF Cyber City`, `Oakridge`, `Gachibowli Stadium`, `ISB`, `RGIA`) with fixed times & `precomputedRoutes`; Haversine fallback guesses `straightKm * 1.35` at `65` or `30` km/h. | Buyers in My Commute visual | **Delete** hardcoded destinations and guessed speed fallback in live mode; show `"Route unavailable"` if routing fails. |

---

## 7. UI Elements That Look Like Data But Are Placeholders

| File & Lines | Placeholder UI | Who Sees It | Plan |
|---|---|---|---|
| `frontend/src/pages/buyer/PropertyDetailPage.tsx:113` | `"Live from CPCB · updated hourly"` next to hardcoded `AQI 94`. | Buyers on `/properties/:id` | **Delete**. Only show real `property_research.air_quality_data` with actual provider name & timestamp. |
| `frontend/src/pages/buyer/PropertyDetailPage.tsx:593` | `"Travel times calculated with live OSRM routing and CPCB traffic telemetry."` over hardcoded `COMMUTE_DESTINATIONS`. | Buyers on `/properties/:id` | **Replace** with real origin/provider label (`OSRM` + date) only when real commute data exists. |
| `frontend/src/pages/buyer/PropertyDetailPage.tsx:1355` | `{/* MODAL 5: SYSTEM B PLATFORM-WIDE AI RESEARCH ADVISOR */}` — legacy modal stub. | Buyers on `/properties/:id` | Remove unused placeholder modal or ensure single real assistant. |
| `frontend/src/pages/public/LandingPage.tsx:266` | Marketing copy referencing live computations. | Public landing page | Ensure landing page only displays real published DB properties and real counts. |

---

## 8. Database Schema & JSON Blob Audit (`backend/app/models.py`)

### Current Tables
1. `users` (`id`, `email`, `hashed_password`, `full_name`, `role`, `is_active`, `created_at`)
2. `properties` (57 columns — stores core fields PLUS **JSON blobs** for structured entities: `amenities`, `utilities`, `photos`, `documents`, `modules_data`, `boundary_geojson`)
3. `enquiries`
4. `wishlists`
5. `research_jobs`
6. `property_research` (stores `geocoding_data`, `nearby_pois`, `poi_summary`, `air_quality_data`, `connectivity_data`, `source_metadata` as JSON)
7. `data_sources`
8. `data_quality_issues`
9. `audit_logs`
10. `intelligence_reports`

### JSON Blobs That Should Be Normalized Proper Tables/Columns
- `properties.modules_data` (currently holds phases, towers/blocks, unit types & pricing/premiums, offers, walkability inputs, commute places, plan measurements, indoor/outdoor amenities, master-plan areas, sustainability, smart infra) → **Normalize** into:
  - `builders`
  - `property_phases`
  - `blocks`
  - `unit_types`
  - `offers`
  - `commute_places`
  - `amenities`
  - `sustainability_features`
  - `safety_features`
- `properties.photos` → **Normalize** into `media`
- `properties.documents` → **Normalize** into `documents` + `document_pages` + `extracted_facts` + `discrepancies`
- **Missing Operational / AI / Provenance Tables:**
  - `evidence` (stable IDs + provenance `builder_entered | document_extracted(file,page) | provider(name,date) | calculated`)
  - `analysis_jobs` (persistent job queue with retries, backoff, timeouts, dead-letter)
  - `analysis_results` (per-module stored result with `data_hash`, `generated_at`, similarity check status)
  - `field_provenance` / origin columns for multi-source fields
  - `audit_log` (already `audit_logs` — align/extend for document, discrepancy, and admin events)
  - Separate test database configuration for `pytest`

---

## 9. Audit Closure Status (Post-Implementation)

| Audit Item | Status | File & Line Evidence |
|---|---|---|
| `DEMO_MODE` default | **done** | `backend/app/config.py:16` (`DEMO_MODE: bool = False` by default) |
| Startup `seed_database(db)` removal | **done** | `backend/app/main.py` (no startup seeding; clean DB starts with 0 properties) |
| `seed.py` startup mutation (`deepcopy`/`flag_modified`) | **done** | Replaced by `scripts/dev_seed.py` (`--i-understand-this-is-fake`, refuses `staging`/`production`, marks `is_test=True`, uses `(Test)` names) |
| `PropertyDetailPage.tsx`: `PLACES_DATA`, `LIVEABILITY_DATA`, `COMMUTE_DESTINATIONS`, `TOWERS_DATA`, `UNITS_DATA`, `AMENITIES_DATA`, `SUSTAINABILITY_DATA`, `SAFETY_DATA` | **done** | `frontend/src/pages/buyer/PropertyDetailPage.tsx` (all hardcoded arrays deleted; reads from DB `property` and shows `"Not provided"` when empty) |
| `PropertyDetailPage.tsx`: Hardcoded `IGBC` / `Fire NOC` `alert()` banners | **done** | `frontend/src/pages/buyer/PropertyDetailPage.tsx` (deleted; 0 `alert()` calls in live code) |
| `mockAssistantSimulator.ts` & `preferenceAssistantSimulator.ts` | **done** | Deleted from `frontend/src/services/`; `AIAssistantChat.tsx` wired to backend `askFeatureFollowup` |
| `GlobalAIAssistantWidget.tsx` demo greeting | **done** | Deleted component & removed from `frontend/src/App.tsx` |
| `sampleAnalyses.ts` & `/property-analysis` fixtures | **kept behind demo flag** | `frontend/src/demo/sampleAnalyses.ts` & `frontend/src/demo/propertyAnalysis/fixtures.ts` gated behind `VITE_AI_ANALYSIS_MODE=demo` / `VITE_PROPERTY_ANALYSIS_DEMO=true`; `VITE_AI_ANALYSIS_MODE` defaults to `'live'`; `check_prod_bundle.py` verifies `dist/` is clean |
| `precomputedRoutes.json` / `precomputedRoutes.ts` in live path | **done** | Removed import & usage from `frontend/src/components/intelligence/SectionAIAnalysisVisual.tsx:29-30, 174-179, 680-687` |
| `SectionAIAnalysisVisual.tsx`: `baseDestinations`, `NEIGHBOURHOOD_PLACES_DATA`, `x1.35 / 65 / 30 km/h` guess | **done** | `frontend/src/components/intelligence/SectionAIAnalysisVisual.tsx:58, 1280` (removed hardcoded destinations, corridor names, and guessed speed math) |
| `AdvisorReadCard.tsx`, `SectionAIAnalysis.tsx`, `StandoutAIAnalysis.tsx` demo defaults, timers, `worth_weighing_default` | **done** | Defaulted to `'live'`, removed fake `setTimeout` in live path, removed `worth_weighing_default` prose |
| `ai_analyst.py` deterministic narrative fallback | **done** | `backend/app/services/ai_analyst.py` (returns `"AI summary unavailable. Showing plain calculated figures only."` + plain metrics) |
| `ai_feature_analyst.py` fallback & `DLF Cyber City` placeholder | **done** | `backend/app/services/ai_feature_analyst.py:249` (replaced with `"Primary destination"`, non-narrative fallback) |
| `comparator.py` canned prose sentences | **done** | `backend/app/services/comparator.py:96-127` (replaced with structured metric key-value summaries) |
| `advisor_pipeline.py:214` template prose | **done** | `backend/app/services/advisor_pipeline.py:214` (replaced with factual latitude/orientation derivation) |
| `routing.py` sine-wave geometry & 28 km/h guess | **done** | `backend/app/services/routing.py` (deleted `generate_topological_route_geometry`; returns `status: "unavailable"` on OSRM failure) |
| `PropertyDetailPage.tsx`: `"Live from CPCB"`, `"CPCB traffic telemetry"`, legacy Modal 5 stub | **done** | Removed from `PropertyDetailPage.tsx`; replaced with real provider name/date or `"Not provided"` |
| `LandingPage.tsx` & `DirectoryPage.tsx` sample listings | **done** | Removed `FEATURED_PROJECTS`, `PROJECTS_DATA`; reads only from `/api/properties` |
| Normalized schema & JSONB (`alembic` + `models.py`) | **done** | `backend/app/models.py` & `backend/alembic/versions/03015c91ed66_add_normalized_tables_and_provenance.py` (`JSONVariant` uses `JSONB` on PostgreSQL; 17 normalized tables created) |
| PostgreSQL 16 live container verification | **not done (blocked locally)** | Windows host lacks Docker Desktop, `psql`, and WSL2 Ubuntu disk (`ext4.vhdx` missing); verified on SQLite + PostgreSQL dialect logic (`FOR UPDATE SKIP LOCKED`, `to_tsvector`) |

