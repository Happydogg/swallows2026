# Swallows DataLab | Decision Register (Working Mirror)

**Updated:** 2026-11-29 (working mirror; unresolved canonical IDs). Reconcile with original decisions and external SDL Master Directory; this is not a replacement for historical evidence.

## Sideline Diary brand and environment decisions (17 December 2026)

Temporary markers, not canonical SDL-D IDs:

- `BRAND17-A`: Sideline Diary approved working public brand; SDL internal; Swallows founding team; Chinese name provisional. Visual scope owner accepted, staging deployment reported. No trademark clearance implied.
- `BRAND17-B`: Light navy/green/neutral design, original dark appearance, automatic device/browser preference. Owner accepted.
- `BRAND17-C`: UX Live experimentation; staging accepted baseline; shared Supabase requires separate backend approval. Owner-approved release policy; promote only after acceptance and explicit approval.
- `AUTH17-A`: Hong Kong onboarding P0: Google + email OTP, existing password retained, manager invitations, verified recipient and family confirmation, optional unverified phone, separate media consent. WeChat later and SMS deferred. Proposed implementation contract to reconcile with actual RBAC; no production authorization.

**Evidence:** [owner acceptance](https://github.com/Happydogg/swallows2026/issues/19#issuecomment-7803595685), [staging promotion](https://github.com/Happydogg/swallows2026/issues/19#issuecomment-7803735652), [targeted CI](https://github.com/Happydogg/swallows2026/actions/runs/50011833970). Handoff and GitHub release records agree; this coordination review did not independently retest Cloudflare or authenticated staging workflows. Accepted source `c8148ae469881185cd1d0b94af69675fc3040f85`; reported staging deployment `9c2e95cb-aee7-4653-a1e6-89ffdf900cb1`, UX Live `61e08cb4-4caf-492b-9b76-be21bc26fa7b`, Worker `f4784d08-9a5d-45b4-9991-07488208e3e8` unchanged. Prior staging rollback `d9a26738-5973-47fa-a385-e1097f5c5b74` at `55278f2f5419d721a949ee90e0b3f932ad2c291e` retained per handoff. Production not authorized.

Five inherited failures remain open: restored/refreshed parent sessions (SDL-004A), legacy coach loader/safe roster RPC (SDL-004), failed membership lookup (SDL-004B), dual-role coach/guardian statistics separation (SDL-004B + stats), MP4 selection expectations (SDL-005). Proposed owners pending canonical directory reconciliation. Full suite reported 427 pass/5 fail baseline and 429 pass/5 fail consolidated rebrand; not repeated after final Videos styling fix; targeted suites rerun. Do not classify inherited failures as harmless.

Next owner-directed P0 sprint: SDL-004 leads Google OAuth, email OTP, preserved password login, scoped manager invitations and guardian association, consent and existing-account linking; SDL-UX-003 leads branded login, invitation center, parent confirmation wizard and Me/family UI. Email-first Hong Kong pilot; optional unverified phone collection; WeChat later; SMS deferred. UX Live-only frontend promotion authorized with focused checks; no backend hosted privilege expansion or real-family activation without separate approval. Use accepted baseline or verified descendant; preserve Home v1.1 and separate video/science work. Essential negative authorization, wrong-recipient/replay and session checks cannot be waived.

---

## Home v1.1 owner direction: pending canonical decision IDs (29 November 2026)

**Status:** Owner-agreed product direction, **not technical implementation/deployment approval**. Record the decisions with **temporary local markers** here to avoid assigning an unverified `SDL-D-*` identifier while the dated ID collisions and independent Master Directory reconciliation remain open. Original numbered decisions below stay unchanged.

| Provisional marker (NOT canonical ID) | Owner-agreed decision / reason | Classification | Dependency and control |
|---|---|---|---|
| `HOME11-A` | Coach Home shows next **three** events (nearest prominent), then Action Center/reviews, compact roster, authorized Quick Stats Input; parent-first mobile schedule with later validated development summaries. Avoid duplicate tabs/screens. | **Approved product UX direction; implementation pending** | [SDL-UX-003 design #26](https://github.com/Happydogg/swallows2026/issues/26), existing five-tab scope and performance rights. |
| `HOME11-B` | Use dedicated nonpublic Google team calendar within the existing Google account; staff edit **in Google**, SDL reads authorized schedules, no extra Gmail account/password sharing. | **Agreed provider direction; OAuth/token/sync unverified** | [Integration feasibility #27](https://github.com/Happydogg/swallows2026/issues/27). Calendar events remain schedule authority. |
| `HOME11-C` | Chouseisan stays the attendance input; Team Manager links monthly attendance board, preserves historical configurations and source labels; summarize Coming/Not Coming/Not Sure with blank separate; no native attendance subsystem. | **Agreed simplified integration; local CSV parser reported tested, live retrieval unverified** | [#27](https://github.com/Happydogg/swallows2026/issues/27); duplicate names and source format shortcomings unresolved, vendor permission/egress required. |
| `HOME11-D` | **No roster matching** for Chouseisan v1.1: no AI, no participant normalization, no per-player attendance history, no multi-child-to-individual conversion, no claimed headcounts; unknown Calendar/attendance link not inferred. | **Explicit owner direction** | Preserve privacy and accurate source semantics; team-only authorized access to names. |
| `HOME11-E` | Target 06:00/14:00/22:00 HKT sync + authorized manual refresh, stale/last-good display. | **Agreed refresh objective; scheduling, vendor permission, caching and deployment unverified** | No polling/new Worker until [#27](https://github.com/Happydogg/swallows2026/issues/27) feasibility and separate owner approval. |
| `HOME11-F` | Prioritize GameChanger as separate season CSV discovery with coach-confirmed official-stat mappings, source provenance, later game-level and authorized automation only. | **P2 discovery approved; no import/API/official mutation** | [GameChanger discovery #28](https://github.com/Happydogg/swallows2026/issues/28); official-performance workstream and SDL-006 QA. |
| `HOME11-G` | Defer YouTube automation and Chouseisan roster matching. | **Deferred; not scope for Home v1.1** | Existing WhatsApp/YouTube distribution continues; future Clubhouse link optional. |

**Evidence classification:** Owner-reported Chouseisan parser tests on two dummy CSVs: initial Coming 1/Not Coming 1, updated Coming 2/Not Coming 0; quote/invalid/mock-fetch/error checks reportedly passed 29 Nov. Live cookie-free retrieval/third-party usage permission/isolated Worker operation **not verified**. Owner-reported existing parental consent is **not independent security/privacy acceptance**. Original conflict `SDL-D-20261128-01..03` remains **OPEN**, and the independent Master Directory is not accessible. No legacy IDs were overwritten.

---

| ID | Decision and rationale | State | Evidence / consequence |
|---|---|---|---|
| SDL-D-20261121-01 | Owner approved staging-only source, Supabase and Cloudflare changes. **No production mutations.** | Approved | Conversation scope; latest UX Pages deployments only |
| SDL-D-20261121-02 | Decode genuine video poster frames on demand from authorized MP4 in browser, clear on logout; do **not** expose private JPEGs publicly. | Implemented, automated-tested, deployed to UX Live | `js/videoThumbnail.js`, `composables/usePrivateMedia.js`, `components/PrivateMediaPanel.js`; user video thumbnail UAT pending |
| SDL-D-20261121-03 | Use existing server-role-checked stats RPCs for dynamic coach/family charts, no direct `sessions` SELECT or global RLS expansion. | Implemented, SQL QA and automated-tested, deployed to UX Live | `js/authorizedStatsService.js`; live PostgreSQL authenticated-coach claim 8 rows/unauthorized denied |
| SDL-D-20261121-04 | Add 15 demo club enrollments only in staging so mock histories work, default recording/sharing **off**, do not touch unrelated athletes. | Staging-verified | `backend/seeds/SDL-004-fixture-002-active-demo-enrollments.sql`; 15 active/15 recording disabled |
| SDL-D-20261121-05 | Do not misclassify private videos as batting/60 FPS. Require the user to identify movement and original FPS; label algorithmic judgments experimental. | Implemented, automated-tested, deployed to UX Live | `composables/usePrivateMedia.js`, `components/PrivateMediaPanel.js`; actual recording metadata persistence still missing |
| SDL-D-20261121-06 | Replace confusing mobile Team/Stats text-symbol icons with static SVGs, keep five tabs and desktop sticky sidebar. | Implemented, automated-tested, deployed to UX review sites | `components/AppShell.js`, source checkpoint `05fc32a6` |
| SDL-D-20261121-07 | Preserve SDL-004 v2 backend and frontend feature gates **off** until validated backup/restore, exact Auth confirmation and live role tests. | Release hold, not completed | Worker `SUBMISSIONS_ENABLED=false`; frontend `SUBMISSION_FEATURES_ENABLED=false` |
| SDL-D-20261121-08 | Keep scientific QA independent: no unsupported injury predictions, simulated velocities, or fixed thresholds promoted into AI Coach. | Approved architecture requirement, not implementation | SDL-006 research/integration workstreams |
| SDL-D-20261121-09 | Present the **same private, permission-enforced video room inside Player Profile** and retain Videos tab; never present the disabled legacy empty gallery in place of actual R2 clips. | Implemented, automated-tested, deployed to UX Live | `PlayerProfile.js` named slot and `index.html`; real coach/parent UAT pending |
| SDL-D-20261121-10 | Select player history through the active role’s approved scope and invalidate pending profile results on navigation or identity changes. | Implemented and locally tested | Full suite 405/405. Signed-in staging acceptance pending. |

## SDL-000 Videos UX freeze decision collision notice (2026-11-28)

The [owner-approved Videos UX freeze v1.0](https://github.com/Happydogg/swallows2026/blob/docs/SDL-UX-002-videos-freeze/docs/design/SDL-UX-002/videos/README.md) and [documentation commit `8a8da95`](https://github.com/Happydogg/swallows2026/commit/8a8da9548d6b2a75524b5beca5efe3ac1a0c6afd) have been verified and accepted as a **design closure record**. The source branch `docs/SDL-UX-002-videos-freeze` independently introduced the following decision IDs, which **conflict with previously assigned UX-003 P0/P1 IDs in this coordination mirror**:

| Source decision ID on Videos design branch | Videos design subject | Existing conflicting SDL-000 use | Disposition |
|---|---|---|---|
| `SDL-D-20261128-01` | Freeze Videos v1.0, role-aware galleries, Watch/Analyze, cross-team Review | Receive UX-003 PR #21 as P0/P1 source candidate | **Conflict OPEN**, original source decisions preserved |
| `SDL-D-20261128-02` | Staff/admin review navigation restricted to verified capabilities | Loopback synthetic preview preparation, not approval | **Conflict OPEN**, Team Manager authority pending SDL-004B |
| `SDL-D-20261128-03` | Reserve comments/reactions/capture for later; document freeze only | Locally reported 530/530 corrections and CI evidence distinction | **Conflict OPEN**, no new feature authorization |

**Do not overwrite, silently reassign or reuse any of these IDs in an authoritative decision ledger.** At the next independent Master Directory/Decision Register reconciliation, verify all dated identifiers and obtain explicit governance approval for a unique final mapping, preserving the original ID, source branch, commit and replacement cross-reference. The independent Master Directory is not available from the current searched Project/Library sources, so no direct canonical update is claimed.

**Design completion classification:** Approved/frozen (owner-reported approval documented, GitHub source verified). **Implementation/testing/deployment:** pending for this newly approved redesign. Previously deployed UX-003 application work remains a separate historical milestone. No permission, branch merge or production changes authorized.

---

## SDL-000 P0/P1 UX fix checkpoint (2026-11-28)

**Documentation of reviewed source and reported local tests, not approval to deploy or change authorization.**

| ID | Decision / rationale | Classification | Evidence / outstanding gate |
|---|---|---|---|
| SDL-D-20261128-01 | Receive [draft PR #21](https://github.com/Happydogg/swallows2026/pull/21) as a **source remediation candidate** for UX-QA-02/03 and focused dispositions of UX-QA-04/05; keep approved UX-002 staging baseline `4590f86c` unchanged. Code commit `8f8c9813`; handoff-only remote tip `f4b45210`. | **Implemented/source reviewed; UAT pending** | [Handoff](https://github.com/Happydogg/swallows2026/blob/f4b452105fd23c5e37a09bf41b32742da83e370f/docs/design/SDL-UX-003/P0P1-QA-HANDOFF.md); only `MediaConsentPanel.js`, `MediaSharingPanels.js` runtime changes; three focused test files and one handoff; no Worker, DB, grant, media-service/gate edits. |
| SDL-D-20261128-02 | Accept UX-QA-01 isolated `127.0.0.1:5500` proposal as **preparation**, not target activation or physical mobile acceptance. Hosted origin/redirect/Worker/bindings and synthetic data must be checked before explicit owner approval; a phone's loopback is its own device. | **Prepared / approval pending (P0)** | [P0 readiness plan](https://github.com/Happydogg/swallows2026/blob/f4b452105fd23c5e37a09bf41b32742da83e370f/docs/design/SDL-UX-003/P0P1-QA-HANDOFF.md); no authenticated approved candidate deployment, merge, production release or real-family scope. |
| SDL-D-20261128-03 | Record Codex **local-reported** 530/530 full and 73/73 focused UX-003 checks, Vue 8/8 and UX build 178/178 for `8f8c9813`. Do not re-label older independently verified CI 516/516 at `0120c6b` as proof for the new candidate. | **Local tested (reported), independent CI not confirmed** | [PR #21](https://github.com/Happydogg/swallows2026/pull/21); no PR-tip CI statuses/workflows observed; Worker local package warning remains a separate release-preservation hold. |

## SDL-000 current UX integration QA decisions (2026-11-27)

These record this owner-supplied independent QA handoff and verified CI findings. **Recording QA is not a new owner approval to merge, deploy, alter permissions or accept production risk.** Earlier decision entries below remain historical.

| ID | Decision / rationale | Classification | Evidence / release consequence |
|---|---|---|---|
| SDL-D-20261127-20 | Accept SDL-UX-002 independent **read-only source-review checkpoint** against existing UX baseline `4590f86c` and isolated UX-003 candidate `0120c6b` (10 commits ahead, 22 changed paths). Do not equate no identified frontend bypass with full security verification. | **Reviewed / accepted for validation**, not authenticated candidate UAT or merged release | [Source compare](https://github.com/Happydogg/swallows2026/compare/4590f86c458cacc461f45a8e62aeeda470e8646e...0120c6b74b048478e52e83c39bef011dcd2d02b3); [Issue #19](https://github.com/Happydogg/swallows2026/issues/19); owner handoff; accepted five-tab, official corrections and media contracts retained by source inspection. |
| SDL-D-20261127-21 | Record SDL-UX-003 full automated regression at exact candidate SHA `0120c6b74b048478e52e83c39bef011dcd2d02b3` as **Tested: PASS**. Worker local package PASS does not waive the deployed-settings/bindings preservation gate. | **Automated tested; combined staging not verified** | [GitHub Actions job](https://github.com/Happydogg/swallows2026/actions/runs/46025411813/job/140595434819): `npm test` 516/516, UX-003 included 59/59, Vue 8/8, UX build 178/178, 91 static files; zero failed/skipped; prior three legacy mismatches corrected in two test files only. |
| SDL-D-20261127-22 | Register `UX-QA-01..07` by original severity; prioritize approved authenticated test environment and same-player consent/download lifecycle corrections, with behavior checks for review navigation, count concurrency and small-screen clutter. | **Defect/acceptance backlog OPEN; owner review and QA required** | [Issue #19](https://github.com/Happydogg/swallows2026/issues/19); `SDL_ROADMAP_STATUS.md` QA table. `UX-QA-02/03/06` source-grounded; `UX-QA-04/05/07` remain behavioral hypotheses or acceptance checks. |
| SDL-D-20261127-23 | Continue **synthetic-only staging development planning** under RBAC-05 conditional acceptance while reserving the combined UX merge/deploy decision to SDL-000 + owner; no production signoff. | **Conditional scope; separate deployment approval required** | [RBAC-05 conditional handoff](https://github.com/Happydogg/swallows2026/issues/19#issuecomment-7222808064): owner signed-browser 74/74 applicable and rollback-only SQL pass, with network negative/revocation/device-save gates deferred. Preserve existing consent, shared-download contract and held legacy permissions. |

## Decisions and holds recorded 2026-11-27

The following add to, and do not replace, the historical entries above. **Reported execution status is not independently verified security acceptance.**

| ID | Decision / owner direction | Classification | Evidence / remaining gate |
|---|---|---|---|
| SDL-D-20261127-01 | Adopt SDL-004 RBAC permission specification v5.1 for five roles PA, CA, TM, CO and GU; allow independent multi-role accounts. | Approved policy, restricted staging implementation reported | v5.1 amendment; PR #7 and 22 public v5 RPCs observed |
| SDL-D-20261127-02 | Permit controlled staging deployment despite independent QA FAIL for unrestricted installation; retain restrictive mode. | Owner-approved restricted staging deployment, NOT unrestricted acceptance | Hosted migration 20261126235408; Worker version 2cd3f378-5636-466a-beac-aa4c6a48097c; both observed |
| SDL-D-20261127-03 | Freeze new feature scope; finish approved frontend UX before pilot. | Owner-approved development direction | SDL-UX-002 owns complete role-aware UI based on existing design |
| SDL-D-20261127-04 | Owner performs smoke and functional testing using VS Code Live Server; repeat critical flows on hosted staging. | Approved testing process, NOT waiver of security gates | Synthetic role accounts required; direct RLS/PostgREST/Worker denial tests remain mandatory for release |
| SDL-D-20261127-05 | Keep SUBMISSIONS_ENABLED=false and the 18 temporary media/shared-session RPC restrictions until applicable findings are resolved. | Operational hold | Media authorization, subject confirmation, consent/provenance and negative tests remain; restrictions owner-reported |
| SDL-D-20261127-06 | Resolve historical-consent broadening only on approved evidence, not by inventing fresh consent; retain objections and audit. | Approved safeguards / privacy release hold | v5.1 amendment section 3; privacy review and reconciliation needed |
| SDL-D-20261127-07 | Preserve Platform Admin provider MFA recovery gate; no synthetic global PA grant activated as part of installation. | Security hold | Verify provider MFA and AAL1 viewing versus AAL2 download/export, sensitive writes and recovery |
| SDL-D-20261127-08 | Reconcile fourteen source migration files to the single hosted bundled ledger version before future CLI push. | Mandatory migration governance hold | Hosted migration 20261126235408 independently observed; detailed per-file reconciliation pending |
| SDL-D-20261127-09 | Do not merge PR #7, deploy production, onboard real families or open unrestricted media as part of this planning handoff. | Release hold | PR #7 confirmed draft/unmerged; independent security QA previously FAIL |
| SDL-D-20261127-10 | Backend workstream owns twelve synthetic identities, scoped club/team/guardian assignment and server-side authorization defect triage; SDL-UX owns UI integration and owner UAT; SDL-000 manages cross-workstream gates. | Coordination assignment, execution pending | Synthetic provisioning script prepared, not executed; separate owner approval for privilege-granting/provisioning actions |
| SDL-D-20261127-11 | Earlier Goal 2C manual workflow pass and owner-deferred remaining tests remain distinct from the new RBAC security release criteria. | Evidence preservation | Prior Goal 2C report, automated fixture cleanup reconciliation outstanding; no implicit security pass |

**Implementation note:** These entries are a working coordination mirror. Reconcile with the independent Master Directory and operational release ledger before treating them as a final governance register.

| SDL-D-20261127-12 | Owner reports E2E Round 2 passed 12/12 and accepts roster integration for staging UX; proceed with approved MVP completion without feature expansion. | Owner-reported staging UX functional acceptance, NOT independent security sign-off | SDL-UX-002 handoff of November 27; Round 1 8/3/1 superseded only for rerun scenarios; raw matrix, identities and build evidence not supplied to SDL-000. Production, unrestricted media, PR merge and real-family onboarding remain withheld. |

| SDL-D-20261127-13 | SDL-UX-002 submitted issue #12 proposing five-tab usability reorganization and six reversible UX-IA batches; no new features. | **PROPOSED, owner UX design approval pending; no implementation authorization.** | Source review at `c9ad810459db6e5ad4c5834f7e4882970842f987`; missing authenticated current screenshots and device evidence; preserve existing working flows and SDL-004 security gates. |

| SDL-D-20261127-14 | Owner approved first UX restructuring batch UX-IA-01. Draft PR #13 implements Home/Team/Videos/header/Me presentation rearrangement; later UX-IA-02..06 remain unapproved. | **Approved batch / implemented candidate, full tests and owner staging browser UAT PENDING; not merged or released.** | Issue #12 owner approval comment; PR #13 head `239e29c5`, 7 presentation and 3 test files. 17 focused checks reported; preserve Round 2 12/12, ADMIN-01 5/5 and all backend gates. No production authorization. |

| SDL-D-20261127-15 | Proceed with owner-approved UX-only staging restructuring; IA-01, IA-02 and IA-04 accepted, IA-03 nonvideo accepted, IA-05 deployed pending owner visual review, IA-06 QA next. | Implemented/deployed to UX review environments, partial owner acceptance; NOT full role/mobile/security acceptance. | [Issue #12 handoff](https://github.com/Happydogg/swallows2026/issues/12#issuecomment-7215859630); PRs #13–17 merged, #17 at `9437a44`; Cloudflare live and preview deploy IDs verified successful. |
| SDL-D-20261127-16 | Keep IA-03 private-video incompatibility in SDL-004 backend/media authority workstream; UI must distinguish service unavailability from confirmed denial, without broadening permissions. | Outstanding defect and security release hold | [Issue #12 IA-03 blocker](https://github.com/Happydogg/swallows2026/issues/12#issuecomment-7215287808); legacy `sdl_004_media_can_access` restricted fail-closed; exact deployed transport and user authorization still need testing. |

| SDL-D-20261127-17 | Close UX-002 **restructuring implementation** scope after IA-01–06, freeze further redesign and retain workstream for regression/device acceptance and defects only. | **Approved coordination disposition; IA-01–05 owner-accepted with IA-03 media excepted; IA-06 automated-tested; real-device acceptance pending.** | [Issue #12](https://github.com/Happydogg/swallows2026/issues/12), PR #18 merge `bbe5582c`; UX branch current `2d12a56e`, 8 later media commits. |
| SDL-D-20261127-18 | Treat latest deployed UX source and original IA-06 QA checkpoint separately; require post-media frontend regression and independent media/security UAT before final acceptance. | **Test/release hold, not a new feature approval.** | Cloudflare UX Live `6c0bba9b` and Preview `f4d12dac` successful at `2d12a56e`; media mutations and test gates owned by SDL-004B-RBAC-05. |
| SDL-D-20261127-19 | Maintain UX-003 Action Center and Video Review Inbox as a separate P0 synthetic/prototype workstream until shared-file ownership, deployed read contracts and integration are approved. | **Active parallel prototype, live integration blocked.** | [Issue #19](https://github.com/Happydogg/swallows2026/issues/19), branch `task/sdl-ux-003-action-center`; no part of UX-002 acceptance baseline. |

**Non-decisions:** No permission to merge `main`, deploy production, auto-delete seeded enrollments, weaken player RLS or publish private media. A successful unit test is not a final owner acceptance test.
