# Swallows DataLab | Roadmap Status (Evidence-based)

**As of:** 2026-11-29 (latest overlay; earlier dated checkpoints preserved). **Scope:** Current GitHub branch and independently checked staging services; not a production readiness certificate.

## SDL-000 | PA-02/PA-03 backend candidate review and PA-04 handoff (19 December 2026)

**Disposition:** PA-02/PA-03 backend candidate **source-verified and accepted for PA-04 integration**, not accepted as hosted staging deployed. Exact [candidate commit](https://github.com/Happydogg/swallows2026/commit/e4bdfcfffa2df1aa5d1ca1dec249cd2b43e868ec), branch `task/sdl-004-pa02-pa03`, is one commit ahead/zero behind UX Live baseline `cb6ea978bf3800c9587018e969b29298d6ef34db`. GitHub compare lists 17 changed files: 3 versioned SQL migrations, Platform Administration adapter, invitation Edge + shared transport, recipient changes, tests, release/preflight/postflight/rollback scripts and two handoffs. Source and documentation reviewed read-only by SDL-000; no live service tests independently rerun. Focused 14/14, existing club 17/17, mocked browser 9/9, video/Vue 160/160 and full 464/469 with five inherited failures are **SDL-004 reported local results**, not independent CI; commit message includes `[skip ci]` and combined commit statuses were empty at review. The candidate is **not** production verified.

**Decision:** Authorize Gemini to develop PA-04 UI candidate on an isolated branch using [exact backend contract](https://github.com/Happydogg/swallows2026/blob/e4bdfcfffa2df1aa5d1ca1dec249cd2b43e868ec/docs/SDL-004-PA02-PA03-GEMINI.md) and [adapter](https://github.com/Happydogg/swallows2026/blob/e4bdfcfffa2df1aa5d1ca1dec249cd2b43e868ec/js/platformAdministrationService.js). Four sections: Overview / Clubs / Accounts / Activity. Reuse one account and existing role switch. Implement explicit TOTP step-up for sensitive operations, no auto-step-up or automatic write replay. Preserve separate family/staff stores, account scope, five tabs and existing working flows. Use mocks and disabled/unavailable state until reviewed backend release. No changes to SQL, RLS, Auth policy, role grants, media or legal notice by Gemini.

**Release hold:** No approval in this handoff to apply three migrations or new execution grants, enable hosted invitation mail/recipient, create or elevate synthetic Platform Admin, deploy to shared staging/production, activate real families or merge main. SDL-004 staging operator must confirm MFA and hook status, exact migration ledger, recoverability, controlled synthetic operator/inboxes, deployed Edge/JWT and negative write checks. Hosted PA-05 acceptance follows PA-04 and separately authorized staging application. One targeted review finding: PA-03 activity pagination uses the shared `pa_page` helper whose cursor is the last row's id; confirm descending-history `before` semantics with >limit rows on hosted PA-05 before accepting multi-page Activity. Do not mark this a proven security issue. Preserve existing four-role QA credentials and roles.

**Next:** Gemini PA-04 candidate, SDL-004 staging release readiness preparation in parallel, SDL-000 owner release decision after exact evidence. [Release handoff](https://github.com/Happydogg/swallows2026/blob/e4bdfcfffa2df1aa5d1ca1dec249cd2b43e868ec/docs/SDL-004-PA02-PA03-RELEASE.md).

---


## SDL-000 | PA-01 approval and PA-02/PA-03 assignment (19 December 2026)

PA-01 approved. PA-02 and PA-03 assigned for candidate development; implementation and tests pending. PA-04 and PA-05 follow backend readiness. No new database or deployment change recorded.

[SDL-004 implementation handoff](docs/SDL-000-PA-01-TO-SDL-004-PA-02-PA-03-2026-12-19.md).

## SDL-000 | Owner functional acceptance 9/9 (18 December 2026)

18 December 2026 HKT | Owner reports PASS on all nine AUTH-02 UX Live functional acceptance checklist items: existing email/password login, synthetic-player Team Manager invitation, private browser invitation, legal acceptance + email OTP registration, correct player confirmation and registration, Google sign-in return, approved published test video view/download, withdrawal with continued private family access, password recovery. Owner-reported hands-on acceptance, not independent signed test by SDL-000. Earlier owner observations remain open: automatic invitation email unavailable (manual link sharing works; recovery and OTP received), video consent reacceptance unavailable after withdrawal for synthetic QA Player A1-2 profile #61, team name unavailable. Do not mark these defects resolved or assume cross-account denial independently verified; investigate targeted existing logic/fixture and signed teammate denial as part of short functional closure. Profile editing and manual identity linking unverified, defer if nonessential and normal identity preservation works. No new legal work, broad audit or unrelated regression. UX Live accepted on core checklist; recommend targeted functional closure then separately authorized canonical staging promotion and real-family pilot release. No production deployment or real-family activation authorized by this acceptance. Latest deployment evidence: PR31 comment 7826360489, commit 777820233648d2191b2c9ca2055f80d3884a9d8c, deployment b628231a-cd84-4973-aaa6-33e2615be460 (reported).

---

## SDL-000 | UX Live deployed / owner acceptance (18 December 2026)

18 December 2026 HKT | AUTH-02 UX Live deployed, ready for synthetic owner acceptance. [UX-003 handoff](https://github.com/Happydogg/swallows2026/pull/31#issuecomment-7826360489) independently retrieved by SDL-000. Reported verified canonical UX Live success at commit `777820233648d2191b2c9ca2055f80d3884a9d8c`, deployment `b628231a-cd84-4973-aaa6-33e2615be460`. R2 notice and combined optional view/download consent integrated; Google PKCE, email OTP/resend, password recovery, password login, v2 recipient confirmation and manager invitations wired. Reported live unauthenticated smoke: controls enabled, OTP entry reachable, Google redirects without completing login. [CI 50197049031](https://github.com/Happydogg/swallows2026/actions/runs/50197049031): 73 focused, 160 build/regression checks, 48 synthetic browser cases pass; 138 static files. Hosted signed end-to-end NOT completed; need controlled inbox and synthetic manager, invited guardian, existing account, teammate and approved synthetic media. Owner can begin acceptance now; SDL-004 and UX-003 jointly prepare fixtures using existing authorized staging scope, no credentials in GitHub/chat. Functional acceptance: existing password, OTP delivery/verification, Google callback, recovery, actual invitation and child association, explicitly published media view/download, withdrawal denies future teammate access while family retains private playback. Profile editing and Google identity linking reported unverified; triage whether required for MVP vs defer optional enhancements, without compromising existing account identity. No broad additional review. No canonical staging frontend, production, Worker or fixture gate changes reported. Real-family onboarding and production remain held pending signed acceptance and separate release direction. SDL-000 checked handoff record, not live services or CI logs; no implementation/deployment performed by coordination.

---

## SDL-000 | Backend ready / UX integration handoff (18 December 2026)

18 December 2026 HKT | AUTH-02 backend staging integration and provider readiness handoff. Source: [SDL-004 execution handoff](https://github.com/Happydogg/swallows2026/pull/31#issuecomment-7826099258), [migration evidence](https://github.com/Happydogg/swallows2026/pull/31#issuecomment-7811315373), independently retrieved by SDL-000. SDL-004 reports permanent staging migration `20261217153908_sdl004_auth02_v5_registration_frozen_r2`, all six AUTH-02 RPCs installed; active legal version `sdl-legal-v1.1-staging-20261217-r2`, SHA-256 `80a6360b62d80a2ef28a298fd674440700488f29f4c45ef6934858446ea44957`, superseding earlier bundle for staging. Effective consent policy `sdl004-clubhouse-view-download-v2`; manifest legacy identifier stale. Before User Created hook, Google/email providers and email confirmation enabled; redirect URLs include UX Live and staging. Resend existing-account magic-link delivery reported delivered; OTP submission and OAuth callback untested. Both deployed frontends still have unavailable/placeholder new auth controls. P0 next owner SDL-UX-003: reconcile current candidate with R2 and installed RPCs, complete email OTP/Google PKCE, legal acceptance, verified child association and optional combined view/download consent, deploy only UX Live as authorized, short signed synthetic end-to-end smoke with SDL-004 support. Preserve password login, existing permissions, fixture gate and production isolation. No new legal work, no infrastructure setup or extra owner approval for authorized staging scope. Report material defects only. Canonical staging frontend promotion and real-family/production release not authorized by this handoff. SDL-000 verified GitHub records, not live services; no infrastructure mutations or deployments performed by coordination. Migration ledger/repo reconciliation remains outstanding before future CLI push; do not rerun SQL.

---

## SDL-000 | Legal Pack frozen / engineering handoff (17 December 2026)

SDL-GOV-LEGAL-01 completion handoff received 17 December 2026: owner-approved bilingual Legal Pack v1.1 reported frozen; digest generated and independently verified by SDL-GOV. Authoritative version `sdl-legal-v1.1-staging-20261217`, SHA-256 `1056ded013d9fd076a895461a375b00bc4977121b76d907b2fcb6c39db7fcf7e`. Close legal workstream; no further drafting, research or owner policy review for synthetic staging. Prior coordinated staging authorization stands. SDL-004 integrate exact frozen bundle and AUTH-02 candidate into verified staging scope, SDL-UX-003 integrate exact documents and registration UI including final optional private viewing/download consent. Conduct short joint signed synthetic functional acceptance, resolve material engineering defects only, prepare pilot acceptance. Preserve existing controls, functionality and production isolation; production release separately controlled. SDL-000 received version/digest attestation but could not locate the actual frozen package in available conversation/library files or mounted uploads; obtain exact authoritative artifact directly from SDL-GOV and match digest before installing, do not reconstruct content. PR #31 observed open at `35c05c5480437420bf949010b8477c7faf6b9d41`; no migration or deployment performed by SDL-000. Backend and frontend execution remain pending confirmation.

---

## SDL-000 | Final viewing and download consent / MVP cutover (17 December 2026)

Latest owner-approved direction as relayed by UX handoff, 17 December 2026: one optional unchecked standing permission for private team viewing AND downloading of approved, explicitly published videos, replacing CONSENT-03 viewing-only scope. Preserve independent approval/publication, private family access, existing withdrawal and team authorization; no public distribution or automatic publication. Withdrawal prevents future authorized teammate viewing/download but cannot recall delivered copies. SDL-GOV makes only necessary matching bilingual text/digest update to approved Legal Pack; no new legal research/review cycle. SDL-004 PR #31 current head `35c05c5480437420bf949010b8477c7faf6b9d41` independently observed open; reported zero active legal notices and six absent AUTH-02 RPCs are actual functional release blockers, not independently rechecked by SDL-000. Prior legal approval and coordinated staging backend authorization remain recorded; outdated PR text is not a new owner approval gate. SDL-004 install reviewed migration and exact matching bundle with existing backend view/download authorization; UX-003 restore checkbox and existing authorized download controls and deploy integrated frontend to UX Live after short signed synthetic functional smoke. No separate privacy audit. Latest handoff retains canonical staging frontend and production unchanged; do not promote canonical frontend in this step. Shared staging DB changes only under existing authorization; preserve production isolation. No actual deployment/migration performed by SDL-000.

---

## SDL-000 | MVP-first execution direction (17 December 2026)

Owner direction, 17 December 2026: MVP launch is the overriding delivery priority. Owner reports parental consent obtained for all pilot players; record as owner attestation, not independent audit. Preserve approved frozen Legal Pack v1.1 and existing consent/authorization controls; stop additional legal drafting, broad privacy research, standalone/repetitive privacy audits, risk-minimization enhancement projects and unrelated regression cycles for this sprint. Execute already authorized coordinated AUTH-02 / CONSENT-02 staging release immediately once exact approved bundle and necessary configuration are available. Limit verification to a short functional smoke of affected flows (existing login, new invitation/registration, correct guardian/player association, optional consent and withdrawal); retain essential existing authorization checks, do not disable RLS, bypass access controls, or disregard material defects. Report only material launch blockers; no additional approval cycles for already authorized staging scope. Defer nonessential hardening and enhancements until after MVP. Production release and real-family activation remain separately controlled; this direction prioritizes launch but does not explicitly authorize a production deployment. SDL-GOV freeze/handoff only; SDL-004 backend and provider integration; SDL-UX-003 frontend and coordinated deployment. No infrastructure changes performed by this coordination record.

---

## AUTH-02 / CONSENT-02 | Owner legal and staging authorization (17 December 2026)

Owner approval received 17 December 2026: completed SDL-GOV-LEGAL-01 bilingual Legal Pack v1.1 approved; coordinated AUTH-02 / CONSENT-02 staging release and synthetic testing authorized. Supersedes prior legal-approval and staging-release holds only within this scope. External professional legal review deferred, not a blocker for synthetic staging; no further drafting or broad policy reviews. SDL-GOV freezes exact approved documents, effective date and staging bundle digest using agreed serialization; SDL-004 verifies current backend, production isolation and shared-client compatibility, integrates approved bundle and candidate via reviewed coordinated migration; SDL-UX-003 integrates exact bilingual documents, mandatory acceptance and optional Clubhouse consent, coordinates UX Live/staging cutover. Focus signed synthetic tests on registration/recipient and guardian scope, existing-user login, consent/withdrawal and essential negative access/replay checks. Activate providers only after relevant functional/security checks; fail closed and contain material defects. Preserve existing accounts, functionality, rollback/forward containment and production isolation. No real-family onboarding or production release authorized. Report material defects only and prepare for pilot acceptance. No extra approval gates within this authorized scope unless material risk or scope change. Execution and hosted results remain unverified at this coordination checkpoint; exact approved legal bytes/digest must be obtained from SDL-GOV, not reconstructed.

---

## Current P0 roadmap overlay | AUTH-02 / CONSENT-02 (17 December 2026)

- AUTH-01 UX Live: deployed per handoff.
- AUTH-02 / CONSENT-02 frontend: implemented and synthetic-tested, deployment held.
- SDL-004 backend: rollback rehearsal reportedly passed; permanent migration pending.
- SDL-GOV Legal Pack v1.1: review/publication approval pending.
- Google, Auth Hook and email: inactive; real families not authorized.

Evidence: [coordination handoff](https://github.com/Happydogg/swallows2026/issues/19#issuecomment-7808239650), [backend PR #31](https://github.com/Happydogg/swallows2026/pull/31), [reported targeted CI](https://github.com/Happydogg/swallows2026/actions/runs/50069165304). PR #31 independently checked open/unmerged at `87ee961e4a7d8413b2a2efcd8a72bac39b5d3c67`; coordination comment agrees with supplied handoff. Frontend candidate `5649c06672ff77a545fb1bb42b55361ad600ba10` on `task/sdl-ux-003-auth-02`: 39/39 focused, 160/160 regression, 32/32 responsive synthetic/mock checks reported; 135 exported files. Not signed backend acceptance; full suite not rerun. AUTH-01 UX Live reported `0a54b8cd4f1519d26b6c547d465d6b9db640c13f` / `d39f3747-de7a-4323-8bd9-db4e286f5629`; staging BRAND-01 unchanged `c8148ae469881185cd1d0b94af69675fc3040f85` / `9c2e95cb-aee7-4653-a1e6-89ffdf900cb1`. Hosted deployments and rollback rehearsal not independently retested in coordination.

Mandatory Terms and Privacy/PICS acceptance precedes new Google/email registration via temporary server receipt. Verified recipient preview before child disclosure; exact proposed player set and explicit optional unchecked standing private Clubhouse video consent integrated atomically in confirm v2; no obsolete post-link frontend grant. Consent is club/child scoped, separate from registration, recording, public distribution, stats and publication; no auto-publication; prior withdrawals/objections respected; withdrawal must deny future teammate access while preserving authorized private media; delivered copies cannot be recalled. Existing accounts/roles/password sign-in retained; nonblocking Home/Me legal prompt; unrestricted legacy password signup retired in candidate. Name/language confirmation currently required; simplification pending. Preserve historical CONSENT-02 evidence, do not merge obsolete writer.

Release blocked: Legal Pack v1.1 final review, digest/effective date and publication approval (SDL-GOV); reviewed coordinated migration and permission cutover, v2 ACL/v1 obsolete grant retirement, rollback/forward containment and shared DB compatibility including existing canonical staging frontend (SDL-004 + UX-003); signed synthetic manager/guardian and existing-user tests, receipt expiry/rotation/replay/multi-session, account detail contract, final legal navigation, Worker consent mapping and withdrawal/private playback; separate Google/Auth Hook and email OTP acceptance. Auth Hook eligibility alone does not prove initiating browser receipt possession; verified receipt remains required for application onboarding. `CONSENT02_RELEASE_ACCEPTED`, `AUTH02_GOOGLE_ACCEPTED`, `AUTH02_EMAIL_ACCEPTED` false per handoff. No permanent RPC install, legal publication, provider/hook activation, real-family onboarding, or production authorization. Owner approval required before shared backend migration/coordinated UX Live release; canonical staging promotion separately authorized after acceptance. Do not break older staging clients by unilateral v1 retirement.

Maintain prior Home, video, science and inherited regression records; no broad unrelated regression repetition requested.

---

## Current roadmap overlay | 17 December 2026

BRAND-01 visual scope closed (owner accepted, staging deployment reported). Sideline Diary public brand; SDL internal. Both frontend environments reported at identical accepted baseline. 

**Evidence:** [owner acceptance](https://github.com/Happydogg/swallows2026/issues/19#issuecomment-7803595685), [staging promotion](https://github.com/Happydogg/swallows2026/issues/19#issuecomment-7803735652), [targeted CI](https://github.com/Happydogg/swallows2026/actions/runs/50011833970). Handoff and GitHub release records agree; this coordination review did not independently retest Cloudflare or authenticated staging workflows. Accepted source `c8148ae469881185cd1d0b94af69675fc3040f85`; reported staging deployment `9c2e95cb-aee7-4653-a1e6-89ffdf900cb1`, UX Live `61e08cb4-4caf-492b-9b76-be21bc26fa7b`, Worker `f4784d08-9a5d-45b4-9991-07488208e3e8` unchanged. Prior staging rollback `d9a26738-5973-47fa-a385-e1097f5c5b74` at `55278f2f5419d721a949ee90e0b3f932ad2c291e` retained per handoff. Production not authorized.

**P0:** Next owner-directed P0 sprint: SDL-004 leads Google OAuth, email OTP, preserved password login, scoped manager invitations and guardian association, consent and existing-account linking; SDL-UX-003 leads branded login, invitation center, parent confirmation wizard and Me/family UI. Email-first Hong Kong pilot; optional unverified phone collection; WeChat later; SMS deferred. UX Live-only frontend promotion authorized with focused checks; no backend hosted privilege expansion or real-family activation without separate approval. Use accepted baseline or verified descendant; preserve Home v1.1 and separate video/science work. Essential negative authorization, wrong-recipient/replay and session checks cannot be waived.

**P0/P1 inherited regression triage:** Five inherited failures remain open: restored/refreshed parent sessions (SDL-004A), legacy coach loader/safe roster RPC (SDL-004), failed membership lookup (SDL-004B), dual-role coach/guardian statistics separation (SDL-004B + stats), MP4 selection expectations (SDL-005). Proposed owners pending canonical directory reconciliation. Full suite reported 427 pass/5 fail baseline and 429 pass/5 fail consolidated rebrand; not repeated after final Videos styling fix; targeted suites rerun. Do not classify inherited failures as harmless.

**P1:** Resume Home v1.1 design and Google Calendar/Chouseisan feasibility in parallel where resources permit. **P2:** GameChanger discovery. VisionSpeed and AI Coach remain independent initiatives. No claim of implementation or deployment from rebrand.

**Release policy:** UX Live frontend experimentation, staging stable owner-accepted baseline; shared Supabase; no experimental backend changes by frontend workstream. Separate staging promotion approval. PR #29/#30 reconciliation pending, no remerge. Independent Master Directory reconciliation remains pending.

---

## Current SDL-000 Home v1.1 roadmap overlay (29 November 2026)

**Owner-agreed product direction, not yet technical/production authorization.** This new dated overlay supersedes any older generic "freeze all feature expansion" **only for the specifically agreed Home v1.1 planning/discovery**; preserve old milestones as historical records and continue existing media, official stats and scientific release safeguards.

| Priority / workstream | Scope / accountable lead | Current verification state | Next objective acceptance |
|---|---|---|---|
| **P1 · SDL-UX-003 Home v1.1** | [Design issue #26](https://github.com/Happydogg/swallows2026/issues/26): Coach next-three event dashboard, Action Center, compact roster, Quick Stats Input; Parent schedule-first layout | **Product direction agreed; UI implementation NOT verified** | Review mock/synthetic mobile 320/390px and desktop layouts, preservation of five tabs, existing Stats/Videos/authorization. |
| **P1 · Calendar/attendance service feasibility** | [Backend security/discovery #27](https://github.com/Happydogg/swallows2026/issues/27), SDL-004B privacy/role review, SDL-GOV release governance | **Google read-only integration not tested; Chouseisan two dummy CSV changes locally tested (reported), live cookie-free retrieval/vendor permission/Worker unavailable** | Verify secure private Google Calendar auth and recurrence/cancellations; isolated read-only dummy Chouseisan live fetch, legal/terms, duplicate-name semantics, error/stale retention and no child-data leakage. |
| **P1 · Team Settings connections** | SDL-UX-003 design + backend issue #27: one-time team Calendar, monthly Chouseisan links (historical months retained), read-only home/team presentation | **Agreed requirements, not implemented** | Verify exact Manager/Club Admin team-scope configuration, minimal provider tokens, no added global tabs; no schema/Worker without approval. |
| **P2 · GameChanger discovery** | [Discovery issue #28](https://github.com/Happydogg/swallows2026/issues/28), official-performance authority workstream + stats engineering; SDL-006 downstream research only | **Priority agreed; no CSV format/API verified** | Representative authorized redacted season CSV; schema, player identity mapping by confirmed name/jersey, duplicate-import prevention, coach approval/reversion and tenant isolation. |
| **Deferred · YouTube and Chouseisan roster matching** | Existing WhatsApp+YouTube practice stays; roster matching not required for attendance | **Explicitly deferred** | Revisit only with separate value evidence/owner scope decision. |
| **Existing · SDL-UX-002 Videos & SDL-004 security** | Preserve frozen Videos v1.0, separately implemented staging UX-V01, all existing role/consent/media rules, SDL-005 analyzer | **Separate milestones; not subsumed by Home** | Continue actual signed-in role/device acceptance and outstanding privacy/security release checks; no incidental media/AI changes. |

**Refresh/data accuracy target:** 06:00/14:00/22:00 HKT for provider sync **not authorized to activate** until permission/quotas/hosting verified; manager/coach manual refresh after authenticated scope validation. Preserve previous snapshot plus last successful time on failure. Chouseisan responses are **not** player headcounts; participant names remain original; blank is separate from Not Coming; multi-child response stays single respondent. Calendar rescheduling/attendance mismatch must be shown as unavailable/needs reconciliation, never inferred.

**Current live source reference (verified 29 Nov):** GitHub `sdl-staging` HEAD `55278f2f5419d721a949ee90e0b3f932ad2c291e`; Cloudflare canonical staging deployment `d9a26738-5973-47fa-a385-e1097f5c5b74` `success` at same SHA. The handoff's 15 Nov archive is **stale for coding**. Before implementation, inspect active components and reconcile separate UX Live release and video work. No Home v1.1 live provider code/worker/DB release was performed by this coordination task.

**Acceptance gates:** Three events; all practice/game/tournament types; expandable details; source accurate Coming/Not Coming/Not Sure and original labels; previous-month link retention; authorized team-specific Calendar connections and manual refresh; timestamp/stale behavior; explicit unknown/mismatch; responsive and accessible UI; no unauthorized data; signed-in role/tenant checks; staging validation then separate owner approval for any UX Live/production release. **No new Worker, R2/SQL/RLS/RPC, scheduled polling, persistent credentials, provider connection, feature-gate flip or branch merge approved in this handoff.**

**Governance blocked:** Actual independent SDL Master Directory not found; no canonical task/decision IDs issued. Existing dated `SDL-D-20261128-01..03` collision remains unresolved. Issues #26–28 and `HOME11-A..G` are **temporary navigation labels** only. Repository docs are a draft SDL-000 coordination mirror and must be reconciled before final governance promotion.

---

## Videos UX design closure and next UX priority (2026-11-28)

**Closed: SDL-UX-002 Videos UX visual/design phase v1.0.** Owner approval and dedicated documentation branch verified through [spec](https://github.com/Happydogg/swallows2026/blob/docs/SDL-UX-002-videos-freeze/docs/design/SDL-UX-002/videos/README.md), [freeze commit](https://github.com/Happydogg/swallows2026/commit/8944524421f15da0ac7776de863cdf54b51326ae), [mirror update](https://github.com/Happydogg/swallows2026/commit/8a8da9548d6b2a75524b5beca5efe3ac1a0c6afd). This newly approved design is **not implemented, tested, mobile-accepted or deployed**. Do not confuse it with existing synthetic staging UX-003 functionality already deployed.

| Workstream | Assigned dependency / next verifiable outcome | Current state |
|---|---|---|
| **SDL-004B** | Confirm authoritative Team Manager review/approval/delegation and exceptional guardian-plus-staff effective capability matrix; no frontend-driven grants | **Pending contract reconciliation** |
| **SDL-004D** | Map authorized content approval/rejection, next-item workflow, independent audit and failure paths to existing backend | **Design handoff; implementation not authorized** |
| **SDL-004E** | Confirm private/shared media access, current team scope, standing consent, publication and controlled download enforcement | **Security acceptance separate; existing gates retained** |
| **SDL-005** | Integrate existing high-FPS analyzer and video preparation without changing validated overlay/camera precision; advanced recording/batch upload deferred | **Future implementation dependency** |
| **SDL-UX-002** | Follow approved gallery, responsive player hero, Watch/Analyze, simplified Review design; prepare device acceptance and implementation handoff only when authorized | **Design frozen; coding/device acceptance pending** |
| **SDL-000 / SDL-GOV** | Reconcile original design/public references with independent Master Directory, resolve duplicate dated decision IDs, change control, rollback and formal release | **Documentation reconciliation outstanding** |

**Implementation details explicitly unresolved by source specification:** fourth activity-filter label requires original approved reference/category schema; Team Manager review authority cannot be inferred from role label; rejection reason and exceptional guardian-only team destination require narrower implementation decisions. Do not treat comments, thumbs-up, reactions or advanced camera/batch workflows as approved scope.

**Next UX priority recommended (not approved for coding):** SDL-UX-002 undertakes a separate, read-only **non-Videos interface clarity audit** of Home, Team, Stats, Me and Player Profile focused on reducing dense explanatory copy, repeated controls and mobile scroll length. Preserve consent disclosures and safety/error context, all accepted working flows, and the Videos freeze. Deliver a priority-ranked screen-by-screen proposal with before/after visual references; no application changes.

**Governance warning:** `SDL-D-20261128-01..03` identifiers collide between the frozen Videos docs branch and the existing SDL-000 coordination mirror. Preserve both originals; resolve centrally before merging registers. The independent Master Directory could not be located in accessible Project/Library sources. The two documentation branches are divergent and must be reconciled with controlled changes, not merged wholesale. No new deployment or permission change authorized.

---

## P0/P1 UX-003 remediation candidate (2026-11-28)

**Current checkpoint, retaining all previous QA issues and history below.** [Draft PR #21](https://github.com/Happydogg/swallows2026/pull/21) remains **unmerged**; active accepted UX staging source still `4590f86c458cacc461f45a8e62aeeda470e8646e`. Reviewed remediation source `8f8c9813aef064bba0e9a782a865793934370d90`, handoff-only tip `f4b452105fd23c5e37a09bf41b32742da83e370f`. [Handoff](https://github.com/Happydogg/swallows2026/blob/f4b452105fd23c5e37a09bf41b32742da83e370f/docs/design/SDL-UX-003/P0P1-QA-HANDOFF.md).

| ID | Status at this checkpoint | Next owner / acceptance gate |
|---|---|---|
| **UX-QA-01 · P0** | **Preview prepared / approval pending.** `http://127.0.0.1:5500` planned synthetic local environment, no approved active candidate deployment; hosted Worker preflight not verified in Codex environment. | SDL-000 + owner + RBAC-05: confirm hosted Worker/CORS/Auth redirect, existing staging permissions and exact SHA, approve isolated target; record rollback. Remote iPhone/Android device cannot use a tester computer's loopback address directly. |
| **UX-QA-02 · P1** | **Fix implemented, local tests reported PASS.** Stale consent context invalidated; current consent generation reread before explicit v2 decision. | RBAC-05 to inspect existing service consent GET/POST generation and revocation; UX-002/owner signed-in Guardian same-player enrollment/role tests. |
| **UX-QA-03 · P1** | **Fix implemented, local tests reported PASS.** Save-ready notice tied to live object URL and clears at 60s/close. | UX-002/owner actual iPhone/Android authorized Save, expiry, background/switch and revoke tests. |
| **UX-QA-04 · P1** | **Existing behavior verified by local test.** Review→Library clears private selection and requires fresh authorization. | UX-002 owner device usability confirmation; no authorization shortcut. |
| **UX-QA-05 · P1** | **Existing behavior verified by local tests.** Home/inbox independent server counts, scope-bound requests, stale cancel and mutation receipt refresh. | UX-002/RBAC-05 signed-in count/race test; do not require equal totals across different server snapshots. |
| **UX-QA-06/07 · P2** | **Open.** Legacy duplicate disclosure and 320px potential crowding. | UX-002 device visual assessment; separate authorized presentation batch if warranted. |

**Reported automated verification:** `npm test` **530/530** (14 additional cases over previous 516), UX-003 subset **73/73**, Vue **8/8**, UX build **178/178**, Worker local package PASS with release-preservation warning open. Counts overlap. This run is **Codex locally reported**, with log/manifest held outside GitHub and no new PR-tip CI status verified; previous [independent CI 516/516](https://github.com/Happydogg/swallows2026/actions/runs/46025411813/job/140595434819) is historical baseline, not substitute for new-source verification.

**Critical path:** (1) RBAC-05 review consent generation check/current Worker and origin/binding inventory, (2) acquire reproducible exact-source CI evidence or reviewer-verifiable local logs, (3) SDL-000/owner explicit approval for exact isolated synthetic preview and rollback, (4) UX-002/owner sign-in synthetic cross-role/browser/iPhone/Android QA, (5) SDL-GOV release-preservation and deferred security negatives, then separately decide combined staging merge/promotion. **No approval to merge/deploy in this update.**

---

## P0 UX-002 independent QA / UX-003 integration readiness (2026-11-27)

**Current checkpoint supersedes the earlier UX-IA-01–06 and media-planning status snapshots below; preserve those as dated history.** Working mirror only; not a production authorization.

| Gate / workstream | Evidence state | Decision |
|---|---|---|
| SDL-UX-002 independent source review | **Completed/read-only**; [diff](https://github.com/Happydogg/swallows2026/compare/4590f86c458cacc461f45a8e62aeeda470e8646e...0120c6b74b048478e52e83c39bef011dcd2d02b3) accepted baseline `4590f86c...` vs candidate `0120c6b...` = 10 ahead, 0 behind, 22 changed paths | Source QA accepted for validation. Existing five-tab, stats authority (54 current / 60 superseded), role-scoped roster/profile and media paths substantially preserved. No frontend authorization bypass found in reviewed source, not proof of backend security. |
| SDL-UX-003 automated verification | [GitHub Actions](https://github.com/Happydogg/swallows2026/actions/runs/46025411813/job/140595434819) pinned to `0120c6b...`: Worker local check PASS, `npm test` **516/516**, UX-003 **59/59 included**, Vue smoke **8/8**, UX build **178/178**, **91 static files** | **Tested: PASS**. Totals overlap; no full device/browser acceptance established. Worker release-preservation warning remains. |
| Backend/media staging development | [RBAC-05 conditional approval](https://github.com/Happydogg/swallows2026/issues/19#issuecomment-7222808064), rollback-only SQL negative/revocation and owner reported **74/74 applicable** signed-browser checks | **Conditional synthetic development acceptance**, not final signed HTTP security release. Remaining outsider/revocation/network-concurrency/save cases deferred. |
| Authenticated synthetic candidate browser/device UAT | UX-002 prepared **12-case** acceptance matrix; **no cases executed** on an approved candidate preview | **P0 HOLD** before final combined staging acceptance; verify iPhone Safari / Android Chrome, 320/375/390/430px, tablet, desktop, and Coach/CA/Manager/Guardian/dual-role. |
| Frontend integration / environment | Existing active staging `feature/SDL-UX-002-login-redesign` at `4590f86c...`; isolated UX-003 at `0120c6b...`; candidate preview reported queued, no verified accepted candidate deployment | **No merge or deployment authorized.** Verify exact active SHA, preview origin, binding/observability preservation and rollback before requesting owner approval. |
| Production pilot | Independent security, release preservation, mobile and recovery gates not complete | **HOLD**. No real family media or expanded child-data sharing. |

### UX-002 independent QA issue register

| ID | Severity | Finding / verification classification | Accountable owner / next acceptance |
|---|---|---|---|
| UX-QA-01 | **P0** | No approved authenticated candidate preview for integrated UAT. **Environment/acceptance blocker**, not a confirmed frontend defect | SDL-000: obtain separately approved isolated synthetic testing target; no automatic preview activation |
| UX-QA-02 | **P1** | Guardian same-player account or enrollment-context changes may retain stale consent status. **Source-confirmed lifecycle risk**, live impact not tested | SDL-UX-003 + SDL-004B-RBAC-05: targeted invalidation/refetch and same-ID generation/role change tests |
| UX-QA-03 | **P1** | Download-ready text may persist after 60-second save link expiry or close. **Source-confirmed messaging issue**, not evidence of URL retention | SDL-UX-003: clear/update notice on expiry and close; regression test |
| UX-QA-04 | **P1** | Moving into Review resets previous private Library selection; navigation usability effect **unverified** | SDL-UX-003: focused workflow and state-reset tests without loosening access |
| UX-QA-05 | **P1** | Home count and Review inbox fetched independently; concurrency/refresh consistency **unverified** | SDL-UX-003 + SDL-004B-RBAC-05: role/scope switch, conflict and same-snapshot semantics |
| UX-QA-06 | **P2** | Legacy `Submissions and Clubhouse` disclosure still surfaces below Library and duplicates concepts. **Source-confirmed presentation clutter** | SDL-UX-003: preserve disabled gate; simplify placement only if approved |
| UX-QA-07 | **P2** | Potential 320px compact-layout crowding. **Device hypothesis, not a confirmed defect** | SDL-UX-002: device/cross-role screenshot and accessibility review |

### Ordered integration/acceptance plan

1. **SDL-000:** Register this source QA handoff; keep original UX-002 and UX-003 evidence. No combined merge/staging deployment as part of documentation reconciliation.
2. **SDL-UX-003:** Propose narrowly scoped remedies for `UX-QA-02` and `UX-QA-03`, dispositions for `04..07`; preserve single optional Option C consent, `can_download`, two-step save, and held private/legacy routes. Any code change requires repeat exact-source full regression.
3. **SDL-004B-RBAC-05:** Confirm adapter/service and complete deferred signed HTTP role isolation, consent withdrawal/unpublication, revoked-session, late revocation/concurrency and download negative tests before production. Do not treat conditional development acceptance as unconditional.
4. **SDL-000 + SDL-GOV:** Review staging Worker version/bindings/observability, actual frontend Pages origin and exact isolated preview/rollback plan. Request explicit owner approval for synthetic candidate staging environment and later merge/promotion.
5. **SDL-UX-002 + owner:** Execute 12-case authenticated device matrix: Coach, Club Admin, Team Manager, Guardian, dual role, Team/Stats/Me and Videos; iPhone Safari / Android Chrome at 320/375/390/430 CSS pixels, tablet/desktop; 54 current vs 60 superseded; MP4/MOV playback, download save and consent/role lifecycle. Record observed PASS/FAIL separately from source inference.
6. **SDL-000:** Accept or reject combined staging only with exact commit, CI evidence, UX-002 and RBAC-05 reviews, rollback and distinct approval. Production remains a later decision.

Evidence: [Issue #19](https://github.com/Happydogg/swallows2026/issues/19); [CI job](https://github.com/Happydogg/swallows2026/actions/runs/46025411813/job/140595434819); [UX-003 handoff](https://github.com/Happydogg/swallows2026/blob/0120c6b74b048478e52e83c39bef011dcd2d02b3/docs/design/SDL-UX-003/FINAL-VIDEO-INTEGRATION-HANDOFF.md); [RBAC-05 conditional handoff](https://github.com/Happydogg/swallows2026/issues/19#issuecomment-7222808064).

---

## SDL-UX-002 final restructuring status (2026-11-27)

**Latest checkpoint; earlier UX-IA-01–05/candidate and media-blocker snapshots below are historical.**

| Batch | Implementation / staging status | Owner acceptance |
|---|---|---|
| UX-IA-01 | Merged and staging-deployed | Accepted: Home/Team/Videos and five-tab placement |
| UX-IA-02 | Merged and staging-deployed | Accepted: Stats Overview/Record/Review and revision presentation |
| UX-IA-03 | Merged and staging-deployed | Non-media accepted; private-media behavior tracked separately with SDL-004 |
| UX-IA-04 | Merged and staging-deployed | Accepted: visual consistency and accessibility presentation |
| UX-IA-05 | Merged and staging-deployed | Accepted: Me/account and gated administration presentation |
| UX-IA-06 | [PR #18](https://github.com/Happydogg/swallows2026/pull/18) merged at `bbe5582cc40f20e7b56417670d98162fb35a4dfb`; QA-only | Configured build and 8/8 Vue/performance smoke reported; **physical device/role UAT not completed** |

**Frozen UX implementation:** Five-tab navigation and previously approved player/roster/stats/video/account work should be preserved. Do not add further redesign or product features. Existing Round 2 12/12 and ADMIN-01 5/5 are owner-reported historical acceptance; performance correction shows 54 current vs 60 superseded. Full regression aggregate counts truncated in some Cloudflare logs, so exact full total is not independently reconstructed.

**Current separate integrated baseline:** GitHub `feature/SDL-UX-002-login-redesign` HEAD `2d12a56eb773f22d1fa8e54b3b2d12c14557463d` is **eight commits after** IA-06 merge and includes SDL-004 media changes. Cloudflare Pages verified successful deployments at this HEAD: UX Live `6c0bba9b-dea0-4b5a-aaa3-455959212610`, UX Preview `f4d12dac-ebd6-44fb-9fc9-6403ee0edbb7`. The subsequent media staging workflow, private review and permission checks need independent acceptance; UX-002 restructuring cannot certify them.

**P0/P1 follow-up ownership and gates:**
- **SDL-UX-002 + owner (P1):** Authenticated real iPhone/Android, tablet and desktop flows; keyboard/focus/zoom/print; all approved roles and dual-role switching; empty, denied and loading states; after-media integration regression. Preserve data/role scope and media cleanup after logout.
- **SDL-004B-RBAC-05 (P0):** Complete targeted private-media and independent-review authorization, signed JWT/HTTP negative role tests, recovery and private object lifecycle checks. Plan publication/consent/team download separately; no implicit release of held gates.
- **SDL-UX-003 (parallel P0 prototype):** [Issue #19](https://github.com/Happydogg/swallows2026/issues/19) owns separately committed Action Center/Video Review Inbox synthetic presentation. Integration blocked by new read-contract and shared-file agreement; not part of accepted UX-002 baseline.
- **SDL-GOV / SDL-000 (P0):** Independent security and privacy signoff, backup/restore, migration ledger reconciliation and formal pilot release decision, with separate owner authorization for production or real-family onboarding.

**Decision:** Freeze completed restructuring; continue scoped defects and acceptance. No production deployment, no feature expansion, no unrestricted media or PR merge authorized by this coordination checkpoint.

---

## UX IA-01 through IA-05 checkpoint (2026-11-27)

**Latest status (supersedes earlier candidate-only notes below):** Source PRs #13–17 merged; owner accepted IA-01, IA-02 and IA-04; IA-03 non-video functions accepted with private-media blocker open; IA-05 staging deployed, awaiting owner visual review. IA-06 mobile/cross-role QA is the next UX step. These are UX review staging deployments and do not authorize SDL production.

**IA-05 evidence:** [PR #17](https://github.com/Happydogg/swallows2026/pull/17) merged at `9437a44faf3d8bfaca7f9f65ddeabae7cf52cb4c`. [Issue #12 handoff](https://github.com/Happydogg/swallows2026/issues/12#issuecomment-7215859630) reports 8/8 focused Vue/performance smoke checks visible and full regression gate success with remaining logs truncated. Cloudflare directly shows successful `sdl-ux-live` deployment `2c151c7b-68c6-4260-840c-f18f0cae23dc` and `sdl-ux-preview` deployment `ad310875-8399-423f-aca2-36c41f0c0d86`, both at the PR #17 merge commit.

**Next actions:** (P0 SDL-UX) Owner visually checks IA-05 Me/preferences, existing role switch, gated tools, photo directory and sign-out; IA-06 tests mobile phone layouts, Club Admin/Team Manager/Coach/Guardian/multi-role navigation, focus/accessibility and screenshot evidence, preserving Round 2 12/12, ADMIN-01 5/5 and RBAC-10A. (P0 SDL-004 media) Independently diagnose and repair legacy-vs-v5 media authorization transport under approved scoped rights, with positive/negative tests and no loosening of gates. (P0 SDL-GOV) Complete consent/provenance, direct API, recovery and security gates.

**Prohibitions:** No new features, production pilot deployment, real-family onboarding, RBAC/consent expansion, unrestricted media or destructive migration. UX acceptance != backend security acceptance.

---

## UX-IA-01 approved candidate update (2026-11-27)

**Owner approval:** The proposed first UX-IA-01 batch is approved and has a source implementation candidate on [draft PR #13](https://github.com/Happydogg/swallows2026/pull/13). GitHub confirms head `239e29c5655ca692908d182b6b05158463c31ea9`, target UX feature branch, and 10 changed files (seven presentation, three tests). The source and issue comment report 17/17 focused assertions passed. **Full regression/Vue renderer and authenticated staging owner acceptance not run. No merge or manual deployment.**

**Candidate scope:** Home summary without duplicated full roster, Team canonical roster/registration, private Videos first, legacy toolbar hidden, language in Me; retain Guardian shortcuts and existing controllers, RBAC, media and feature gates. Existing issue proposal is superseded by owner approval only for UX-IA-01. **UX-IA-02..06 remain separate proposals, not yet authorized.**

**Immediate critical path:** (1) independent source/diff and regression verification including full existing suite; (2) confirm testable isolated preview without accidental release; (3) synthetic-role mobile and desktop owner UAT, including Coach/Guardian/Club Admin/Team Manager and multi-role switch; (4) re-run previously accepted Round 2 12/12, ADMIN-01 5/5 and RBAC-10A chart/history as relevant; (5) separately review any merge/promotion request. Preserve backend restricted mode and security release hold.

**Supplementary visual audit:** Nine current desktop-layout captures reported in Issue #12 comment. Coach Team and Videos showed gated submission content ahead of useful roster/media sections. Missing current phone and several role-specific captures; do not mark mobile visual acceptance.

---

## UX restructuring proposal: issue #12 (2026-11-27)

**Proposed, not authorized for implementation.** SDL-UX-002 read-only review at source baseline `c9ad810459db6e5ad4c5834f7e4882970842f987` reports overlapping headers/sections, duplicate Home roster, fragmented Stats context, long mixed-content Player Profile and misleading legacy/disabled controls. See https://github.com/Happydogg/swallows2026/issues/12. Source spot-check corroborates duplication, but device-level UX impact needs current authenticated screenshots.

**Next critical path:** (1) Owner review/approval or revision of IA; (2) obtain synthetic-role mobile, tablet and desktop current captures; (3) approve bounded UX-IA-01 only after mapping regressions and actual current branch; (4) implement presentation-only changes, preserving approved five tabs, stats readers, roster, private-media controllers, role gates and disabled pathways; (5) rerun owner-reported Round 2 12/12, ADMIN-01 5/5 and navigation/authorization regression on staging. UX-IA-02..06 remain proposals subject to separate reviews.

**Release holds unchanged:** No new features, no PR merging, no production deployment, no unrestricted media, no feature gate activation. Independent security acceptance pending.

---

## E2E Round 2 update: 2026-11-27

**Owner-reported acceptance:** E2E Round 2 **12/12 PASS**. Roster integration is accepted for **staging UX** only. This supersedes Round 1's 8 PASS / 3 FAIL / 1 PENDING for the scenarios covered by Round 2. The exact assertion list, source revision, identity ledger and direct backend security coverage were not provided in the handoff.

**MVP next work:** SDL-UX-002 finishes other approved existing flows, tests role-aware navigation, responsive behavior and regressions for Coach, Guardian and dual-role users. SDL-004 owns any remaining direct roster RPC/security defects and restricted functions. SDL-000 tracks acceptance and release holds. No new features.

**Next evidence request:** Obtain owner Round 2 test matrix, synthetic identities/scope verification, tested frontend commit and environment, negative-access results, and remaining screen-by-screen MVP gaps. Prior notes that 12 identities had not been provisioned are historical and should not be interpreted as current proof that they are absent or present.

**Release gate unchanged:** SDL-004 remains staging-deployed in restricted mode. Independent security QA, direct authorization/consent and media tests, migration reconciliation, recoverable backup/restore and formal pilot approval remain outstanding. No production deployment, real-family onboarding, unrestricted media/RPC activation or PR merge is authorized.

---

## Current roadmap overlay: 2026-11-27 (supersedes older status snapshot below)

**Project strategy:** No feature expansion. Complete the approved frontend and test actual workflows against the currently restricted staging backend. Do not use frontend button visibility as authorization evidence.

### Current verified and reported state

| Workstream | Current stage | Next acceptance threshold |
|---|---|---|
| SDL-004 RBAC v5.1 | **Staging-deployed, restricted.** Supabase 22 v5 RPCs, 11 named session/account policies and bundled migration ledger observed read-only; Worker active version observed. | Credentials/scoped-role UAT, independent negative direct API tests, unresolved security/privacy QA findings, recovery evidence |
| SDL-UX-002 | Approved role-adaptive UX and implemented feature-branch components; existing UX reviews and tests recorded separately | Inspect latest source; integrate against the exact installed v5.1 contract, preserve old behavior, owner Live Server plus hosted staging acceptance |
| SDL-004 synthetic testing | Twelve synthetic identities and relationships planned; provisioning script prepared | Controlled provisioning, role grant verification, known cleanup ledger; no global Platform Admin activation |
| SDL-GOV | Independent QA FAIL for unrestricted staging; restricted-mode owner authorization | Track restricted RPC list, migration ledger reconciliation, backup/isolated restore, privacy approvals, formal sign-offs |
| SDL-005 | Existing video workflow and browser analyzer work may continue | Preserve private media controls and scientific uncertainty; no unrestricted media activation |
| SDL-006 | Independent scientific QA continues | No unverified biomechanics claims or new AI Coach features promoted into MVP |

### Task ownership and execution queue

| Priority / task | Responsible workstream | Required artifact / outcome | Execution status |
|---|---|---|---|
| P0 SDL-004-RBAC-CONTRACT | Backend RBAC + SDL-UX-002 | Reconciled API/role-to-screen matrix, deployed RPC and Worker gate inventory, feature flags and branch baseline | Planning, read-only |
| P0 SDL-004-SYN-12 | Backend RBAC workstream | Create exactly 12 approved synthetic identities, verified team/club/guardian links, scripted cleanup ledger and no global PA privilege | Prepared; NOT executed |
| P0 SDL-UX-002-INTEGRATE | SDL-UX-002 and Codex | Five-tab role-aware MVP with PA/CA/TM/CO/GU UI paths; preserve current permissions; disabled routes clearly unavailable | Pending integration and source review |
| P0 SDL-UX-UAT-01 | Project owner + SDL-UX-002 | Stepwise Live Server checklist with PASS/FAIL/BLOCKED plus screenshot/network evidence; repeat critical flows on hosted staging | Pending |
| P0 SDL-004-SEC-REMEDIATE | Backend RBAC + independent SDL-GOV security QA | Fix observed defects, verify direct RPC/table/R2 deny paths, session revocation, multi-role isolation, subject and consent boundaries | Outstanding; unrestricted QA FAIL |
| P0 SDL-004-MIG-LEDGER | Backend RBAC + release owner | Map all 14 source migration files/checksums to single hosted version, block unsafe future CLI push | Pending reconciliation |
| P0 SDL-004-RECOVERY | Backend + SDL-GOV | Verified hosted backup and isolated restore, containment/rollback rehearsal, provider MFA recovery and exact Worker/source/bindings | Outstanding |
| P1 SDL-004-GATES | Backend + SDL-GOV + owner | Individual evidence-backed release decisions for each restricted media/shared-session capability and submission gate | Blocked; leave off |
| P1 SDL-000-PILOT-DECISION | SDL-000 + owner | Review all accepted UAT, security, consent, recovery and rollback evidence; explicit pilot scope and authorization | NOT authorized |
| Parallel SDL-005 / SDL-006 | Their dedicated workstreams | Video/scientific verification consistent with restricted MVP; no scope expansion | Independent |

### Critical path to first production pilot

1. **Inventory and baseline:** Confirm UX and backend source branches, v5.1 API contracts, current Worker flags/restrictions, 14-to-1 migration ledger, and deployment identities. Document conflicts.
2. **Synthetic identities:** Backend provisions the 12 approved synthetic accounts and exact assignments in staging with no global PA activation. Verify each login and server-recognized scope.
3. **Frontend MVP integration:** SDL-UX-002 implements only approved role-specific navigation and workflows. Keep backend permission checks server-side and disabled features unavailable.
4. **Owner functional acceptance:** Test Coach, Guardian, Club Admin and Team Manager with synthetic accounts in Live Server; record PASS/FAIL/BLOCKED; repeat critical login, playback, CORS and authorization on hosted staging. Platform Admin restricted paths require separately approved synthetic access.
5. **Defect correction and negative tests:** Codex fixes narrowly scoped frontend/backend bugs; backend/independent QA exercises direct RLS, RPC, account/session revocation, multi-role and cross-team/cross-club denial, media subject and consent checks. UI success does not override security FAIL.
6. **Security/privacy/recovery gates:** Reconcile historical assignment and consent, media rights and retention, private avatar storage, MFA recovery, exact migration ledger and protected backup/restore. Keep remaining RPCs disabled until each restricted path is approved.
7. **Pilot release decision:** Independently re-review the resolved blockers and perform full hosted staging rehearsal. Only a separate explicit owner decision may authorize production deployment or real-family onboarding.

**Stop condition:** Any unresolved P0 unauthorized access, privilege escalation, consent violation, unreviewed media exposure, or unverified recovery path blocks production. Features not cleared may be excluded from a restricted pilot only when technically inaccessible and explicitly approved as out of pilot scope.

### Environment and evidence checkpoint

- Supabase staging ID: wvurolqbjhuckkkjiiiv; observed hosted bundled migration 20261126235408; 22 public sdl_v5_* functions and 11 matching account/session policy names.
- Cloudflare Worker sdl-r2-staging-gate: observed active version 2cd3f378-5636-466a-beac-aa4c6a48097c at 100% traffic.
- GitHub source: feature/SDL-004-rbac-v5, PR #7 draft/unmerged, head 6331aa965f8afaac50862a75a71993da0d7ae4c9. Separate UX branch feature/SDL-UX-002-login-redesign.
- Owner handoff reports 14 source migrations installed in one bundle, 18 temporarily restricted media/shared-session RPCs, preserved 19 players / 120 sessions / 2 media rows, and no global PA grant. These specifics were not all independently verified by this coordination review.
- Live Server uses a different origin from Cloudflare Pages. Final auth, OAuth redirects, CORS and video behavior must be checked on hosted staging.

**Approvals NOT granted:** PR merge, production, real-family onboarding, unrestricted media/RPC access, destructive migrations or deletions, synthetic global PA privilege, automatic consent broadening. This document updates a working GitHub mirror, not the independent project directory or final release record.

---

| Workstream | Planned | Verified implementation stage | Remaining release requirements |
|---|---|---|---|
| SDL-001/002 | Coach roster, profiles, official measurements and core workflow | Original implementation preserved in GitHub; complete behavior parity **not proven** | Authorized edit/log flows, regression and device UAT |
| SDL-003 | Modular Vue architecture, resilient mobile load | Implemented; native modules preserved; runtime Tailwind CDN still in use | Pinned compiled CSS, offline/poor-network field UAT |
| SDL-004 Auth | Login, roles, verified guardian/coach/admin, secure sessions | Staging core deployed; same-user tab resume owner-tested for 60 seconds | Revocation and role negative tests, identity provider/email confirmation checks |
| SDL-004 R2 | Private videos in staging R2 with authorized playback | Staging deployed; user previously reported playback | Thumbnail/video owner UAT, retry and bandwidth tests |
| SDL-004 Pilot v2 | Invites, growth corrections, performance submissions, coach approval, Clubhouse | Migration ledger shows workflow objects installed; source/isolated tests exist; **both v2 gates remain OFF** | Recoverable backup, Worker activation QA, Auth confirmation, role tests and approval |
| SDL-004 Demo | 15 mocked players, 8 growth sessions each, permission-scoped live stats | 15 club enrollments and 120 sessions in staging; live stats UI deployed | Signed-in coach/guardian test on live site |
| SDL-UX | Role-adaptive dashboard, scrolling roster, hero card, unified Edit Player and authorized player video section | Two UX review sites deployed, automated passing | Real device fidelity, private thumbnail/video and photo UAT, field use acceptance |
| SDL-005 | Capture high-FPS video, visual mechanics, drill review, genuine previews | Pose-overlay analyzer and lazy genuine previews implemented | Captured frame-rate validation, recorded media metadata, persistent secure posters, high-FPS optimization |
| SDL-006 | Independent science QA and evidence-gated AI Coach | Research/integration requirements organized | Claim-level independent QA and validated coaching requirements |
| SDL-GOV | Documentation, rollback, release gating, feature parity | New staging sprint record and decision mirror established | Verify backup restore, master directory reconciliation and production release approval |

## Recent source and deployment evidence

- SDL-004 dual-role history regression repaired in source commit `6f1ebe66a99ca5ec0895e21a2851482c668160ba`. Full local suite passed 405/405. Both Pages review URLs still serve `0a3ec0881eb2be93967fdef271d4d6d3a18a8336`. See `docs/SDL-000-CODEX-OVERNIGHT-RESULT-20261121.md` for browser evidence and signed-in acceptance blockers.

- `docs/SDL-000-20261121-STAGING-COMPLETION-SPRINT.md`: detailed mutation, tests and rollback.
- GitHub code checkpoint `05fc32a67079973b435591a994396e68e5ec408a`.
- `sdl-ux-live`: 129/129 focused tests and 1/1 Vue renderer test; Cloudflare deploy succeeded.
- `sdl-ux-preview`: 7/7 package isolation tests; Cloudflare deploy succeeded.
- Staging SQL: verified 15 active synthetic enrollment records, all recording/storage not authorized. Database JWT-claim QA: coach 8 rows; no JWT denied.
- No production mutation. No new Worker deployed or setting changed in this sprint.

## Next critical path

**P0:** Run signed-in real-device coach/parent/admin flow tests, direct unauthorized API checks, and verified staging backup/isolated restore. **P1:** With these gates passed, separately activate the installed SDL-004 pilot workflows in staging, test email invitation and Clubhouse consent/withdrawal. **P2:** High-speed video validity, cached private thumbnail infrastructure, and SDL-006 science QA.

**Owner approval needed for:** production deployment or destructive cleanup; staging changes were already authorized in this sprint but remain subject to security/recovery checks.
