import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';
const read=p=>fs.readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('AUTH-01 password login uses existing controller; unsupported login providers inert',()=>{
 const s=read('components/LoginLanding.js');assert.match(s,/@submit.prevent="signIn\(\)"/);assert.match(s,/type="button" disabled[^>]*>[\s\S]*?label\('google'\)/);assert.match(s,/type="button" disabled[^>]*>[\s\S]*?label\('email'\)/);assert.doesNotMatch(s,/registerEmail\(|signUp\(|signInWithOAuth\(|signInWithOtp\(/);
});
test('AUTH-01 live views fail closed and retain authorization scope',()=>{
 const h=read('index.html'),p=read('components/AuthFamilyPanels.js'),a=read('components/InviteOnboarding.js');
 assert.match(h,/guardian-invitation-center v-if="activeTab === 'team' && currentView === 'overview' && isManagedWorkspace && !authError && !managedRosterController.denied.value"/);
 assert.match(h,/account-family-panel v-if="activeTab === 'me' && !authError && accountContext"/);
 assert.match(p,/<fieldset disabled/);assert.match(p,/controller.openRegistration\(\)/);assert.match(p,/Not available. This does not mean there are no linked guardians/);assert.doesNotMatch(p,/fetch\(|localStorage|sessionStorage|\.from\(/);
 assert.match(read('components/ParentOnboardingWizard.js'),/No child has been linked by this screen/);assert.match(a,/<parent-onboarding-wizard :account-email="accountEmail"><\/parent-onboarding-wizard>/);assert.match(a,/v-if="enabled"/);
 const app=read('js/app.js');assert.match(app,/replaceState\(null,''/);assert.match(app,/invitationEntryStatus.value='invalid'/);
});
