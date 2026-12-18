// Gemini adapter for SDL-004. The caller supplies the existing authenticated
// Supabase client. Capture the active account + workspace generation per call.
export const staffRecipientOrigin = 'https://sdl004-staff.sdl-ux-preview.pages.dev';
export function createClubAdministrationService({client, captureScope, isCurrentScope}) {
  if (!client?.rpc || !captureScope || !isCurrentScope) throw new Error('Authenticated workspace required');
  async function run(send) {
    const scope = captureScope();
    if (!scope || !isCurrentScope(scope)) throw new DOMException('Scope unavailable', 'AbortError');
    const {data, error} = await send();
    if (!isCurrentScope(scope)) throw new DOMException('Scope changed', 'AbortError');
    if (error) {
      const status = ({'42501':403, '22023':400, PT409:409, PT410:410, PT429:429, PGRST301:401})[error.code]
        || error.context?.status || error.status || 503;
      throw Object.assign(new Error(status === 409
        ? 'Refresh the current assignments and invitations before continuing.'
        : 'Request could not be confirmed. Refresh before retrying.'), {status});
    }
    return data;
  }
  const rpc = (name, args) => run(() => client.rpc(name, args));
  const delivery = body => run(() => client.functions.invoke('staff-invitation-email', {body}));
  async function privateLink(result) {
    const {token,...rest} = await result;
    if (!/^[a-f0-9]{64}$/.test(token)) throw new Error('Invalid invitation receipt');
    return {...rest, privateLink:staffRecipientOrigin + '/#staff-invite=' + token};
  }
  function validateMode(mode) {
    if (!['email','private'].includes(mode)) throw new Error('Select an invitation method');
  }
  return {
    createTeam({organizationId, name, requestId, reason}) {
      return rpc('sdl_v5_create_team', {p_org:organizationId,p_name:name,p_request:requestId,p_reason:reason});
    },
    list({organizationId,teamId=null,cursor=null,limit=25}) {
      return rpc('sdl_v5_staff_invite_list', {p_org:organizationId,p_team:teamId,p_limit:limit,p_cursor:cursor});
    },
    invite({mode, organizationId, email, assignments, requestId, reason}) {
      validateMode(mode);
      if (mode==='email') return delivery({action:'issue',organization_id:organizationId,email,assignments,request_id:requestId,reason});
      return privateLink(rpc('sdl_v5_staff_invite_issue',
        {p_org:organizationId,p_email:email,p_assignments:assignments,p_request:requestId,p_reason:reason}));
    },
    replace({mode,id,revision,reason}) {
      validateMode(mode);
      if (mode==='email') return delivery({action:'resend',invitation_id:id,revision,reason});
      return privateLink(rpc('sdl_v5_staff_invite_rotate',{p_id:id,p_revision:revision,p_reason:reason}));
    },
    revoke({id,revision,reason}) {
      return rpc('sdl_v5_staff_invite_revoke',{p_id:id,p_revision:revision,p_reason:reason});
    }
  };
}
