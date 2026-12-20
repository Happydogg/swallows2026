# SDL-004B-FIX-01 | QA and release handoff

The profile-approval limitation in this checkpoint is resolved in [FIX-02](FIX-02.md).

The isolated implementation branch is `task/sdl-004b-p0-jersey-rbac`, based on source tip `06944bae596f344dcca6f430d535bce96e5039c6`. Independent QA pinned `d449d8011efe6961e4c601282d720a4d98b7c50d`. The intervening commit added a four-player staging cohort repair. This candidate retains the original SQL under [staging-only release assets](staging/20261220131013_sdl004b_legacy_player_roster.sql). It is outside the reusable migration directory and requires separate approval. [Tracking issue](https://github.com/Happydogg/swallows2026/issues/33)

## Acceptance

| Requirement | Outcome |
| --- | --- |
| P0-01 Permanent identity | Passed synthetic tests. Existing athlete and club player IDs persist through additional enrollment, team changes, and the legacy cohort repair. |
| P0-02 Verified additional enrollment | Passed. Verified guardian, distinct destination Club Admin, expiry, revocation, replay, forged request and concurrent approval checks. |
| P0-03 Separate joining from transferring | Passed. Additional enrollment preserved source assignments, official statistics, enrollment generation and both consent records. A transfer uses the established departure workflow. |
| P0-04 Team jersey | Passed the scoped preview, roster and edit tests. The legacy edit uses the assigned jersey for the sole open assignment and rejects ambiguous or stale writes. Equivalent `07` and `7` conflict on one team. Cross-team and cross-club reuse work. A same-club transfer with an unchanged jersey preserves approval. The existing club-wide approval rejects a profile with different team jerseys until the owner decides how separate team reviews should work. |
| P0-05 Duplicate prevention | Passed for complete athlete/club pairs, duplicate authorization and concurrent registration replay. New registration still creates an identity for a genuinely new athlete. Identity matching by name or jersey is outside this workflow. |
| P0-06 Team authorization | Passed for scoped official entry, parent review, correction, revocation, and protected mixed sessions. Team A authority does not permit a Team B write for a shared player. Team and club departures leave other active scopes intact. Guardian and consent tests passed. Existing media scope is described below. |

## Defects and boundaries

- The QA jersey mismatches were reproduced on the earlier candidate. The existing profile preview derives the effective jersey, and the selected-team preview reads that exact roster assignment. Approval checks the jersey in its existing review record. The legacy edit writes the actual sole assignment, including a reset to the saved profile seed. An unchanged jersey during an internal move no longer invalidates approval. Genuine jersey changes still require review.
- A synthetic v5 case reproduced Team A successfully correcting an official measurement entered by Team B for a shared player. The corrected path records the team on new submissions, inherits it across linked correction and officialization, and enforces that exact team's authority for mutations. Review queues filter by the record's team. The existing player history views remain available under their current read rules.
- Older records carry no immutable team ID. The compatibility path requires exactly one team in the recorded assignment history and an active authorized assignment. Ambiguous rows remain readable where already authorized and require owner-verified provenance before mutation. No backfill guesses provenance. Read-only staging found two existing performance submissions, each with one recorded team at review time.
- The current video review and download path is player/enrollment-scoped. Team publication additionally checks each exact destination team. Assignment revocation affects only the associated publication. Changing video intake or approval to require an originating team needs a separate policy decision because existing video rows have no authoritative originating team. This candidate preserves those media rules and their consent boundaries.

## Gemini contract

- Team jersey writes use `sdl_v5_set_team_jersey(p_player uuid,p_team uuid,p_jersey text,p_expected text,p_reason text)`. Supply the effective jersey's exact text for an edit. Supply null for the expected value when explicitly adding an assignment. Keep leading zeros for display. The server returns 42501 for scope denial, 22023 for invalid input and PT409 for stale state or a normalized collision. Refresh and offer another jersey. Managed registration also recognizes SQLSTATE 23505 as a team conflict.
- Team preview uses `sdl_004_pilot_team_baseball_profile(p_player,p_team)` or GET `/v2/players/{player}/baseball-profile?team_id={team}`. The response returns `team_id`, authoritative `jersey`, and `jersey_requires_team_review`. A true flag keeps the legacy club-wide approval disabled even in a selected-team preview. Keep the approval button consistent with that flag.
- Submit new performance under an explicit team with `sdl_004_pilot_submit_team_performance(p_team,p_player,p_protocol,p_value,p_date,p_evidence,p_key,p_official,p_video,p_supersedes)`, or pass `team_id` to the existing Worker POST. The client service accepts optional `teamId` after the signal argument. Legacy submit still works for one eligible assignment and returns PT409 when team selection is needed. Retain the request key for exact retries within that team. Record and review responses include `team_id`. Corrections and reviews derive the team from the target record. No client-supplied override can move a record across teams.
- Integrate guardian authorization, revocation and destination Club Admin review/approval through the opaque request flow in the [enrollment API](README.md). Keep the existing CSV path disabled. It still assumes globally unique numbers and writes directly to the old player table.

## Release and emergency disable

1. Apply the reusable identity/jersey migration, followed by `20261220153837_sdl004b_scope_official_records_to_team.sql`, only after staging authorization and review of the locked migration window and function preimages. The read-only staging ledger had 31 entries and contained neither SDL-004B migration nor the legacy cohort repair. Recheck the ledger and audit marker immediately before applying the separate cohort repair. Never run that repair in production or apply it twice.
2. Keep the feature gated until Gemini integrates explicit selection and signed staging tests verify the approved scopes. The local Worker build verifies the package and leaves v2 disabled. Its release check still requires review of the current staging bindings and observability baseline.
3. Use [team write disable](disable-team-writes.sql) first if a scope issue is found. It revokes official intake, review, correction and revocation entrypoints while retaining record lineage and role checks. The [enrollment disable](disable.sql) independently closes new enrollment/jersey writes. Do not restore player-wide measurement writes on a database containing team-bound records. Use a reviewed forward repair. The separate [jersey compatibility rollback](rollback.sql) only restores the former jersey model when it can represent all saved values and the deployment fingerprints still match.

## Test results

| Run | Result |
| --- | --- |
| PostgreSQL 17.12 synthetic identity, jersey, concurrency, staged roster repair and assignment-level media revocation | 11/11 |
| Mocked browser adapter and Worker scope contracts | 3/3 |
| Team RBAC suite with both candidate migrations and the pinned v5 fixture | 5/5 |
| Existing v5 operations and QA cases on the migrated fixture | 17/17 after fixture reconciliation |
| Local Worker build/package validation and Worker/client regressions | Build passed, 32/32 |

The pre-fix shared-player correction reproduced on the earlier local fixture. A migrated regression fixture initially expected a correction through the legacy submit RPC. The actual staged submit RPC already rejects that usage and requires `sdl_v5_correct_official`. The failure reproduced with the staged wrapper before the team migration as well. After switching the fixture to that existing correction RPC and asserting its existing pending-record denial, all 17 cases passed. The original QA's 64/64 and 14/14 previous-schema counts are historical evidence, separate from these runs. No hosted data, runtime, or deployment changed.

## Reproduction

Run the [native and client suites](README.md) on PostgreSQL 17 and run the migrated team suite against a separate clean v5 fixture checkout at `fa6d24b6f236575708bda9a9f5e9c63a27d95b4f` with its local Node dependencies available.

```sh
SDL004B_V5_REFERENCE=/path/to/v5-reference node --test tests/athlete-enrollment/team-rbac.test.mjs
npm run check:worker
SDL004_VUE_RUNTIME="$(node -p "require.resolve('vue')")" node --experimental-vm-modules --test tests/finalPilot.worker.test.mjs tests/finalPilot.client.test.mjs
```
