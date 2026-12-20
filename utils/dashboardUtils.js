// Explicit projections only: no legal names, family contact, DOB or registrations.
export const CLUBHOUSE_ROSTER_FIELDS=Object.freeze(['id','team_id','team_name','preferred_name','jersey','position','throws','bats']);
export const CLUBHOUSE_LEADERBOARD_FIELDS=Object.freeze(['id','player_id','team_id','team_name','metric','preferred_name','jersey','value','unit','rank','recorded_at','protocol_id','protocol_label','distance_m']);

export function filterLinkedPlayers(players, guardianLinks) {
  const linked=new Set((guardianLinks||[]).filter(g=>g?.status==='verified'&&g?.athlete_id).map(g=>g.athlete_id));
  return (players||[]).filter(p=>p?.athlete_id&&linked.has(p.athlete_id));
}

export function groupMyPlayers(players, guardianLinks, workspace=[], guardianAthletes=[]) {
  const linked=new Set((guardianLinks||[]).filter(g=>g?.status==='verified'&&g?.athlete_id).map(g=>g.athlete_id));
  const groups=new Map();
  // Seed from authoritative permanent athlete_id list when available (one entry per athlete across clubs).
  for(const a of (guardianAthletes||[])) {
    if(!a?.athlete_id)continue;
    if(linked.size && !linked.has(a.athlete_id))continue;
    if(!groups.has(a.athlete_id))groups.set(a.athlete_id,{
      athlete_id:a.athlete_id,
      name:a.preferred_name||'My player',
      profiles:[],
      memberships:[]
    });
  }
  for(const p of (players||[])) {
    if(!p?.athlete_id||!linked.has(p.athlete_id))continue;
    if(!groups.has(p.athlete_id))groups.set(p.athlete_id,{athlete_id:p.athlete_id,name:p.preferred_name||'My player',profiles:[],memberships:[]});
    const card=groups.get(p.athlete_id);
    if(card.name==='My player'&&p.preferred_name)card.name=p.preferred_name;
    const clubLabel=p.club_name||workspace.find(w=>w.id===p.id&&w.is_guardian)?.organization_name||'Club profile';
    if(!card.profiles.some(row=>row.id===p.id))card.profiles.push({
      clubLabel,
      organization_id:p.organization_id||workspace.find(w=>w.id===p.id&&w.is_guardian)?.organization_id||null,
      id:p.id,
      athlete_id:p.athlete_id,
      name:p.preferred_name||'My player',
      jersey:p.jersey!=null&&String(p.jersey).trim()!==''?String(p.jersey).trim():'--',
      position:p.position||'Not set',
      throws:p.throws||'--',
      bats:p.bats||'--',
      team_id:p.team_id||null,
      team_name:p.team_name||null,
      photo_url:p.photo_url||''
    });
    for(const w of workspace.filter(w=>w.id===p.id&&w.is_guardian)) {
      if(!card.memberships.some(m=>m.organization_id===w.organization_id&&m.team_id===w.team_id))card.memberships.push({
        player_id:p.id,
        organization_id:w.organization_id,
        organization_name:w.organization_name||'Organization',
        team_id:w.team_id,
        team_name:w.team_name||'No active team',
        jersey:w.jersey!=null?String(w.jersey):null,
        position:w.position||null
      });
    }
    if(p.team_id&&!card.memberships.some(m=>m.player_id===p.id&&m.team_id===p.team_id)) {
      card.memberships.push({
        player_id:p.id,
        organization_id:p.organization_id||null,
        organization_name:clubLabel,
        team_id:p.team_id,
        team_name:p.team_name||'Team',
        jersey:p.jersey!=null&&String(p.jersey).trim()!==''?String(p.jersey).trim():null,
        position:p.position||null
      });
    }
  }
  return [...groups.values()];
}

// V1 History progression helper: deduplicates approved parent submissions that also produced
// an official record (via explicit submission_id or session_id link) so the same measurement is counted once.
export function deduplicateHistoryMeasurements(items=[]) {
  if(!Array.isArray(items))return [];
  const linkedSubmissionIds=new Set();
  const linkedSessionMetricKeys=new Set();
  for(const item of items) {
    if(item?.kind!=='official')continue;
    if(item.data?.submission_id)linkedSubmissionIds.add(item.data.submission_id);
    if(item.data?.session_id&&item.data?.metric) {
      linkedSessionMetricKeys.add(`${item.data.session_id}:${item.data.metric}`);
    }
  }
  const result=[];
  for(const item of items) {
    if(!item||!item.kind||!item.id)continue;
    if(item.kind==='parent') {
      const sameSub=linkedSubmissionIds.has(item.id);
      const sameSession=item.data?.session_id&&item.data?.metric&&linkedSessionMetricKeys.has(`${item.data.session_id}:${item.data.metric}`);
      if(item.data?.status==='approved'&&(sameSub||sameSession))continue;
    }
    if(item.kind==='official'||item.kind==='parent'||item.kind==='measurement') {
      result.push(item);
    }
  }
  return result;
}

export function coachTeams(roster,workspace=[]) {
  const teams=new Map();
  for(const p of [...(roster||[]),...(workspace||[]).filter(p=>p.is_coach)])if(p.team_id)teams.set(p.team_id,{id:p.team_id,name:p.team_name||'Team'});
  return [...teams.values()];
}

export function projectClubhouseRoster(items=[], teamId='') {
  if(!Array.isArray(items))return [];
  const result=[];
  for(const row of items) {
    if(!row||typeof row!=='object'||!row.id||!row.team_id)continue;
    if(teamId&&row.team_id!==teamId)continue;
    if(row.clubhouse_visible===false||row.consent_active===false||row.approved===false)continue;
    result.push({
      id:String(row.id),
      team_id:String(row.team_id),
      team_name:typeof row.team_name==='string'&&row.team_name.trim()?row.team_name.trim():'Team',
      preferred_name:typeof row.preferred_name==='string'&&row.preferred_name.trim()?row.preferred_name.trim():'Team player',
      jersey:row.jersey!=null&&String(row.jersey).trim()!==''?String(row.jersey).trim():'--',
      position:typeof row.position==='string'&&row.position.trim()?row.position.trim():'Not set',
      throws:typeof row.throws==='string'&&row.throws.trim()?row.throws.trim():'--',
      bats:typeof row.bats==='string'&&row.bats.trim()?row.bats.trim():'--'
    });
  }
  return result;
}

export function projectClubhouseLeaderboard(items=[], teamId='') {
  if(!Array.isArray(items))return [];
  const allowedMetrics=new Set(['exit_velo','throwing_velo','broad_jump','sprint_time']);
  const result=[];
  for(const row of items) {
    if(!row||typeof row!=='object'||!row.team_id||!allowedMetrics.has(row.metric))continue;
    if(teamId&&row.team_id!==teamId)continue;
    if(row.clubhouse_visible===false||row.consent_active===false||row.approved===false)continue;
    const numericValue=Number(row.value);
    if(!Number.isFinite(numericValue)||numericValue<=0)continue;
    result.push({
      id:String(row.id||`${row.team_id}:${row.metric}:${row.player_id||row.preferred_name||result.length}`),
      player_id:row.player_id?String(row.player_id):'',
      team_id:String(row.team_id),
      team_name:typeof row.team_name==='string'&&row.team_name.trim()?row.team_name.trim():'Team',
      metric:row.metric,
      preferred_name:typeof row.preferred_name==='string'&&row.preferred_name.trim()?row.preferred_name.trim():'Team player',
      jersey:row.jersey!=null&&String(row.jersey).trim()!==''?String(row.jersey).trim():'--',
      value:numericValue,
      unit:typeof row.unit==='string'&&row.unit.trim()?row.unit.trim():(row.metric==='sprint_time'?'s':row.metric==='broad_jump'?'cm':'km/h'),
      rank:Number.isInteger(row.rank)&&row.rank>0?row.rank:null,
      ...(typeof row.protocol_id==='string'?{protocol_id:row.protocol_id,protocol_label:typeof row.protocol_label==='string'?row.protocol_label:'',distance_m:row.distance_m==null?null:Number(row.distance_m)}:{}),
      recorded_at:typeof row.recorded_at==='string'?row.recorded_at:''
    });
  }
  return result;
}
