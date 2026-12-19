# CAL-02/03 staging release and rollback

This candidate uses backend baseline `e4bdfcfffa2df1aa5d1ca1dec249cd2b43e868ec` from the PA-02/03 lineage. The staging tip reviewed for ancestry was `c8148ae469881185cd1d0b94af69675fc3040f85`, an ancestor of the baseline. The UX Live tip inspected was `eab1025932364b3a36b46f30efd6b4012d1c3a4e`. Its later UI commits were excluded. The local PGlite baseline models the reviewed v5 discovery, session, roles and team settings. It does not certify the hosted migration ledger.

## Verify locally

```powershell
npm ci --ignore-scripts
npm ci --ignore-scripts --prefix backend/worker
npm run check:worker
npm test
npm run build:staging
```

The Calendar tests use mocked Google responses and a disposable database. For the isolated suite run `node --test tests/calendarSql.test.mjs tests/calendarSync.test.mjs`. Review the [frontend API contract](./API.md) and run the fixture through the Home, Team and Settings clients before enabling the feature.

## Owner-approved staging release

1. Confirm the target project is `wvurolqbjhuckkkjiiiv`. Back up its migration ledger and compare it with the reviewed SDL staging ledger and the PA-02/03 migrations. Run [Calendar preflight](../../backend/release/calendar/preflight.sql). Require all five checks to pass. The preflight checks the actual PA staging ledger entries and compares the reviewed v5 helper and PA function bodies. The PA source filenames are not hosted ledger IDs. Stop on drift or missing PA dependencies. Resolve those under their release plans before applying Calendar.
2. Approve the Calendar migration `20261219090300_sdl004_calendar.sql` explicitly. Apply only that migration using the established staging release and ledger procedure. Run [postflight](../../backend/release/calendar/postflight.sql). Verify a fixture manager can read Settings, a guardian can read only the right Team, and a platform-only account cannot read the team's schedule.
3. In the approved staging maintenance session, register only the verified synthetic calendar against its verified staging team. Supply the real values privately and keep the provider ID out of the frontend configuration. Run an insert equivalent to the template below using bound parameters.

```sql
insert into sdl_calendar.bindings(team_id, provider_calendar, label, approved)
values ($1::uuid, $2::text, 'Swallows test', true);
```

4. As the staging club admin or exact team manager, call Settings and Configure using the opaque binding ID and current version. Keep hosted dispatch disabled until the staging identity and endpoint are approved.

## Hosted candidate and owner setup

The candidate runs on private Cloud Run in `swallows-datalab`. The runner is compatible with an injected keyless IAM provider, but the existing Supabase Edge Functions setup has no verified Google workload assertion or metadata identity. Cloud Run's attached workload identity supplies the IAM bearer through the metadata service. The worker uses IAM Credentials to impersonate the verified Calendar service account with only `calendar.events.readonly` and a ten-minute lifetime. Calendar receives only that scoped token. The Supabase staging credential is a separate server-only secret. [Cloud Run service identity](https://docs.cloud.google.com/run/docs/configuring/services/service-identity) · [Google IAM credential generation](https://docs.cloud.google.com/iam/docs/reference/credentials/rest/v1/projects.serviceAccounts/generateAccessToken) · [Supabase API keys](https://supabase.com/docs/guides/api/api-keys)

Run the following only after approval for services, IAM and spend. Substitute owner-approved names for all uppercase placeholders. Use two existing dedicated principals where available.

1. Verify Cloud Run, Cloud Build, Artifact Registry, Secret Manager, Cloud Scheduler, IAM Credentials and Calendar APIs are enabled or explicitly approved. Choose one region. Give `RUNTIME_SA` the `roles/iam.serviceAccountTokenCreator` role on **only** `sdl-calendar-reader@swallows-datalab.iam.gserviceaccount.com`. Keep the Calendar share at reader. Never attach a developer's user credentials.
2. In Google Secret Manager, store the approved staging `sb_secret_` key in `STAGING_KEY_SECRET`. Grant `RUNTIME_SA` `roles/secretmanager.secretAccessor` on that secret only. Select a numbered `SECRET_VERSION` for deployment. Keep the secret value out of CLI arguments, shell history and repository files.
3. Build the reviewed source and deploy with invocation IAM enforced. Run the commands in a staging release environment and record the deployed revision and build digest.

```text
gcloud run deploy SDL_CALENDAR_SERVICE --project=swallows-datalab --region=REGION --source=backend/calendar --service-account=RUNTIME_SA --no-allow-unauthenticated --invoker-iam-check --timeout=150 --set-env-vars=CALENDAR_STAGING_CONFIRMATION=wvurolqbjhuckkkjiiiv,CALENDAR_DISPATCH_ENABLED=false,CALENDAR_SCHEDULE_ENABLED=false --set-secrets=CALENDAR_SUPABASE_SECRET_KEY=STAGING_KEY_SECRET:SECRET_VERSION
gcloud run services add-iam-policy-binding SDL_CALENDAR_SERVICE --project=swallows-datalab --region=REGION --member=serviceAccount:SCHEDULER_SA --role=roles/run.invoker
```

4. Verify there is no public Invoker grant. Use an authorized private caller to confirm that the disabled `POST /dispatch` returns 503. Once approved for one smoke run, set `CALENDAR_DISPATCH_ENABLED=true` and leave `CALENDAR_SCHEDULE_ENABLED=false`. Invoke `POST /dispatch` with a Cloud Run OIDC token for the service URL. Check the queued synthetic binding through the authenticated Team RPC. Confirm the effective Google role is reader, and that the known Calendar event is present. Record provider status outcomes and database test results without logging tokens or event payloads.
5. After schedule approval, enable `CALENDAR_SCHEDULE_ENABLED=true` and create the minute dispatcher below. Set `SERVICE_URL` to the Cloud Run HTTPS base URL without a trailing slash. The authenticated minute tick claims manual and retry work independently of daily snapshots. The runner enqueues each scheduled slot once per connection, with 15 minutes of catch-up. The three UTC snapshot slots are 06:00, 14:00, and 22:00. They correspond to 14:00, 22:00, and 06:00 the following day in Hong Kong.

```text
gcloud scheduler jobs create http SDL_CALENDAR_DISPATCH --project=swallows-datalab --location=REGION --schedule="* * * * *" --time-zone=Etc/UTC --uri=SERVICE_URL/dispatch --http-method=POST --oidc-service-account-email=SCHEDULER_SA --oidc-token-audience=SERVICE_URL --attempt-deadline=150s
```

The private endpoint processes one job per dispatch. Manual refresh normally starts on a following tick when there is no backlog. Each attempt has a three-minute lease; temporary failures retry after one and then five minutes, at most three attempts. Keep the scheduler paused until the owner approves hosted CAL-06, and enable it only for the acceptance run or approved staging operation. [Cloud Scheduler authenticated HTTP targets](https://docs.cloud.google.com/scheduler/docs/http-target-auth)

## Rollback

1. Pause the Calendar Scheduler job and disable both dispatch environment flags. Verify `POST /dispatch` returns 503 to the invoker and wait for active requests to finish. Roll back the Calendar UI handoff if it was enabled.
2. With staging owner approval, run [rollback.sql](../../backend/release/calendar/rollback.sql). It revokes Calendar RPC grants, invalidates outstanding leases and cursors, and leaves the private snapshots, bindings and audit records available to the owner. Verify the authenticated and job roles can no longer execute their Calendar RPCs.
3. Review any failed or outstanding work before an approved forward fix. To resume, restore the exact grants from the Calendar migration, review the bindings and enqueue fresh snapshots before reenabling the schedule. Keep migration history intact; a destructive schema removal requires a separate approved retention and migration plan.
