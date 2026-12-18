// PA-04 integration boundary. Never attach these results to the ordinary roster store.
import {staffRecipientOrigin} from './clubAdministrationService.js';

const statusByCode = {PGRST301:401,'42501':403,'22023':400,'22P02':400, PT409:409,PT410:410,PT429:429};
const unavailable = status => Object.assign(new Error('Platform request could not be confirmed.'),{status});
const changed = () => new DOMException('Workspace changed','AbortError');

export function createPlatformAdministrationService({client,captureScope,isCurrentScope}) {
  async function run(send, sensitive=false) {
    const scope = captureScope();
    if (!scope || !isCurrentScope(scope) || scope.platform?.view!==true ||
        (sensitive && scope.platform.sensitive_write!==true)) throw unavailable(403);
    let response;
    try { response = await send(); }
    catch { throw isCurrentScope(scope) ? unavailable(503) : changed(); }
    if (!isCurrentScope(scope)) throw changed();
    const {data,error} = response;
    if (error) throw unavailable(statusByCode[error.code] || error.context?.status || error.status || 503);
    if (!data || data.schema_version!==1) throw unavailable(503);
    return data;
  }
  const rpc = (name,args,write=false) => run(()=>client.rpc('sdl_pa_'+name,args),write);
  const page = ({cursor=null,limit=25}) => ({p_cursor:cursor,p_limit:limit});
  async function deliver(mode,action,args) {
    if (mode==='email') {
      const body=action==='issue'
        ? {action,organization_id:args.p_org,email:args.p_email,request_id:args.p_request,reason:args.p_reason}
        : {action,invitation_id:args.p_id,revision:args.p_revision,reason:args.p_reason};
      const result=await run(()=>client.functions.invoke('club-admin-invitation-email',{body}),true);
      if (!['accepted','failed'].includes(result.delivery_status)) throw unavailable(503);
      return result;
    }
    if (mode!=='private') throw unavailable(400);
    const {token,...result}=await rpc(action==='issue'?'invite_issue':'invite_rotate',args,true);
    if (!/^[a-f0-9]{64}$/.test(token)) throw unavailable(503);
    return {...result,privateLink:staffRecipientOrigin+'/#club-admin-invite='+token};
  }
  return {
    overview:()=>rpc('overview',{}),
    clubs:({query=null,...p}={})=>rpc('clubs',{p_query:query,...page(p)}),
    club:({organizationId,...p})=>rpc('club',{p_org:organizationId,...page(p)}),
    accounts:({query=null,email=null,organizationId=null,...p}={})=>rpc('accounts',
      {p_query:query,p_email:email,p_org:organizationId,...page(p)},email!==null),
    roles:({userId,...p})=>rpc('roles',{p_user:userId,...page(p)}),
    activity:({before=null,limit=25}={})=>rpc('activity',{p_before:before,p_limit:limit}),
    invitations:({organizationId,...p})=>rpc('invites',{p_org:organizationId,...page(p)}),
    createClub:({name,requestId,reason})=>rpc('create_club',{p_name:name,p_request:requestId,p_reason:reason},true),
    setAdmin:({organizationId,userId,grant,reason})=>rpc('set_admin',
      {p_org:organizationId,p_target:userId,p_grant:grant,p_reason:reason},true),
    invite:({mode,organizationId,email,requestId,reason})=>deliver(mode,'issue',
      {p_org:organizationId,p_email:email,p_request:requestId,p_reason:reason}),
    replace:({mode,id,revision,reason})=>deliver(mode,'resend',{p_id:id,p_revision:revision,p_reason:reason}),
    revoke:({id,revision,reason})=>rpc('invite_revoke',{p_id:id,p_revision:revision,p_reason:reason},true)
  };
}
