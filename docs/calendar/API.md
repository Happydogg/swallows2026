# SDL Calendar v1 API for Gemini

Use the existing authenticated Supabase client. Team IDs come from account discovery for club admins, team managers, coaches and guardians. Platform administration alone grants no Calendar access. All times represent instants with explicit offsets. Render timed events in `sourceTimeZone`; render all-day dates as calendar dates with an exclusive end.

| RPC | Arguments | Returns |
| --- | --- | --- |
| `sdl_calendar_home` | `p_team_ids` optional UUID array, up to 50 | Next three events across the requested or entitled teams. Repeated team IDs are deduplicated. An empty array returns no teams. Out-of-scope IDs fail the request. |
| `sdl_calendar_team` | `p_team` UUID, `p_cursor` optional string, `p_limit` optional integer 1–50, default 25 | Chronological ongoing and upcoming events within coverage. Pass the returned cursor unchanged with the same team. On 409 restart at page one. |
| `sdl_calendar_settings` | `p_team` UUID | Team settings. Club admin or exact team manager only. |
| `sdl_calendar_configure` | `p_team` UUID, `p_binding` approved opaque UUID or null, `p_expected_version` decimal string, `p_request_id` UUID | Settings after connecting or disconnecting. Pass the version string unchanged. On 409 reload settings before submitting a new mutation. |
| `sdl_calendar_refresh` | `p_team` UUID, `p_request_id` UUID | Settings after queueing or coalescing a refresh. Poll Team or Settings for progress. |

Generate a fresh request UUID per intent and reuse it for a network retry of that same intent. On 401 take the existing sign-in path. On 403 remove inaccessible data and rediscover team access. On 429 read `retryAt` from the parsed PostgREST `error.details` JSON and allow retry after that time. Invalid arguments return 400. A rejected session can return a gateway 401 before it reaches the RPC.

## Home and Team response

```json
{
  "schemaVersion": 1,
  "serverTime": "2026-12-19T02:00:00+00:00",
  "teams": [
    {
      "teamId": "01000000-0000-4000-8000-000000000001",
      "teamName": "Swallows test",
      "state": "ready",
      "lastSuccessfulAt": "2026-12-19T01:00:00+00:00",
      "coverageEnd": "2027-06-17T01:00:00+00:00",
      "refreshInProgress": false
    }
  ],
  "events": [
    {
      "id": "01000000-0000-4000-8000-000000000003",
      "teamId": "01000000-0000-4000-8000-000000000001",
      "title": "Minor Practice",
      "location": null,
      "kind": "default",
      "allDay": false,
      "sourceTimeZone": "Asia/Hong_Kong",
      "startsAt": "2026-12-19T03:00:00+00:00",
      "endsAt": "2026-12-19T05:00:00+00:00",
      "startDate": null,
      "endDateExclusive": null
    },
    {
      "id": "01000000-0000-4000-8000-000000000004",
      "teamId": "01000000-0000-4000-8000-000000000001",
      "title": "Tournament",
      "location": null,
      "kind": "default",
      "allDay": true,
      "sourceTimeZone": "Asia/Hong_Kong",
      "startsAt": null,
      "endsAt": null,
      "startDate": "2026-12-20",
      "endDateExclusive": "2026-12-21"
    }
  ],
  "nextCursor": null
}
```

## Settings, Configure and Refresh response

```json
{
  "schemaVersion": 1,
  "serverTime": "2026-12-19T02:00:00+00:00",
  "teams": [
    {
      "teamId": "01000000-0000-4000-8000-000000000001",
      "teamName": "Swallows test",
      "state": "ready",
      "lastSuccessfulAt": "2026-12-19T01:00:00+00:00",
      "coverageEnd": "2027-06-17T01:00:00+00:00",
      "refreshInProgress": true
    }
  ],
  "events": [],
  "nextCursor": null,
  "bindingId": "01000000-0000-4000-8000-000000000002",
  "bindingChoices": [{"id": "01000000-0000-4000-8000-000000000002", "label": "Swallows test"}],
  "version": "1",
  "lastAttemptAt": "2026-12-19T01:00:00+00:00",
  "lastSuccessfulAt": "2026-12-19T01:00:00+00:00",
  "cooldownSeconds": 300,
  "retryAt": "2026-12-19T02:05:00+00:00"
}
```

429 body example:

```json
{
  "code": "PT429",
  "message": "Calendar refresh cooldown",
  "details": "{\"retryAt\":\"2026-12-19T02:05:00+00:00\"}",
  "hint": null
}
```

`not_configured` means no connection exists. `syncing` means the first job is queued or running. `ready` means a fresh snapshot is visible. `stale` means the last good snapshot is still visible after a failed attempt or after nine hours. `unavailable` means there is no usable snapshot, the last good snapshot is at least 24 hours old, or reader access was lost. `disconnected` means the connection was removed or its binding revoked. `refreshInProgress` covers queued, leased and retry-waiting jobs. Some states can legitimately contain zero events.

Treat title and location as plain text. Provider identifiers and raw Google descriptions, attendees, emails, links, and credentials are outside the UI contract.

Use the [offline fixture adapter](./fixture.mjs) wherever the UI normally invokes `supabase.rpc(name, args)`. The adapter is for UI development with synthetic data.
