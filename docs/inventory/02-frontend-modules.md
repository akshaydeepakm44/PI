# 02 — Frontend Modules Inventory

> Complete inventory of pages, layouts, and major components in `frontend/src/`. Line counts and imports verified from disk.

---

## 1. Routing, Auth & Shared Services

| File | Lines | Purpose | Key Exports / Responsibilities | Known Problems |
|---|---|---|---|---|
| [App.tsx](file:///d:/Ref-Prop/frontend/src/App.tsx) | 302 | Root router (`BrowserRouter`, `QueryClientProvider`) | Maps public (`PublicLayout`) and workspace (`AppLayout`) routes | `RoleGuard` (`L57-59`) is a no-op pass-through (`return <>{children}</>`) |
| [AuthContext.tsx](file:///d:/Ref-Prop/frontend/src/context/AuthContext.tsx) | 108 | Auth state & JWT persistence | `AuthProvider`, `useAuth` (`login`, `register`, `demoLogin`, `logout`) | `PublicLayout` sign-out link bypasses `logout()` |
| [api.ts](file:///d:/Ref-Prop/frontend/src/services/api.ts) | 478 | Centralized Axios/fetch client | `authApi`, `propertyApi`, `enquiryApi`, `wishlistApi`, `adminApi`, `intelligenceApi`, `geocodingApi`, `routingApi`, `featureIntelligenceApi`, `uploadApi`, `adminFeedbackApi`, `propertyAnalysisApi` | Mixes `api.ts` calls with direct `fetch` to Nominatim in `SectionAIAnalysisVisual.tsx` |
| [commuteStore.ts](file:///d:/Ref-Prop/frontend/src/services/commuteStore.ts) | 79 | LocalStorage commute anchor store | `DEFAULT_ANCHORS`, `getSavedCommutes`, `saveCustomCommute`, `removeCustomCommute` | Client-only persistence; not synced to backend user profile |
| [PublicLayout.tsx](file:///d:/Ref-Prop/frontend/src/components/layout/PublicLayout.tsx) | 300 | Top navbar & public shell | Navigation links, role switcher, profile menu | Sign-out button navigates to `/` without calling `logout()` |
| [AppLayout.tsx](file:///d:/Ref-Prop/frontend/src/components/layout/AppLayout.tsx) | 337 | Sidebar workspace shell (Seller & Admin) | Sidebar nav, role switcher, header | Exposes demo-mode badge & role switcher regardless of auth |

---

## 2. Public & Buyer Pages (`frontend/src/pages/`)

| Page | Lines | Purpose | API Calls | Child Components | Known Problems |
|---|---|---|---|---|---|
| [LandingPage.tsx](file:///d:/Ref-Prop/frontend/src/pages/public/LandingPage.tsx) | 231 | Public portal home | `propertyApi.listPublished` | Inline hero & cards | Falls back to demo/static showcase data when API empty/offline |
| [DirectoryPage.tsx](file:///d:/Ref-Prop/frontend/src/pages/public/DirectoryPage.tsx) | 389 | Searchable/filterable project directory | `propertyApi.listPublished` | Inline filter bar & cards | — |
| [LoginPage.tsx](file:///d:/Ref-Prop/frontend/src/pages/public/LoginPage.tsx) | 373 | Email/password & demo role login | `authApi.login`, `authApi.demoLogin` | `Badge` | No Google OAuth; demo login buttons exposed |
| [RegisterPage.tsx](file:///d:/Ref-Prop/frontend/src/pages/public/RegisterPage.tsx) | 156 | New account registration | `authApi.register` | Inline form | No admin invitation gate |
| [PropertyDetailPage.tsx](file:///d:/Ref-Prop/frontend/src/pages/buyer/PropertyDetailPage.tsx) | 1573 | Full 9-section property view + AI | `propertyApi.getDetail`, `documentsApi.list`, `enquiryApi.submit`, `wishlistApi.add/remove` | `AdvisorReadCard`, `StandoutAIAnalysis`, `SectionAIAnalysis`, `PropertyMap`, `AIAssistantChat` | Monolithic (1573L); reads `modules_data` keys inconsistently (e.g. `neighborhood_points` vs `neighbourhood_places`) |
| [ComparePropertiesPage.tsx](file:///d:/Ref-Prop/frontend/src/pages/buyer/ComparePropertiesPage.tsx) | 762 | Side-by-side comparison + AI verdict | `propertyApi.listPublished`, `intelligenceApi.compare` | `Badge`, `LoadingSpinner` | — |
| [MyCommutePage.tsx](file:///d:/Ref-Prop/frontend/src/pages/buyer/MyCommutePage.tsx) | 502 | Personal commute calculator | `routingApi.computeRoute`, `routingApi.pointMetrics`, `propertyApi.listPublished` | `PropertyMap`, `Badge`, `LoadingSpinner` | Uses backend OSRM proxy instead of Jio API |
| [PropertyAnalysisPage.tsx](file:///d:/Ref-Prop/frontend/src/pages/buyer/PropertyAnalysisPage.tsx) | 1013 | External link/PDF/text/image property analyzer | `propertyAnalysisApi.*` (config, extractLink, extractText, extractPdf, describePicture, extractScreenshot, searchSources, agentResearch, confirm, run, getJob, cancel) | `LivePropertyAnalysis`, `AdminFeedback` | **15 `rules-of-hooks` errors** reported by `oxlint` (Phase 0 §H) |
| [DashboardPage.tsx](file:///d:/Ref-Prop/frontend/src/pages/buyer/DashboardPage.tsx) | 467 | Buyer hub (shortlists, units, compare, commute, settings) | `wishlistApi.list`, `propertyApi.listPublished`, `enquiryApi.buyerList` | Inline tab panels | Some tabs duplicate standalone pages |
| [InteractiveMapPage.tsx](file:///d:/Ref-Prop/frontend/src/pages/buyer/InteractiveMapPage.tsx) | 158 | Full-screen map browser | `propertyApi.listPublished` | `PropertyMap`, `Badge`, `LoadingSpinner` | — |
| [AIAssistantPage.tsx](file:///d:/Ref-Prop/frontend/src/pages/buyer/AIAssistantPage.tsx) | 170 | Standalone AI chat page | `propertyApi.listPublished` | `AIAssistantChat`, `Badge`, `LoadingSpinner` | — |
| [WishlistPage.tsx](file:///d:/Ref-Prop/frontend/src/pages/buyer/WishlistPage.tsx) | 138 | Saved properties list | `wishlistApi.list`, `wishlistApi.remove` | `Badge`, `EmptyState`, `LoadingSpinner` | — |
| [BuyerEnquiriesPage.tsx](file:///d:/Ref-Prop/frontend/src/pages/buyer/BuyerEnquiriesPage.tsx) | 90 | Buyer sent enquiries & replies | `enquiryApi.buyerList` | `Badge`, `EmptyState`, `LoadingSpinner` | — |

---

## 3. Seller / Builder Pages (`frontend/src/pages/seller/`)

| Page | Lines | Purpose | API Calls | Child Components | Known Problems |
|---|---|---|---|---|---|
| [BuilderPage.tsx](file:///d:/Ref-Prop/frontend/src/pages/seller/BuilderPage.tsx) | 3474 | Primary 3-group, 18-tab builder listing wizard + autosave | `propertyApi.listSeller`, `create`, `update`, `publish`, `geocodingApi.*`, `uploadApi.*` | `LocationPicker`, `MediaUploader`, `BuilderSummaryView` | **3474L monolith**; 84 `useState` hooks; **13+ UI fields dropped** in `buildPayload()` |
| [BuilderReviewPage.tsx](file:///d:/Ref-Prop/frontend/src/pages/seller/BuilderReviewPage.tsx) | 98 | Standalone summary review for a property | `propertyApi.getSellerDetail`, `publish` | `BuilderSummaryView` | — |
| [SellerDashboard.tsx](file:///d:/Ref-Prop/frontend/src/pages/seller/SellerDashboard.tsx) | 212 | Seller overview & quick stats | `propertyApi.getSellerAnalytics`, `listSeller` | `Badge`, `LoadingSpinner` | — |
| [SellerListingsPage.tsx](file:///d:/Ref-Prop/frontend/src/pages/seller/SellerListingsPage.tsx) | 177 | Seller property table | `propertyApi.listSeller`, `delete`, `unpublish` | `Badge`, `EmptyState`, `LoadingSpinner` | — |
| [SellerEnquiriesPage.tsx](file:///d:/Ref-Prop/frontend/src/pages/seller/SellerEnquiriesPage.tsx) | 159 | Seller inbox & reply form | `enquiryApi.sellerList`, `reply` | `Badge`, `EmptyState`, `LoadingSpinner` | — |
| [EditListingPage.tsx](file:///d:/Ref-Prop/frontend/src/pages/seller/EditListingPage.tsx) | 1085 | Legacy listing editor | `propertyApi.getSellerDetail`, `update` | `MapPicker`, `Badge`, `LoadingSpinner` | Duplicates `BuilderPage.tsx` (1085L) |
| [NewListingPage.tsx](file:///d:/Ref-Prop/frontend/src/pages/seller/NewListingPage.tsx) | 760 | Legacy listing creator | `propertyApi.create` | `MapPicker`, `Badge` | Duplicates `BuilderPage.tsx` (760L) |
| [ListingAnalyticsPage.tsx](file:///d:/Ref-Prop/frontend/src/pages/seller/ListingAnalyticsPage.tsx) | 101 | Per-listing views/enquiries | `propertyApi.getSellerAnalytics` | `Badge`, `LoadingSpinner` | — |

---

## 4. Admin Pages (`frontend/src/pages/admin/`)

| Page | Lines | Purpose | API Calls | Child Components | Known Problems |
|---|---|---|---|---|---|
| [AdminOverviewPage.tsx](file:///d:/Ref-Prop/frontend/src/pages/admin/AdminOverviewPage.tsx) | 181 | Admin KPI dashboard | `adminApi.getOverview`, `getMetrics` | `Badge`, `LoadingSpinner` | — |
| [AdminListingsPage.tsx](file:///d:/Ref-Prop/frontend/src/pages/admin/AdminListingsPage.tsx) | 191 | Approve/reject/inspect listings | `adminApi.listProperties`, `updateListingStatus` | `Badge`, `LoadingSpinner` | — |
| [ResearchJobsPage.tsx](file:///d:/Ref-Prop/frontend/src/pages/admin/ResearchJobsPage.tsx) | 150 | Monitor & retry background research jobs | `adminApi.listJobs`, `retryJob` | `Badge`, `LoadingSpinner` | — |
| [DataSourcesPage.tsx](file:///d:/Ref-Prop/frontend/src/pages/admin/DataSourcesPage.tsx) | 478 | Provider health pings, domain policies, review queue | `adminApi.listSources`, `liveCheck`, `listDomainPolicies`, `updateDomainPolicy`, `listDomainReviewQueue` | `Badge`, `LoadingSpinner` | Domain policy queue prompts for admin sign-in when unauthenticated |
| [AdminAnalysisReviewPage.tsx](file:///d:/Ref-Prop/frontend/src/pages/admin/AdminAnalysisReviewPage.tsx) | 348 | Review AI outputs & submit feedback | `adminFeedbackApi.*` | Inline feedback controls | Relies on unauthenticated `admin_feedback.py` endpoints |
| [DataQualityIssuesPage.tsx](file:///d:/Ref-Prop/frontend/src/pages/admin/DataQualityIssuesPage.tsx) | 90 | Run quality audit & resolve issues | `adminApi.listIssues`, `runAudit`, `resolveIssue` | `Badge`, `EmptyState`, `LoadingSpinner` | — |
| [AuditLogPage.tsx](file:///d:/Ref-Prop/frontend/src/pages/admin/AuditLogPage.tsx) | 59 | View admin action log | `adminApi.listAuditLogs` | `LoadingSpinner` | — |

---

## 5. Major Components (`frontend/src/components/`)

| Component | Lines | Purpose | Key Props / State | API Calls |
|---|---|---|---|---|
| [SectionAIAnalysis.tsx](file:///d:/Ref-Prop/frontend/src/components/intelligence/SectionAIAnalysis.tsx) | 415 | Per-section AI launcher & state machine | `propertyId`, `sectionId` (9 tabs -> 6 backend modules), `commutePlaces`, `originCoords` | `featureIntelligenceApi.getFeatureIntelligence` (plus `SAMPLE_ANALYSES` fallback) |
| [SectionAIAnalysisCard.tsx](file:///d:/Ref-Prop/frontend/src/components/intelligence/SectionAIAnalysisCard.tsx) | 349 | Renders briefing, findings, questions, call CTA | `data`, `sectionKey`, `onAskFollowUp` | `featureIntelligenceApi.answerFollowup` |
| [SectionAIAnalysisVisual.tsx](file:///d:/Ref-Prop/frontend/src/components/intelligence/SectionAIAnalysisVisual.tsx) | 2491 | Schematics, charts, solar/shadow & corridor visuals | `visual`, `sectionKey` | Direct `fetch` to `nominatim.openstreetmap.org` (`L...` geocoding) |
| [AdvisorReadCard.tsx](file:///d:/Ref-Prop/frontend/src/components/intelligence/AdvisorReadCard.tsx) | 762 | Buyer-personalized Advisor Read + preference form | `propertyId` | `featureIntelligenceApi.getAdvisorRead` |
| [StandoutAIAnalysis.tsx](file:///d:/Ref-Prop/frontend/src/components/intelligence/StandoutAIAnalysis.tsx) | 390 | Property standout differentiators vs cohort | `propertyId`, `city` | `featureIntelligenceApi.getFeatureIntelligence(..., 'standout')` |
| [AIPropertyIntelligenceCard.tsx](file:///d:/Ref-Prop/frontend/src/components/intelligence/AIPropertyIntelligenceCard.tsx) | 1106 | Legacy/full property intelligence report card | `propertyId` | `intelligenceApi.getIntelligence`, `getEvidence`, `getReport`, `generateReport` |
| [LivePropertyAnalysis.tsx](file:///d:/Ref-Prop/frontend/src/components/intelligence/LivePropertyAnalysis.tsx) | 1172 | Live SSE/polling renderer for external URL analysis | `jobId`, `jobData` | Polls `propertyAnalysisApi.getJob` |
| [CoverageReportCard.tsx](file:///d:/Ref-Prop/frontend/src/components/intelligence/CoverageReportCard.tsx) | 273 | Field coverage & source tier breakdown | `coverage` | None |
| [EvidenceInspectorModal.tsx](file:///d:/Ref-Prop/frontend/src/components/intelligence/EvidenceInspectorModal.tsx) | 156 | Modal showing source URLs & quotes | `evidence`, `onClose` | None |
| [FeatureIntelligenceCard.tsx](file:///d:/Ref-Prop/frontend/src/components/intelligence/FeatureIntelligenceCard.tsx) | 748 | Generic feature intelligence card | `propertyId`, `module` | `featureIntelligenceApi.*` |
| [ModuleIntelligencePanel.tsx](file:///d:/Ref-Prop/frontend/src/components/intelligence/ModuleIntelligencePanel.tsx) | 234 | Deterministic module metrics panel | `propertyId` | `intelligenceApi.getModuleIntelligence` |
| [AirQualityCard.tsx](file:///d:/Ref-Prop/frontend/src/components/intelligence/AirQualityCard.tsx) | 177 | 7-day PM2.5 / AQI card | `airQuality` | None |
| [NearbyAmenitiesExplorer.tsx](file:///d:/Ref-Prop/frontend/src/components/intelligence/NearbyAmenitiesExplorer.tsx) | 202 | Categorized nearby POI browser | `places` | None |
| [RoadConnectivityCard.tsx](file:///d:/Ref-Prop/frontend/src/components/intelligence/RoadConnectivityCard.tsx) | 336 | Road width & junction connectivity display | `data` | None |
| [AIAssistantChat.tsx](file:///d:/Ref-Prop/frontend/src/components/assistant/AIAssistantChat.tsx) | 556 | Interactive property Q&A drawer/widget | `propertyId`, `initialContext` | `featureIntelligenceApi.answerFollowup` |
| [LocationPicker.tsx](file:///d:/Ref-Prop/frontend/src/components/common/LocationPicker.tsx) | 375 | Address autocomplete + Leaflet pin picker | `latitude`, `longitude`, `onChange` | `geocodingApi.autocomplete`, `reverse` |
| [MediaUploader.tsx](file:///d:/Ref-Prop/frontend/src/components/common/MediaUploader.tsx) | 316 | Drag-drop image/PDF uploader | `type`, `items`, `onChange` | `uploadApi.uploadPhoto`, `uploadDocument` |
| [PropertyMap.tsx](file:///d:/Ref-Prop/frontend/src/components/common/PropertyMap.tsx) | 610 | Interactive Leaflet map with layers/routes | `properties`, `center`, `routes` | None |
| [BuilderSummaryView.tsx](file:///d:/Ref-Prop/frontend/src/components/seller/BuilderSummaryView.tsx) | 330 | 16-section read-only summary + missing check | `data`, `onPublish` | None |
| [AdminFeedback.tsx](file:///d:/Ref-Prop/frontend/src/components/admin/AdminFeedback.tsx) | 349 | Inline thumbs-up/down & correction form | `targetType`, `targetId` | `adminFeedbackApi.create` |

---

## 6. Component Dependency Diagrams

### 6.1 `PropertyDetailPage` Component Tree
```mermaid
flowchart TD
    PDP[PropertyDetailPage.tsx] --> ARC[AdvisorReadCard.tsx]
    PDP --> SAA[StandoutAIAnalysis.tsx]
    PDP --> PM[PropertyMap.tsx]
    PDP --> CHAT[AIAssistantChat.tsx]
    PDP --> SEC1["SectionAIAnalysis (neighbourhood)"]
    PDP --> SEC2["SectionAIAnalysis (liveability)"]
    PDP --> SEC3["SectionAIAnalysis (commute)"]
    PDP --> SEC4["SectionAIAnalysis (master-plan)"]
    PDP --> SEC5["SectionAIAnalysis (towers)"]
    PDP --> SEC6["SectionAIAnalysis (units)"]
    PDP --> SEC7["SectionAIAnalysis (amenities)"]
    PDP --> SEC8["SectionAIAnalysis (sustainability)"]
    PDP --> SEC9["SectionAIAnalysis (safety)"]
    SEC1 & SEC2 & SEC3 & SEC4 & SEC5 & SEC6 & SEC7 & SEC8 & SEC9 --> CARD[SectionAIAnalysisCard.tsx]
    CARD --> VIS[SectionAIAnalysisVisual.tsx]
```

### 6.2 `BuilderPage` Component Tree
```mermaid
flowchart TD
    BP["BuilderPage.tsx (3474L, 84 useState)"] --> LP[LocationPicker.tsx]
    BP --> MU["MediaUploader.tsx (photos, offers, masterPlan, openSpace, towerSite, amenities, docs)"]
    BP --> BSV[BuilderSummaryView.tsx]
    BP -->|reads schema| BS[builderSchema.json]
    BP -->|reads field meta| BFR[builderFieldRegistry.ts]
    BP -->|buildPayload| API["api.ts -> POST/PUT /properties"]
```
