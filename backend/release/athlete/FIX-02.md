# SDL-004B-FIX-02 | Split profile review

Base `e98e23af2fcdd1c1a29c31be69fe37a68fb0679b` on `task/sdl-004b-p0-jersey-rbac`. [SDL-000 review](https://github.com/Happydogg/swallows2026/issues/33#issuecomment-7890449949)

Club review covers preferred name, batting and throwing handedness for one club player record. Team review covers jersey and playing position for one active assignment. Clubhouse roster and both statistics projections require both current approvals plus the pre-existing sharing and consent checks. An edit retires only its affected approval, and reverting a value does not revive that approval. A same-club transfer preserves the club review and other assignments' reviews. The destination assignment starts without a team review even if its jersey and position carry over unchanged. The roster and its new assignment retain their existing player and athlete IDs.

The authorization policy is preserved. Assigned coaches perform club reviews under the existing player-level check and team reviews under an exact-team coach check. Club Admins and authorized Team Managers use their existing roster edit scope. A Club Admin or Manager role alone does not turn into a coach approval grant. No changes to official performance lineage, media publication, consent or CSV activation.

## Gemini contract

| Action | Contract |
| --- | --- |
| Read club/legacy preview | `sdl_004_pilot_baseball_profile(p_player)`. Returns `club_profile` and `club_approved`. One active team also returns the team preview and status. Multiple active teams return `team_selection_required=true` with no implicit team jersey or position. |
| Read exact team | `sdl_004_pilot_team_baseball_profile(p_player,p_team)` or the existing Worker GET with `?team_id=…`. Returns `team_id`, effective `jersey`, `position`, `team_profile={assignment_id,jersey,position}`, `team_approved` and `club_approved`. `approved` on the exact team means both reviews are valid. A position can be null. |
| Review or revoke club | `sdl_v5_review_club_profile(p_player,p_approved,p_expected)`. For approval, send the exact `club_profile={preferred_name,throws,bats}` snapshot. For revocation, pass false and null. |
| Review or revoke team | `sdl_v5_review_team_profile(p_player,p_team,p_approved,p_expected)`. For approval, send the exact returned `team_profile` including `assignment_id`. For revocation, pass false and null. |
| Edit jersey and position | `sdl_v5_set_team_profile(p_player,p_team,p_jersey,p_position,p_expected_jersey,p_expected_position,p_reason)`. Keep jersey text including leading zeros. Supply both current values on edit. Null expected jersey and position request an explicit new assignment under the existing roster-add gate. Null position clears it. The jersey-only RPC remains available. |

Use the club's `player_id`, never the global `athlete_id`, as `p_player`. Read and write team data with an explicit `p_team`. Treat 42501 as denied scope, 22023 as invalid input, and PT409 as changed state or a normalized jersey conflict. Refresh before review or retry. The legacy approval RPC retains combined approval for one active team and reviews club fields only when the player has several teams. `jersey_requires_team_review` remains present and false for older consumers. Use `team_selection_required` to choose a team and `team_approved` to determine whether its review is complete.

## QA-09 evidence

[Exact fixture diff](../../../tests/athlete-enrollment/qa-09-correction-fixture.patch), generated from the earlier migrated v5 fixture checkout against reference `fa6d24b6f236575708bda9a9f5e9c63a27d95b4f`. Use `git apply --check --unidiff-zero <patch>` from that reference checkout.

The deployed legacy submit RPC rejects official requests with a prior record using 22023 and directs callers to the dedicated correction RPC. The two changed lines send official corrections through `sdl_v5_correct_official` with a reason, and expect 42501 when the target still awaits approval. Independent coach review, unauthorized official submission, successful correction and exact replay assertions stay in that fixture. The unchanged companion test denies a guardian's direct correction through the canonical RPC. The candidate's team RBAC test also denies Team A correcting Team B even with a shared player ID. The full earlier suite was not rerun for this evidence request.

## Migration and recovery

Apply `20261220164254_sdl004b_split_profile_approval.sql` after both existing SDL-004B schema migrations during an approved window. It adds team position and two private review tables, and guards the previous functions before replacement. Backfill seeds position on open assignments from the old profile. It carries forward only existing valid reviews with matching data and enrollment generation, preserving the legacy event reference on eligible assignments. It writes no approval audit events during migration and does not infer new or unrelated team approvals. The read-only staging ledger contained 31 entries and no SDL-004B migrations. Recheck the ledger before release. The staging-specific legacy roster repair remains separate and was not rerun.

If necessary, use [profile write disable](disable-profile-writes.sql). It closes explicit review/edit and legacy approval routes while retaining scoped reads, approvals, assignments, and consent. Keep team position and reviews in place for a reviewed forward repair. The older jersey compatibility rollback is for the earlier schema and must not be used to collapse split approvals. No hosted writes or deployment were performed.

## Focused checks

Six migrated PostgreSQL fixture tests and three mocked client/Worker tests passed. The Vue preview template compiled. The earlier full QA suite was not rerun.

```sh
SDL004B_V5_REFERENCE=/path/to/v5-reference node --test --test-name-pattern='split approval|split migration|profile write disable|migrated media|performance scope holds' tests/athlete-enrollment/team-rbac.test.mjs
node --test tests/athlete-enrollment/client.test.mjs
```
