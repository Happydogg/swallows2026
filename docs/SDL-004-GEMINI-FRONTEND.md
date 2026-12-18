# Gemini implementation brief | SDL-004 club self-service

**From SDL-000 to Gemini · Sideline Diary · Frontend only**

Finish the existing Club Admin and Team Manager workspaces. A Club Admin must be able to create a team, add eligible staff, invite others and see the saved result after reload. A Team Manager must be able to delegate coaching within the approved scope. Implement and test the changes, then return a reviewable branch and evidence to SDL-000.

## Start here

1. In [Happydogg/swallows2026](https://github.com/Happydogg/swallows2026), branch from `task/sdl-004-admin-staging` into `task/gemini-sdl004-club-admin-ui`. The staging handoff includes commit `15e4e29` and the adapter from `0640ecc`. Preserve any later frontend work. Inspect the diff against the current UX branch before proposing a merge.
2. Read [the staging contracts and acceptance record](SDL-004-CLUB-ADMIN-STAGING.md), [the adapter](../js/clubAdministrationService.js) and [its tests](../tests/club-admin/adapter.test.mjs). Use the [ADMIN-02 QA checklist](https://github.com/Happydogg/swallows2026/blob/56a144beb94de52cb642acb7afc91532d83463cf/docs/SDL-UX-002-ADMIN-02-STAFF-CONTRACT.md) for existing delegation. Its original directory proposal predates the installed staging RPCs. SDL-004 adds the separate invitation workflow.
3. Record a short plan and baseline results before editing. Keep the existing Vue components, mobile layout, language conventions and authenticated Supabase client. Use labelled controls, keyboard-accessible confirmation, visible errors and accessible status messages. Keep forms usable on a narrow phone.

## 1. Verify existing saves first

Trace `index.html` → `js/app.js` → `components/ManagedRoster.js` and `components/StaffManagementPanel.js` → `composables/useManagedStaff.js` → `js/managedStaffService.js`. Reproduce and fix any confirmed submission, refresh or stale-state issue. Preserve existing roster and team selectors.

- **Staff & roles** uses `sdl_v5_staff_directory`. Render only server-provided candidates and permitted actions. Respect `allowed_action`, unavailable rows and pagination. Require a specific team for Managers and for clubs with over 20 teams. Keep staff roles separate from contact permissions.
- **Confirm role update** submits one `sdl_v5_set_staff` call. **Save team name** submits one `sdl_v5_team_settings` call with `p_case: null`. Both require a trimmed reason of 1–500 characters. Show the team, change and affected person where applicable. Keep archive off by default and separately confirmed.
- Reload the directory after a role change. After a settings change, refresh account context and reconcile the selected team, roster and staff. If a save succeeds but refresh fails, offer a read-only retry. Never replay a write on refresh. A revoked role pair requires review before reuse.

The owner saw the staff target and settings and reported saving and refreshing. The sampled staging logs showed directory reads only for that workflow. Verify each write independently before marking it passed.

## 2. Add Create team

Place **Create team** on the Club Admin dashboard and Team screen. Keep it available for an authorized club with zero teams. Show the selected club, team name and reason. Trim the name, require 1–120 characters, reject control characters and require a nonblank reason of 1–500 characters. The server generates the slug and active status. Omit unsupported fields.

Use `createTeam` below. Generate a request UUID once per confirmed payload. Reuse it for a deliberate retry of the same uncertain creation. Generate a new UUID after edits. Handle `created: false` as a replay. For duplicate active names, including case and surrounding spaces, explain the conflict and preserve the form.

After success, call `auth.reloadMemberships()`, verify the returned `team.id` is active in the expected club, select it through the managed roster controller and load its roster and staff. Offer **Assign existing staff** and **Invite staff**. Creation grants no roles. If reconciliation fails, offer refresh without a second creation.

## 3. Add Invite staff and invitation history

Put **Invite staff** and **Staff invitations** in Staff & roles or Team coaches. Keep the existing **Guardian invites** flow intact.

| Current workspace | Team actions | Staff invitations |
| --- | --- | --- |
| Club Admin | Create, rename and archive in the selected authorized club. Assign or revoke Coaches and Team Managers. | Invite new external or existing SDL users as Coaches or Team Managers across authorized active teams in that club. |
| Team Manager | Rename assigned teams and manage Coaches there. No create, archive or Manager assignment. | Existing SDL users only, Coach only, assigned active teams only. Require a selected team for listing. |
| Coach, Family or other workspace | Hide administration actions. | Hide issuance and history. |

No self-delegation, Club Admin promotion, arbitrary IDs, user lookup or account creation by the inviter. Derive choices from verified account context and intersect them with the current workspace. The server uses actual memberships. For someone who is also Club Admin in the same club, route invitation administration to their Club Admin workspace to avoid exposing broader admin results or issuing with admin authority in Manager mode.

1. Collect a valid email up to 254 characters, 1–10 distinct `{team_id, role}` pairs, delivery method and reason. Use role values `coach` and `manager`. Show the club, email, teams, roles and delivery method before confirmation. Avoid revealing whether the email has an account.
2. **Email** invokes the existing Edge Function once through the adapter. A successful HTTP response can contain `delivery_status: "failed"`. Explain that the invitation may still be pending, reload the list and offer explicit replacement. `"accepted"` means the provider accepted the email. Inbox delivery requires separate evidence.
3. **Private link** returns `privateLink`. Offer a user-triggered copy action and a close button. Keep the link in memory only. Clear it on close, replacement, revocation, navigation, scope change or sign-out. Keep links, tokens and codes out of logs, analytics, storage, screenshots and reports.
4. List `invitations` with email, team/role names, expiry and status. Use `next_cursor` for Load more. Support pending, accepted, expired, revoked and invalidated. Show loading, empty, error and refresh states. Managers see only their own authorized invitations. Never display an out-of-scope response.
5. Only the original issuer can replace a pending invitation. Confirm that replacement invalidates the previous link and preserves the original 72-hour expiry. Apply the server limits of 20 issues per issuer per hour, 60 seconds between rotations and maximum revision 5. Club Admins can revoke pending invitations in their club. Managers may revoke their own eligible invitations. Require a reason and current revision. Use a fresh invitation for expired or changed details. Manage accepted access through Staff & roles.

## Wire the existing adapter

Create a focused Vue composable alongside `useManagedStaff`. Reuse `supabaseClient` from `js/config.js`. The following calls describe separate UI actions.

```js
import { createClubAdministrationService } from '../js/clubAdministrationService.js'

const service = createClubAdministrationService({
  client: supabaseClient, captureScope, isCurrentScope
})

service.createTeam({ organizationId, name, requestId, reason })
service.list({ organizationId, teamId, cursor, limit: 25 })
service.invite({ mode, organizationId, email, assignments, requestId, reason })
service.replace({ mode, id, revision, reason })
service.revoke({ id, revision, reason })
```

Mode is `email` or `private`. The adapter handles RPC and email routing. Never issue an additional invitation for email delivery.

- Capture authenticated identity, workspace generation, role, club and team. Recheck scope before sending and before rendering. Clear private state on changes, denial or sign-out. Prevent double submission and discard late responses, including links. Validate response schema and scope before rendering.
- For 400, correct input. For 401/403, clear sensitive state and refresh permissions. For 409, reload and review without automatic retry. For 410, obtain a fresh invitation. For 429, wait. On timeout or uncertain issuance, refresh history before offering a new action. Never automatically resend.
- Reuse [the separate recipient page](../backend/release/club-admin/recipient/staff.js) at `https://sdl004-staff.sdl-ux-preview.pages.dev/`. The adapter builds the fragment. Preserve the existing notice, email verification, assignment preview and explicit acceptance of all roles together. Verify one account per identity and preservation of existing roles. Leave guardian routing and authentication hooks untouched.

## Acceptance and delivery

Run baseline and final checks. Add focused component and browser tests for the new controls, including double taps, scope changes mid-request, stale revisions, provider failure and recovery. Run the recipient test with Python Playwright and Chromium.

```sh
node --test tests/club-admin/*.test.mjs
python tests/club-admin/recipient.py
npm run test:videos
npm test
npm run build:staging
```

Use approved synthetic staging data only. For hosted tests, use a disposable team and an approved test inbox. Preserve the shared A1/A2 fixtures. Use mocks when live prerequisites are unavailable and report the outstanding checks.

| Scenario | Required evidence |
| --- | --- |
| Team creation and settings | Create once, select, reload, reject a duplicate, rename and reload. Archive only a disposable team. |
| Staff delegation | Assign and revoke both roles as Club Admin. Verify saved state after reload, retained independent roles and matching audit events through SDL-004. |
| Restricted access | Test a Manager-only account separately from the four-role account. Verify Coach-only delegation and denial of creation, Manager grants, archive, cross-team, cross-club and self actions. |
| Invitations | Test new Coach and Manager, existing user with additional roles, multiple teams, private link, email, replacement, old link rejection, revocation, expiry, wrong recipient and replay. Verify no partial grants or duplicate identities. |
| Regression | Preserve registration, guardian onboarding, roster, statistics, photos, video and private media. Compare failures against the same base commit. |

Return the branch, commit, changed files, test results, redacted mobile and desktop evidence, observed RPC outcomes, blockers and rollback steps to SDL-000. Separate mocked, owner-observed and hosted results. Roll back by reverting the frontend commits and restoring the previous approved build. Reverting the interface leaves existing assignments and invitations in place.

Keep `SUBMISSION_FEATURES_ENABLED=false`. No direct membership/profile reads, privileged keys, SQL, migrations, role expansion, provider changes, real-recipient email, merge or deployment as part of this assignment. Report backend gaps to SDL-004. Keep production on hold for SDL-000 approval.
