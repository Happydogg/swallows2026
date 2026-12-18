# PA-04 integration contract for Gemini

Use this candidate for the owner-approved Platform Administration workspace. Keep Overview, Clubs, Accounts and Activity separate from the existing Family, Coach, Manager and Club Admin state. The [release record](SDL-004-PA02-PA03-RELEASE.md) describes dependencies and the remaining PA-05 checks. These endpoints require the candidate release before hosted use.

## Session and step-up

1. Reuse the signed-in `supabaseClient` and existing `fetchAccountContext` in `js/accountContextService.js`. The underlying POST `sdl_v5_account_context()` returns a version 1 object including `user_id`, `roles`, `organizations`, `teams`, `direct_memberships` and `platform: {view,export,sensitive_write}`. Offer this workspace only with `platform_admin` and `platform.view === true`. An organization role alone never implies platform authority. No impersonation, platform grant management, CSV, download, export, monitoring or club status controls.
2. Instantiate [createPlatformAdministrationService](../js/platformAdministrationService.js) with `{client:supabaseClient,captureScope,isCurrentScope}`. Capture a snapshot of user ID, session generation, workspace, selection, request generation and verified `platform` flags. Return null outside platform mode. Compare the full snapshot in `isCurrentScope`. Clear results, cursors, pending writes, email and links on mode, identity or scope change, denial, sign-out or stale responses. Ignore AbortError. A cancelled response may follow a committed write, so reconcile before retrying.
3. Read operations require the existing active platform grant and view permission. The new reads reject CSV. Initiating a change or resolving an exact email requires `platform.sensitive_write` and an active grant at AAL2. No client-provided actor, AAL field or role can satisfy the server checks.
4. The reviewed frontend has no existing MFA enrollment or challenge UI. Use [Supabase TOTP](https://supabase.com/docs/guides/auth/auth-mfa/totp) on the same session. On explicit step-up call `client.auth.mfa.getAuthenticatorAssuranceLevel()` and `client.auth.mfa.listFactors()`. Inspect `data.currentLevel`, `data.nextLevel` and verified `data.totp` factors. Let the operator choose a verified factor. If none exists, offer explicit setup only for an authorized operator with TOTP enabled. Call `mfa.enroll({factorType:'totp',friendlyName})`, display `data.totp.qr_code` privately and use `data.id` as factorId. Do not enroll automatically or reset existing factors.
5. Call `mfa.challenge({factorId})`, then `mfa.verify({factorId,challengeId:challenge.data.id,code})` using the entered code as a string. Check `error` at every step. Discard QR, secret and code immediately after use or cancellation. After verification use the updated session, recheck identity and AAL2, reload account context, and require fresh confirmation of the intended change. AAL2 alone never creates a grant. On missing grant, unavailable factor or failed verification, keep writes disabled. Never replay a pending write automatically. A `54000` context error means the existing 500-team or 500-organization discovery limit was exceeded. Show a support error and preserve the gate.

## Wire conventions

Use authenticated Supabase RPC POST calls, except the public notice and the limited pre-registration receipt. All candidate JSON responses carry `schema_version: 1`. IDs are UUID strings unless specified. Timestamps are UTC instants. Pass named parameters exactly. Required reasons are nonblank, 1–500 characters after trimming. Use one random UUID per confirmed creation or issuance. Avoid contact details in reasons.

### PA-02 club creation and appointment

| Adapter call | RPC and arguments | Result |
| --- | --- | --- |
| `createClub({name,requestId,reason})` | `sdl_pa_create_club(p_name text,p_request uuid,p_reason text)` | `{schema_version:1,created:true,club:{id,name,slug,status:"active"}}` |
| `setAdmin({organizationId,userId,grant,reason})` | `sdl_pa_set_admin(p_org uuid,p_target uuid,p_grant boolean,p_reason text)` | `{schema_version:1,organization_id,user_id,status:"active"|"revoked"}` |

Trim the name, require 1–120 characters and reject control characters. Active clubs share a case-insensitive uniqueness rule with runs of whitespace collapsed. The server generates a stable slug and ID. No additional attributes. Repeating the same actor, UUID, trimmed name and reason returns the current club with `created:false`. A changed payload needs a new request ID. On uncertain creation retry only the identical payload and key.

Open the saved club even if appointment is cancelled. Surface **Needs administrator** and allow resumption from Clubs. For existing accounts call `accounts` with the selected active organization plus exact email or name. Confirm the selected ID, display name, club and action. Require a unique verified eligible selection and `admin_action: grant` or `revoke`. Never present an arbitrary UUID textbox. The wrapper rechecks and invokes `sdl_v5_set_staff(p_scope,p_target,p_role,p_grant,p_reason)` with the organization and fixed `club_admin`. Self, suspended grant targets, revoked pairs and dormant staff conflicts are blocked. An explicit removal can leave a club needing a new admin. Warn before removing its last active admin. Refresh club, roles, totals and activity after success.

### PA-02 invitation delivery

Use an invitation to appoint the **first** Club Admin for a club with no current admin membership. Both existing and new recipients verify the invited address. A direct appointment supersedes an outstanding offer. Resolve any active but unusable admin membership before inviting. One valid pending invitation per club. No role or team selector.

| Adapter call | Private delivery or management RPC | Result |
| --- | --- | --- |
| `invite({mode,organizationId,email,requestId,reason})` | `sdl_pa_invite_issue(p_org uuid,p_email text,p_request uuid,p_reason text)` | Pending receipt |
| `replace({mode,id,revision,reason})` | `sdl_pa_invite_rotate(p_id uuid,p_revision int,p_reason text)` | Pending receipt with next revision |
| `revoke({id,revision,reason})` | `sdl_pa_invite_revoke(p_id uuid,p_revision int,p_reason text)` | `{schema_version:1,id,revision,status:"revoked"}` |

- `mode:'private'` returns `{schema_version:1,id,email,status:"pending",revision,expires_at,privateLink}`. The raw RPC supplies a 64-character hex token instead of privateLink. The adapter consumes it to build `https://sdl004-staff.sdl-ux-preview.pages.dev/#club-admin-invite=<token>`. Show once with explicit copy. Keep secrets only in memory. Never log, persist, screenshot or send them to analytics.
- `mode:'email'` invokes **club-admin-invitation-email** once with the caller JWT. Issue body is `{action:"issue",organization_id,email,request_id,reason}`. Resend body is `{action:"resend",invitation_id,revision,reason}`. The endpoint runs the corresponding RPC. Do not call both. Response is `{schema_version:1,id,revision,expires_at,delivery_status:"accepted"|"failed"}`. A failed mail attempt can leave a valid pending invitation, including after rotation. Provider acceptance does not establish inbox delivery.
- Trim and lowercase email, maximum 254 characters. Expiry is 72 hours. Allow 20 issues per issuer per rolling hour. The original issuer alone can rotate a valid offer up to revision 5, at least 60 seconds between rotations. Rotation invalidates earlier links and receipts without extending expiry. Any authorized AAL2 platform operator can revoke an outstanding offer. Accepted access requires explicit role removal. Reload history after each action. Request replay or a second pending offer returns 409. Never resend on an uncertain outcome.

### Recipient contract

The [existing isolated recipient page](../backend/release/club-admin/recipient/staff.js) strips the fragment before network calls. Preserve its staff route. The platform fragment selects these calls without changing guardian onboarding.

1. `sdl_auth_legal_notice()` supplies `{version,digest,text}`. On explicit agreement use `sdl_auth_pa_registration_accept(p_token text,p_version text,p_digest text,p_accept boolean)` with true. Anonymous or authenticated. Returns `{schema_version:1,acceptance_token,expires_at}`. Receipts last up to 30 minutes or invitation expiry, with 10 per invitation per hour. Keep the receipt in memory.
2. Existing Auth email OTP and verify endpoints establish a verified session. The before-user-created hook admits the new path only with an unbound current receipt, live matching invitation and no existing identity. Never provision a second account. Do not interpret OTP success as appointment.
3. Authenticated `sdl_pa_invite_preview(p_token text)` returns `{schema_version:1,id,revision,expires_at,organization_id,name,role:"club_admin"}`. Show the club and full role. Require explicit acceptance.
4. Authenticated `sdl_pa_invite_accept(p_token text,p_revision int,p_acceptance text,p_name text)` takes the receipt secret. A new profile requires a nonblank name of 1–120 characters. Existing names remain unchanged. Returns `{schema_version:1,id,organization_id,status:"accepted",refresh_account:true}`. Profile, current notice receipt, membership, redemption and audit commit atomically. The issuer's active grant and original verified recipient scope are rechecked. Recipient acceptance does not require platform authority. Return to Sideline Diary and reload memberships to expose Club Admin and Create team.

## PA-03 platform reads

All lists return `{schema_version:1,items:[...],next_cursor:null|string}`. Limits default to 25 and allow 1–50. Pass the last next_cursor unchanged, reset it on filter changes and stop at null. UUID lists order by ID ascending. Search is literal case-insensitive substring with a 254-character cap. A successful empty page differs from an error. Fetch totals from overview independently of account discovery.

| Adapter | Public RPC with named inputs | Payload |
| --- | --- | --- |
| `overview()` | `sdl_pa_overview()` | `{schema_version:1,scope:"platform",as_of,active_clubs,active_teams,players,accounts,clubs_without_admin}` |
| `clubs({query,cursor,limit})` | `sdl_pa_clubs(p_query text,p_cursor uuid,p_limit int)` | Active clubs by name. Each item is a club summary below. |
| `club({organizationId,cursor,limit})` | `sdl_pa_club(p_org uuid,p_cursor uuid,p_limit int)` | Page plus `club` summary. Items are `{id,display_name,membership_status,active}` for current and historical admin rows. |
| `accounts({query,email,organizationId,cursor,limit})` | `sdl_pa_accounts(p_query text,p_email text,p_org uuid,p_cursor uuid,p_limit int)` | `{id,display_name,profile_status,active,admin_action}`. Name and exact email filters intersect. Email requires AAL2 and active club. No account emails returned. Action is grant, revoke, review or none. |
| `roles({userId,cursor,limit})` | `sdl_pa_roles(p_user uuid,p_cursor text,p_limit int)` | Page plus `user_id`. Items `{id,role,organization_id,club,team_id,team,status,active}`. Sort by opaque text ID in C order. |
| `invitations({organizationId,cursor,limit})` | `sdl_pa_invites(p_org uuid,p_cursor uuid,p_limit int)` | Page plus `organization_id`. Items `{id,revision,created_at,expires_at,own_invitation,email,status}`. Email is null without sensitive-write permission. Status is pending, accepted, expired, revoked or invalidated. |
| `activity({before,limit})` | `sdl_pa_activity(p_before bigint,p_limit int)` | `{id,occurred_at,action,actor,organization_id,target_id}`. IDs are descending decimal strings. Pass the cursor as before without converting to a JS number. |

Query, email, account-search organization, before and cursor default to null. Club summary is `{id,name,slug,status,active_teams,players,staff,administrators,onboarding}`. Onboarding is appointed, pending, needs_admin, review (active admin row with no usable administrator) or inactive.

- Active teams require an active club. Players count player profiles, including historical rows, by owning organization or globally. Accounts count profiles joined to nondeleted, nonanonymous Auth identities including suspended profiles. Active requires active profile, confirmed email and no current ban. Staff counts distinct active organization staff/admin accounts. Administrators counts the active admin subset. Clubs without an admin includes pending and review.
- Roles show independent assignment rows with raw status and effective active flag. Staff is an organization prerequisite. Manager and Coach require active team and organization membership. Guardian is a single verified-link indicator without children or family contacts. Platform grant status never implies the target session's AAL. Null scope fields are intentional.
- Activity delegates to `sdl_v5_audit_history(p_scope:'platform',p_id:null,p_before,p_limit)` and keeps its audit_access event. Only club creation, admin assignment/removal and PA invitation actions include organization and target IDs. Other targets, reasons, player IDs and secrets are omitted. Actor may be null. New read events can appear on a fresh first page.

## Recovery and evidence

Map 22023/22P02 to input correction, PGRST301 or 401 to sign-in, 42501/403 to scope reload and explicit step-up where appropriate, PT409 to refresh and manual review, PT410 to replacement by fresh issuance, PT429 to cooldown. Treat network errors and 5xx as uncertain. Read durable state before retrying. Never show raw database messages. No role change on failed acceptance.

Return PA-04 changes, tests, redacted screen evidence and blockers to SDL-000. PA-05 must use a dedicated platform operator and synthetic inbox. Keep the platform store independent and preserve guardian, club, stats, media and submission gates.
