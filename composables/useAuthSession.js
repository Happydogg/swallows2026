// SDL-004-005: staging authentication/read-only workspace.
// Server RLS, not this client state, determines data access.
import { SUBMISSION_FEATURES_ENABLED, supabaseClient } from '../js/config.js';
import {AUTH02_GOOGLE_ACCEPTED,AUTH02_EMAIL_ACCEPTED,resolveAuthRedirect,isEmailOtp} from '../js/onboardingConsent02.js';
import { fetchAccountContext } from '../js/accountContextService.js';
const { ref, computed } = Vue;

export function useAuthSession({ onIdentityChange = () => {}, onAuthenticated = async () => {}, onContextChange = () => {}, onInvitation=()=>{}, onVerifiedInvitationSession=()=>{},onSignedOut=()=>{} } = {}) {
  const authReady = ref(false);
  const authUser = ref(null);
  let verifiedInvitationUser = null;
  const authError = ref('');
  const authNotice = ref('');
  const authBusy = ref(false);
  const authMethod = ref('email');
  const loginEmail = ref('');
  const loginPassword = ref('');
  const loginPhone = ref('');
  const loginOtpCode = ref('');
  const otpSent = ref(false);
  const recoveryMode = ref(false);
  let otpEmail = '';
  const authRedirect = resolveAuthRedirect();
  const providerEnabled = AUTH02_GOOGLE_ACCEPTED && AUTH02_EMAIL_ACCEPTED && Boolean(authRedirect);
  const inviteCode = ref('');
  const inviteEmail = ref('');
  const orgMemberships = ref([]);
  const teamMemberships = ref([]);
  const guardianLinks = ref([]);
  const accountContext = ref(null);

  const hasRole = role => !authError.value && accountContext.value?.roles.includes(role) === true;
  const isTeamCoach = computed(() => hasRole('coach'));
  const isOrgAdmin = computed(() => hasRole('club_admin'));
  const isTeamManager = computed(() => hasRole('manager'));
  const isPlatformAdmin = computed(() => hasRole('platform_admin') && accountContext.value?.platform?.view === true);
  const platformSensitiveWrite = computed(() => isPlatformAdmin.value && accountContext.value?.platform?.sensitive_write === true);
  const isVerifiedGuardian = computed(() => hasRole('guardian') && guardianLinks.value.some(m => m.status === 'verified'));
  const isParentOnly = computed(() => !isTeamCoach.value && !isOrgAdmin.value && !isTeamManager.value && !isPlatformAdmin.value && isVerifiedGuardian.value);

  // Every session transition invalidates work started by the previous session,
  // even when a user signs out and back in with the same account.
  let sessionVersion = 0;
  let contextVersion = 0;
  let actionVersion = 0;
  let refreshTimer = null;
  let subscription = null;
  let disposed = false;

  const captureIdentity = () => ({ version: sessionVersion, contextVersion, userId: authUser.value?.id });
  const isCurrentIdentity = identity => !disposed && Boolean(identity.userId) &&
    identity.version === sessionVersion && identity.contextVersion === contextVersion && identity.userId === authUser.value?.id;

  const captureInvitationSession = () => ({version:sessionVersion,contextVersion,userId:verifiedInvitationUser?.id});
  const isCurrentInvitationSession = identity => !disposed && !!identity?.userId && identity.version===sessionVersion && identity.contextVersion===contextVersion && identity.userId===verifiedInvitationUser?.id && identity.userId===authUser.value?.id;

  function invalidateIdentity() {
    const previousId=authUser.value?.id;
    sessionVersion++;
    clearTimeout(refreshTimer);
    refreshTimer = null;
    authUser.value = null;
    verifiedInvitationUser = null;
    orgMemberships.value = [];
    teamMemberships.value = [];
    guardianLinks.value = [];
    accountContext.value = null;
    loginPassword.value = '';
    loginPhone.value = '';
    loginOtpCode.value = '';
    otpSent.value = false;
    otpEmail = '';
    inviteCode.value = '';
    inviteEmail.value = '';
    authError.value = '';
    authNotice.value = '';
    onIdentityChange({userId:previousId});
    return sessionVersion;
  }

  function setAuthMethod(method) {
    if (!['email', 'phone', 'otp', 'invite'].includes(method)) return;
    authMethod.value = method;
    authError.value = '';
    authNotice.value = '';
  }

  function requestPhoneOtp() {
    if (disposed || authBusy.value) return;
    authError.value = '';
    authNotice.value = '';
    const phone = loginPhone.value.trim();
    if (!/^\+?[0-9\s()-]{8,20}$/.test(phone)) {
      authError.value = 'Enter a valid mobile phone number including country code (e.g. +852 9000 0000).';
      return;
    }
    authNotice.value = 'Phone OTP sign-in awaits SMS/WhatsApp provider configuration and backend verification. Please use email and password during staging.';
  }

  async function authAction(work,success) {
    if(disposed || authBusy.value || !providerEnabled)return;
    const action=++actionVersion;
    authBusy.value=true;authError.value='';authNotice.value='';
    try{const r=await work();if(r.error)throw r.error;if(action===actionVersion&&!disposed)success?.();}
    catch{if(action===actionVersion&&!disposed){const message='Authentication could not be completed. Check your details and try again.';if(authUser.value&&!recoveryMode.value)authNotice.value=message;else authError.value=message;}}
    finally{if(action===actionVersion&&!disposed)authBusy.value=false;}
  }
  function requestEmailOtp(){
    const email=loginEmail.value.trim().toLowerCase();
    if(!/^\S+@\S+\.\S+$/.test(email)){authError.value='Enter a valid email address.';return;}
    return authAction(()=>supabaseClient.auth.signInWithOtp({email,options:{shouldCreateUser:false}}),()=>{otpEmail=email;otpSent.value=true;loginOtpCode.value='';authNotice.value='Check your email for the verification code.';});
  }
  function googleSignIn(){if(!authRedirect)return;return authAction(()=>supabaseClient.auth.signInWithOAuth({provider:'google',options:{redirectTo:authRedirect,queryParams:{prompt:'select_account'}}}));}
  function recoverPassword(){
    if(!authRedirect)return;
    const email=loginEmail.value.trim();
    if(!/^\S+@\S+\.\S+$/.test(email)){authError.value='Enter your email address first.';return;}
    return authAction(()=>supabaseClient.auth.resetPasswordForEmail(email,{redirectTo:authRedirect}),()=>{authNotice.value='If an account exists, check your email for the password recovery link.';});
  }
  async function setNewPassword(){
    const password=loginPassword.value;
    if(password.length<12){authError.value='Use at least 12 characters.';return;}
    if(!authUser.value||!authReady.value)return;
    return authAction(()=>supabaseClient.auth.updateUser({password}),()=>{loginPassword.value='';recoveryMode.value=false;authNotice.value='Password updated.';});
  }
  function verifyOtpCode() {
    if (disposed || authBusy.value) return;
    authError.value = '';
    authNotice.value = '';
    const code = loginOtpCode.value.trim();
    if (!isEmailOtp(code)) {
      authError.value = 'Enter the full 6- or 8-digit verification code.';
      return;
    }
    if(!otpSent.value||!otpEmail||loginEmail.value.trim().toLowerCase()!==otpEmail){authError.value='Request a code for this email first.';return;}
    return authAction(()=>supabaseClient.auth.verifyOtp({email:otpEmail,token:code,type:'email'}));
  }

  function redeemInvitation() {
    if (disposed || authBusy.value) return;
    authError.value = '';
    authNotice.value = '';
    const code = inviteCode.value.trim();
    if (!code || code.length < 6) {
      authError.value = 'Enter a valid club invitation code provided by your team administrator.';
      return;
    }
    if(!/^[a-f0-9]{64}$/.test(code)){authError.value='Enter the complete secure invitation token from your club link.';return;}
    onInvitation(code);if(inviteEmail.value.trim())loginEmail.value=inviteEmail.value.trim();inviteCode.value='';inviteEmail.value='';setAuthMethod('email');
    authNotice.value='Sign in with your invited verified email. Your invitation will be checked before any guardian association is created.';
  }

  async function refreshIdentity(version,notify=true) {
    const revision = ++contextVersion;
    const current = () => !disposed && version === sessionVersion && revision === contextVersion;
    let verifiedUser = null;
    try {
      // getUser verifies the JWT with the authentication server.
      const { data, error } = await supabaseClient.auth.getUser();
      if (!current()) return;
      if (error || !data?.user) {
        authUser.value = null;
        verifiedInvitationUser = null;
        if (error) authError.value = error.message || 'Session verification failed';
        return;
      }
      verifiedUser = data.user;
      verifiedInvitationUser = data.user.email_confirmed_at && !data.user.is_anonymous ? data.user : null;
      const context = await fetchAccountContext(data.user.id);
      if (!current()) return;
      // Keep the established narrow guardian projection (the new context only
      // reports a guardian link count, not athlete identifiers).
      const links = context.roles.includes('guardian')
        ? await supabaseClient.from('athlete_guardians').select('athlete_id, relationship, status')
        : { data: [], error: null };
      if (!current()) return;
      if (links.error) throw links.error;
      authUser.value = verifiedUser;
      orgMemberships.value = context.direct_memberships.organizations;
      teamMemberships.value = context.direct_memberships.teams;
      guardianLinks.value = (links.data || []).filter(link => link.status === 'verified');
      authError.value = '';
      accountContext.value = context;
      authReady.value = true;
      if(notify)await onAuthenticated();
    } catch (error) {
      if (current()) {
        authUser.value = verifiedUser;
        accountContext.value = null;
        orgMemberships.value = []; teamMemberships.value = []; guardianLinks.value = [];
        authError.value = error.message || 'Authentication could not be verified';
      }
    } finally {
      if (current()) {authReady.value = true;if(verifiedInvitationUser&&authUser.value?.id===verifiedInvitationUser.id)onVerifiedInvitationSession(verifiedInvitationUser);}
    }
  }

  // Supabase emits SIGNED_IN when a tab regains focus, and TOKEN_REFRESHED as
  // tokens rotate. Neither event alone is a sign-out or an account switch.
  // No authorization is decided here: every data endpoint still checks the JWT.
  let pendingEventUserId = null;
  function handleAuthChange(event, session) {
    if (disposed) return;
    const incomingId = session?.user?.id || null;
    if(event==='PASSWORD_RECOVERY'&&incomingId)recoveryMode.value=true;
    if(event==='SIGNED_OUT')recoveryMode.value=false;
    if (event === 'SIGNED_OUT' || !incomingId) {
      // A true sign-out is synchronous so stale private screens disappear now.
      if(event==='SIGNED_OUT')onSignedOut();
      pendingEventUserId = null;
      actionVersion++;
      authBusy.value = false;
      invalidateIdentity();
      authReady.value = true;
      return;
    }
    if (authUser.value?.id === incomingId && authReady.value) {
      // Keep the mounted roster, player selection, videos and loaded GPU state.
      // Same-user auth refresh is not evidence of a changed authorization grant.
      authUser.value = session.user;
      return;
    }
    if (pendingEventUserId === incomingId && !authUser.value && !authReady.value) {
      // Multiple initial notifications for the same pending identity coalesce.
      return;
    }
    actionVersion++;
    authBusy.value = false;
    const version = invalidateIdentity();
    pendingEventUserId = incomingId;
    authReady.value = false;
    // Avoid Supabase's auth lock: do not await a database request in this callback.
    refreshTimer = setTimeout(() => {
      refreshTimer = null;
      void refreshIdentity(version).finally(() => {
        if (version === sessionVersion) pendingEventUserId = null;
      });
    }, 0);
  }

  async function initializeAuth() {
    if (disposed) return;
    if (!subscription) {
      subscription = supabaseClient.auth.onAuthStateChange(handleAuthChange).data.subscription;
    }
    authReady.value = false;
    await refreshIdentity(invalidateIdentity());
  }

  async function signIn() {
    if (disposed) return;
    const credentials = { email: loginEmail.value.trim(), password: loginPassword.value };
    const action = ++actionVersion;
    const version = invalidateIdentity();
    authBusy.value = true;
    authReady.value = false;
    try {
      const { error } = await supabaseClient.auth.signInWithPassword(credentials);
      if (version !== sessionVersion || disposed) return;
      if (error) throw error;
      // Normally SIGNED_IN schedules verification. This also supports clients
      // that do not emit an event when an existing session is reused.
      await refreshIdentity(version);
      if (version === sessionVersion && !authUser.value) throw new Error('Could not verify the signed-in user');
    } catch (error) {
      if (version === sessionVersion && !disposed) authError.value = error.message || 'Sign-in failed';
    } finally {
      if (action === actionVersion) authBusy.value = false;
      if (version === sessionVersion && !disposed) authReady.value = true;
    }
  }

  async function registerEmail(){loginPassword.value='';authNotice.value='Registration requires the approved invitation and legal acceptance flow.';}

  const reloadMemberships=async()=>{
    accountContext.value=null;
    orgMemberships.value=[];teamMemberships.value=[];guardianLinks.value=[];
    authReady.value=false;
    onContextChange();
    await refreshIdentity(sessionVersion,true);
  };

  async function signOut() {
    if (disposed) return;
    const action = ++actionVersion;
    invalidateIdentity();
    const version = sessionVersion;
    authReady.value = true;
    authBusy.value = true;
    try {
      const { error } = await supabaseClient.auth.signOut();
      if (error) throw error;
    } catch (error) {
      if (!disposed && version === sessionVersion) authError.value = error.message || 'Sign-out failed';
    } finally {
      if (action === actionVersion) authBusy.value = false;
    }
  }

  function disposeAuth() {
    disposed = true;
    actionVersion++;
    authBusy.value = false;
    invalidateIdentity();
    subscription?.unsubscribe();
    subscription = null;
  }

  return {
    authReady, authUser, authError, authNotice, authBusy,
    authMethod, setAuthMethod,
    loginEmail, loginPassword, loginPhone, loginOtpCode, otpSent,
    inviteCode, inviteEmail,
    requestPhoneOtp, requestEmailOtp, verifyOtpCode, redeemInvitation, googleSignIn, recoverPassword, setNewPassword, recoveryMode, providerEnabled,
    orgMemberships, teamMemberships, guardianLinks, accountContext,
    isTeamCoach, isOrgAdmin, isTeamManager, isPlatformAdmin, platformSensitiveWrite, isVerifiedGuardian, isParentOnly,
    initializeAuth, signIn, signOut, registerEmail,reloadMemberships,
    captureIdentity, isCurrentIdentity, captureInvitationSession, isCurrentInvitationSession, disposeAuth
  };
}
