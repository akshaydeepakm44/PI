# DeepSeek Migration & Priority-Tier Agent Report (`qa/REPORT_DEEPSEEK.md`)

## 1. Baseline Comparison (`4eb661d` vs Current, SQLite)
- **Backend Baseline (`4eb661d`):** `12 failed, 176 passed` (188 total)
- **Backend Current:** `12 failed, 200 passed` (212 total — **0 new failures**, +24 new passing tests across DeepSeek client, egress policy, priority tiers, empty-read early stop, and recorded core-field accuracy fixtures)
- **Frontend Baseline (`4eb661d`):** `21 failed | 67 passed` (88 total)
- **Frontend Current (`npx tsc -b` = 0 errors):** `20 failed | 73 passed` (93 total — **0 new failures**, +6 new passing tests across `CoverageAndDeepSeekUI`, `PriorityCoverageAndEmptyRead`, `SearchRelevanceAndMap`)

## 2. Failure Inventory (All Pre-Existing at Baseline `4eb661d`)
### Backend (12 failures, all `failed_at_baseline=yes`)
1. `test_admin_feedback.py::test_admin_feedback_authorization` — `failed_at_baseline=yes` — unauthenticated POST returned 200 instead of 401 in SQLite/dev auth setup.
2. `test_admin_feedback.py::test_upsert_unique_snapshot_and_private_stripping` — `failed_at_baseline=yes` — `lst["total"] == 3` instead of `2` due to prior DB row state.
3. `test_advisor_pipeline.py::test_map_engine_plausibility_guards` — `failed_at_baseline=yes` — `reachable_10m_walk.places` empty for sample distances `3.5`/`4.5` km.
4. `test_api.py::test_demo_login` — `failed_at_baseline=yes` — `/api/auth/demo-login` returns 403 when `DEMO_MODE=false`.
5. `test_api.py::test_buyer_cannot_create_property` — `failed_at_baseline=yes` — buyer role check returned 201 instead of 403 under test fixture.
6. `test_engines.py::test_property_1_regression_packets` — `failed_at_baseline=yes` — `0.0 == 28.45` because Property 1 seed is absent in fresh SQLite DB.
7. `test_link_extraction_blockers.py::test_js_shell_fixture_gives_blocked_or_render_needed` — `failed_at_baseline=yes` — `domain_policy_user_content_only` returned before JS-shell check.
8. `test_link_extraction_blockers.py::test_embedded_json_ld_extracts_with_verified_quotes` — `failed_at_baseline=yes` — `page_not_readable` returned for unreviewed domain.
9. `test_link_extraction_blockers.py::test_search_first_fallback_merges_two_sources_and_shows_conflicts` — `failed_at_baseline=yes` — patches removed `app.services.web_search.DuckDuckGoSearchProvider`.
10. `test_phase3.py::test_generate_ai_report_deterministic` — `failed_at_baseline=yes` — deterministic fallback omits `executive_assessment`.
11. `test_phase3.py::test_ai_report_api_endpoints` — `failed_at_baseline=yes` — deterministic fallback omits `executive_assessment`.
12. `test_phase3.py::test_real_llm_evaluation_if_available` — `failed_at_baseline=yes` — deterministic fallback omits `executive_assessment`.

### Frontend (20 failures, all `failed_at_baseline=yes`)
1. `LivePropertyAnalysis.test.tsx` (1: `handles blocked URL fallback and mandatory confirmation screen`) — `failed_at_baseline=yes` — expects legacy label `/Paste listing text instead/i`.
2. `AdvisorReadCard.test.tsx` (2: tests 3 & 4) — `failed_at_baseline=yes` — demo fixture/timer mismatch when `DEMO_MODE=false`.
3. `NeighbourhoodCommuteAdvisor.test.tsx` (2: tests 2 & 3) — `failed_at_baseline=yes` — demo fixture/commute UI mismatch.
4. `SectionAIAnalysis.test.tsx` (2: tests 3 & 4) — `failed_at_baseline=yes` — demo mode toggle mismatch.
5. `BuilderStep1Diagnosis.test.tsx` (1: `Problem 4`) — `failed_at_baseline=yes` — summary label assertion mismatch.
6. `AdminFeedback.test.tsx` (2: buyer/builder hiding & non-demo `PropertyAnalysisPage`) — `failed_at_baseline=yes` — role/non-demo fixture mismatch.
7. `PropertyAnalysisPage.test.tsx` (9+1) — `failed_at_baseline=yes` — expects legacy `"Property analysis is not available yet"` while workspace renders `"Loading analysis workspace…"`.

## 3. Scans & Verification
- `python scripts/anti_bypass_scan.py`: `0 violations found.`
- `python scripts/fake_data_scan.py`: `0 violations found.`
- `python scripts/secret_scan.py`: `Working tree secret scan: found` (local `.env`) / `Git history secret scan: found` (pre-existing commit).
- Real-browser admin E2E (`/admin/sources` + `/admin/audit-log`): verified `"Review these 5 domains"`, `robots.txt` check, required reviewer name & Terms URL validation, saved policy decision, and `AuditLog` persistence (`update_domain_policy`).
- Added [DOMAIN_REVIEW_GUIDE.md](file:///d:/Ref-Prop/docs/DOMAIN_REVIEW_GUIDE.md) and updated [live_agent_test.py](file:///d:/Ref-Prop/scripts/live_agent_test.py).

## 4. Blocked / Pending
- **Live PostgreSQL full suite** and **live `LIVE_AGENT_TEST=1` with a human-reviewed `allow` domain** (waiting on human domain review in `/admin/sources`).
- **Git history secret purge & old key rotation** (requires explicit owner confirmation).
