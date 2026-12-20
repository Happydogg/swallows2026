# SDL-004B-MEDIA-01 handoff to SDL-000

| Item | Evidence |
| --- | --- |
| Starting branch and commit | `task/sdl-004b-p0-jersey-rbac` at `55ba7060467e8c8977cadb4ddd66ff2d64346b45` |
| Integrated Worker candidate | Same branch at `f353ddd3ee11cdd2129518eb5d7b7475f00a76b3` |
| Observed staging Worker | `sdl-r2-staging-gate` version 23, `f4784d08-9a5d-45b4-9991-07488208e3e8`, 100% in deployment `da144581-b05c-4be0-94fb-b896eecdef79`. Checked via Cloudflare GET on 2026-12-20 UTC. |
| Source reconciliation | The deployed annotation names `4590f86c458cacc461f45a8e62aeeda470e8646e`. SHA-256 of every deployed module matched the corresponding file at the approved reference `0120c6b74b048478e52e83c39bef011dcd2d02b3`. Verified `index.mjs`, `mediaGates.mjs`, `mediaPurge.mjs`, `pilot.mjs`, `pilotWorkflowRoutes.mjs` and `submissionRoutes.mjs`. [Observed settings and rollback receipt](staging/media-01-worker-observed.json) |

**P0 Worker compatibility is implemented and locally tested.** The five deployed media and entrypoint modules are preserved byte for byte. The candidate retains the SDL-004B `pilotWorkflowRoutes.mjs`, which is the only runtime module that differs from staging. The staging column below describes the observed deployed source and active settings. Candidate hosted acceptance is pending separate authorization.

## Route compatibility

| Routes | Observed staging v23 | Approved source | Integrated candidate |
| --- | --- | --- | --- |
| GET/POST `/v2/media/consent` | Present. Caller JWT and exact player, current generation and v2 consent policy. | Identical | Identical. Read, accept and withdraw. |
| GET `/v2/media/publication-eligibility`, GET `/v2/media/clubhouse` | Present. Existing player/team scope and paging. | Identical | Identical. Gallery retains download capability field. |
| POST `/v2/media/{id}/publish` and `/unpublish` | Present. Server checks independent review, exact promoted team, assignment and consent. | Identical | Identical. Unpublication still available to authorized staff after consent withdraws. |
| GET `/v2/media/{id}/shared-playback` and `/shared-download` | Present. Exact team, active publication, matching consent and staging fixture. Download requires fresh audited authorization and a full-file request. | Identical | Identical. Shared playback retains 200/206/416 streaming behavior. |
| GET `/v2/media/review-inbox` and `/action-summary` | Present. Server-scoped review and counts by role and scope. | Identical | Identical. |
| GET/POST `/v2/submissions`, GET `/upload-eligibility` under submissions, POST `/{id}/review-private` under submissions | Present. Existing action, caller, independent-review and idempotency checks. | Identical | Identical. |
| GET `/v2/submissions/{id}/playback`, POST `/archive` | Present. Session and record authorization. Playback uses private R2 and Range. Archive uses the existing purge queue and retry schedule. | Identical | Identical. |
| Private download, retired v1 routes and held legacy publication | Private download stays disabled. The v1 media routes return 410. Legacy publication remains closed. | Identical | Identical. |
| GET `/v2/players/{player}/baseball-profile`, GET/POST player performance and performance review | Existing unscoped projections. General submissions gate was off at inspection. | Identical | Team query/body fields select the scoped RPCs and existing response shapes are extended as already documented in Gemini V1. General submissions gate is preserved. |
| Auth, CORS and private storage | Exact staging URL, four allowed origins, explicit bearer plus live session, and server-side R2 metadata. | Identical | Identical. No caller-supplied object paths or browser storage credentials. |

## P1 historical guardian playback

**Existing policy confirmed on staging definitions and locally tested on synthetic records.** Both private playback and the shared-publication predicate call `staging_media_fixture`. It requires the clip's exact player, enrollment and generation, an active enrollment and valid recording permission. A live verified guardian relationship alone leaves this gate in force. Active private access also depends on the existing object, clean-start, archive, review state and subject checks. Staff and Platform Admin branches retain their current scopes. The Family history lists only clips allowed by its separate, verified-guardian scope.

| Recorded situation | Private playback under observed policy | Shared playback and download |
| --- | --- | --- |
| Active enrollment, verified guardian, eligible guardian-submitted private clip | Allowed within the existing exact media gate. | Requires an independently approved eligible publication and matching consent. |
| Active enrollment, verified guardian, eligible club-submitted clip for their child | Allowed under the same private gate. Upload source alone grants no rights after departure. | Requires exact team access, confirmed single subject, current publication, v2 consent and no applicable objection. |
| Verified guardian accessing a team publication | Private playback requires its own player permission. | Shared playback requires the exact active team publication and viewer scope. Shared download additionally requires the audited consent evidence and download gate. |
| Additional club enrollment | Source access continues while its enrollment and recording permissions remain valid. | Source keeps its eligible publication. New club follows its own enrollment, recording permissions and consent. |
| Same-club transfer from Team A to Team B | Eligible private playback can continue under the same active enrollment. | Source assignment publication ends. Existing independent publications keep their own authorization. New assignment inherits no publication. |
| Cross-club transfer or ended source enrollment | Source private playback is denied, even with a live verified guardian link. Other active enrollments keep their own access. | Source publication, playback and download are denied. |
| Consent withdrawal, unlinking or applicable restriction | Withdrawal of team sharing can leave eligible private playback available. Unlinking removes the guardian path. Family history applies the existing club/team restrictions and withholds unknown-team records from a restricted club. | Withdrawal, applicable objections, lost team scope or a revoked publication deny delivery. An unrelated guardian has no access through the Family relationship. |
| Independently authorized historical media | The observed v5.1 playback path has no post-enrollment guardian grant. Historical staff evidence does not confer guardian playback. | No post-enrollment shared delivery or download. |

Private download remains disabled in every row. The same-club, cross-club and additional-enrollment results were exercised through candidate workflow RPCs in the disposable database.

**Proposed for approval only.** SDL-000 can authorize a separate per-record historical entitlement for an originally guardian-submitted private single-athlete clip. Require verified source, original submitter and recording/retention permission evidence, an explicit bounded playback-only entitlement, current verified guardian relationship on every request, and enforce archive, objections and applicable restrictions. Initially keep the original submitter as the eligible guardian. Treat club-controlled, team-shared and unclear provenance as separate decisions requiring independent evidence and approval. A separate guarded playback predicate and historical entitlement schema would be needed. No entitlement or active-enrollment exception was implemented.

## P1 legacy biomechanics videos

**Staging metadata verified and exclusion locally tested.** `drill_videos.player_id` links to `players.id`, and a linked club player can resolve to a permanent athlete. That link alone does not prove the clip's owner, approved recording permission, source enrollment, approved sharing scope or consent. The legacy table stores historical measurements and old object references but no reliable ownership or consent binding. Staging has RLS enabled, denies direct authenticated/anonymous reads, and has no policy or guardian media RPC over that table. The approved private Worker only streams authorized media from the current private submission metadata and storage boundary.

Reliable linkage and ambiguous linkage were both tested with synthetic rows. Both stay outside Family history and are denied through the existing playback and download RPCs. The candidate exposes neither legacy storage references nor video identifiers in Family history. If SDL-000 wants a legacy read path, approve a record-level evidence process first. Only verified source, athlete, ownership, permission and private object provenance should qualify for a separate reviewed import or playback path. Records lacking evidence remain unavailable. There is no Gemini API delta for either P1 finding.

## Changes and local evidence

- Runtime uses the deployed media sources in `backend/worker/{index,pilot,submissionRoutes,mediaGates,mediaPurge}.mjs`. The already-published Gemini V1 RPCs, Worker routes and payloads, Family history response, frontend source and all database migrations are unchanged.
- `backend/worker/{cloudflare.config.ts,deploymentPreservation.mjs,check-package.mjs}` assemble all media flags disabled for an ordinary local build and preserve the reviewed binding values for a baseline-backed build. The metadata snapshot contains binding names and values only for nonsensitive settings.
- Tests update `tests/{submissionBackend,packagedWorker,workerCorsAllowlist,deploymentHardening}.test.mjs` and `tests/helpers/workerHarness.mjs`. The athlete tests use `tests/athlete-enrollment/{team-rbac.test.mjs,media-staging-preimages.sql}` with captured staging predicates and synthetic schema/data.

| Verification | Result |
| --- | --- |
| Focused Worker, HTTP contract, CORS, deployment configuration and client tests | 78/78. Includes workerd R2 private/shared Range and attachment tests, legacy object mismatch denial, download reauthorization, consent and publication lifecycle, archive, and exact-team profile and performance. |
| Disposable PostgreSQL via PGlite with the pinned v5 fixture | 5/5. Two new cases test the read-only staging media definitions and legacy denial. Three existing migrated history regressions also passed. |
| Local package, then package built against observed staging settings | Both local build checks passed. Baseline-backed release verification matched the active Worker receipt and verified the generated runtime package. |

```sh
npm ci --ignore-scripts --prefix backend/worker
npm run check:worker
node --experimental-vm-modules --test tests/{submissionBackend,workerCorsAllowlist,finalPilot.worker,workerContracts,packagedWorker,deploymentHardening}.test.mjs tests/athlete-enrollment/client.test.mjs
SDL004B_V5_REFERENCE=/path/to/v5-reference node --test --test-name-pattern='guardian history|staging media policy|legacy biomechanics' tests/athlete-enrollment/team-rbac.test.mjs
```

The v5 fixture is `fa6d24b6f236575708bda9a9f5e9c63a27d95b4f` with its Node dependencies. For the baseline-backed artifact, use `SDL004_WORKER_BASELINE` pointing to reviewed read-only settings metadata, then run `npm run check:worker`. Run `npm run check:release --prefix backend/worker` with the same baseline and `SDL004_CURRENT_WORKER_VERSION` from a fresh Cloudflare deployment check. The generated runtime is `backend/worker/.cloudflare/output/v1/workers/default/bundle/index.js` (SHA-256 `80da7096e7179915cbabdf07b98c4d07609b0d1f1493d2d0fb08f8d9d0ddb0e8`). The parity configuration is alongside it in `worker.config.json` (SHA-256 `c6c057080f2ca376c6a00116b6cefea6314ab8a9052842fdfadb93c05295b067`).

## Staging release and recovery

1. Obtain SDL-000 authorization for coordinated staging acceptance. Recheck the active version, rollout, bindings, flags, routes, observability and cron before packaging. Preserve the `MEDIA_BUCKET` binding to `sdl-media-staging`, the staging Supabase URL, both secret bindings, the seven active media flags, `SUBMISSIONS_ENABLED=false`, and the existing `*/5 * * * *` archive retry schedule. Leave domains and triggers under their existing management.
2. MEDIA-01 adds no migrations. Current media depends on the observed v5.1 clean-start, independent-review, review-inbox, consent, publication and download RPC revisions. The four reviewed migrations in the [SDL-004B staging runbook](STAGING-BUNDLE.md) still apply in their listed order. The Worker scoped profile and performance routes depend on the team performance and split profile migrations. Gemini V1's direct RPCs remain available once approved migrations are applied. Enabling the general submissions gate for hosted Worker profile/performance calls requires a separate staging activation decision.
3. With synthetic accounts and media, verify consent status, accepted and withdrawn receipts, review queue and counts, publish/unpublish, exact team shared playback, full download and audit, private playback and Range, archive and retry, stale-session denial, wrong team/club denial, transfers and guardian unlinking. Confirm the app uses the expected scoped profile/performance path, and that all active media remain available under the reviewed gates.
4. If Worker acceptance fails, return traffic on the staging Worker to the most recent pre-release version verified immediately before deployment. With the settings observed here that is `f4784d08-9a5d-45b4-9991-07488208e3e8` at 100%. Recheck its flags, bindings, cron and synthetic playback/consent. Version rollback does not undo writes. Leave existing media and audit records in place and use the coordinated runbook for database recovery.

SDL-000 can approve coordinated staging acceptance of the integrated transport independently of the two proposed P1 policy changes. No hosted writes, migrations, deployments or object operations were performed during MEDIA-01.
