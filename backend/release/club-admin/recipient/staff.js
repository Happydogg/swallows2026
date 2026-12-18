// Dedicated staging recipient page. Credentials live in this tab's memory only.
(async () => {
  'use strict';
  const endpoint = 'https://wvurolqbjhuckkkjiiiv.supabase.co';
  const apiKey = 'sb_publishable_R1r3lQZp11V3oA-pbRDiKg_GohLWsen';
  const el = id => document.getElementById(id);
  const admin = location.hash.startsWith('#club-admin-invite=');
  const label = admin ? 'Club Admin' : 'Staff';
  const prefix = admin ? 'sdl_pa_invite_' : 'sdl_v5_staff_invite_';
  let token = /^#(?:staff|club-admin)-invite=([a-f0-9]{64})$/.exec(location.hash)?.[1];
  history.replaceState(null, '', location.pathname);
  if (admin) {
    document.title = 'Club Admin invitation · Sideline Diary';
    el('title').textContent = 'Club Admin invitation';
    el('accept').querySelector('button').textContent = 'Accept Club Admin invitation';
  }
  let jwt, receipt, email, preview, notice, busy = false, closed = false;
  const forms = ['register', 'verify', 'accept'];
  const message = text => { el('status').textContent = text; };
  function show(step, text) {
    for (const name of forms) el(name).hidden = step !== name;
    el('cancel').hidden = !step;
    el('back').hidden = !!step;
    message(text);
  }
  async function post(path, payload, access = jwt) {
    const headers = {apikey: apiKey, 'Content-Type': 'application/json'};
    if (access) headers.Authorization = 'Bearer ' + access;
    const response = await fetch(endpoint + path, {
      method:'POST', headers, body:JSON.stringify(payload), credentials:'omit',
      cache:'no-store', redirect:'error', signal:AbortSignal.timeout(15000)
    });
    if (!response.ok) throw Object.assign(Error('Request declined'), {status:response.status});
    return response.status === 204 ? null : response.json();
  }
  const rpc = (name, args) => post('/rest/v1/rpc/' + name, args);
  function finish(text) {
    closed = true;
    if (jwt) void post('/auth/v1/logout?scope=local', {}, jwt).catch(() => {});
    token = jwt = receipt = email = preview = notice = undefined;
    for (const name of forms) el(name).reset();
    el('roles').replaceChildren();
    el('title').textContent = label + ' invitation';
    show(null, text);
  }
  window.addEventListener('pagehide', () => { if (!closed) finish('Reopen your private invitation to continue.'); });
  el('cancel').onclick = () => finish('Invitation closed. Use the private link to start again.');
  function handle(id, callback) {
    el(id).onsubmit = async event => {
      event.preventDefault();
      if (busy || closed || el(id).hidden) return;
      busy = true;
      for (const control of document.querySelectorAll('button,input')) control.disabled = true;
      try { await callback(); }
      catch (e) {
        if (closed) return;
        if (e.status === 429) message('Too many attempts. Wait before retrying.');
        else if (id === 'verify' && !jwt && [400,403].includes(e.status)) message('Check your code or request a new one by reopening the invitation.');
        else if (e.status === 409) finish('This invitation or assignment changed. Ask the inviter to review it.');
        else if ([401,403,410].includes(e.status)) finish('This invitation is unavailable for this account. Check the invited email or contact the inviter.');
        else finish(id === 'accept' ? 'The result could not be confirmed. Check your roles in Sideline Diary before retrying.' : 'Unable to continue. Reopen your invitation and try again.');
      } finally {
        busy = false;
        for (const control of document.querySelectorAll('button,input')) control.disabled = false;
      }
    };
  }
  handle('register', async () => {
    email = el('email').value.trim().toLowerCase();
    const r = await rpc(admin ? 'sdl_auth_pa_registration_accept' : 'sdl_auth_staff_registration_accept', {p_token:token,p_version:notice.version,p_digest:notice.digest,p_accept:el('consent').checked});
    if (closed || !/^[a-f0-9]{64}$/.test(r?.acceptance_token)) throw Error();
    receipt = r.acceptance_token;
    await post('/auth/v1/otp', {email,create_user:true});
    if (!closed) show('verify', 'Enter the code sent to your invited email address.');
  });
  handle('verify', async () => {
    const r = await post('/auth/v1/verify', {email,token:el('code').value,type:'email'});
    el('code').value = '';
    if (closed || !r.access_token) throw Error();
    jwt = r.access_token;
    const p = await rpc(prefix + 'preview', {p_token:token});
    if (closed || !Number.isInteger(p.revision) || (admin ? p.role !== 'club_admin' : !p.assignments?.length)) throw Error();
    preview = p;
    el('title').textContent = p.name;
    if (admin) {
      const li = document.createElement('li');
      li.textContent = 'Club Admin · Manage teams and staff across this club';
      el('roles').append(li);
    } else for (const a of p.assignments) {
      if (!['manager','coach'].includes(a.role)) throw Error();
      const li = document.createElement('li');
      li.textContent = a.name + ' · ' + (a.role === 'coach' ? 'Coach' : 'Team Manager');
      el('roles').append(li);
    }
    el('name').required = true;
    show('accept', 'Review all assignments. Enter your name below. It will only be saved for a new profile.');
  });
  handle('accept', async () => {
    const name = el('name').value.trim();
    if (!name) return message('Enter your name to continue.');
    const r = await rpc(prefix + 'accept', {p_token:token,p_revision:preview.revision,p_acceptance:receipt,p_name:name});
    if (closed || r?.status !== 'accepted' || r.id !== preview.id) throw Error();
    finish(label + ' access confirmed. Sign in to Sideline Diary or refresh your account to see your teams.');
  });
  if (!token) return finish('Open the complete private link from your club to continue.');
  try {
    notice = await rpc('sdl_auth_legal_notice', {});
    if (closed || !notice?.text || notice.version !== 'sdl-legal-v1.1-staging-20261217-r2' ||
        notice.digest !== '80a6360b62d80a2ef28a298fd674440700488f29f4c45ef6934858446ea44957') throw Error();
    el('terms').textContent = notice.text;
    show('register', 'Use the email address your club invited. You can use an existing account.');
  } catch { finish('Registration is unavailable. Please contact your club.'); }
})();
