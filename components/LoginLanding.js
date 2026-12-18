// AUTH-01: use the existing auth controller; unsupported providers stay inert.
import {EMAIL_OTP_MAX_LENGTH,EMAIL_OTP_PATTERN} from '../js/onboardingConsent02.js';
import {RegistrationLegalPanel} from './RegistrationLegalPanel.js';
import { SUBMISSION_FEATURES_ENABLED } from '../js/config.js';
const words={
 en:{badge:'SIDELINE DIARY · INVITE ONLY',tagGrowth:'Growth',tagStats:'Stats',tagVideos:'Videos',welcome:'Welcome to the team',story:"Follow your child's sporting journey.",description:'Celebrate progress and stay connected with your team.',google:'Continue with Google',email:'Continue with Email',code:'One-time verification code',sendCode:'Send email code',password:'Sign in with Password',emailLabel:'Email address',passwordLabel:'Password',signin:'Sign in securely',working:'Working securely…',forgot:'Forgot password?',resend:'Resend verification code',unavailable:'Not available yet',language:'Language',invitation:'Invitation',inviteTitle:'Welcome to Sideline Diary',inviteHelp:'Sign in with the email your Team Manager invited. Your child’s details remain private until verification.',inviteNotice:'Received a WhatsApp invitation? Sign in with the invited verified email. A link alone cannot grant access.',inviteToken:'Private invitation token',inviteEmail:'Invited email',continueVerified:'Continue with verified email',inviteFootnote:'The link is verified only after sign-in. New account activation requires the approved privacy notice.',phoneUnavailable:'SMS/WhatsApp OTP is not yet configured. Use password sign-in.',ask:'Need an invitation?',askText:'Ask your Team Manager for a private invitation. Public registration is not available.',browser:'If Google sign-in is blocked inside WhatsApp, open this link in Safari or Chrome.',existing:'Already have an account? Sign in with your password.',invalid:'This invitation link is incomplete or invalid. Ask your Team Manager for a new link.',pending:'Invitation received. Sign in to continue. The invitation is not verified yet.',hide:'Hide',show:'Show',reset:'Password reset is not available yet. Contact your Team Manager for assistance.'},
 zh:{badge:'SIDELINE DIARY · 僅限受邀成員',tagGrowth:'成長紀錄',tagStats:'數據表現',tagVideos:'訓練影片',welcome:'歡迎加入球隊',story:'記錄孩子的運動旅程。',description:'見證成長，與球隊保持聯繫。',google:'使用 Google 繼續',email:'使用電郵繼續',code:'一次性驗證碼',sendCode:'發送電郵驗證碼',password:'使用密碼登入',emailLabel:'電郵地址',passwordLabel:'密碼',signin:'安全登入',working:'正在處理…',forgot:'忘記密碼？',resend:'重新發送驗證碼',unavailable:'尚未開放',language:'語言',invitation:'邀請',inviteTitle:'歡迎使用 Sideline Diary',inviteHelp:'請使用領隊邀請的電郵登入。驗證前不會顯示孩子的資料。',inviteNotice:'收到 WhatsApp 邀請？請使用受邀的已驗證電郵登入，單憑連結無法取得存取權。',inviteToken:'私人邀請碼',inviteEmail:'受邀電郵地址',continueVerified:'使用已驗證電郵繼續',inviteFootnote:'登入後才會驗證連結。啟用新帳戶須先同意已核准的私隱聲明。',phoneUnavailable:'短訊／WhatsApp 驗證碼尚未設定，請使用密碼登入。',ask:'需要邀請？',askText:'請向領隊索取私人邀請。不設公開註冊。',browser:'若 WhatsApp 內無法使用 Google 登入，請在 Safari 或 Chrome 開啟連結。',existing:'已有帳戶？請使用密碼登入。',invalid:'邀請連結不完整或無效，請向領隊索取新連結。',pending:'已收到邀請。登入以繼續，邀請尚未驗證。',hide:'隱藏',show:'顯示',reset:'密碼重設尚未開放，請聯絡領隊。'},
 ja:{badge:'SIDELINE DIARY · 招待制',tagGrowth:'成長記録',tagStats:'成績データ',tagVideos:'動画ライブラリ',welcome:'チームへようこそ',story:'お子さまのスポーツの歩みを記録。',description:'成長を祝い、チームとつながりましょう。',google:'Google で続行',email:'メールで続行',code:'ワンタイム確認コード',sendCode:'確認コードを送信',password:'パスワードでログイン',emailLabel:'メールアドレス',passwordLabel:'パスワード',signin:'安全にログイン',working:'処理中…',forgot:'パスワードをお忘れですか？',resend:'確認コードを再送',unavailable:'準備中',language:'言語',invitation:'招待',inviteTitle:'Sideline Diary へようこそ',inviteHelp:'招待されたメールアドレスでログインしてください。確認前にお子さまの情報は表示されません。',inviteNotice:'WhatsApp の招待を受け取りましたか？招待された認証済みメールでログインしてください。リンクだけではアクセスできません。',inviteToken:'招待トークン',inviteEmail:'招待されたメールアドレス',continueVerified:'認証済みメールで続行',inviteFootnote:'リンクはログイン後に確認されます。新規アカウント有効化には承認済みプライバシー通知への同意が必要です。',phoneUnavailable:'SMS / WhatsApp 確認コードは未設定です。パスワードでログインしてください。',ask:'招待が必要ですか？',askText:'チーム管理者に招待を依頼してください。一般登録はできません。',browser:'WhatsApp 内で Google ログインができない場合は Safari または Chrome で開いてください。',existing:'アカウントをお持ちの場合はパスワードでログイン。',invalid:'招待リンクが無効です。チーム管理者に新しいリンクを依頼してください。',pending:'招待を受け取りました。ログインして続行してください。招待は未確認です。',hide:'非表示',show:'表示',reset:'パスワード再設定は準備中です。チーム管理者にお問い合わせください。'}
};
export const LoginLanding={
 name:'LoginLanding',components:{RegistrationLegalPanel},
 props:{controller:{type:Object,required:true},registration:{type:Object,default:null},currentLang:{type:String,default:'en'},invitationStatus:{type:String,default:''}},
 emits:['change-language','cancel-invitation'],
 setup(props){
  const revealPassword=Vue.ref(false),showReset=Vue.ref(false);
  const label=key=>(words[props.currentLang]||words.en)[key]||words.en[key]||key;
  const selectMethod=method=>{revealPassword.value=false;showReset.value=false;props.controller.setAuthMethod(method)};
  return {...props.controller,otpMaxLength:EMAIL_OTP_MAX_LENGTH,otpPattern:EMAIL_OTP_PATTERN,revealPassword,showReset,label,selectMethod,registrationEnabled: SUBMISSION_FEATURES_ENABLED};
 },
 template:`
 <section aria-label="Sideline Diary invitation-only sign in" class="sd-login sd-auth-entry relative overflow-hidden rounded-3xl border border-slate-700 bg-slate-950 text-white no-print">
  <div class="grid lg:grid-cols-2">
   <div class="sd-login-story hidden p-6 sm:p-10 lg:order-1 lg:flex lg:flex-col lg:justify-center">
    <picture class="sd-brand-story"><img src="./assets/brand/horizontal-dark.svg" alt="Sideline Diary" width="535" height="120" class="sd-wordmark"></picture>
    <h1 class="mt-10 text-4xl font-black leading-tight">{{ label('story') }}</h1>
    <p class="mt-3 text-sm text-slate-300">{{ label('description') }}</p>
    <div class="mt-6 flex flex-wrap gap-2 text-xs text-slate-300"><span class="rounded-full border border-slate-600 px-3 py-1.5">{{ label('tagGrowth') }}</span><span class="rounded-full border border-slate-600 px-3 py-1.5">{{ label('tagStats') }}</span><span class="rounded-full border border-slate-600 px-3 py-1.5">{{ label('tagVideos') }}</span></div>
   </div>
   <div class="sd-login-form order-1 p-4 sm:p-8 lg:order-2">
    <div class="mb-4 flex items-center justify-between gap-2">
     <picture class="sd-brand-login min-w-0 lg:hidden"><source media="(prefers-color-scheme: dark)" srcset="./assets/brand/horizontal-dark.svg"><img src="./assets/brand/horizontal-light.svg" alt="Sideline Diary" width="535" height="120" class="sd-wordmark"></picture>
     <label class="ml-auto text-xs text-slate-300"><span class="sr-only">{{ label('language') }}</span><select aria-label="Language" :value="currentLang" @change="$emit('change-language',$event.target.value)" class="min-h-11 max-w-[116px] rounded-lg border border-slate-600 bg-slate-900 px-2.5 py-2 text-sm"><option value="en">English</option><option value="zh">繁體中文</option><option value="ja">日本語</option></select></label>
    </div>
    <div class="sd-login-card rounded-2xl border border-slate-600 bg-slate-900 p-4 sm:p-6">
     <p class="text-xs font-semibold uppercase tracking-wider text-emerald-300">{{ label('badge') }}</p>
     <h2 class="mt-1.5 text-2xl font-black">{{ invitationStatus ? label('inviteTitle') : label('welcome') }}</h2>
     <p class="mt-1 text-sm text-slate-400">{{ invitationStatus ? label('inviteHelp') : label('description') }}</p>
     <p v-if="invitationStatus" role="status" class="mt-3 rounded-lg border border-amber-600 bg-amber-950/20 p-3 text-sm text-amber-300">{{ label(invitationStatus==='invalid'?'invalid':'pending') }}</p>
     <registration-legal-panel v-if="invitationStatus==='received'&&registration" :controller="registration" :current-lang="currentLang" @cancel="$emit('cancel-invitation')"></registration-legal-panel>
     <div class="mt-5 space-y-2" aria-label="Authentication method">
      <button type="button" @click="googleSignIn" :disabled="!providerEnabled||authBusy||invitationStatus==='received'" class="flex min-h-12 w-full items-center justify-between gap-2 rounded-xl border border-slate-600 px-3.5 py-3 text-left text-sm font-semibold transition disabled:opacity-50"><span>{{ label('google') }}</span><span aria-hidden="true" class="text-slate-400">›</span></button>
      <button type="button" @click="selectMethod('otp')" :aria-pressed="authMethod==='otp'" :disabled="!providerEnabled||authBusy||invitationStatus==='received'" class="flex min-h-12 w-full items-center justify-between gap-2 rounded-xl border border-slate-600 px-3.5 py-3 text-left text-sm font-semibold transition disabled:opacity-50"><span>{{ label('email') }}<small class="block font-normal text-slate-400">{{ label('code') }}</small></span><span aria-hidden="true" class="text-slate-400">›</span></button>
      <button type="button" @click="selectMethod('email')" :aria-pressed="authMethod==='email'" class="min-h-12 w-full rounded-xl border border-slate-600 px-3.5 py-2.5 text-sm font-semibold transition">{{ label('password') }}</button>
     </div>
     <form v-if="authMethod==='email'" @submit.prevent="signIn()" class="mt-4 space-y-3">
      <label for="sdl-email" class="block text-sm font-semibold">{{ label('emailLabel') }}<input id="sdl-email" v-model="loginEmail" type="email" required autocomplete="username" inputmode="email" :disabled="authBusy" placeholder="you@example.com" class="mt-1 block w-full rounded-xl border border-slate-600 bg-slate-800 p-3 text-base text-white"/></label>
      <div><label for="sdl-password" class="block text-sm font-semibold">{{ label('passwordLabel') }}</label><div class="relative mt-1"><input id="sdl-password" v-model="loginPassword" :type="revealPassword?'text':'password'" required autocomplete="current-password" :disabled="authBusy" class="w-full rounded-xl border border-slate-600 bg-slate-800 py-3 pl-3 pr-20 text-base text-white"/><button type="button" :disabled="authBusy" @click="revealPassword=!revealPassword" :aria-label="revealPassword?'Hide password':'Show password'" class="absolute inset-y-0 right-2 px-2 text-xs font-semibold text-cyan-300">{{ label(revealPassword?'hide':'show') }}</button></div></div>
      <button type="submit" :disabled="authBusy" class="min-h-12 w-full rounded-xl bg-blue-600 px-4 py-3 font-bold text-white disabled:opacity-50">{{ label(authBusy?'working':'signin') }}</button>
      <button type="button" @click="recoverPassword" :disabled="authBusy||!providerEnabled" class="min-h-11 text-sm font-semibold text-cyan-300">{{ label('forgot') }}</button>
      
     </form>
     <form v-else-if="authMethod==='invite'" @submit.prevent="redeemInvitation" class="mt-4 space-y-3">
      <p class="text-sm text-slate-300">{{ label('inviteNotice') }}</p>
      <label class="block text-sm font-semibold">{{ label('inviteToken') }}<input id="sdl-invite-token" v-model="inviteCode" type="password" autocomplete="off" maxlength="64" :disabled="authBusy" class="mt-1 w-full rounded-xl border border-slate-600 bg-slate-800 p-3"/></label>
      <label class="block text-sm font-semibold">{{ label('inviteEmail') }}<input id="sdl-invite-email" v-model="inviteEmail" type="email" autocomplete="email" :disabled="authBusy" class="mt-1 w-full rounded-xl border border-slate-600 bg-slate-800 p-3"/></label>
      <button type="submit" :disabled="authBusy" class="min-h-12 w-full rounded-xl bg-blue-600 p-3 font-bold text-white disabled:opacity-50">{{ label('continueVerified') }}</button>
      <p class="text-xs text-slate-400">{{ label('inviteFootnote') }}</p>
     </form>
     <p v-else-if="authMethod==='phone'" class="mt-3 text-sm text-amber-300">{{ label('phoneUnavailable') }}</p>
     <form v-else-if="authMethod==='otp'" @submit.prevent="otpSent?verifyOtpCode():requestEmailOtp()" class="mt-4 space-y-3"><label class="block text-sm font-semibold">{{label('emailLabel')}}<input v-model="loginEmail" type="email" required autocomplete="email" :disabled="authBusy" class="mt-1 w-full rounded-xl border border-slate-600 bg-slate-800 p-3 text-base"/></label><label v-if="otpSent" class="block text-sm font-semibold">{{label('code')}}<input v-model="loginOtpCode" required inputmode="numeric" autocomplete="one-time-code" :maxlength="otpMaxLength" :pattern="otpPattern" class="mt-1 w-full rounded-xl border border-slate-600 bg-slate-800 p-3 text-base tracking-widest"/></label><button type="submit" :disabled="authBusy" class="sdl-primary w-full p-3 font-bold">{{otpSent?label('signin'):label('sendCode')}}</button><button v-if="otpSent" type="button" @click="requestEmailOtp" :disabled="authBusy" class="sdl-secondary w-full p-3 font-semibold">{{label('resend')}}</button></form>
     <div class="mt-2 flex flex-wrap items-center justify-between gap-2"><button type="button" @click="selectMethod('invite')" :aria-pressed="authMethod==='invite'" class="min-h-11 text-sm font-semibold text-cyan-300">{{ label('invitation') }}</button></div>
     <p class="mt-2 text-xs leading-relaxed text-slate-400">{{ label('browser') }}</p>
     <p v-if="authNotice" role="status" class="mt-3 rounded-lg border border-amber-700 p-3 text-sm text-amber-300">{{ authNotice }}</p>
     <p v-if="authError" role="alert" class="mt-3 rounded-lg border border-rose-700 p-3 text-sm text-rose-200">{{ authError }}</p>
    </div>
    <p class="mt-4 rounded-xl border border-emerald-400/20 bg-emerald-950/20 p-3 text-sm text-slate-300"><strong class="text-emerald-300">{{ label('ask') }}</strong> {{ label('askText') }}</p>
   </div>
  </div>
 </section>`
};
