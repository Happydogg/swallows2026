# SDL-004B | Additional club enrollment and team jerseys

**Candidate only.** The initial enrollment and jersey work started at `09d099dde14446aa1fa9db385c6526dc8f344548`. The follow-up branch is based on `06944bae596f344dcca6f430d535bce96e5039c6`. See [FIX-01 acceptance and team authorization](P0-JERSEY-RBAC.md) for the current release checkpoint. The migrations check the reviewed staging function digests before replacing definitions.

## Decisions and rollout checks

- `athletes.id` remains permanent. The migration adds a partial unique index on complete player `(athlete_id, organization_id)` pairs and prevents reassignment of either established identifier on an existing player. The null fields on legacy rows remain available for separately verified reconciliation. Read-only staging checks found zero duplicate complete pairs, zero null athlete IDs, three null club IDs and zero malformed legacy jerseys. The migration stops on duplicate complete pairs. Existing destination player records, including historical ones, require review for reactivation. No candidate path merges players or guesses identities.
- A verified guardian authorizes from their current, unrestricted source team membership and provides a destination-specific preferred name. The guardian shares the opaque request UUID privately with the destination Club Admin. The destination admin sees only the chosen name, destination team and expiry. Approval requires a distinct actor and rechecks the active guardian relationship, exact source roster and enrollment generation, and destination club authority. A pending authorization lasts seven days, can be revoked, and is consumed once. A private unique index and row locks serialize duplicates. Unlinking a guardian invalidates their outstanding requests even after re-verification. Closed requests retain their audit references and clear the submitted name. Expired requests are inaccessible and are cleared when replaced.
- Approval inserts a club-specific player with the existing athlete ID, a fresh destination enrollment and its first team assignment. It leaves source enrollments, memberships, player records, statistics and consent untouched. It copies no profile data from the source. Destination consent and recording permissions follow existing independent flows. The existing parent-team trigger handles verified guardian access.
- Jersey identity belongs to `player_team_memberships`. The index compares integer-normalized values within a team for open active assignments, including future starts. Team reads preserve the supplied text. Backfill copies the current profile number into open active assignments only. Pre-existing historical memberships retain an unknown team jersey. Ending an assignment frees the number and preserves that row's jersey.
- Existing registration and roster RPC signatures still work. `players.jersey` is the legacy club profile value and the seed for new assignments when no explicit team jersey is supplied. A legacy jersey edit compares against the sole open active assignment and updates it, including when the requested value equals the profile seed. A no-op leaves the legacy profile value and approval intact. Multiple open assignments require an explicit team. In-club transfers carry the source assignment's number. Cross-club transfers keep their existing approval and departure semantics. Team-scoped roster, Coach roster and Clubhouse reads use the assignment number. Club-wide lists and the legacy unscoped CSV path were left as-is. A change to the effective jersey invalidates existing roster profile approval through the same audit path as a legacy jersey edit. In-club transfers that carry an already reviewed jersey preserve approval. The current Clubhouse preview and approval use the same effective jersey as the roster. When active teams have different jersey text, the legacy club-wide preview returns `jersey: null` and `jersey_requires_team_review: true`. The server then refuses a new positive club-wide approval. The team-scoped roster still displays each team's number. No team-scoped approval policy is introduced by this change.

## Authenticated RPCs

| RPC | Contract |
| --- | --- |
| `sdl_v5_request_additional_club(p_source_player,p_source_team,p_destination_team,p_name)` | Verified guardian selects an eligible source profile and an exact destination team already known to them. Returns an opaque UUID. Repeated pending requests conflict. No public search or athlete-ID input. |
| `sdl_v5_review_additional_club(p_request)` | Exact destination Club Admin other than the requesting guardian. Returns `team_id`, `preferred_name`, and `expires_at`. |
| `sdl_v5_revoke_additional_club(p_request)` | Requesting guardian revokes a pending authorization. |
| `sdl_v5_approve_additional_club(p_request,p_jersey,p_reason)` | Exact destination Club Admin other than the guardian. Returns the new destination player ID. Forged and out-of-scope requests are denied. Stale, used or conflicting authorizations fail without creating partial records. |
| `sdl_v5_set_team_jersey(p_player,p_team,p_jersey,p_expected,p_reason)` | Authorized roster manager updates an existing assignment with the exact prior jersey text. A null expected value requests a new assignment with the explicit jersey under the existing roster-add rules. Normalized conflicts report HTTP 409. |

## Independent QA and rollback

Run against a fresh disposable PostgreSQL instance with no network.

```sh
docker run --detach --rm --name sdl004b-pg --network none --env POSTGRES_HOST_AUTH_METHOD=trust postgres:17-alpine -c listen_addresses=''
docker exec sdl004b-pg pg_isready
SDL004B_TEST_CONTAINER=sdl004b-pg node --test tests/athlete-enrollment/run.mjs tests/athlete-enrollment/client.test.mjs
docker stop sdl004b-pg
```

FIX-01 passed 11/11 native cases and 3/3 mocked client cases. The migrated v5 regression overlay passed 17/17 after reconciling one fixture with the existing staged official correction RPC. The separate team RBAC fixture passed 5/5 and local Worker/client regressions passed 32/32. See the FIX-01 handoff for the distinction from previous-schema evidence.

```sh
SDL004_PGLITE_RUNTIME="$(node -p "require.resolve('@electric-sql/pglite')")" node --test tests/consentLifecycle.test.mjs tests/enrollmentAdminSql.test.mjs tests/finalPilot.database.test.mjs tests/parentStatisticsSql.test.mjs tests/calendarSql.test.mjs tests/calendarSync.test.mjs
# Run from a checkout at the pinned v5 reference commit.
node --test tests/rbac-v5-foundation.test.mjs tests/rbac-v5-operations.test.mjs
```

Before any hosted apply, obtain owner approval for the exact migration, two-party policy and supported jersey clients. Recheck legacy duplicate pairs, normalized team collisions, legacy index definition, function fingerprints and current ACLs. Confirm the maintenance window and recovery point. QA should use synthetic guardian, destination Club Admin, manager and unrelated accounts. Check an older same-team client, the new team jersey contract, RLS across both clubs, and fresh destination consent while source consent stays active. Decide separately how to repair historical destination records, retire inaccessible expired requests, or upgrade legacy CSV.

[Disable](disable.sql) revokes the five new RPCs and closes pending requests while keeping enrollments and team jersey enforcement. [Compatibility rollback](rollback.sql) also restores the old roster and transfer functions and global uniqueness when the old model can represent the data. It stops on function drift, duplicate global numbers, or jerseys that differ from their profile value. If it stops, retain the team schema and use disable plus a forward fix. Both procedures preserve player IDs, athlete IDs, completed enrollments, jersey history and audit records. This candidate made no hosted writes.

## Legacy roster follow-up

The staging-only [legacy roster repair](staging/20261220131013_sdl004b_legacy_player_roster.sql) follows the identity and team jersey migration. The read-only inventory found three player records with permanent athlete IDs and no club, team, sibling club profile, or enrollment history. It also found one player with an active enrollment and one closed team assignment in an existing active club. None of these four athletes had a verified guardian link at review.

- **Legacy Players Club → Legacy Players** groups the three unassigned records and creates fresh club enrollments with the existing default permissions.
- **Legacy Roster** in the fourth player's existing club restores a current team while preserving their enrollment generation, closed membership, and club.
- The repair records four audit events, assigns no staff or guardian roles, and grants no consent or recording permission. It leaves ended enrollments and historical player records alone. It stops on a changed cohort, a missing identity, existing enrollment or team history for the unassigned group, verified guardian links, or reserved-name collisions. Independently confirm the exact four records and current counts in the restricted staging session before approval.
- A failure rolls back the complete transaction. After use, follow the existing roster and enrollment lifecycle for corrections and archive obsolete holding teams after review. Preserve the assigned identities, historical memberships and audit. The jersey compatibility rollback does not undo this data repair.

The native test command above includes a synthetic copy of the two cohorts and checks all four assignments, retention of the existing enrollment and refusal to act when the cohort differs.

## QA-01 compatibility follow-up and Gemini integration

The QA-01 corrections revise the pending SDL-004B identity and jersey migration in source. No SDL-004B migration or legacy repair has been applied to hosted staging. Review this branch tip before approving a release. Include the compatible Worker projection and Clubhouse profile UI when the feature is eventually enabled. The existing versioned preview and approval routes retain their signatures and authorization. No consent or registration role grants changed.

In Managed Roster, use the selected team and existing roster permissions for jersey edits and assignment. Pass the exact effective jersey string in `p_expected` when editing, or null with the chosen jersey for a new assignment. Refresh the selected roster on conflict and let staff enter another jersey. Registration now presents SQLSTATE 23505 as an actionable team jersey conflict. Keep identity and deduplication keyed by player and team IDs.

Integrate guardian request and revocation, and destination Club Admin review and acceptance, through the authenticated RPCs above. Hand off the opaque request UUID privately. Verify source rights, target scope, expiry, independent approval and fresh destination consent on the server. Keep legacy CSV disabled. Use the server-provided team-review flag in the Clubhouse view. Before enabling approval for athletes with different numbers on different teams, confirm how team-scoped approval should work with the owner. The existing club-wide signoff stays unavailable in that case.

## Current integration and release

Use the [Gemini backend contract v1](GEMINI-CONTRACT-V1.md) for the full candidate, including split profile approval and consolidated Family history. The [coordinated staging runbook](STAGING-BUNDLE.md) supersedes the earlier checkpoint's migration sequence.
