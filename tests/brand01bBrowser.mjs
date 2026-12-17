import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { chromium } from 'playwright-core';
const root=process.cwd();
const out=path.join(root,'brand01b-screenshots');
fs.mkdirSync(out,{recursive:true});
const pageHtml=`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Sideline Diary isolated component QA</title><link rel="stylesheet" href="/test-tailwind.css"><link rel="stylesheet" href="/assets/brand/shell.css"><script src="/node_modules/vue/dist/vue.global.js"></script><script>window.supabase={createClient:()=>Object.freeze({})};</script></head><body class="bg-slate-900 text-slate-100 min-h-screen p-3 sm:p-4 lg:p-6 font-sans"><div id="app" class="max-w-7xl mx-auto"></div><script type="module">
import {AppShell} from '/components/AppShell.js';import {LoginLanding} from '/components/LoginLanding.js';
const {ref,createApp}=Vue;const params=new URLSearchParams(location.search);const role=params.get('role')||'coach';const active=ref('home');const mode=ref(role);const method=ref('email');const notice=ref('');const error=ref('');const busy=ref(false);
const controller=Vue.markRaw({authMethod:method,authBusy:busy,authNotice:notice,authError:error,loginEmail:ref(''),loginPassword:ref(''),inviteCode:ref(''),inviteEmail:ref(''),loginPhone:ref(''),loginOtpCode:ref(''),setAuthMethod:v=>method.value=v,signIn:()=>notice.value='Synthetic sign-in handler reached',registerEmail:()=>{},redeemInvitation:()=>{},requestPhoneOtp:()=>notice.value='Synthetic phone handler reached',verifyOtpCode:()=>notice.value='Synthetic code handler reached'});
createApp({components:{AppShell,LoginLanding},setup(){return {role,active,mode,controller,signout:()=>{notice.value='Synthetic sign out handler reached'},notice,options:[{id:'coach',label:'Coach'},{id:'family',label:'Guardian'},{id:'club_admin',label:'Club Admin'}]}},template:params.has('login')?'<login-landing :controller="controller"></login-landing>':'<app-shell :active-tab="active" :mode="mode" :workspace-options="options" account-email="fictional@example.invalid" @navigate="active=$event" @mode-change="mode=$event" @sign-out="signout"><section class="rounded-xl border border-slate-700 bg-slate-800 p-4"><p>SYNTHETIC COMPONENT QA</p><h1 class="text-xl font-bold">{{ active }} · {{ mode }}</h1><p>{{ notice }}</p><p>Existing application content is not re-themed in this batch.</p></section></app-shell>'}).mount('#app');
</script></body></html>`;
const types={'.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml'};
const server=http.createServer((req,res)=>{const p=new URL(req.url,'http://localhost').pathname;if(p==='/'){res.setHeader('content-type','text/html');return res.end(pageHtml)}const name=path.resolve(root,'.'+p);if(!name.startsWith(root+path.sep)||!['/components/','/js/','/assets/brand/','/node_modules/vue/dist/','/test-tailwind.css'].some(x=>p.startsWith(x))||!fs.existsSync(name)||!fs.statSync(name).isFile()){res.statusCode=404;return res.end('not found')}res.setHeader('content-type',types[path.extname(name)]||'text/plain');res.end(fs.readFileSync(name))});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const origin='http://127.0.0.1:'+server.address().port;
let browser;
try {
 const executablePath=process.env.BRAND_CHROME||['/usr/bin/google-chrome','/usr/bin/chromium','/usr/bin/chromium-browser'].find(x=>fs.existsSync(x));
 assert.ok(executablePath,'Chrome executable required');
 browser=await chromium.launch({executablePath,headless:true,args:['--no-sandbox']});
 const results=[];
 for(const width of [320,390,768,1365])for(const colorScheme of ['light','dark'])for(const screen of ['login','coach','family']){
  const page=await browser.newPage({viewport:{width,height:900},colorScheme});
  const errors=[],external=[];page.on('pageerror',e=>{errors.push(e.message);console.error('PAGE ERROR',e.message)});page.on('console',m=>{if(['error','warning'].includes(m.type()))console.error('BROWSER',m.type(),m.text())});page.on('response',r=>{if(r.status()>=400)console.error('HTTP',r.status(),new URL(r.url()).pathname)});page.on('requestfailed',r=>console.error('REQUEST FAILED',new URL(r.url()).pathname,r.failure()?.errorText));
  await page.route('**/*',route=>{if(!route.request().url().startsWith(origin)){external.push(route.request().url());return route.abort()}return route.continue()});
  await page.goto(origin+'/?'+(screen==='login'?'login=1':'role='+screen));
  try{await page.locator(screen==='login'?'#sdl-password':'#sdl-workspace-content').waitFor({timeout:6000})}catch(e){console.error('MOUNT DIAGNOSTIC',JSON.stringify({screen,width,errors,external,body:await page.locator('body').innerText(),vue:await page.evaluate(()=>typeof Vue)}));await page.screenshot({path:path.join(out,'mount-failure.png'),fullPage:true});throw e}
  await page.locator('img[alt="Sideline Diary"]').first().evaluate(img=>img.decode());
  const geometry=await page.evaluate(()=>({width:document.documentElement.clientWidth,scroll:document.documentElement.scrollWidth,logos:[...document.querySelectorAll('img[alt="Sideline Diary"]')].filter(x=>x.getBoundingClientRect().width>0).map(x=>({loaded:x.complete&&x.naturalWidth>0,width:x.getBoundingClientRect().width,height:x.getBoundingClientRect().height})),form:document.querySelector('.sd-login-form')?getComputedStyle(document.querySelector('.sd-login-form')).backgroundColor:null,chrome:document.querySelector('.sd-header')?getComputedStyle(document.querySelector('.sd-header')).backgroundColor:null}));
  assert.ok(geometry.scroll<=geometry.width+1,JSON.stringify({width,screen,geometry}));assert.ok(geometry.logos.length&&geometry.logos.every(x=>x.loaded&&x.width>0&&x.height>0));assert.equal(errors.length,0);assert.equal(external.length,0);
  assert.equal(screen==='login'?geometry.form:geometry.chrome,colorScheme==='light'?'rgb(255, 255, 255)':'rgb(21, 31, 48)');
  await page.screenshot({path:path.join(out,screen+'-'+width+'-'+colorScheme+'.png'),fullPage:true});
  if(screen==='login'){
   await page.getByRole('button',{name:'Show password'}).click();assert.equal(await page.locator('#sdl-password').getAttribute('type'),'text');
   await page.getByRole('button',{name:'Hide password'}).click();
   await page.locator('#sdl-email').fill('fictional@example.invalid');await page.locator('#sdl-password').fill('not-a-real-password');await page.getByRole('button',{name:'Sign in securely'}).click();
   await page.getByRole('status').filter({hasText:'Synthetic sign-in handler reached'}).waitFor();
   await page.getByRole('button',{name:'Invitation',exact:true}).click();assert.ok(await page.locator('#sdl-invite-token').isDisabled());
   await page.getByRole('button',{name:'Other sign-in methods'}).click();await page.getByRole('button',{name:'Phone',exact:true}).click();await page.locator('#sdl-phone').waitFor();await page.getByRole('button',{name:'One-time code',exact:true}).click();await page.locator('#sdl-otp').waitFor();
  }else{
   const nav=page.getByRole('navigation',{name:width<768?'Mobile primary navigation':'Primary navigation',exact:true});
   assert.equal(await nav.getByRole('button').count(),5);
   for(const name of ['Team','Stats','Videos','Me','Home']){await nav.getByRole('button',{name,exact:true}).click();assert.equal(await nav.getByRole('button',{name,exact:true}).getAttribute('aria-current'),'page')}
   await page.getByRole('combobox',{name:'Workspace mode'}).selectOption('club_admin');await page.locator('#sdl-workspace-content').getByText('home · club_admin').waitFor();
   if(width>=768){await page.getByRole('button',{name:'Sign out',exact:true}).click();await page.getByText('Synthetic sign out handler reached').waitFor()}
  }
  assert.equal(errors.length,0);assert.equal(external.length,0);
  results.push({width,colorScheme,screen,pass:true,geometry});console.log('PASS',screen,width,colorScheme);await page.close();
 }
 fs.writeFileSync(path.join(out,'browser-results.json'),JSON.stringify(results,null,2));console.log('BRAND01B browser cases passed: '+results.length);
} finally {await browser?.close();server.close();}
