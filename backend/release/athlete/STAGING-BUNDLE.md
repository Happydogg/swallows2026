# SDL-004B coordinated staging release

This branch is a candidate. It requires separate SDL-000 staging authorization. Use project `wvurolqbjhuckkkjiiiv` with synthetic actors. Preserve the approved media and consent settings and keep legacy CSV disabled.

## Preflight and order

1. Pin the Git candidate and reconcile the migration ledger. The last read-only check returned 31 versions ending at `20261219081341` and none of the four SDL-004B entries or the legacy repair. If any entry appears, reconcile its exact contents and resulting schema before proceeding. Leave unrelated pending changes outside this release.
2. Confirm a current restorable backup and maintenance window. On a restored disposable staging copy, test the ordered bundle and recovery scripts against the actual schema. The first three migrations check staged function preimages. Stop on mismatches, duplicate non-null athlete/club pairs, invalid legacy jersey values or normalized collisions within current team assignments. Confirm current assignment and enrollment constraints. Verify the playback-only and shared-publication predicates, existing media flags, and required table/index access. Compare row counts and identities for players, memberships, statistics and consent before and after. The history migration adds indexes and read-only functions. Verify index build time and lock headroom in the rehearsal.
3. Apply and verify these exact files, one transaction at a time. Confirm each expected ledger entry and preserve the existing grants.

| Order | File | Depends on |
| --- | --- | --- |
| 1 | [`20261220125621_sdl004b_athlete_enrollment_jerseys.sql`](../../../supabase/migrations/20261220125621_sdl004b_athlete_enrollment_jerseys.sql) | Reviewed v5 registration, roster, guardian and transfer preimages. Preserves permanent athlete IDs and introduces the additional enrollment and scoped jersey paths. |
| 2 | [`20261220153837_sdl004b_scope_official_records_to_team.sql`](../../../supabase/migrations/20261220153837_sdl004b_scope_official_records_to_team.sql) | Step 1 and reviewed official performance preimages. Adds originating team lineage and scoped writes. |
| 3 | [`20261220164254_sdl004b_split_profile_approval.sql`](../../../supabase/migrations/20261220164254_sdl004b_split_profile_approval.sql) | Steps 1–2 and reviewed profile preimages. Adds team position and independent club/team review state. |
| 4 | [`20261220170627_sdl004b_guardian_athlete_history.sql`](../../../supabase/migrations/20261220170627_sdl004b_guardian_athlete_history.sql) | Steps 1–3, existing v5 guardian restrictions and statistics helpers, and staged private media/shared-publication gates. Publishes only the two authenticated history RPCs. |

4. Keep [the staging-only roster repair](staging/20261220131013_sdl004b_legacy_player_roster.sql) separate from the reusable schema. It is eligible after Step 1, subject to exact cohort confirmation, absence of the `legacy_player_assigned` audit marker for that cohort, and separate approval. If already assigned, preserve the assignments and skip the repair. It assigns the specific reviewed staging cohort and leaves role and consent grants under the existing workflows. Verify the existing source IDs and closed memberships after any approved action.
5. The new history/profile RPC integration can call Supabase directly. Preserve the staged media Worker. The branch's Worker has the scoped baseball and performance projections but lacks the `/v2/media` implementation. The approved media source at [`0120c6b74b048478e52e83c39bef011dcd2d02b3`](https://github.com/Happydogg/swallows2026/tree/0120c6b74b048478e52e83c39bef011dcd2d02b3/backend/worker) is a reference for reconciling the assembly against the actual staging Worker version. Before any Worker replacement, produce and verify one compatible artifact that preserves the staged consent, archive, playback and download routes and keeps the new profile/performance contracts. Check Worker binding and gate preservation, staging Supabase identity, auth/CORS and R2 scope. Keep the old version ready for recovery. Gemini can build with fixtures before this step. Release the new UI only after database and transport acceptance.

## Hosted acceptance checklist

- Verify migration ledger and function ACLs. Confirm two authenticated history RPCs, private helper access limited to owner, existing staff scopes preserved, and anonymous/unrelated requests denied.
- Test a verified guardian, an independent destination Club Admin and a coach plus guardian account. Confirm one Family athlete, additional enrollment preserving source history, scope-limited team edits and official reviews, transfer provenance, independent club and team revocations, and unlink taking effect. Verify legacy records, unknown metadata, filter bounds and duplicate-free keyset paging.
- Test normalized jersey collision on one team and reuse on another. Check club and team snapshot invalidation, same-club move, independent team approval, and Clubhouse sharing checks.
- Exercise pending and approved private playback, exact-team shared playback and authorized shared download on the existing eligible synthetic media. Confirm stale publication, access after consent withdrawal and unauthorized downloads are denied. Verify historical metadata remains where existing authorization permits it. Keep private downloads and legacy analysis under their existing restrictions.

## Recovery

Disable UI entry points, then run [history read disable](disable-history-reads.sql) for a history issue. It revokes only the two new RPCs and leaves their indexes, source rows, prior reads and media paths intact. Re-enable by restoring their authenticated-only EXECUTE grants from the migration after a fix is verified. Use [profile write disable](disable-profile-writes.sql), [team write disable](disable-team-writes.sql) or [enrollment write disable](disable.sql) for their respective mutation paths. The enrollment disable also closes pending requests. Coordinate recovery with approved clients and retain audit records. Restore the previous compatible Worker for Worker-specific issues. Keep saved team positions, approvals, record lineage, consent and jersey data in place for forward repair. The old global-jersey rollback cannot represent the full bundle's schema and saved data. Use a restore for recovery only after reviewing post-backup writes and owner approval.

## Local acceptance

```sh
SDL004B_V5_REFERENCE=/path/to/v5-reference node --test --test-name-pattern='guardian history|performance scope holds|migrated media workflow|split migration|split approval' tests/athlete-enrollment/team-rbac.test.mjs
node --test tests/athlete-enrollment/client.test.mjs
```

The v5 reference is `fa6d24b6f236575708bda9a9f5e9c63a27d95b4f`. Guardian history cases apply all four migrations in disposable PostgreSQL via PGlite. Media coverage exercises the v5 private gate and an explicit shared-v2 fixture dependency. Actual staging shared-media routes require hosted acceptance. Earlier [P0 evidence](P0-JERSEY-RBAC.md) and [profile QA](FIX-02.md) cover the previous candidate checks.
