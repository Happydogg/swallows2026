// SDL-004: display-only enrichment of already verified guardian players.
// The v5 roster authorizes the exact player/team mapping. Never guess from
// account-wide team membership or query raw team/roster tables.
export async function fetchGuardianTeamLabels(client, context, playerIds, {signal} = {}) {
  const labels = new Map();
  const pending = new Set(playerIds.filter(id => typeof id === 'string' && id));
  if (!pending.size || !context?.roles?.includes('guardian')) return labels;
  const teams = new Map((context.teams || []).filter(t =>
    t?.roles?.includes('guardian') && typeof t.name === 'string' && t.name
  ).map(t => [t.id, t]));
  if (!teams.size) return labels;
  const invalid = () => new Error('Invalid guardian roster response.');
  const aborted = () => { if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError'); };
  const limit = 200;
  let after = null;
  while (pending.size) {
    aborted();
    let request = client.rpc('sdl_v5_authorized_roster', {
      p_role: 'guardian', p_organization: null, p_team: null, p_after: after, p_limit: limit
    });
    if (signal && typeof request.abortSignal === 'function') request = request.abortSignal(signal);
    const {data, error} = await request;
    aborted();
    if (error || data?.version !== 1 || data.role !== 'guardian' ||
        !Array.isArray(data.rows) || data.rows.length > limit) throw invalid();
    let previous = after;
    for (const row of data.rows) {
      if (typeof row?.id !== 'string' || !row.id || (previous && row.id <= previous)) throw invalid();
      previous = row.id;
      if (!pending.has(row.id)) continue;
      pending.delete(row.id);
      if (!Array.isArray(row.team_ids) || typeof row.organization_id !== 'string') throw invalid();
      const names = [...new Set(row.team_ids.map(id => teams.get(id))
        .filter(t => t && t.organization_id === row.organization_id)
        .map(t => t.name))];
      if (names.length) labels.set(row.id, names.join(', '));
    }
    if (data.next_after === null) break;
    if (data.rows.length !== limit || typeof data.next_after !== 'string' ||
        data.next_after !== previous || data.next_after === after) throw invalid();
    after = data.next_after;
  }
  return labels;
}
