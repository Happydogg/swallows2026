# SDL-004B | Additional club enrollment and team jerseys

**Candidate only.** Base is `task/sdl-004-calendar-staging-release` at `09d099dde14446aa1fa9db385c6526dc8f344548`. Its Calendar and PA lineage matches the read-only staging ledger. Compared the relevant deployed functions with v5/v5.1 source and used the deployed definitions for the five in-place compatibility changes. The migration checks their body digests before commit.

## Decisions and rollout checks

- `athletes.id` remains permanent. The migration adds a partial unique index on complete player `(athlete_id, organization_id)` pairs and prevents reassignment of either established identifier on an existing player. The null fields on legacy rows remain available for separately verified reconciliation. Read-only staging checks found zero duplicate complete pairs, zero null athlete IDs, three null club IDs and zero malformed legacy jerseys. The migration stops on duplicate complete pairs. Existing destination player records, including historical ones, require review for reactivation. No candidate path merges players or guesses identities.
- A verified guardian authorizes from their current, unrestricted source team membership and provides a destination-specific preferred name. The guardian shares the opaque request UUID privately with the destination Club Admin. The destination admin sees only the chosen name, destination team and expiry. Approval requires a distinct actor and rechecks the active guardian relationship, exact source roster and enrollment generation, and destination club authority. A pending authorization lasts seven days, can be revoked, and is consumed once. A private unique index and row locks serialize duplicates. Unlinking a guardian invalidates their outstanding requests even after re-verification. Closed requests retain their audit references and clear the submitted name. Expired requests are inaccessible and are cleared when replaced.
- Approval inserts a club-specific player with the existing athlete ID, a fresh destination enrollment and its first team assignment. It leaves source enrollments, memberships, player records, statistics and consent untouched. It copies no profile data from the source. Destination consent and recording permissions follow existing independent flows. The existing parent-team trigger handles verified guardian access.
- Jersey identity belongs to `player_team_memberships`. The index compares integer-normalized values within a team for open active assignments, including future starts. Team reads preserve the supplied text. Backfill copies the current profile number into open active assignments only. Pre-existing historical memberships retain an unknown team jersey. Ending an assignment frees the number and preserves that row's jersey.
- Existing registration and roster RPC signatures still work. `players.jersey` is the legacy club profile value and the seed for new assignments when no explicit team jersey is supplied. A legacy jersey edit updates the sole open active assignment, if any. Multiple open assignments require an explicit team. In-club transfers carry the source assignment's number. Cross-club transfers keep their existing approval and departure semantics. Team-scoped roster, Coach roster and Clubhouse reads use the assignment number. Club-wide lists and the legacy unscoped CSV path were left as-is. A team jersey change invalidates existing roster profile approval through the same audit path as a legacy jersey edit.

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
SDL004B_TEST_CONTAINER=sdl004b-pg node --test tests/athlete-enrollment/run.mjs
docker stop sdl004b-pg
```

Observed 7/7 native tests passed, including concurrent PostgreSQL sessions, duplicate-data migration stop, transfer and registration, private-scope denial, and compatibility rollback. The existing consent, enrollment administration, parent statistics, final pilot and Calendar suites passed 70/70 on the release base with the migration tested separately by the native harness. The v5 foundation and operations suites passed 14/14 on their pinned reference branch `fa6d24b6f236575708bda9a9f5e9c63a27d95b4f`. They exercised existing registration, consent, transfer and revocation on that baseline.

```sh
SDL004_PGLITE_RUNTIME="$(node -p "require.resolve('@electric-sql/pglite')")" node --test tests/consentLifecycle.test.mjs tests/enrollmentAdminSql.test.mjs tests/finalPilot.database.test.mjs tests/parentStatisticsSql.test.mjs tests/calendarSql.test.mjs tests/calendarSync.test.mjs
# Run from a checkout at the pinned v5 reference commit.
node --test tests/rbac-v5-foundation.test.mjs tests/rbac-v5-operations.test.mjs
```

Before any hosted apply, obtain owner approval for the exact migration, two-party policy and supported jersey clients. Recheck legacy duplicate pairs, normalized team collisions, legacy index definition, function fingerprints and current ACLs. Confirm the maintenance window and recovery point. QA should use synthetic guardian, destination Club Admin, manager and unrelated accounts. Check an older same-team client, the new team jersey contract, RLS across both clubs, and fresh destination consent while source consent stays active. Decide separately how to repair historical destination records, retire inaccessible expired requests, or upgrade legacy CSV.

[Disable](disable.sql) revokes the five new RPCs and closes pending requests while keeping enrollments and team jersey enforcement. [Compatibility rollback](rollback.sql) also restores the old roster and transfer functions and global uniqueness when the old model can represent the data. It stops on function drift, duplicate global numbers, or jerseys that differ from their profile value. If it stops, retain the team schema and use disable plus a forward fix. Both procedures preserve player IDs, athlete IDs, completed enrollments, jersey history and audit records. This candidate made no hosted writes.

## Legacy roster follow-up

The staging-only candidate `20261220131013_sdl004b_legacy_player_roster.sql` follows the identity and team jersey migration. The read-only inventory found three player records with permanent athlete IDs and no club, team, sibling club profile, or enrollment history. It also found one player with an active enrollment and one closed team assignment in an existing active club. None of these four athletes had a verified guardian link at review.

- **Legacy Players Club → Legacy Players** groups the three unassigned records and creates fresh club enrollments with the existing default permissions.
- **Legacy Roster** in the fourth player's existing club restores a current team while preserving their enrollment generation, closed membership, and club.
- The repair records four audit events, assigns no staff or guardian roles, and grants no consent or recording permission. It leaves ended enrollments and historical player records alone. It stops on a changed cohort, a missing identity, existing enrollment or team history for the unassigned group, verified guardian links, or reserved-name collisions. Independently confirm the exact four records and current counts in the restricted staging session before approval.
- A failure rolls back the complete transaction. After use, follow the existing roster and enrollment lifecycle for corrections and archive obsolete holding teams after review. Preserve the assigned identities, historical memberships and audit. The jersey compatibility rollback does not undo this data repair.

The native test command above includes a synthetic copy of the two cohorts and checks all four assignments, retention of the existing enrollment and refusal to act when the cohort differs.
