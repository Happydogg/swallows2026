// AUTH-01 + Stitch Sign-In: use the existing auth controller; unsupported providers stay inert.
import {EMAIL_OTP_MAX_LENGTH,EMAIL_OTP_PATTERN} from '../js/onboardingConsent02.js';
import {RegistrationLegalPanel} from './RegistrationLegalPanel.js';
import { SUBMISSION_FEATURES_ENABLED } from '../js/config.js';
const words={
 en:{
  badge:'Invite Only',
  clubhouseBadge:'Private Team & Family Clubhouse',
  or:'or continue with',
  tagGrowth:'Growth Tracking',
  tagStats:'Official Stats',
  tagVideos:'Private Videos',
  welcome:'Welcome to the team',
  story:"Follow your child's sporting journey.",
  storyBody:'Capture growth milestones, celebrate verified combine stats, and keep every game-day clip in one private space for families and coaches.',
  description:"Sign in to view your player's progress and team updates.",
  google:'Continue with Google',
  googleShort:'Google',
  email:'Continue with Email',
  emailShort:'Email code',
  code:'One-time verification code',
  sendCode:'Send email code',
  password:'Sign in with Password',
  passwordShort:'Password',
  emailLabel:'Email address',
  passwordLabel:'Password',
  signin:'Sign in securely',
  working:'Working securely…',
  forgot:'Forgot password?',
  resend:'Resend verification code',
  unavailable:'Not available yet',
  language:'Language',
  invitation:'Invitation',
  invitePrompt:'Have an invitation link or code?',
  inviteTitle:'Welcome to Sideline Diary',
  inviteHelp:'Sign in with the email your Team Manager invited. Your child’s details remain private until verification.',
  inviteNotice:'Received a WhatsApp invitation? Sign in with the invited verified email. A link alone cannot grant access.',
  inviteToken:'Private invitation token',
  inviteEmail:'Invited email',
  continueVerified:'Continue with verified email',
  inviteFootnote:'The link is verified only after sign-in. New account activation requires the approved privacy notice.',
  phoneUnavailable:'SMS/WhatsApp OTP is not yet configured. Use password sign-in.',
  ask:'Need an invitation?',
  askText:'Ask your Team Manager — public registration is not available.',
  browser:'Opening from WhatsApp? Use Safari or Chrome for Google sign-in.',
  existing:'Already have an account? Sign in with your password.',
  invalid:'This invitation link is incomplete or invalid. Ask your Team Manager for a new link.',
  pending:'Invitation received. Sign in to continue. The invitation is not verified yet.',
  hide:'Hide',
  show:'Show',
  reset:'Password reset is not available yet. Contact your Team Manager for assistance.'
 },
 zh:{
  badge:'僅限受邀成員',
  clubhouseBadge:'私人球隊與家庭空間',
  or:'或使用以下方式登入',
  tagGrowth:'成長紀錄',
  tagStats:'官方數據',
  tagVideos:'私人影片',
  welcome:'歡迎加入球隊',
  story:'記錄孩子的運動旅程。',
  storyBody:'追蹤成長里程碑、見證官方測試數據，並在專屬私人空間珍藏每一段比賽與訓練影片。',
  description:'登入以查看球員進度及球隊最新動態。',
  google:'使用 Google 繼續',
  googleShort:'Google',
  email:'使用電郵繼續',
  emailShort:'電郵驗證碼',
  code:'一次性驗證碼',
  sendCode:'發送電郵驗證碼',
  password:'使用密碼登入',
  passwordShort:'密碼登入',
  emailLabel:'電郵地址',
  passwordLabel:'密碼',
  signin:'安全登入',
  working:'正在處理…',
  forgot:'忘記密碼？',
  resend:'重新發送驗證碼',
  unavailable:'尚未開放',
  language:'語言',
  invitation:'邀請',
  invitePrompt:'已有邀請連結或邀請碼？',
  inviteTitle:'歡迎使用 Sideline Diary',
  inviteHelp:'請使用領隊邀請的電郵登入。驗證前不會顯示孩子的資料。',
  inviteNotice:'收到 WhatsApp 邀請？請使用受邀的已驗證電郵登入，單憑連結無法取得存取權。',
  inviteToken:'私人邀請碼',
  inviteEmail:'受邀電郵地址',
  continueVerified:'使用已驗證電郵繼續',
  inviteFootnote:'登入後才會驗證連結。啟用新帳戶須先同意已核准的私隱聲明。',
  phoneUnavailable:'短訊／WhatsApp 驗證碼尚未設定，請使用密碼登入。',
  ask:'需要邀請？',
  askText:'請向領隊索取私人邀請——不設公開註冊。',
  browser:'從 WhatsApp 開啟？請改用 Safari 或 Chrome 進行 Google 登入。',
  existing:'已有帳戶？請使用密碼登入。',
  invalid:'邀請連結不完整或無效，請向領隊索取新連結。',
  pending:'已收到邀請。登入以繼續，邀請尚未驗證。',
  hide:'隱藏',
  show:'顯示',
  reset:'密碼重設尚未開放，請聯絡領隊。'
 },
 ja:{
  badge:'招待制',
  clubhouseBadge:'チーム＆ファミリー専用スペース',
  or:'または別の方法で続行',
  tagGrowth:'成長記録',
  tagStats:'公式データ',
  tagVideos:'限定動画',
  welcome:'チームへようこそ',
  story:'お子さまのスポーツの歩みを記録。',
  storyBody:'成長のマイルストーンや公式計測データ、試合のクリップをご家族とコーチだけの安全な空間にまとめます。',
  description:'ログインして選手の成長やチーム情報をご確認ください。',
  google:'Google で続行',
  googleShort:'Google',
  email:'メールで続行',
  emailShort:'確認コード',
  code:'ワンタイム確認コード',
  sendCode:'確認コードを送信',
  password:'パスワードでログイン',
  passwordShort:'パスワード',
  emailLabel:'メールアドレス',
  passwordLabel:'パスワード',
  signin:'安全にログイン',
  working:'処理中…',
  forgot:'パスワードをお忘れですか？',
  resend:'確認コードを再送',
  unavailable:'準備中',
  language:'言語',
  invitation:'招待',
  invitePrompt:'招待リンクまたはコードをお持ちですか？',
  inviteTitle:'Sideline Diary へようこそ',
  inviteHelp:'招待されたメールアドレスでログインしてください。確認前にお子さまの情報は表示されません。',
  inviteNotice:'WhatsApp の招待を受け取りましたか？招待された認証済みメールでログインしてください。リンクだけではアクセスできません。',
  inviteToken:'招待トークン',
  inviteEmail:'招待されたメールアドレス',
  continueVerified:'認証済みメールで続行',
  inviteFootnote:'リンクはログイン後に確認されます。新規アカウント有効化には承認済みプライバシー通知への同意が必要です。',
  phoneUnavailable:'SMS / WhatsApp 確認コードは未設定です。パスワードでログインしてください。',
  ask:'招待が必要ですか？',
  askText:'チーム管理者に招待を依頼してください。一般登録はできません。',
  browser:'WhatsApp 内から開いた場合は Safari または Chrome で Google ログインをご利用ください。',
  existing:'アカウントをお持ちの場合はパスワードでログイン。',
  invalid:'招待リンクが無効です。チーム管理者に新しいリンクを依頼してください。',
  pending:'招待を受け取りました。ログインして続行してください。招待は未確認です。',
  hide:'非表示',
  show:'表示',
  reset:'パスワード再設定は準備中です。チーム管理者にお問い合わせください。'
 }
};

export const LoginLanding={
 name:'LoginLanding',
 components:{RegistrationLegalPanel},
 props:{
  controller:{type:Object,required:true},
  registration:{type:Object,default:null},
  currentLang:{type:String,default:'en'},
  invitationStatus:{type:String,default:''}
 },
 emits:['change-language','cancel-invitation'],
 setup(props){
  const revealPassword=Vue.ref(false),showReset=Vue.ref(false);
  const label=key=>(words[props.currentLang]||words.en)[key]||words.en[key]||key;
  const selectMethod=method=>{revealPassword.value=false;showReset.value=false;props.controller.setAuthMethod(method);};
  return {
   ...props.controller,
   otpMaxLength:EMAIL_OTP_MAX_LENGTH,
   otpPattern:EMAIL_OTP_PATTERN,
   revealPassword,
   showReset,
   label,
   selectMethod,
   registrationEnabled: SUBMISSION_FEATURES_ENABLED
  };
 },
 template:`
 <div class="sd-login sd-login-modern sd-auth-entry relative overflow-hidden rounded-3xl border border-white/15 text-slate-100 shadow-2xl shadow-black/50 no-print">
  <div class="sd-ambient-layer" aria-hidden="true">
   <div class="sd-ambient-glow-1"></div>
   <div class="sd-ambient-glow-2"></div>
   <div class="sd-ambient-glow-3"></div>
  </div>

  <main aria-label="Sideline Diary invitation-only sign in" class="relative z-10 w-full">
   <section class="grid lg:grid-cols-12 overflow-hidden">
    <!-- Left Hero Story Panel (Desktop) -->
    <div class="sd-login-story relative hidden lg:col-span-7 lg:flex lg:min-h-[640px] lg:flex-col lg:justify-between p-10 overflow-hidden">
     <!-- Self-contained dusk baseball stadium atmospheric artwork (zero external network dependencies) -->
     <svg viewBox="0 0 800 680" preserveAspectRatio="xMidYMid slice" aria-hidden="true" class="pointer-events-none absolute inset-0 h-full w-full">
      <defs>
       <linearGradient id="sd-sky" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#0b2842"/>
        <stop offset="52%" stop-color="#113d5e"/>
        <stop offset="76%" stop-color="#194a59"/>
        <stop offset="100%" stop-color="#071a29"/>
       </linearGradient>
       <radialGradient id="sd-light-l" cx="22%" cy="18%" r="36%">
        <stop offset="0%" stop-color="#fff4d6" stop-opacity="0.55"/>
        <stop offset="35%" stop-color="#93c5fd" stop-opacity="0.22"/>
        <stop offset="100%" stop-color="#071929" stop-opacity="0"/>
       </radialGradient>
       <radialGradient id="sd-light-r" cx="78%" cy="16%" r="34%">
        <stop offset="0%" stop-color="#fef3c7" stop-opacity="0.48"/>
        <stop offset="38%" stop-color="#8ad66b" stop-opacity="0.16"/>
        <stop offset="100%" stop-color="#071929" stop-opacity="0"/>
       </radialGradient>
       <linearGradient id="sd-turf" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#2c6f2d" stop-opacity="0.9"/>
        <stop offset="55%" stop-color="#1a4b2c" stop-opacity="0.92"/>
        <stop offset="100%" stop-color="#071a29" stop-opacity="1"/>
       </linearGradient>
       <radialGradient id="sd-infield" cx="50%" cy="76%" r="38%">
        <stop offset="0%" stop-color="#a67c52" stop-opacity="0.42"/>
        <stop offset="65%" stop-color="#6b4f35" stop-opacity="0.18"/>
        <stop offset="100%" stop-color="#1a4b2c" stop-opacity="0"/>
       </radialGradient>
      </defs>
      <rect width="800" height="680" fill="url(#sd-sky)"/>
      <rect width="800" height="680" fill="url(#sd-light-l)"/>
      <rect width="800" height="680" fill="url(#sd-light-r)"/>
      <!-- Distant stadium light towers -->
      <g stroke="#cbd5e1" stroke-opacity="0.24" stroke-width="3">
       <line x1="176" y1="128" x2="176" y2="395"/>
       <line x1="624" y1="112" x2="624" y2="390"/>
      </g>
      <g fill="#fef9c3" fill-opacity="0.72">
       <rect x="150" y="114" width="52" height="16" rx="4"/>
       <rect x="598" y="98" width="52" height="16" rx="4"/>
      </g>
      <!-- Stadium stands silhouette -->
      <path d="M0 395 Q200 356 400 364 Q600 372 800 342 L800 432 L0 432 Z" fill="#071d31" fill-opacity="0.76"/>
      <!-- Outfield grass sweep -->
      <path d="M0 412 Q400 368 800 412 L800 680 L0 680 Z" fill="url(#sd-turf)"/>
      <!-- Mowing stripes -->
      <g fill="#418b31" fill-opacity="0.14">
       <polygon points="80,418 150,410 70,680 -40,680"/>
       <polygon points="240,400 310,396 290,680 185,680"/>
       <polygon points="410,396 485,400 540,680 420,680"/>
       <polygon points="580,406 655,414 780,680 655,680"/>
      </g>
      <!-- Infield dirt arc & foul lines -->
      <ellipse cx="400" cy="548" rx="285" ry="118" fill="url(#sd-infield)"/>
      <g stroke="#ffffff" stroke-opacity="0.28" stroke-width="2.5" fill="none">
       <line x1="400" y1="622" x2="90" y2="414"/>
       <line x1="400" y1="622" x2="710" y2="414"/>
       <path d="M242 516 Q400 452 558 516"/>
      </g>
      <!-- Subtle diamond bases -->
      <rect x="394" y="476" width="12" height="12" transform="rotate(45 400 482)" fill="#ffffff" fill-opacity="0.45"/>
      <rect x="395" y="614" width="10" height="10" transform="rotate(45 400 619)" fill="#ffffff" fill-opacity="0.55"/>
     </svg>
     <div class="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#05111c]/95 via-[#071929]/50 to-[#071929]/30" aria-hidden="true"></div>
     <div class="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#05111c]/45 via-transparent to-[#0d2133]/80" aria-hidden="true"></div>

     <div class="relative z-10 flex items-center justify-between gap-4">
      <picture class="sd-brand-story max-w-[204px]">
       <img src="./assets/brand/horizontal-dark.svg" alt="Sideline Diary" width="535" height="120" class="sd-wordmark">
      </picture>
     </div>

     <div class="relative z-10 max-w-md space-y-5">
      <div class="inline-flex items-center gap-2 rounded-full border border-white/20 bg-[#071929]/70 px-3 py-1.5 text-xs font-semibold text-slate-100 backdrop-blur-md">
       <span class="h-2 w-2 rounded-full bg-[#8ad66b]"></span>
       <span>{{ label('clubhouseBadge') }}</span>
      </div>
      <h2 class="text-4xl font-black leading-[1.1] tracking-tight text-white drop-shadow-sm">{{ label('story') }}</h2>
      <p class="text-base leading-relaxed text-slate-200/95">{{ label('storyBody') }}</p>
      <div class="flex flex-wrap gap-2.5 pt-1 text-xs font-semibold text-white">
       <span class="rounded-full border border-white/20 bg-white/10 px-3.5 py-1.5 backdrop-blur-md">{{ label('tagGrowth') }}</span>
       <span class="rounded-full border border-white/20 bg-white/10 px-3.5 py-1.5 backdrop-blur-md">{{ label('tagStats') }}</span>
       <span class="rounded-full border border-white/20 bg-white/10 px-3.5 py-1.5 backdrop-blur-md">{{ label('tagVideos') }}</span>
      </div>
     </div>
    </div>

    <!-- Right Sign-In Form Panel (Desktop + Mobile) -->
    <div class="sd-login-form lg:col-span-5 flex flex-col justify-between p-4 sm:p-8 lg:border-l lg:border-white/10 lg:bg-[#0a1c2c]/90 lg:p-9">
     <div>
      <!-- Top Header: Mobile wordmark + Language pill (Desktop shows Language pill top-right) -->
      <header class="mb-5 flex items-center justify-between gap-3 lg:mb-0 lg:justify-end">
       <picture class="sd-brand-login max-w-[176px] min-w-0 lg:hidden">
        <img src="./assets/brand/horizontal-dark.svg" alt="Sideline Diary" width="535" height="120" class="sd-wordmark">
       </picture>
       <label class="ml-auto">
        <span class="sr-only">{{ label('language') }}</span>
        <select aria-label="Language" :value="currentLang" @change="$emit('change-language',$event.target.value)"
         class="min-h-10 rounded-full border border-white/15 bg-white/5 px-3.5 py-1.5 text-xs font-medium text-slate-200">
         <option value="en">English</option>
         <option value="zh">繁體中文</option>
         <option value="ja">日本語</option>
        </select>
       </label>
      </header>

      <!-- Card surface on mobile, seamless inside right panel on desktop -->
      <div class="sd-login-card rounded-2xl border border-white/15 bg-[#0d2133]/85 p-5 shadow-xl shadow-black/30 backdrop-blur-md lg:mt-6 lg:rounded-none lg:border-0 lg:bg-transparent lg:p-0 lg:shadow-none lg:backdrop-blur-none">
       <div>
        <span class="sd-invite-pill inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-bold uppercase tracking-wider">
         <span class="h-1.5 w-1.5 rounded-full bg-[#8ad66b]"></span>
         <span>{{ label('badge') }}</span>
        </span>
        <h1 class="mt-3.5 text-2xl font-black tracking-tight text-white">{{ invitationStatus ? label('inviteTitle') : label('welcome') }}</h1>
        <p class="mt-1 text-sm text-slate-300">{{ invitationStatus ? label('inviteHelp') : label('description') }}</p>
       </div>

       <p v-if="invitationStatus" role="status" class="mt-4 rounded-xl border border-amber-500/50 bg-amber-950/30 p-3 text-sm text-amber-200">{{ label(invitationStatus==='invalid'?'invalid':'pending') }}</p>
       <registration-legal-panel v-if="invitationStatus==='received'&&registration" :controller="registration" :current-lang="currentLang" @cancel="$emit('cancel-invitation')"></registration-legal-panel>

       <!-- Password Sign-In Form -->
       <form v-if="authMethod==='email'" @submit.prevent="signIn()" class="mt-6 space-y-4">
        <label for="sdl-email" class="block text-xs font-semibold uppercase tracking-wide text-slate-300">
         {{ label('emailLabel') }}
         <input id="sdl-email" v-model="loginEmail" type="email" required autocomplete="username" inputmode="email" :disabled="authBusy" placeholder="you@example.com"
          class="mt-1.5 block w-full rounded-xl border border-white/15 bg-[#071624] px-3.5 py-3 text-base font-normal normal-case tracking-normal text-white placeholder-slate-500"/>
        </label>
        <div>
         <div class="flex items-center justify-between gap-2">
          <label for="sdl-password" class="text-xs font-semibold uppercase tracking-wide text-slate-300">{{ label('passwordLabel') }}</label>
          <button type="button" @click="recoverPassword" :disabled="authBusy||!providerEnabled" class="sd-link-accent text-xs font-semibold hover:underline disabled:opacity-50">{{ label('forgot') }}</button>
         </div>
         <div class="relative mt-1.5">
          <input id="sdl-password" v-model="loginPassword" :type="revealPassword?'text':'password'" required autocomplete="current-password" :disabled="authBusy"
           class="w-full rounded-xl border border-white/15 bg-[#071624] py-3 pl-3.5 pr-16 text-base text-white"/>
          <button type="button" :disabled="authBusy" @click="revealPassword=!revealPassword" :aria-label="revealPassword?'Hide password':'Show password'"
           class="absolute inset-y-0 right-2.5 px-2 text-xs font-semibold text-slate-300 hover:text-white">{{ label(revealPassword?'hide':'show') }}</button>
         </div>
        </div>
        <button type="submit" :disabled="authBusy" class="sd-submit-cta min-h-12 w-full rounded-xl bg-[#286c29] px-4 py-3 text-sm font-bold text-white shadow-md shadow-[#286c29]/30 transition-colors disabled:opacity-50">{{ label(authBusy?'working':'signin') }}</button>
       </form>

       <!-- Manual Invitation Code Form -->
       <form v-else-if="authMethod==='invite'" @submit.prevent="redeemInvitation" class="mt-6 space-y-3.5">
        <p class="text-sm text-slate-300">{{ label('inviteNotice') }}</p>
        <label class="block text-xs font-semibold uppercase tracking-wide text-slate-300">
         {{ label('inviteToken') }}
         <input id="sdl-invite-token" v-model="inviteCode" type="password" autocomplete="off" maxlength="64" :disabled="authBusy"
          class="mt-1.5 w-full rounded-xl border border-white/15 bg-[#071624] px-3.5 py-3 text-base font-normal normal-case tracking-normal text-white"/>
        </label>
        <label class="block text-xs font-semibold uppercase tracking-wide text-slate-300">
         {{ label('inviteEmail') }}
         <input id="sdl-invite-email" v-model="inviteEmail" type="email" autocomplete="email" :disabled="authBusy"
          class="mt-1.5 w-full rounded-xl border border-white/15 bg-[#071624] px-3.5 py-3 text-base font-normal normal-case tracking-normal text-white"/>
        </label>
        <button type="submit" :disabled="authBusy" class="sd-submit-cta min-h-12 w-full rounded-xl bg-[#286c29] p-3 text-sm font-bold text-white shadow-md shadow-[#286c29]/30 disabled:opacity-50">{{ label('continueVerified') }}</button>
        <p class="text-xs text-slate-400">{{ label('inviteFootnote') }}</p>
       </form>

       <!-- Phone OTP Unavailable Notice -->
       <p v-else-if="authMethod==='phone'" class="mt-5 rounded-xl border border-amber-500/40 bg-amber-950/25 p-3 text-sm text-amber-200">{{ label('phoneUnavailable') }}</p>

       <!-- One-Time Email Code Form -->
       <form v-else-if="authMethod==='otp'" @submit.prevent="otpSent?verifyOtpCode():requestEmailOtp()" class="mt-6 space-y-3.5">
        <label class="block text-xs font-semibold uppercase tracking-wide text-slate-300">
         {{ label('emailLabel') }}
         <input v-model="loginEmail" type="email" required autocomplete="email" :disabled="authBusy" placeholder="you@example.com"
          class="mt-1.5 w-full rounded-xl border border-white/15 bg-[#071624] px-3.5 py-3 text-base font-normal normal-case tracking-normal text-white placeholder-slate-500"/>
        </label>
        <label v-if="otpSent" class="block text-xs font-semibold uppercase tracking-wide text-slate-300">
         {{ label('code') }}
         <input v-model="loginOtpCode" required inputmode="numeric" autocomplete="one-time-code" :maxlength="otpMaxLength" :pattern="otpPattern"
          class="mt-1.5 w-full rounded-xl border border-white/15 bg-[#071624] px-3.5 py-3 text-base font-mono tracking-widest text-white"/>
        </label>
        <button type="submit" :disabled="authBusy" class="sd-submit-cta min-h-12 w-full rounded-xl bg-[#286c29] p-3 text-sm font-bold text-white shadow-md shadow-[#286c29]/30 disabled:opacity-50">{{ otpSent?label('signin'):label('sendCode') }}</button>
        <button v-if="otpSent" type="button" @click="requestEmailOtp" :disabled="authBusy" class="sd-provider-btn min-h-11 w-full rounded-xl border border-white/15 px-3 py-2.5 text-sm font-semibold text-white disabled:opacity-50">{{ label('resend') }}</button>
       </form>

       <!-- Divider -->
       <div class="my-5 flex items-center gap-3 lg:my-6" aria-hidden="true">
        <span class="h-px flex-1 bg-white/10"></span>
        <span class="text-[11px] font-semibold uppercase tracking-wider text-slate-400">{{ label('or') }}</span>
        <span class="h-px flex-1 bg-white/10"></span>
       </div>

       <!-- 2-Column Provider & Method Row -->
       <div class="grid grid-cols-2 gap-2.5 sm:gap-3" aria-label="Authentication method">
        <button type="button" @click="googleSignIn" :disabled="!providerEnabled||authBusy||invitationStatus==='received'" :aria-label="label('google')"
         class="sd-provider-btn flex min-h-12 items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/5 px-3 py-2.5 text-sm font-semibold text-white transition-colors disabled:opacity-50">
         <svg class="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true"><path fill="#4285F4" d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.51h6.47a5.54 5.54 0 0 1-2.4 3.64v3.02h3.88c2.27-2.09 3.54-5.17 3.54-8.9z"/><path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.02c-1.08.72-2.45 1.15-4.05 1.15-3.12 0-5.77-2.11-6.72-4.96H1.29v3.12A12 12 0 0 0 12 24z"/><path fill="#FBBC05" d="M5.28 14.26A7.2 7.2 0 0 1 4.9 12c0-.78.14-1.54.38-2.26V6.62H1.29a12 12 0 0 0 0 10.76l3.99-3.12z"/><path fill="#EA4335" d="M12 4.77c1.76 0 3.34.61 4.58 1.8l3.43-3.43C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.29 6.62l3.99 3.12C6.23 6.88 8.88 4.77 12 4.77z"/></svg>
         <span>{{ label('googleShort') }}</span>
        </button>
        <button v-if="authMethod==='email'" type="button" @click="selectMethod('otp')" :aria-pressed="authMethod==='otp'" :aria-label="label('email')" :disabled="!providerEnabled||authBusy||invitationStatus==='received'"
         class="sd-provider-btn flex min-h-12 items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/5 px-3 py-2.5 text-sm font-semibold text-white transition-colors disabled:opacity-50">
         <svg class="h-4 w-4 shrink-0 text-slate-300" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="4" width="20" height="16" rx="2"/><path d="m22 7-10 6L2 7"/></svg>
         <span>{{ label('emailShort') }}</span>
        </button>
        <button v-else type="button" @click="selectMethod('email')" :aria-pressed="authMethod==='email'" :aria-label="label('password')"
         class="sd-provider-btn flex min-h-12 items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/5 px-3 py-2.5 text-sm font-semibold text-white transition-colors">
         <svg class="h-4 w-4 shrink-0 text-slate-300" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>
         <span>{{ label('passwordShort') }}</span>
        </button>
       </div>

       <!-- Invitation Link / Code Toggle -->
       <div class="mt-4 text-center">
        <button type="button" @click="selectMethod(authMethod==='invite'?'email':'invite')" :aria-pressed="authMethod==='invite'" :aria-label="label('invitation')"
         class="sd-link-accent min-h-10 px-3 text-xs font-semibold hover:underline">
         <span>{{ authMethod==='invite' ? label('existing') : label('invitePrompt') }}</span>
         <span class="sr-only"> {{ label('invitation') }}</span>
        </button>
       </div>

       <p v-if="authNotice" role="status" class="mt-3 rounded-xl border border-amber-500/50 bg-amber-950/30 p-3 text-sm text-amber-200">{{ authNotice }}</p>
       <p v-if="authError" role="alert" class="mt-3 rounded-xl border border-rose-500/50 bg-rose-950/30 p-3 text-sm text-rose-200">{{ authError }}</p>
      </div>
     </div>

     <!-- Clean Footer -->
     <footer class="mt-5 rounded-xl border border-white/10 bg-white/[0.03] px-4 py-3 text-center text-xs leading-relaxed text-slate-400 lg:mt-6">
      <p><strong class="text-slate-200">{{ label('ask') }}</strong> {{ label('askText') }}</p>
      <p class="mt-1 text-[11px] text-slate-400">{{ label('browser') }}</p>
     </footer>
    </div>
   </section>
  </main>
 </div>`
};
