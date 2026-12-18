// The caller JWT is forwarded to scoped DB RPCs; no service-role key is used.
const tokenPattern=/^[0-9a-f]{64}$/;
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const validEmail=value=>typeof value==='string'&&value.length<=254&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
// Endpoint identity is fixed by the Deno entrypoint, never a request field.
export const createInviteEmailHandler = options => buildHandler(options,false);
export const createClubAdminEmailHandler = options => buildHandler(options,true);
function buildHandler({supabaseUrl,publishableKey,mailApiKey,from,appUrl,allowedOrigins,fetchImpl=fetch},platform) {
 const prefix=platform?'sdl_pa_invite_':'sdl_v5_staff_invite_';
 const fragment=platform?'club-admin-invite':'staff-invite';
 const label=platform?'Club Admin':'staff';
 const app=new URL(appUrl), db=new URL(supabaseUrl);
 if(app.protocol!=='https:'||app.hash||app.search||app.username||app.password||app.href!=='https://sdl004-staff.sdl-ux-preview.pages.dev/'||db.hostname!=='wvurolqbjhuckkkjiiiv.supabase.co'||
 db.protocol!=='https:'||db.pathname!=='/'||db.hash||db.search||db.username||db.password||!publishableKey||!mailApiKey||!from)throw new Error('Invitation service configuration invalid');
 const readBody=async request=>{
  const reader=request.body?.getReader();if(!reader)throw new Error('Empty request');
  const decoder=new TextDecoder('utf-8',{fatal:true});let size=0,raw='';
  try{while(true){const r=await reader.read();if(r.done)break;size+=r.value.byteLength;if(size>8192){await reader.cancel();throw new Error('Request too large');}raw+=decoder.decode(r.value,{stream:true});}raw+=decoder.decode();return JSON.parse(raw);}finally{reader.releaseLock();}
 };
 return async request=>{
  const origin=request.headers.get('Origin');
  const cors=origin&&allowedOrigins.includes(origin)?{'Access-Control-Allow-Origin':origin,'Vary':'Origin'}:{};
  const respond=(status,body)=>new Response(JSON.stringify(body),{status,headers:{...cors,'Cache-Control':'private, no-store','Content-Type':'application/json','Referrer-Policy':'no-referrer'}});
  if(origin&&!allowedOrigins.includes(origin))return respond(403,{error:'Access denied'});
  if(request.method==='OPTIONS')return new Response(null,{status:204,headers:{...cors,'Access-Control-Allow-Methods':'POST, OPTIONS','Access-Control-Allow-Headers':'authorization, apikey, content-type, x-client-info','Cache-Control':'no-store'}});
  if(request.method!=='POST')return respond(405,{error:'Method not allowed'});
  const bearer=request.headers.get('Authorization');
  if(!bearer||!/^Bearer [^\s]+$/.test(bearer))return respond(401,{error:'Sign in required'});
  let body;try{body=await readBody(request);}catch{return respond(400,{error:'Invalid request'});}
  let name,args;
  if(body?.action==='issue'){
   name=prefix+'issue';
   args={p_org:body.organization_id,p_email:body.email,...(platform?{}:{p_assignments:body.assignments}),p_request:body.request_id,p_reason:body.reason};
  }else if(body?.action==='resend'){
   name=prefix+'rotate';args={p_id:body.invitation_id,p_revision:body.revision,p_reason:body.reason};
  }else return respond(400,{error:'Invalid operation'});
  let receipt;
  try{
   const response=await fetchImpl(new URL('/rest/v1/rpc/'+name,db),{method:'POST',headers:{Authorization:bearer,apikey:publishableKey,'Content-Type':'application/json'},body:JSON.stringify(args),signal:AbortSignal.timeout(12000),redirect:'error'});
   if(!response.ok)return respond([400,401,403,409,410,429].includes(response.status)?response.status:503,{error:'Invitation could not be issued'});
   receipt=await response.json();
  }catch{return respond(503,{error:'Unable to confirm invitation issue. Refresh the invitation list before retrying.'});}
  if(!uuid.test(receipt?.id??'')||!tokenPattern.test(receipt?.token??'')||!validEmail(receipt?.email)||!Number.isSafeInteger(receipt?.revision))return respond(503,{error:'Unexpected invitation receipt. Refresh before retrying.'});
  const url=new URL(app);url.hash=fragment+'='+receipt.token;
  let delivery='failed';
  try{
   // Email contains no athlete name, jersey, team or private family data.
   // Disable provider click/open tracking on the sending domain/template.
   const response=await fetchImpl('https://api.resend.com/emails',{method:'POST',headers:{Authorization:'Bearer '+mailApiKey,'Content-Type':'application/json','Idempotency-Key':'sdl-'+fragment+'/'+receipt.id+'/'+receipt.revision},body:JSON.stringify({from,to:[receipt.email],subject:'Your Sideline Diary '+label+' invitation',text:'You have received a private Sideline Diary '+label+' invitation. Open the link and verify the invited email address. Do not forward this link. It is valid until '+receipt.expires_at+'.\n\n'+url.href}),signal:AbortSignal.timeout(12000),redirect:'error'});
   if(response.ok)delivery='accepted';
  }catch{/* Return the issued receipt, not a false claim of delivery. */}
  return respond(200,{...(platform?{schema_version:1}:{}),id:receipt.id,revision:receipt.revision,expires_at:receipt.expires_at,delivery_status:delivery});
 };
}
