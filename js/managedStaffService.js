// SDL-UX-002-ADMIN-02 & Team Settings: scoped staff delegation and team settings RPCs.
// The server is the authorization boundary. Never query membership/profile tables directly.
import { supabaseClient } from './config.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const ROLES = new Set(['coach', 'manager']);
const STATES = new Set(['assigned', 'unassigned', 'unavailable']);
const ACTIONS = new Set(['grant', 'revoke', 'none']);

const inputError = message => Object.assign(new Error(message), { status: 400 });
const scopeError = () => Object.assign(new Error('The selected scope does not permit this action.'), { status: 403 });
const cancelled = () => new DOMException('Account or scope changed.', 'AbortError');
const safeString = value => typeof value === 'string' ? value.trim() : '';

export function validateStaffDirectory(data, expectedOrgId) {
  if (!data || typeof data !== 'object' || data.schema_version !== 1 ||
      data.organization_id !== expectedOrgId || data.scope !== 'staff_roles_only' ||
      !Array.isArray(data.teams) || !Array.isArray(data.members) ||
      data.teams.length > 20 || data.members.length > 50) {
    throw new Error('Unexpected staff directory response. Refresh before continuing.');
  }
  const teams = data.teams.map(team => {
    if (!team || !UUID.test(team.id || '')) throw new Error('Invalid team entry in staff directory.');
    return { id: team.id, name: safeString(team.name) || 'Team' };
  });
  const seen = new Set();
  const members = data.members.map(member => {
    if (!member || !UUID.test(member.id || '') || seen.has(member.id) || !Array.isArray(member.assignments)) {
      throw new Error('Invalid staff member entry in staff directory.');
    }
    seen.add(member.id);
    const assignments = member.assignments.map(entry => {
      if (!entry || !UUID.test(entry.team_id || '') || !ROLES.has(entry.role) ||
          !STATES.has(entry.state) || !ACTIONS.has(entry.allowed_action)) {
        throw new Error('Invalid staff assignment state in staff directory.');
      }
      return {
        team_id: entry.team_id,
        role: entry.role,
        state: entry.state,
        allowed_action: entry.allowed_action
      };
    });
    return {
      id: member.id,
      name: safeString(member.name) || 'Staff member',
      assignments
    };
  });
  const nextCursor = data.next_cursor == null ? null : (UUID.test(data.next_cursor) ? data.next_cursor : null);
  return {
    schema_version: 1,
    organization_id: data.organization_id,
    teams,
    members,
    next_cursor: nextCursor,
    read_at: safeString(data.read_at)
  };
}

export function createManagedStaffService({ auth, client = supabaseClient } = {}) {
  const authorizeScope = ({ role, organizationId, teamId = null, requireTeam = false }) => {
    const context = auth?.accountContext?.value;
    if (!context || !['club_admin', 'manager'].includes(role) || !context.roles?.includes(role)) {
      throw scopeError();
    }
    if (!UUID.test(organizationId || '') ||
        !context.organizations?.some(org => org.id === organizationId && org.roles.includes(role))) {
      throw scopeError();
    }
    const mustHaveTeam = requireTeam || role === 'manager';
    if (mustHaveTeam && !UUID.test(teamId || '')) throw scopeError();
    if (teamId) {
      if (!UUID.test(teamId) ||
          !context.teams?.some(team => team.id === teamId && team.organization_id === organizationId && team.roles.includes(role))) {
        throw scopeError();
      }
    }
  };

  const checkReason = value => {
    const reason = safeString(value);
    if (reason.length < 1 || reason.length > 500) throw inputError('Enter a reason of 1 to 500 characters.');
    return reason;
  };

  const rpc = async (name, args, signal, contextLabel = 'change') => {
    const identity = auth.captureIdentity();
    if (signal?.aborted || !auth.isCurrentIdentity(identity)) throw cancelled();
    let request = client.rpc(name, args);
    if (signal && typeof request.abortSignal === 'function') request = request.abortSignal(signal);
    const { data, error } = await request;
    if (signal?.aborted || !auth.isCurrentIdentity(identity)) throw cancelled();
    if (error) {
      const status = ({ '42501': 403, PGRST301: 401, PT409: 409, '22023': 400 })[error.code] ||
        (error.status === 401 || error.status === 403 || error.status === 409 ? error.status : 503);
      const message = ({
        401: 'Your session must be verified again.',
        403: 'This account does not have permission for the selected scope.',
        409: contextLabel === 'team settings update'
          ? 'An active team with this name already exists, or team settings changed. Adjust the name or refresh before retrying.'
          : 'This assignment changed or requires administrative review. Refresh before retrying.',
        400: 'Please narrow the selected team or check the submitted details.'
      })[status] || `The ${contextLabel} could not be confirmed. Refresh before retrying.`;
      throw Object.assign(new Error(message), { status });
    }
    return data;
  };

  const listStaffDirectory = async ({ role, organizationId, teamId = null, limit = 25, cursor = null }, options = {}) => {
    authorizeScope({ role, organizationId, teamId, requireTeam: role === 'manager' });
    const bounded = Math.max(1, Math.min(50, Number(limit) || 25));
    if (cursor !== null && !UUID.test(cursor || '')) throw inputError('Invalid staff directory cursor.');
    const raw = await rpc('sdl_v5_staff_directory', {
      p_org: organizationId,
      p_team: teamId || null,
      p_limit: bounded,
      p_cursor: cursor || null
    }, options.signal, 'staff directory request');
    return validateStaffDirectory(raw, organizationId);
  };

  const setStaffRole = async ({ role, organizationId, teamId, targetUserId, targetRole, grant, reason }, options = {}) => {
    authorizeScope({ role, organizationId, teamId, requireTeam: true });
    if (!ROLES.has(targetRole) || typeof grant !== 'boolean') throw inputError('Choose a valid team role action.');
    if (role === 'manager' && targetRole !== 'coach') throw scopeError();
    if (!UUID.test(targetUserId || '')) throw inputError('Choose an eligible staff member.');
    if (targetUserId === auth?.authUser?.value?.id) throw scopeError();
    return rpc('sdl_v5_set_staff', {
      p_scope: teamId,
      p_target: targetUserId,
      p_role: targetRole,
      p_grant: grant,
      p_reason: checkReason(reason)
    }, options.signal, 'staff role update');
  };

  const updateTeamSettings = async ({ role, organizationId, teamId, name, archive = false, reason }, options = {}) => {
    authorizeScope({ role, organizationId, teamId, requireTeam: true });
    if (typeof archive !== 'boolean') throw inputError('Invalid team settings request.');
    if (role === 'manager' && archive) throw scopeError();
    const teamName = safeString(name);
    if (teamName.length < 1 || teamName.length > 120 || /[\x00-\x1f\x7f]/.test(teamName)) {
      throw inputError('Enter a valid team name of 1 to 120 characters without control characters.');
    }
    return rpc('sdl_v5_team_settings', {
      p_team: teamId,
      p_name: teamName,
      p_archive: archive,
      p_reason: checkReason(reason),
      p_case: null
    }, options.signal, 'team settings update');
  };

  return { listStaffDirectory, setStaffRole, updateTeamSettings };
}
