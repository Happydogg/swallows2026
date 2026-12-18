# SDL-004 → SDL-000 | PA-02 and PA-03 backend candidate

**Decision requested** — Review this isolated candidate for PA-04 integration. Live staging application, new execution privileges, an approved synthetic MFA operator, email delivery and hosted PA-05 remain separate owner decisions. No production release, environment change, live migration, account update or outbound mail was performed.

[Approved brief](https://github.com/Happydogg/swallows2026/blob/cc2b32793198fc1e7d1d86d2e3b87ffbe8e89b6f/docs/SDL-000-PA-01-TO-SDL-004-PA-02-PA-03-2026-12-19.md) · [Gemini contracts and MFA sequence](SDL-004-PA02-PA03-GEMINI.md) · [Candidate adapter](../js/platformAdministrationService.js)

## Baseline and scope

- Branch `task/sdl-004-pa02-pa03` starts at `cb6ea978bf3800c9587018e969b29298d6ef34db`. GitHub UX Live and the successful Cloudflare Pages deployment `b84cbf5d.sdl-ux-live.pages.dev` matched. This includes the SDL-004 staff backend and Gemini club UI. No merge to shared branches.
- Staging `wvurolqbjhuckkkjiiiv` had 27 recorded migrations through `20261218112249_sdl004_staff_invitations`. Read-only [preflight](../backend/release/platform-admin/preflight.sql) passed all eight checks including exact ledger, absence of new objects, active club name collisions, hook source and ACL, pinned current notice and team creation. The local migration folder omits historical deployments. Never replay it against this project.
- Reviewed v5 foundation, platform, session, history, discovery, membership, staff assignment, team and registration contracts against the actual functions. Platform discovery is bounded at 500. PA-03 derives platform totals separately. No expansion of ordinary account-context roles, Coach/Manager grants or staff invitation scope. The frozen notice, guardian code, media and statistics are unchanged.
- PA-02 uses the existing AAL2 sensitive-write gate for creation, appointment, issue, replacement and revocation. Appointment delegates to the existing audited grant RPC. The invitation path records the grant timestamp and issuer, checks issuer eligibility again, binds an existing identity when available and checks the verified recipient. It never impersonates the issuer. Each authenticated acceptance consumes a current notice receipt in the same transaction as the first admin grant. A conflict leaves the existing account and memberships untouched.
- Design choices for review include one pending initial administrator per club, AAL2-only exact email search under an active club, no address field in account results, and reference-only activity. Creation and appointment are separate durable operations. A cancelled or failed appointment leaves a discoverable club requiring an administrator. A direct appointment supersedes a pending offer. Names are unique among active clubs after case and whitespace normalization. No new logo, contact, location, suspension, billing or monitoring fields.

## Candidate order

Apply only after approval, under a migration operator, one transaction per file. Pre-stage the recipient and Edge bundles offline. Keep the client disabled through verification.

| Order | File | Effect |
| --- | --- | --- |
| 1 | [20261219090000](../supabase/migrations/20261219090000_sdl004_pa02_onboarding.sql) | Guard existing authorization definitions. Add active-name uniqueness, private request/invitation/receipt storage with RLS, PA-02 writes and recipient RPCs. |
| 2 | [20261219090100](../supabase/migrations/20261219090100_sdl004_pa03_platform_reads.sql) | Guard account context and history definitions. Add private identity projection, audited dashboard, clubs, accounts, assignments, invitation history and minimized activity. |
| 3 | [20261219090200](../supabase/migrations/20261219090200_sdl004_pa02_registration_gate.sql) | Check the exact prior hook body, retain its OID and ACL, and add the receipt-backed initial Club Admin path to the two existing paths. |

The three version IDs are candidate filenames. Record actual ledger IDs if the release tool assigns timestamps. Stop on drift or a failed transaction. Apply a reconciled forward correction to the affected step. Avoid the full rollback script against a partial install. PostgREST functions become callable on commit even before UI exposure, so release all three in a controlled window. The active-name index may block concurrent club writes during creation. Confirm preflight and a short lock timeout first.

## Local evidence

| Check | Result |
| --- | --- |
| `node --test tests/platform-admin/*.test.mjs` | 14/14 reported by Node, including the database parent test. Eight PostgreSQL subtests and five adapter/email tests. |
| `SDL004_VUE_RUNTIME=$(node -p "require.resolve('vue')") node --experimental-vm-modules --test tests/club-admin/*.test.mjs` | 17/17 including the two Vue scenarios. |
| `python tests/club-admin/recipient.py` | Nine mocked Chromium scenarios. Existing staff and new Club Admin, mobile and desktop, invalid link, wrong address and conflict. |
| `npm run test:videos` | 160/160. |
| `npm run build:staging` | Static export passed with submission gate disabled. |
| `npm test` | 464/469 before and after. Same five failures in parent session restoration, Coach loader, failed membership lookup, dual-role history and MP4 picking. No new failures observed. |

[Disposable PGlite fixture](../tests/platform-admin/baseline.sql) uses synthetic identities, a minimal table model, copied v5 checks and the prior team and staff SQL. It models session claims, a valid guardian group and denies unrelated player-history branches. The [database suite](../tests/platform-admin/platform.test.mjs) applies the three files locally, checks postflight, tests positive and negative authorization, retries, supersession, stale/revoked pairs, rates, expiry, rotation, denial after issuer loss, registration, preservation of guardian links and immediate team creation. An injected audit constraint failure checks rollback of membership and receipt. The suite rehearses full rollback and verifies the old hook digest and guardian/staff registration paths.

These tests do not exercise hosted Auth, real factor enrollment, simultaneous database sessions, production-sized queries, a deployed Edge runtime, live inbox delivery or all historical triggers. The staff and Club Admin email entrypoints have a shared transport with fixed server-side routing. Existing staff requests cannot select the Club Admin RPC. The [recipient page](../backend/release/club-admin/recipient/) supports both fragments on the isolated Pages origin. No change to the guardian URL parser is required.

## Staging requirements and PA-05

1. Obtain owner approval for the staging migrations and exact execution grants. Re-run preflight and verify the latest UX commit and reviewed staging project. Confirm recoverable database backup, prior hook, recipient deployment and sender configuration. The current QA naming convention yielded zero active platform grants on active `QA ` profiles. Identify an already authorized synthetic platform operator or separately authorize provisioning. Never elevate the four-role club account by inference.
2. Confirm TOTP enrollment and verification are available on the staging Auth service and that Before User Created points to `public.sdl_auth_before_user_created`. The hook function exists and its execute ACL was verified. Dashboard enablement and interactive step-up remain unverified. Arrange authorized existing and external synthetic inboxes. Preserve existing Auth providers and notices.
3. Apply the approved files in order. Run [postflight](../backend/release/platform-admin/postflight.sql) with all four checks true. Verify private object ACLs, the 15 RPCs, the single public registration-receipt exception and actual authenticated POST discovery. No service-role token in the client.
4. Stage [club-admin-invitation-email](../supabase/functions/club-admin-invitation-email/index.ts) including [the shared module](../supabase/functions/_shared/invitation-email.mjs), with JWT checks enabled. Confirm existing SUPABASE_URL, SDL_INVITE_PUBLISHABLE_KEY, SDL_INVITE_EMAIL_API_KEY, SDL_INVITE_FROM and SDL_INVITE_ALLOWED_ORIGINS are present and scoped to the staging client. Keep provider tracking disabled. The existing staff endpoint need not be redeployed. Verify a denied request never sends.
5. Deploy only the four recipient assets from `backend/release/club-admin/recipient/` to the existing isolated `sdl004-staff.sdl-ux-preview.pages.dev` branch, preserving headers. Validate the exact origin, both fragment routes, email OTP and no leakage. No canonical Pages replacement. Coordinate the PA-04 client build separately.
6. Run hosted PA-05 with synthetic accounts. Verify AAL1 read, failed write, successful AAL2 challenge, creation replay and duplicate race from two sessions, no auto-grant, directory paging, empty filters, direct grant and removal, revoked conflict, new and existing invitation, stale link, replacement, revoke, expiry, verified acceptance and team creation. Race acceptance against revocation and a direct appointment. Check refresh, event order, preserved roles, staff/guardian onboarding and access denial outside the platform workspace. Capture only redacted evidence. Record provider acceptance separately from inbox delivery.

## Rollback and recovery

First withdraw the platform UI and disable the new mail endpoint. Keep accepted memberships and created clubs. For UI-only rollback, leave the recipient page available for outstanding links or explicitly revoke them. Recover unappointed clubs via the original request ID or club directory. Never delete Auth accounts, historical role pairs, receipts or audit events to repeat a test.

For an approved **full** database rollback after all three migrations, quiesce PA requests, retain the deployed definitions and run [rollback.sql](../backend/release/platform-admin/rollback.sql) inside one transaction with a short lock timeout. Its guard rejects later hook changes. It restores the prior registration hook, revokes outstanding PA invitations, drops the new entrypoints, helpers, account view and active-name index, and retains the three private tables. Verify prior hook hash, Auth-only execution, guardian and staff registration, no residual PA endpoints and intact completed memberships before committing. Restore the previous recipient bundle and remove only the new mail route. If a forward deployment follows rollback, use a new migration that validates and reuses retained tables, checks new name collisions and preserves revoked offers. Do not rerun the original three files blindly.
