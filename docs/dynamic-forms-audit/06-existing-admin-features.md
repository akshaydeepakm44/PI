# 06 — Existing Admin Features vs Dynamic-Form Portal Target

## 1. Existing Admin Endpoints & Pages
- **Backend (`apps/api/app/routers/admin.py`, `admin_feedback.py`):**
  - Overview & metrics: `GET /admin/overview`, `/admin/dashboard`, `/admin/metrics`.
  - Listings moderation: `GET /admin/properties`, `PATCH /admin/properties/{id}/status`.
  - Research jobs & data sources: `GET /admin/jobs`, `POST /admin/jobs/{id}/retry`, `PATCH /admin/jobs/{id}/resolve`, `GET /admin/sources`, `POST /admin/sources/live-check`.
  - Quality issues & audit logs: `GET /admin/issues`, `PATCH /admin/issues/{id}/resolve`, `POST /admin/issues/audit`, `GET /admin/audit-logs`.
  - Domain policies & search: `GET/PUT /admin/domain-policies`, `GET /admin/domain-review-queue`, `/admin/searxng-health`, `/admin/search-providers/status`.
  - Builder apps & customers: `GET /admin/builders*`, `PATCH /admin/builders/{id}/{approve,reject,suspend,request-info}`, `GET /admin/customers`.
  - AI feedback: `POST/PUT/DELETE/GET /admin/feedback*`, `GET /admin/analysis-queue`.
- **Frontend (`apps/web/src/pages/admin/*.tsx`):**
  - `AdminSettingsPage.tsx:7-44` shows only admin profile + Sign Out.
  - `AdminDashboardPage.tsx`, `AdminListingsPage.tsx`, `AdminBuildersPage.tsx`, `AdminBuilderDetailPage.tsx`, `AdminCustomersPage.tsx`, `DataSourcesPage.tsx`, `DataQualityIssuesPage.tsx`, `ResearchJobsPage.tsx`, `AuditLogPage.tsx`, `AdminAnalysisReviewPage.tsx`, `AdminReportsPage.tsx`.
- **Master data / form schema management:** **None exists** in `admin.py` or `apps/web/src/pages/admin/`.

---

## 2. Portal Dynamic-Form Feature Mapping

| Portal Feature | Status | Current Codebase State |
|---|---|---|
| **Sections list** | **Partial** | Static `required_sections` + `optional_sections` in `builder_schema.json:11-95` and `SUMMARY_SECTIONS` in `builderFieldRegistry.ts:14-31`; no DB table or admin UI. |
| **Field on/off toggle** | **Missing** | No `is_active` flag; fields are hard-coded in `BuilderPage.tsx`, `validate_publish_completeness`, and `PropertyDetailPage.tsx`. |
| **Field types (`text`, `email`, `number`, `area`, `select`, `date`, `image`, `radio`, `multi-select`)** | **Missing** | `builder_schema.json` only stores `{ key, label }` without `field_type` or widget metadata. |
| **Tooltips / help text** | **Missing** | No tooltip/help-text column or UI editor exists. |
| **Editable options (select/radio/multi-select)** | **Missing** | Options (BHK, facing, project type, amenities, construction status) are hard-coded in JSX and Python. |
| **Drag ordering (`sort_order`)** | **Missing** | No `sort_order` DB column, reorder API, or drag-and-drop UI. |
| **Schema versioning / publish history** | **Missing** | Static `"version": "1.0.0"` string in `builder_schema.json:2` only. |
