# AUTH-01 hosted rollback rehearsal

Date: 2026-12-17. Owner explicitly approved rollback-only rehearsal on staging wvurolqbjhuckkkjiiiv. No permanent hosted migration or Auth configuration change authorized.

Source commit cf1fc634cb3799ee291fa4e44bb73c139ff137c9:
- guardian-onboarding.sql blob 9740d9366361ae1cba8e04cfa90495ec0cebd51a
- before-user-created.sql blob 1967bbbeb2cf14a504d6b8d05280e110dc20f8ab
- guardian-onboarding-rehearsal.sql blob 74523e689a47ebf9cc7d51ccf11ab9881d0eaa3b

Verified exact transaction wrappers and blob SHAs, removed only the outer transaction wrappers from the three files, then executed the combined candidate plus test DO block in one BEGIN/ROLLBACK transaction on hosted staging. Synthetic fixture batch sdlqa-20261127-131024-puohl0y. Returned AUTH01_HOSTED_ROLLBACK_REHEARSAL_PASSED. No SQL error reported. This is simulated authenticated SQL context, not signed HTTP or real provider acceptance.

Before and after identical: profiles 16, auth users 16, auth sessions 2, players 26, performance sessions 208, guardians 6, team memberships 11, invitations 0 (pending 0), pilot events 4, RBAC events 78, media 40, QA organizations 2. Candidate groups table and hook function absent after rollback; original authenticated legacy redemption grant restored. Counts are not a full database checksum; sequence counters can advance despite rollback.

Passed assertions in pinned rehearsal cover scoped issuance, cross-club denial and atomicity, token hash, uninvited/invited hook decisions, wrong recipient, expired/revoked/rotated tokens, resend cooldown, unverified email, preview with no app activation, required consent and exact player confirmation, successful multi-child activation, replay denial, consent receipt, unverified phone, existing dual-role retention and ACL denial of legacy redemption in candidate.

Remaining release gates: reconcile branch/hosted migration ledger and approve migration, approve versioned privacy/guardian notice (no production notice seeded), signed Auth Hook invocation and admin provisioning, verified Google identity linking/UID preservation, signed PostgREST authorization, session revocation/concurrent redemption, frontend cutover (old invite endpoints intentionally disabled by candidate), SMTP/OTP/recovery, browser cleanup. Do not enable Google provider or real-family onboarding solely on these SQL results. No media gate changes or production changes.
