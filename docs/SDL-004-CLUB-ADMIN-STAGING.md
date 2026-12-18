# SDL-004 club administration • staging handoff

**Scope** — Synthetic staging only. The deployed database is `wvurolqbjhuckkkjiiiv`. The source base is the Cloudflare UX Live deployment commit `2bf7463`. No changes to the primary Pages branches, private media Worker, provider configuration, real users or production are part of this release.

## Release record

| Installed version | Change |
| --- | --- |
| 20261218111455 | Fix staff directory UUID cursor with an ordered page of at most 51 candidate IDs. Preserve the original execution grants. |
| 20261218111645 | Club Admin team creation, request receipts, normalized active name uniqueness, matching settings conflicts. |
| 20261218112249 | Staff invitations and assignment receipts, shared private staff grant logic, staff branch in the existing registration gate. |
| staff-invitation-email v1 | JWT verification enabled. Uses the existing sender, origin allowlist and mail API key. |
| Cloudflare Pages preview a5508e89-27d4-4731-b919-dab35ecc4723 | Recipient page only on branch sdl004-staff of sdl-ux-preview. Neither canonical site was overwritten. |

These migrations are already installed on staging. They depend on the pre-existing v5 RBAC, directory and AUTH-02 schemas. This repository snapshot alone does not contain the complete historical staging ledger. Reconcile history before any replay on a different environment.

## Gemini integration

Use the existing signed-in Supabase client with `js/clubAdministrationService.js`. Supply a captureScope callback and an isCurrentScope check covering identity, current organization, team, role and workspace generation. Reset all pending forms and in-memory links on changes, sign-out, 401 or 403. Require explicit confirmation before writes and disable repeated submission. The adapter is available for integration. The existing Team screen still needs controls for team creation and staff invitations.

| RPC | Named input | Result or handling |
| --- | --- | --- |
| sdl_v5_create_team | p_org, p_name, p_request, p_reason | schema_version 1, created flag and team with id, organization_id, name, slug, status. Reuse a UUID across retries of the same payload. Refresh sdl_v5_account_context and select team.id, then load the roster and staff directory. |
| sdl_v5_staff_directory | p_org, p_team, p_limit, p_cursor | Existing v1 directory. Use a team for Managers and clubs with more than 20 teams. Respect allowed_action and review unavailable assignments. |
| sdl_v5_set_staff | p_scope, p_target, p_role, p_grant, p_reason | Existing void result. Team scope for coach and manager. Reload after success and on conflict. |
| sdl_v5_team_settings | p_team, p_name, p_archive, p_reason, p_case | Pass null for p_case in the club UI. Managers can rename. Archive is Club Admin only. |
| sdl_v5_staff_invite_issue | p_org, p_email, p_assignments, p_request, p_reason | Private delivery. Response includes id, revision, expires_at and the one-time token. Build the fragment with the adapter and keep it out of logs. |
| sdl_v5_staff_invite_list | p_org, p_team, p_limit, p_cursor | invitations and next_cursor. Managers need an assigned team and see their own scoped invitations. |
| sdl_v5_staff_invite_rotate | p_id, p_revision, p_reason | Issuer-only replacement rotates the token without extending expiry. The old link and registration receipt stop working. |
| sdl_v5_staff_invite_revoke | p_id, p_revision, p_reason | Revoke pending invitations. Remove accepted roles with set_staff. |
| sdl_auth_staff_registration_accept | p_token, p_version, p_digest, p_accept | Use the current notice and explicit acceptance. The receipt lasts at most 30 minutes. |
| sdl_v5_staff_invite_preview | p_token | Verified invited account only. Returns organization, revision and proposed team roles. |
| sdl_v5_staff_invite_accept | p_token, p_revision, p_acceptance, p_name | Confirm all assignments in one transaction. Existing accounts with a current receipt can pass null for p_acceptance. Refresh account context after success. |

Names allow 1–120 characters. Reasons allow 1–500. Team creation never assigns staff. Invites accept 1–10 unique pairs of team_id and role within one organization. Club Admins can invite external Coaches and Managers. Team Managers can invite existing SDL users as Coaches on assigned teams. A Manager invitation cannot authorize a new Auth account. No promotion to Club Admin or self-delegation. No direct membership reads from the browser.

For email delivery call the Edge Function once through the adapter. Use action `issue` with organization_id, email, assignments, request_id and reason, or `resend` with invitation_id, revision and reason. Do not separately call the issue RPC for email. A provider failure leaves the invitation pending. Refresh the list and explicitly replace. Provider acceptance alone does not prove inbox delivery.

Private links use `https://sdl004-staff.sdl-ux-preview.pages.dev/#staff-invite=<token>`. The existing UX Live root parses guardian links only. The separate recipient page removes the fragment and uses email OTP, a verified session and explicit confirmation. No guardian enrollment, player, media or consent mutations are made by staff acceptance.

Invitations expire after 72 hours. Allow 20 issues per issuer per hour, up to revision 5 and 60 seconds between rotations. Expired or changed targets require fresh issuance. Never display existence of an Auth identity to the issuer. On 22023 correct the input. On PT409 refresh and review without automatic retry. On PT410 obtain a fresh invitation. On PT429 wait. Revoke leaves assignment history intact and automatic regrant is intentionally blocked.

## QA and release gates

- Run `node --test tests/club-admin/*.test.mjs` for adapter, hosted service and provider mocks. Fourteen tests passed.
- Run `python tests/club-admin/recipient.py` with Python Playwright and Chromium. Five mocked browser scenarios passed, covering mobile and desktop acceptance, invalid token, wrong recipient and conflict.
- Staging-only `tests/club-admin/staging-rollback.sql` requires an authorized SQL operator and the named synthetic fixtures in their original state. Run the entire file as one unit. The fixture uses uncommitted simulated Auth sessions and a simulated new verified identity. It issues no login tokens. Its exception block and outer rollback prevent fixture persistence. Tests covered the four-role scope, direct role denials, pagination, audit, revoked assignment conflicts, permission invalidation, settings, duplicate names, retries, multi-team grants, existing Guardian preservation, new profile creation, issuer loss, stale session, replacement, throttling, replay, expiry, registration gate and rollback of partial grants.
- The ADMIN-02 contract branch passed 155 checks plus UI smoke. UX Live passed 160 video and Vue checks. Full suite before and after the change passed 464/469 with the same five failures in parent session restoration, Coach loader, membership lookup failure, dual-role history and MP4 picking. See the earlier record in docs/design/SDL-UX-003/brand-01b/CHECKPOINT.md. The staging export built successfully.
- Cloudflare reported successful preview deployment. This computer's allowed hosts exclude the preview subdomain. Verify the live recipient path, authorized mail delivery, actual OTP registration and provider hook configuration before release. No live email was sent during automated tests.
- Keep production on hold pending hosted owner acceptance and focused independent authorization review. Use a disposable team for archive testing. A revoked team-role pair requires recovery review before reuse.

## Rollback

First hide the new controls and disable the staff mail entry point. Withdraw the isolated Pages preview when unused. Preserve the existing guardian email function and canonical sites. For an approved database rollback, use a single transaction with a short lock timeout. Apply scripts in backend/release/club-admin in the following order.

1. rollback-invites.sql restores the prior Auth hook and delegation function, removes the new public RPCs and private helpers, and revokes outstanding staff invitations.
2. rollback-team.sql removes creation and normalized uniqueness and restores the old settings function.
3. rollback-directory.sql restores the prior directory only if necessary. It restores the known max(uuid) defect, so disable staff writes first.

Verify function permissions and guardian login before committing. The scripts were rehearsed with rollback. They retain audit history, private receipts, created teams and accepted memberships. Archive only designated test teams and remove grants individually after review. Do not delete shared Auth identities. Reinstallation after rollback needs a forward change that accounts for retained tables.

## Hosted acceptance status

On 18 December 2026, staging Auth recorded a successful sign-in for the owner-confirmed four-role QA account at 12:04 UTC. The account has active Club Admin, Team Manager, Coach and Guardian access in synthetic Club A and Team A1. In the signed-in UX Live tab, the owner confirmed that **Club Admin → Staff & roles → Team A1** showed **QA coach.a2** and that **Team settings** was available. The Cloud browser tabs available to the tester showed the login form, so the hosted visibility check relies on the owner's observation.

The staging rollback suite passed with a dedicated four-role scenario. Using a simulated session, it confirmed that the directory offered the Manager grant, rejected self-delegation, granted and revoked the A1 Manager role for QA coach.a2, renamed A1 and checked all three audit events. A separate read after rollback confirmed the original active A1 name, both original A2 assignments, zero A1 rows for the two targets and zero residual audit rows from the scenario.

The owner reported completing hosted save and refresh. During the initial check starting at 12:04 UTC, the staging request logs showed seven successful staff directory reads and two successful account context reads. These counts cover the project during that window. There was no request to `sdl_v5_set_staff` or `sdl_v5_team_settings` in those logs. At 12:08 UTC, Club A had no new audit event since sign-in and A1 retained its original name with neither A2 target assigned.

For hosted write acceptance, match the owner's observation after refresh to the corresponding audit event and saved value. **Refresh staff** only reloads the directory. Role changes require a reason and **Confirm role update**. Team settings require a reason and **Save team name**. Keep archiving unchecked. Use a disposable synthetic team for role changes to avoid leaving revoked role pairs on A1. Use a Manager-only account for the Manager restrictions check.

The staff email endpoint returned 204 on preflight from UX Live and 401 without credentials. The isolated preview hostname could not be fetched from this Cloud network.

The automated staging postflight found zero new team requests, staff invitations, staff registration receipts, simulated new Auth identities or A1 role rows for the two selected A2 targets. All four private tables had RLS enabled and no direct authenticated data privileges. The normal QA accounts remain available for owner acceptance. No invitation was sent to a mailbox.
