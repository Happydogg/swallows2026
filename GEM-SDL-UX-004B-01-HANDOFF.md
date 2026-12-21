# GEM-SDL-UX-004B-01 — Athlete Identity, Family Workspace & RBAC Frontend Integration Handoff

**Date:** December 21, 2026  
**Workstream:** GEM-SDL-UX-004B-01 (SDL-004B V1 Frontend Integration)  
**Target Coordination:** SDL-000  
**Status:** Implemented and fixture-verified on isolated branch; **NOT deployed** to UX Live, staging, or production.

---

## 1. Branch & Commit Metadata

- **Starting Frontend Baseline Branch:** `origin/task/sdl-005-batch-01-ux-live`
- **Starting Baseline Commit:** `eab1025932364b3a36b46f30efd6b4012d1c3a4e` (`feat(ux): finalize Batch 1 Stitch shared app shell and global stadium-night theme`)
- **Relationship to Backend Candidate:** `task/sdl-004b-p0-jersey-rbac` (`55ba7060467e8c8977cadb4ddd66ff2d64346b45`) diverged from common ancestor `e4bdfcfffa2df1aa5d1ca1dec249cd2b43e868ec` (4 commits behind UX Live; 7 backend/contract commits ahead). Starting from `eab1025` preserves all newer PA-04 Platform Admin, Club Self-Service, and Batch 1 Stitch shell improvements without overwriting frontend work or activating deferred Calendar sync.
- **Isolated Implementation Branch:** `task/gemini-sdl004b-athlete-ui`
- **Feature Gate:** `ATHLETE_V1_ENABLED = false` and `SUBMISSION_FEATURES_ENABLED = false` in `js/config.js` (zero undeployed V1 RPC calls execute on hosted environments until SDL-000 authorizes staging activation).

---

## 2. Changed-File Inventory

### Modified Existing Files
| File | Responsibility |
| --- | --- |
| `js/config.js` | Adds `ATHLETE_V1_ENABLED = false` feature gate; preserves `SUBMISSION_FEATURES_ENABLED = false` and staging URLs. |
| `js/accountContextService.js` | Preserves server-returned `scope_actions` on `sdl_v5_authorized_roster` rows and preserves leading-zero jersey strings. |
| `js/managedRosterAdminService.js` | Handles `23505` / `PT409` normalized team jersey conflicts as HTTP `409`; adds `setTeamJersey` (`sdl_v5_set_team_jersey`) and `setTeamProfile` (`sdl_v5_set_team_profile`) with exact expected prior values, double-gated by `ATHLETE_V1_ENABLED`. |
| `js/performanceService.js` | Preserves `team_id` in `sdl_004_pilot_performance` records with exact-team validation; gates `sdl_004_pilot_submit_team_performance` behind `ATHLETE_V1_ENABLED` (preserving pre-V1 `sdl_004_pilot_submit_performance` when disabled); strictly enforces canonical `public.sdl_measurement_protocols` units (`km/h`, `s`, `cm`) without unsupported sprint/jump units or silent unit relabeling. |
| `utils/dashboardUtils.js` | Keys `groupMyPlayers` by permanent `athlete_id` (deduplicating multi-club athletes) and adds `deduplicateHistoryMeasurements` so linked approved parent submissions and official records are counted once in progression. |
| `composables/useManagedRoster.js` | Adds `ATHLETE_V1_ENABLED`-gated, concurrency-safe `openTeamProfileEdit` / `saveTeamProfile` (`expectedJersey` + `expectedPosition`, leading zeros preserved) with automatic cleanup on scope change and `409`. |
| `composables/usePerformanceWorkspace.js` | Separates pre-V1 and V1 operation: when V1 is disabled, preserves pre-V1 staff workflows and never calls `sdl_004_pilot_submit_team_performance`; when V1 is enabled, fails closed on missing/denied `scope_actions` or missing/unauthorized team context and enforces Family workspace non-official boundary. |
| `composables/usePilotWorkspace.js` | Honors `jersey_requires_team_review` guard in legacy `approveProfile`. |
| `components/ParentHome.js` | Deduplicates Family athlete cards and child filter chips by permanent `athlete_id` (one athlete across multiple clubs/teams) and exposes a `History` shortcut when `athleteV1Enabled` is true. |
| `components/ManagedRoster.js` | Gates the V1 team jersey/position editor and team-authoritative display behind `athleteV1Enabled`; preserves pre-V1 roster display and workflows when V1 is disabled. |
| `components/PerformanceWorkspace.js` | Gates V1 team context UI behind `athleteV1Enabled`; keeps displayed team selection strictly synchronized with submitted `p_team` and clears stale team selections on player, role, workspace, or team-list transitions; fails closed when `scope_actions` omits or denies official permissions in V1 mode. |
| `components/PilotWorkspace.js` | Renders separate `club_approved`, `team_approved`, `team_selection_required`, and `jersey_requires_team_review` messaging. |
| `js/app.js` & `index.html` | Wires `useAthleteHistory`, `useAdditionalEnrollment`, and `useProfileApproval` behind `ATHLETE_V1_ENABLED = false`, passes explicit `selected-team-id` to `PerformanceWorkspace`, and clears all private V1 state on workspace switch, identity change, and unmount. |

### New Files
| File | Responsibility |
| --- | --- |
| `js/athleteHistoryService.js` | V1 RPC adapter & strict schema validator for `sdl_v5_guardian_athletes` and `sdl_v5_guardian_athlete_history` across all 7 record kinds (`enrollment`, `membership`, `official`, `parent`, `growth`, `measurement`, `video`). |
| `js/athleteEnrollmentService.js` | V1 RPC adapter for additional club enrollment (`request`, `review`, `approve`, `revoke`), separate transfers (`request`, `approve`), and independent club/team profile read & approval (`sdl_004_pilot_baseball_profile`, `sdl_004_pilot_team_baseball_profile`, `sdl_v5_review_club_profile`, `sdl_v5_review_team_profile`, `sdl_v5_edit_profile`). |
| `composables/useAthleteHistory.js` | Permanent `athlete_id` selection, club/team/date/record-type filters (no season filter), opaque keyset pagination, deduplicated measurement progression, strict `private_playback`/`shared_team_id` media gating, and `401`/`403` state clearing. |
| `composables/useAdditionalEnrollment.js` | Guardian additional-club request/copy/revoke, independent destination Club Admin review/approval, and separate transfer controller. |
| `composables/useProfileApproval.js` | Independent Club Profile & Team Profile expected-snapshot approval/revocation controller with `409` reload recovery. |
| `components/AthleteHistoryPanel.js` | Mobile-first consolidated Family history timeline with provenance chips, status badges, unavailable historical video state, and cursor pagination. |
| `components/AdditionalEnrollmentPanel.js` | Mobile-first UI contrasting (1) Join an additional club, (2) Join another team in same club, and (3) Separate Transfer workflow. |
| `components/ProfileApprovalPanel.js` | Side-by-side / stacked independent Club Profile and Team Profile approval cards. |
| `tests/athlete-v1/gemini-v1-fixtures.json` | Verbatim copy of pinned synthetic fixtures from `55ba7060467e8c8977cadb4ddd66ff2d64346b45` (test-only; never exported by `build-staging-frontend.mjs`). |
| `tests/athlete-v1/gemSdlUx004b01.test.mjs` | Automated frontend integration test suite covering all 14 acceptance scenarios and Vue 3 SSR verification. |

---

## 3. Endpoint-to-Component Integration Map

| Backend Endpoint (V1 Contract) | Service Function | Composable | UI Component(s) |
| --- | --- | --- | --- |
| `sdl_v5_account_context` | `fetchAccountContext` (`js/accountContextService.js`) | `useAuthSession` | `AppShell`, `ParentHome`, `ManagedRoster` |
| `sdl_v5_authorized_roster` | `fetchManagedRoster` (`js/accountContextService.js`) | `useManagedRoster` | `ManagedRoster` |
| `sdl_v5_register_player` | `registerPlayer` (`js/managedRosterAdminService.js`) | `useManagedRoster` | `ManagedRoster` |
| `sdl_v5_set_roster` | `setRoster` (`js/managedRosterAdminService.js`) | `useManagedRoster` | `ManagedRoster` |
| `sdl_v5_set_team_jersey` | `setTeamJersey` (`js/managedRosterAdminService.js`) | `useManagedRoster` | `ManagedRoster` |
| `sdl_v5_set_team_profile` | `setTeamProfile` (`js/managedRosterAdminService.js`) | `useManagedRoster` | `ManagedRoster` |
| `sdl_v5_request_additional_club` | `requestAdditionalClub` (`js/athleteEnrollmentService.js`) | `useAdditionalEnrollment` | `AdditionalEnrollmentPanel` (Family) |
| `sdl_v5_review_additional_club` | `reviewAdditionalClub` (`js/athleteEnrollmentService.js`) | `useAdditionalEnrollment` | `AdditionalEnrollmentPanel` (Club Admin) |
| `sdl_v5_approve_additional_club` | `approveAdditionalClub` (`js/athleteEnrollmentService.js`) | `useAdditionalEnrollment` | `AdditionalEnrollmentPanel` (Club Admin) |
| `sdl_v5_revoke_additional_club` | `revokeAdditionalClub` (`js/athleteEnrollmentService.js`) | `useAdditionalEnrollment` | `AdditionalEnrollmentPanel` (Family) |
| `sdl_v5_request_transfer` | `requestTransfer` (`js/athleteEnrollmentService.js`) | `useAdditionalEnrollment` | `AdditionalEnrollmentPanel` (Separate Transfer) |
| `sdl_v5_approve_transfer` | `approveTransfer` (`js/athleteEnrollmentService.js`) | `useAdditionalEnrollment` | `AdditionalEnrollmentPanel` (Separate Transfer) |
| `sdl_004_pilot_baseball_profile` | `fetchBaseballProfile` (`js/athleteEnrollmentService.js`) | `useProfileApproval`, `usePilotWorkspace` | `ProfileApprovalPanel`, `PilotWorkspace` |
| `sdl_004_pilot_team_baseball_profile` | `fetchBaseballProfile` (`js/athleteEnrollmentService.js`) | `useProfileApproval` | `ProfileApprovalPanel` |
| `sdl_v5_review_club_profile` | `reviewClubProfile` (`js/athleteEnrollmentService.js`) | `useProfileApproval` | `ProfileApprovalPanel` |
| `sdl_v5_review_team_profile` | `reviewTeamProfile` (`js/athleteEnrollmentService.js`) | `useProfileApproval` | `ProfileApprovalPanel` |
| `sdl_v5_edit_profile` | `editClubProfile` (`js/athleteEnrollmentService.js`) | `useProfileApproval` | `ProfileApprovalPanel` |
| `sdl_004_pilot_workspace` | `protocols` (`js/performanceService.js`) | `usePerformanceWorkspace` | `PerformanceWorkspace` |
| `sdl_004_pilot_submit_team_performance` | `submit(..., teamId)` (`js/performanceService.js`) | `usePerformanceWorkspace` | `PerformanceWorkspace` |
| `sdl_004_pilot_performance` | `history`, `queue` (`js/performanceService.js`) | `usePerformanceWorkspace`, `usePerformanceReview` | `PerformanceWorkspace`, `PerformanceInbox` |
| `sdl_004_pilot_review_performance` | `review` (`js/performanceService.js`) | `usePerformanceReview` | `PerformanceInbox` |
| `sdl_v5_correct_official` | `correct` (`js/performanceService.js`) | `usePerformanceWorkspace` | `PerformanceWorkspace` |
| `sdl_v5_guardian_athletes` | `listGuardianAthletes` (`js/athleteHistoryService.js`) | `useAthleteHistory` | `AthleteHistoryPanel` |
| `sdl_v5_guardian_athlete_history` | `fetchAthleteHistory` (`js/athleteHistoryService.js`) | `useAthleteHistory` | `AthleteHistoryPanel` |
| `/v2/submissions/{id}/playback` | `submissionPlayback` (`js/privateMediaService.js`) | `useAthleteHistory`, `usePrivateMedia` | `AthleteHistoryPanel`, `PrivateMediaPanel` |
| `/v2/media/{id}/shared-playback` & `shared-download` | `sharedPlayback`, `sharedDownload` (`js/privateMediaService.js`) | `useAthleteHistory`, `usePrivateMedia` | `AthleteHistoryPanel`, `ClubhouseMediaPanel` |

---

## 4. Acceptance Results (All 14 Scenarios — Synthetic Fixtures)

| # | Acceptance Scenario | Result | Verification Source |
| --- | --- | --- | --- |
| 1 | One athlete enrolled in two clubs appears once in Family selection (`athlete_id`) | **PASS** (fixture) | `gemSdlUx004b01.test.mjs` — Scenario 1 + `ParentHome` SSR |
| 2 | Concurrent teams support distinct jerseys (leading zeros `#07` vs `#19`) & positions + normalized conflict (`23505`/`PT409`) | **PASS** (fixture) | `gemSdlUx004b01.test.mjs` — Scenario 2 + mobile screenshot |
| 3 | Additional club enrollment preserves source membership, assignments, consent, and history | **PASS** (fixture) | `gemSdlUx004b01.test.mjs` — Scenario 3 + mobile screenshot |
| 4 | Transfers follow the separate workflow (`sdl_v5_request_transfer` / `sdl_v5_approve_transfer`) | **PASS** (fixture) | `gemSdlUx004b01.test.mjs` — Scenario 4 |
| 5 | Duplicate, expired, revoked, consumed, and jersey-conflicting enrollment requests handled | **PASS** (fixture) | `gemSdlUx004b01.test.mjs` — Scenario 5 |
| 6 | Coach cannot perform unauthorized cross-team actions (`403` clears state; explicit `p_team` sent) | **PASS** (fixture) | `gemSdlUx004b01.test.mjs` — Scenario 6 |
| 7 | Dual-role Coach+Guardian account maintains separate operating contexts (Family never official) | **PASS** (fixture) | `gemSdlUx004b01.test.mjs` — Scenario 7 + `multiRoleAcceptance.test.mjs` |
| 8 | Club and team profile approvals behave independently (Team A revoke leaves Team B approved) | **PASS** (fixture) | `gemSdlUx004b01.test.mjs` — Scenario 8 + mobile screenshot |
| 9 | Historical records display accurate provenance, unknown dates/teams, status badges, and no double-counted measurements | **PASS** (fixture) | `gemSdlUx004b01.test.mjs` — Scenario 9 + mobile screenshot |
| 10 | Opaque cursor pagination (`next_cursor`) & club/team/date/type filters (cursor cleared on change) | **PASS** (fixture) | `gemSdlUx004b01.test.mjs` — Scenario 10 |
| 11 | Authorization failures (`401`/`403`) & account switches immediately clear inaccessible data | **PASS** (fixture) | `gemSdlUx004b01.test.mjs` — Scenario 11 + `authLifecycle.test.mjs` |
| 12 | Unavailable historical videos (`private_playback: false`, `shared_team_id: null`) do not expose playback/download URLs | **PASS** (fixture) | `gemSdlUx004b01.test.mjs` — Scenario 12 + mobile screenshot |
| 13 | Legacy players (unlinked enrollments, unattributed teams, unattested measurements) share the same UI; legacy CSV remains disabled | **PASS** (fixture) | `gemSdlUx004b01.test.mjs` — Scenario 13 |
| 14 | Mobile workflows (`390px`, `0px` horizontal overflow) and Vue 3 SSR render cleanly with 0 warnings | **PASS** (fixture) | `gemSdlUx004b01.test.mjs` — Scenario 14 + 4 Chrome CDP screenshots |

---

## 5. Test Commands & Actual Results

### Automated Integration & Regression Suite
```powershell
$env:SDL004_VUE_RUNTIME='E:\AI\Swallows2026\swallows-ux-gemini\node_modules\vue\dist\vue.cjs.js'
node --experimental-vm-modules --test \
  tests/athlete-v1/gemSdlUx004b01.test.mjs \
  tests/platform-admin/client.test.mjs \
  tests/platform-admin/pa04Frontend.test.mjs \
  tests/club-admin/*.test.mjs \
  tests/adminManagerWorkspace.test.mjs \
  tests/auth01RpcIntegration.test.mjs \
  tests/multiRoleAcceptance.test.mjs \
  tests/vueBindings.test.mjs \
  tests/authLifecycle.test.mjs \
  tests/coachBatchUpload.test.mjs \
  tests/privateMedia.test.mjs \
  tests/ux003DownloadLifecycle.test.mjs \
  tests/ux003LiveReview.test.mjs \
  tests/uxV01VideoNavigation.test.mjs \
  tests/auth01.test.mjs \
  tests/legalDocuments.test.mjs \
  tests/consent03Frontend.test.mjs \
  tests/onboardingConsent02.test.mjs \
  tests/uxGeminiP0.test.mjs
```
- **Actual Result:** **220 / 220 PASS** (`0` fail, `0` skipped, `0` Vue warnings, duration `3.75s`) — includes all 14 acceptance scenarios plus 3 focused `GEM-SDL-UX-004B-FIX-01` test suites covering V1 feature gating (`ATHLETE_V1_ENABLED = false`), pre-V1 compatibility, missing/denied/stale V1 official permissions, multi-team selection synchronization, and canonical protocol catalog units.

### Static Export & Security Guard
- **Actual Result:** **PASS** (`112` exported frontend files checked — zero privileged credential patterns, zero broken ES imports, zero production imports from `tests/` or `docs/`).

### Mobile (`390px`) Visual Verification (Headless Chrome CDP, Emulated Light OS Mode)
- `sdl004b_mobile_family_history.png`: `cw: 390, sw: 390` (`0px` overflow)
- `sdl004b_mobile_additional_enrollment.png`: `cw: 390, sw: 390` (`0px` overflow)
- `sdl004b_mobile_team_roster_jersey.png`: `cw: 390, sw: 390` (`0px` overflow)
- `sdl004b_mobile_profile_approval.png`: `cw: 390, sw: 390` (`0px` overflow)

---

## 6. Outstanding Contract Discrepancies & Notes

1. **Canonical Protocol Units (`km/h`, `s`, `cm`) vs. History Fixture (`mph`):** The canonical `public.sdl_measurement_protocols` catalog stores `exit_velo` and `throwing_velo` in `km/h`, `sprint_time` in `s`, and `broad_jump` in `cm` (the Worker `/v2/players/{player}/performance` route converts `mph` to `km/h`, whereas direct Postgres RPC writes accept numeric values in the canonical protocol unit without a unit parameter). Accordingly, `js/performanceService.js` strictly enforces the canonical catalog units (`km/h`, `s`, `cm`), rejects unsupported sprint/jump/unconverted velocity units, and never relabels values without conversion. Meanwhile, read-only history display (`js/athleteHistoryService.js` / `AthleteHistoryPanel.js`) renders whatever `unit` the backend returns (e.g. `mph` in `gemini-v1-fixtures.json` or `km/h` in staging) verbatim.
2. **Pre-Bundle Staging Roster Rows (`scope_actions`):** Older pre-SDL-004B staging responses for `sdl_v5_authorized_roster` omit `scope_actions`. While `ATHLETE_V1_ENABLED = false`, pre-V1 workflows continue operating identically to baseline; once `ATHLETE_V1_ENABLED = true`, V1 official performance entry and correction fail closed unless `scope_actions` explicitly authorizes the action in a valid, authorized team scope.
3. **Guardian Player Labels (`fetchVerifiedGuardianPlayers`):** `js/supabaseService.js` returns club-level player rows (`id`, `athlete_id`, `preferred_name`, `jersey`, `position`, `throws`, `bats`). When `ATHLETE_V1_ENABLED` is turned on after staging migration, `AthleteHistoryPanel` uses the authoritative `sdl_v5_guardian_athletes` + `sdl_v5_guardian_athlete_history` RPCs directly.

---

## 7. Dependencies on Codex Media & Backend Tasks

Before flipping `ATHLETE_V1_ENABLED = true` on hosted staging (`wvurolqbjhuckkkjiiiv`):
1. **Ordered Database Migrations (`STAGING-BUNDLE.md` steps 1–4):** Apply and verify all four SDL-004B migrations (`20261220125621`, `20261220153837`, `20261220164254`, `20261220170627`) and confirm migration ledger reconciliation.
2. **Codex Worker Assembly (`STAGING-BUNDLE.md` step 5):** Reconcile the staging Worker so `/v2/media` routes (reference `0120c6b74b048478e52e83c39bef011dcd2d02b3/backend/worker`) coexist with the new scoped `/v2/players/{player}/baseball-profile?team_id=` and `/v2/players/{player}/performance` routes without regressing consent, archive, playback, or download gates.
3. **Historical Media Policy:** Expanding playback for prior-enrollment videos or legacy biomechanics videos remains blocked pending Codex's separate media policy decision; the frontend strictly respects `private_playback` and `shared_team_id`.

---

## 8. Rollback Instructions

- **Static Feature-Flag Disable (Requires New Build or Deployment Rollback):** `ATHLETE_V1_ENABLED` is a static source constant compiled into the exported static Pages bundle (`dist-staging/js/config.js`), so changing the flag in Git does **not** take effect instantaneously on hosted environments. To disable V1 on a hosted Cloudflare Pages site after activation, either **restore the previous Cloudflare Pages deployment** (which had `ATHLETE_V1_ENABLED = false`) via Cloudflare Pages rollback, or **commit `ATHLETE_V1_ENABLED = false`, run a fresh static build (`npm run build:ux-live` / `npm run build:staging`), and deploy the new build**.
- **Full Branch Rollback:** Revert the integration commits on the target branch (e.g. `git revert <commit>`) or restore the target branch to baseline commit `eab1025932364b3a36b46f30efd6b4012d1c3a4e` without force-pushing shared branches, then deploy the rebuilt static artifact.
- **Backend Recovery:** Follow `backend/release/athlete/STAGING-BUNDLE.md` (`disable-history-reads.sql`, `disable-profile-writes.sql`, `disable-team-writes.sql`, `disable.sql`).

---

## 9. Staging Integration Readiness Assessment

- **Fixture & Unit Readiness:** **Ready for SDL-000 review** on isolated branch `task/gemini-sdl004b-athlete-ui`.
- **Hosted Staging & Production Readiness:** **NOT READY YET.** All verification above ran strictly against synthetic fixtures (`gemini-v1-fixtures.json`). Hosted acceptance requires (a) SDL-000 staging authorization, (b) all four SDL-004B migrations applied to `wvurolqbjhuckkkjiiiv`, (c) Codex's reconciled media+profile Worker deployed, and (d) live synthetic-actor execution of the hosted acceptance checklist in `STAGING-BUNDLE.md`.
