// Offline transport for the Gemini Home, Team and Settings UI.
const teamId = '01000000-0000-4000-8000-000000000001';
const bindingId = '01000000-0000-4000-8000-000000000002';
const serverTime = '2026-12-19T02:00:00+00:00';
const coverageEnd = '2027-06-17T01:00:00+00:00';
const eventFields = (id, title, allDay) => ({
  id, teamId, title, location: null, kind: 'default', allDay, sourceTimeZone: 'Asia/Hong_Kong',
  startsAt: null, endsAt: null, startDate: null, endDateExclusive: null,
});
const events = [
  {
    ...eventFields('01000000-0000-4000-8000-000000000003', 'Minor Practice', false),
    startsAt: '2026-12-19T03:00:00+00:00', endsAt: '2026-12-19T05:00:00+00:00',
  },
  {
    ...eventFields('01000000-0000-4000-8000-000000000004', 'Tournament', true),
    startDate: '2026-12-20', endDateExclusive: '2026-12-21',
  },
];
const states = new Set(['not_configured', 'syncing', 'ready', 'stale', 'unavailable', 'disconnected']);
const readEndpoints = ['sdl_calendar_home', 'sdl_calendar_team'];
const manageEndpoints = ['sdl_calendar_settings', 'sdl_calendar_configure', 'sdl_calendar_refresh'];

function error(status, code, message, details = null) {
  return { data: null, error: { code, message, details, hint: null }, status };
}

export function createCalendarFixture({ state = 'ready', access = 'manager' } = {}) {
  if (!states.has(state)) throw new TypeError('Unknown fixture state');
  let version = ['not_configured', 'syncing'].includes(state) ? 0 : 1;
  let currentBinding = ['not_configured', 'disconnected'].includes(state) ? null : bindingId;
  let refreshPending = false;
  let generation = 1;
  const requests = new Map();
  const canManage = ['manager', 'club_admin'].includes(access);
  return {
    teamId,
    bindingId,
    replaceSnapshot() { generation += 1; },
    async rpc(name, args = {}) {
      const managed = manageEndpoints.includes(name);
      if (!managed && !readEndpoints.includes(name)) return error(404, 'PGRST202', 'Calendar RPC unavailable');
      if (access === 'signed_out') return error(401, 'PT401', 'Active session required');
      if (name === 'sdl_calendar_home' && access === 'platform_admin' && args.p_team_ids == null) {
        return { data: { schemaVersion: 1, serverTime, teams: [], events: [], nextCursor: null }, error: null, status: 200 };
      }
      if (name === 'sdl_calendar_home' && args.p_team_ids?.length === 0) {
        return { data: { schemaVersion: 1, serverTime, teams: [], events: [], nextCursor: null }, error: null, status: 200 };
      }
      if (access === 'platform_admin' || (name !== 'sdl_calendar_home' && args.p_team !== teamId)
          || args.p_team_ids?.some(id => id !== teamId)) return error(403, '42501', 'Calendar team access denied');
      if (managed && !canManage) return error(403, '42501', 'Calendar team access denied');
      const mutate = ['sdl_calendar_configure', 'sdl_calendar_refresh'].includes(name);
      const requestKey = args.p_request_id;
      const requestSignature = JSON.stringify([
        name, args.p_team, args.p_binding, args.p_expected_version == null ? null : String(args.p_expected_version),
      ]);
      if (mutate && !requestKey) return error(400, 'PT400', 'Calendar request ID required');
      if (mutate && requests.has(requestKey)) {
        const saved = requests.get(requestKey);
        return requestSignature === saved.signature
          ? structuredClone(saved.response)
          : error(409, 'PT409', 'Calendar request ID already used');
      }
      if (name === 'sdl_calendar_configure') {
        if (String(args.p_expected_version) !== String(version)) return error(409, 'PT409', 'Calendar settings version changed');
        if (args.p_binding !== null && args.p_binding !== bindingId) return error(403, '42501', 'Calendar binding unavailable');
        if (state === 'not_configured' || currentBinding !== args.p_binding) {
          currentBinding = args.p_binding;
          version += 1;
          generation += 1;
          state = currentBinding === null ? 'disconnected' : 'syncing';
          refreshPending = false;
        }
      }
      if (name === 'sdl_calendar_refresh') {
        if (['not_configured', 'disconnected'].includes(state)) return error(409, 'PT409', 'Calendar is disconnected');
        if (refreshPending) return error(429, 'PT429', 'Calendar refresh cooldown',
          '{"retryAt":"2026-12-19T02:05:00+00:00"}');
        refreshPending = true;
      }
      const haveEvents = ['ready', 'stale'].includes(state);
      const team = {
        teamId, teamName: 'Swallows test', state,
        lastSuccessfulAt: haveEvents ? '2026-12-19T01:00:00+00:00' : null,
        coverageEnd: haveEvents ? coverageEnd : null, refreshInProgress: refreshPending || state === 'syncing',
      };
      const data = { schemaVersion: 1, serverTime, teams: [team], events: [], nextCursor: null };
      if (name === 'sdl_calendar_home' && haveEvents) data.events = events.slice(0, 3);
      if (name === 'sdl_calendar_team') {
        const limit = args.p_limit === undefined ? 25 : args.p_limit;
        if (!Number.isInteger(limit) || limit < 1 || limit > 50) return error(400, 'PT400', 'Invalid Calendar page size');
        if (args.p_cursor && args.p_cursor !== `fixture-page-${generation}`) {
          return error(409, 'PT409', 'Calendar snapshot replaced');
        }
        if (haveEvents) {
          const offset = args.p_cursor ? 1 : 0;
          data.events = events.slice(offset, offset + limit);
          if (offset + limit < events.length) data.nextCursor = `fixture-page-${generation}`;
        }
      }
      if (managed) Object.assign(data, {
        version: String(version),
        bindingId: currentBinding,
        lastAttemptAt: team.lastSuccessfulAt, lastSuccessfulAt: team.lastSuccessfulAt,
        cooldownSeconds: 300, retryAt: refreshPending ? '2026-12-19T02:05:00+00:00' : null,
        bindingChoices: [{ id: bindingId, label: 'Swallows test' }],
      });
      const response = { data: structuredClone(data), error: null, status: 200 };
      if (mutate) requests.set(requestKey, { signature: requestSignature, response: structuredClone(response) });
      return response;
    },
  };
}
