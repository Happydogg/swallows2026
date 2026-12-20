# SDL-004B Gemini backend contract v1

This is the integration contract for all six P0 capabilities and both P1 capabilities on `task/sdl-004b-p0-jersey-rbac`. Use the [synthetic JSON fixtures](gemini-v1-fixtures.json) for integration without hosted access. The [staging runbook](STAGING-BUNDLE.md) lists activation dependencies.

## Identity and scope

Use `athlete_id` as the Family selection key. Each club has its own `player_id` for that athlete. A team assignment belongs to a player and a team. A single player can have several simultaneous assignments. Maintain selected Family or staff scope when switching roles, and clear cached rows and pending requests when switching account. Family history never uses a staff role to add records. Keep existing assignments and aliases on legacy data. Keep legacy CSV disabled.

Below, parameters with a default are optional. `void` RPCs return null on success. Validate identifiers as UUIDs unless described otherwise. Authenticated RPCs use the active user's token. Handle 401 by renewing sign-in, 42501/403 by clearing inaccessible data, 22023/400 by correcting input, and PT409/409 by refreshing the scope and showing the applicable conflict. Registration may also return 23505 for a jersey conflict. A denied operation must never appear successful.

## Identity, enrollment and roster

| Endpoint and parameters | Scope, result and behavior |
| --- | --- |
| `sdl_v5_account_context()` | Active account. Returns `{version,user_id,roles,organizations,teams,direct_memberships,platform}` for navigation through the existing account service. The server still authorizes each selected action. |
| `sdl_v5_authorized_roster(p_role,p_organization,p_team=null,p_after=null,p_limit=100)` | Request an authorized role and club. Managers require a team. Returns `{version,role,rows,next_after}`, with rows `{id,organization_id,team_ids,preferred_name,jersey,position,throws,bats,scope_actions}`. `id` is the club player. Select a team to see authoritative jersey and position. Page by the returned UUID, up to 200 per page. |
| `sdl_v5_register_player(p_team,p_name,p_jersey,p_request,p_reason)` | Authorized roster actor. Returns the new club player UUID. Registration creates a new athlete identity. Keep the same request UUID and payload for exact retries. Use the additional-enrollment flow for a known athlete. |
| `sdl_v5_request_additional_club(p_source_player,p_source_team,p_destination_team,p_name)` | Verified guardian on an active, eligible source assignment. Use an exact destination team already provided to the family. Returns an opaque request UUID valid for seven days. Deliver privately to the destination Club Admin. |
| `sdl_v5_review_additional_club(p_request)` | Independent destination Club Admin. Returns `{team_id,preferred_name,expires_at}`. The payload has no source-club private data. |
| `sdl_v5_approve_additional_club(p_request,p_jersey,p_reason)` | Same destination rule. Returns the destination player UUID for the existing athlete. First assignment and fresh consent scope are created. The source enrollment, assignments and consent remain active. Closed, stale or conflicting requests are rejected. |
| `sdl_v5_revoke_additional_club(p_request)` | Requesting guardian. Returns void. |
| `sdl_v5_set_roster(p_player,p_team,p_add,p_reason)` | Existing roster ACL. Returns void. Managers cannot bypass approved team discovery or movement rules. Use the jersey endpoint below for an explicit new assignment number. |
| `sdl_v5_request_transfer(p_player,p_from,p_to,p_reason)`, `sdl_v5_approve_transfer(p_request,p_as,p_jersey,p_reason)` | Existing transfer actors. Request returns UUID. `p_as` is `guardian` or `destination`. Boolean approval result indicates whether movement completed. Cross-club movement ends the source enrollment after required approval. A same-club transfer closes the source assignment, carries jersey and position, and starts the destination team review independently. |

Use [accountContextService](../../../js/accountContextService.js), [managedRosterAdminService](../../../js/managedRosterAdminService.js) and [ManagedRoster](../../../components/ManagedRoster.js). The guardian shares the new enrollment request UUID. There is no public athlete or request directory.

## Jersey, position and independent profile review

| Endpoint and parameters | Scope and result |
| --- | --- |
| `sdl_004_pilot_baseball_profile(p_player)` | Existing profile read scope. Returns club snapshot/status and selected team fields only when there is one active team. Includes top-level `{player_id,team_id,preferred_name,bats,throws,jersey,position,club_profile,club_approved,team_profile,team_approved,approved,team_selection_required,jersey_requires_team_review}`. |
| `sdl_004_pilot_team_baseball_profile(p_player,p_team)` or GET `/v2/players/{player}/baseball-profile?team_id={team}` | Authorized exact-team staff or guardian. Same response fields. In this view `approved` means both scopes are valid. The roster and team preview use the same assignment. |
| `sdl_v5_set_team_jersey(p_player,p_team,p_jersey,p_expected,p_reason)` | Existing exact-team roster write scope. Void. Keep jersey as one or two digits in a string. An edit sends exact prior text. Send null expected for a permitted new assignment. `07` and `7` conflict on the same active team. |
| `sdl_v5_set_team_profile(p_player,p_team,p_jersey,p_position,p_expected_jersey,p_expected_position,p_reason)` | Same scope. Void. Send both exact prior values on edit. Null position clears the field. Both expected values null request a permitted new assignment. |
| `sdl_v5_review_club_profile(p_player,p_approved,p_expected)` | Existing assigned coach scope. Void. Approve the exact `club_profile={preferred_name,throws,bats}` snapshot. Revoke with false and null. |
| `sdl_v5_review_team_profile(p_player,p_team,p_approved,p_expected)` | Existing exact-team coach scope. Void. Approve the exact `team_profile={assignment_id,jersey,position}` snapshot. Revoke with false and null. |
| `sdl_v5_edit_profile(p_player,p_fields,p_expected,p_reason,p_case=null)` | Existing audited edit permissions. Use the club fields and matching expected values for routine club edits. Use the explicit team endpoint for jersey/position. Legacy mixed edits need an unambiguous team. |
| `sdl_004_pilot_approve_profile(p_player,p_approved)` | Legacy assigned-coach compatibility. One active team reviews club and team together. Several active teams review the club only. New screens use the explicit scoped review endpoints. |

Use [PilotWorkspace](../../../components/PilotWorkspace.js) and [pilotWorkflowService](../../../js/pilotWorkflowService.js) for existing profile views. `jersey_requires_team_review` remains false for legacy clients. Use `team_selection_required` to prompt for a team, then `team_approved` for its review. A Team A edit invalidates only Team A approval. A club edit invalidates only club approval. Clubhouse presentation requires both approvals and existing sharing/consent checks.

## Official performance and existing consent

| Endpoint and parameters | Scope and result |
| --- | --- |
| `sdl_004_pilot_workspace()` | Existing authorized workspace data. Use `protocols[{id,label,metric,unit}]` for selectable measurement protocols. |
| `sdl_004_pilot_submit_team_performance(p_team,p_player,p_protocol,p_value,p_date,p_evidence,p_key,p_official=false,p_video=null,p_supersedes=null)` | Verified guardian submits pending measurements on the selected team. Official entry requires independent server-authorized scope for the exact team. Response `{id,status,revision}`. Keep `p_key` for exact retries. Existing `sdl_004_pilot_submit_performance` without team is compatibility for an unambiguous assignment only. |
| `sdl_004_pilot_performance(p_player=null,p_team=null,p_status='all')` | Existing authorized player view or exact-team queue. Returns an array of up to 100 records. Each has `id,player_id,team_id,preferred_name,protocol_id,protocol_label,unit,value,measurement_date,status,source_kind,revision,evidence,review_note,supersedes,superseded_by,can_review,history`. No paging in this review queue contract. Family timeline uses the versioned history RPC. |
| `sdl_004_pilot_review_performance(p_id,p_decision,p_note,p_revision)` | Independent coach for the originating team. Decisions `approved`, `rejected`, `correction_requested`. Void. Refresh after a stale revision conflict. |
| `sdl_v5_correct_official(p_prior,p_protocol,p_value,p_date,p_evidence,p_request,p_reason,p_video=null)` | Authorized original team scope. Returns `{id,status,revision}`. Derives the team from the target. An unreviewed parent record is denied. |
| `sdl_004_set_statistic_consent(p_enrollment,p_generation,p_roster,p_metrics,p_policy_version)` | Existing verified guardian enrollment scope. Void. Send explicit roster sharing and selected metric IDs with the existing policy and exact generation. Consent applies independently per club. |

Worker clients can also POST `/v2/players/{player}/performance` with `{team_id,protocol_id,value,unit,date,evidence,request_key,official,video_id?,supersedes?}` and receive the same write receipt. Use GET `/v2/performance/review?team_id={team}&status=pending` for `{items}` and POST `/v2/performance/{id}/review` with `{decision,note,revision}` for `{updated:true}`. Official corrections use the dedicated RPC above.

Use [performanceService](../../../js/performanceService.js) and [PerformanceWorkspace](../../../components/PerformanceWorkspace.js). Preserve the existing program's consent, independent review and measurement validation. Historical team attribution requires a recorded source. Some old measurements remain unattributed.

## Family history v1

- `sdl_v5_guardian_athletes(p_after uuid=null,p_limit integer=20)` returns `{version:1,items:[{athlete_id,preferred_name}],next_after}`. An active verified guardian gets one item per athlete, ordered by UUID. The display name comes from an authorized club profile where available and may be null. Page with the returned `next_after`. Start again on account change.
- `sdl_v5_guardian_athlete_history(p_athlete uuid,p_club uuid=null,p_team uuid=null,p_from date=null,p_to date=null,p_types text[]=null,p_cursor jsonb=null,p_limit integer=30)` returns `{version:1,athlete_id,items,next_cursor}`. Both page limits allow 1–50. A live verified relationship to the selected athlete is required on every request.
- Each item has `{kind,id,date,occurred_at,player_id,organization_id,club_name,team_id,team_name,season_id,data}`. `id` is the original row UUID within its kind. Key UI items by `kind:id`. Display the returned provenance and preserve null. Club/team names are current labels for recorded IDs. Use `date` for chronology. Timestamps are UTC for date grouping. Membership/enrollment rows use the start date with end dates in `data`.
- `p_types` accepts the kinds below. Club and team IDs filter source context. Team-filtered video requires an authorized publication in that team. The asset's originating team stays unknown, and publication context is in `data.shared_team_id`. Team filtering omits unaffiliated rows. When a local team restriction applies, records with unknown team provenance in that club are withheld. Date bounds are inclusive. The source has no reliable season assignment, so `season_id` is null and no season filter is offered in v1.
- Results sort descending by `(date,kind,id)`. Send `next_cursor` back unchanged with the same filters. Clear it when filters change. Null marks the last page. Refetch from the first page for new changes. Authorization is rechecked so removed data can disappear between pages. Keep this data in the signed-in Family view and clear it on sign-out or a permission failure.

| Kind | Data |
| --- | --- |
| `enrollment` | `{status,started_at,ended_at}`. Club player ID may be null on unlinked legacy enrollment. |
| `membership` | `{status,start_date,end_date,jersey,position}`. Closed assignments retain recorded values. |
| `official` | `{metric,value,protocol_id,unit,session_id,submission_id,enrollment_id,approved_at,invalidated_at,status}`. Status is `official`, `historical` (prior enrollment generation or ended enrollment), `invalidated` or `superseded`. Only `official` is a current official result. Invalidated and superseded items retain their provenance with a null value. |
| `parent` | `{status,protocol_id,metric,unit,value,submitted_at,submitted_by_you,reviewed_at,revision,session_id,enrollment_id,supersedes,superseded_by}`. Approved submissions may also produce an official item. Use the explicit submission/session link when showing progression, so the same measurement is counted once. |
| `growth` | `{height_cm,weight_kg,revision,recorded_role}`. Values come from the latest eligible session state. |
| `measurement` | `{metrics,status:"unattested"}`. Remaining recorded session metrics, including control exit velocity and attack angle when available. Any metric represented by a valid linked official record is omitted here. |
| `video` | `{category,status,source_kind,enrollment_id,date_source:"submitted_at",recording_date:null,private_playback,shared_team_id}`. Use `occurred_at` as submission time. |

Official and parent items can include `evidence_video_id`, `evidence_private_playback` and `evidence_shared_team_id` when the existing authorization permits playback. No approved guardian path reads the separate legacy biomechanics video table. Existing eligible session metrics and authorized evidence links remain available. Use [ParentHome](../../../components/ParentHome.js), [dashboard selection](../../../utils/dashboardUtils.js) and [useSubmissionWorkspace](../../../composables/useSubmissionWorkspace.js). Current per-player views can remain for their original use cases.

### Existing private media endpoints

| Endpoint | Scope and response |
| --- | --- |
| GET `/v2/submissions/{id}/playback` | Private playable submission including eligible pending videos. Use when `private_playback=true`. Returns the existing authorized media stream. |
| GET `/v2/media/{id}/shared-playback?team_id={team}` | Use the returned `shared_team_id`. Current team publication, eligibility and consent required. Returns the existing authorized stream. |
| GET `/v2/media/{id}/shared-download?team_id={team}` | Existing exact-team download route. Request authorization afresh for a download. Returns attachment on success. Only the download endpoint can authorize delivery. |
| GET/POST `/v2/media/consent?player_id={player}` | Existing guardian consent read or `{generation,accept,policy_version}` decision. Accept uses `sdl004-clubhouse-view-download-v2`. Withdrawal uses null policy version. Existing response includes `player_id,organization_name,enrollment_id,generation,policy_version,active,accepted_at,can_accept,history`. |
| POST `/v2/media/{id}/publish` or `/unpublish` with `{team_id}` | Existing publication controls. Returns `{updated:true,published:boolean}`. Preserve reviewer independence, current assignment, approved single subject and consent checks. |

Use [privateMediaService](../../../js/privateMediaService.js) for existing payload and binary handling. Keep auth and URLs transient. Treat media authorization failures as an instruction to refresh this item. Staging private playback currently applies the synthetic fixture and active enrollment gate, and private download remains disabled there. Prior-enrollment videos covered by that gate stay unavailable. Expanding historical playback or exposing legacy biomechanics videos requires a separate authorized policy change.
