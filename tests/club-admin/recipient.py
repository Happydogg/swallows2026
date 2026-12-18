from playwright.sync_api import sync_playwright
from pathlib import Path
import os
base=Path('backend/release/club-admin/recipient')
# All service calls are mocked. This suite never sends mail or accesses a project.
notice={'version':'sdl-legal-v1.1-staging-20261217-r2','digest':'80a6360b62d80a2ef28a298fd674440700488f29f4c45ef6934858446ea44957','text':'Synthetic notice'}
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH','/usr/bin/chromium'),headless=True)
 for size,mode in [(375,'ok'),(1280,'ok'),(390,'wrong'),(375,'invalid'),(390,'conflict'),(375,'admin-ok'),(1280,'admin-ok'),(390,'admin-wrong'),(375,'admin-conflict')]:
  admin=mode.startswith('admin-')
  mode=mode.removeprefix('admin-')
  page=browser.new_page(viewport={'width':size,'height':850})
  errors=[]; calls=[]
  page.on('pageerror',lambda e: errors.append(str(e)))
  def route(r):
   op=r.request.url.split('/')[-1].split('?')[0]
   if r.request.url.startswith('https://ui.test/'):
    file=op or 'index.html'
    return r.fulfill(path=str(base/file),headers={'Content-Security-Policy':(base/'_headers').read_text().split('Content-Security-Policy: ')[1].strip()})
   if r.request.method=='OPTIONS': return r.fulfill(status=204,headers={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'* , authorization','Access-Control-Allow-Methods':'POST'})
   calls.append(op)
   result={'sdl_auth_legal_notice':notice,'sdl_auth_staff_registration_accept':{'acceptance_token':'a'*64},'otp':{},'verify':{'access_token':'test'},'sdl_v5_staff_invite_preview':{'id':'x','name':'Club A','revision':1,'assignments':[{'name':'Team A1','role':'manager'},{'name':'Team A2','role':'coach'}]},'sdl_v5_staff_invite_accept':{'id':'x','status':'accepted'},'logout':{}}
   if admin:
    for key in list(result):
     if 'staff' in key: del result[key]
    result.update({'sdl_auth_pa_registration_accept':{'acceptance_token':'a'*64},'sdl_pa_invite_preview':{'id':'x','name':'Club A','revision':1,'role':'club_admin'},'sdl_pa_invite_accept':{'id':'x','status':'accepted'}})
   assert op in result
   status=403 if mode=='wrong' and op.endswith('preview') else 409 if mode=='conflict' and op.endswith('invite_accept') else 200
   return r.fulfill(status=status,json=result[op],headers={'Access-Control-Allow-Origin':'*'})
  page.route('**/*',route)
  page.set_default_timeout(3500)
  page.goto('https://ui.test/#'+('club-admin' if admin else 'staff')+'-invite='+('invalid' if mode=='invalid' else '1'*64))
  assert '#' not in page.url
  if mode!='invalid':
   page.fill('#email','test@example.invalid');page.check('#consent');page.click('#register button'); page.fill('#code','001122');page.click('#verify button')
   if mode!='wrong':
    page.fill('#name','Test Staff');assert len(page.locator('li').all())==(1 if admin else 2)
    if admin: assert 'Club Admin' in page.locator('li').inner_text()
    page.click('#accept button')
  page.wait_for_selector('#back')
  print(size,admin,mode,page.locator('#status').inner_text(),len(calls),errors)
  assert not errors and page.evaluate('document.body.scrollWidth <= innerWidth')
  assert ('confirmed' in page.locator('#status').inner_text())==(mode=='ok')
  page.close()
 browser.close()
