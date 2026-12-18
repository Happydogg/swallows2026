// SDL-UX-003 PA-04: Distinct Platform Administration workspace (Overview, Clubs, Accounts, Activity).
// Presentation and explicit confirmation UI only; server enforces active platform grant + AAL2.
import { TeamCrest } from './TeamCrest.js';

const ONBOARDING_META = Object.freeze({
  appointed: { label: 'Admin appointed', cls: 'border-emerald-500/40 bg-emerald-950/30 text-emerald-300' },
  pending: { label: 'Invitation pending', cls: 'border-sky-500/40 bg-sky-950/30 text-sky-300' },
  needs_admin: { label: 'Needs administrator', cls: 'border-amber-500/40 bg-amber-950/30 text-amber-300' },
  review: { label: 'Needs review', cls: 'border-rose-500/40 bg-rose-950/30 text-rose-300' },
  inactive: { label: 'Inactive', cls: 'border-slate-600 bg-slate-900 text-slate-400' }
});

const INVITE_STATUS_META = Object.freeze({
  pending: 'border-sky-500/40 bg-sky-950/30 text-sky-300',
  accepted: 'border-emerald-500/40 bg-emerald-950/30 text-emerald-300',
  expired: 'border-slate-600 bg-slate-900 text-slate-400',
  revoked: 'border-rose-500/40 bg-rose-950/30 text-rose-300',
  invalidated: 'border-amber-500/40 bg-amber-950/30 text-amber-300'
});

const ROLE_LABELS = Object.freeze({
  platform_admin: 'Platform Admin',
  club_admin: 'Club Admin',
  staff: 'Club Staff',
  manager: 'Team Manager',
  coach: 'Coach',
  guardian: 'Guardian (verified link)'
});

function formatUtc(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
}

export const PlatformAdminWorkspace = {
  name: 'PlatformAdminWorkspace',
  components: { TeamCrest },
  props: {
    controller: { type: Object, required: true },
    accountEmail: { type: String, default: '' }
  },
  emits: ['reload-permissions'],
  setup(props) {
    const copiedLink = Vue.ref(false);
    const sections = [
      { id: 'overview', label: 'Overview' },
      { id: 'clubs', label: 'Clubs' },
      { id: 'accounts', label: 'Accounts' },
      { id: 'activity', label: 'Activity' }
    ];

    const selectedClubForAccounts = Vue.computed(() =>
      props.controller.clubs.value.find(c => c.id === props.controller.accountClubId.value) ||
      (props.controller.clubDetail.value?.id === props.controller.accountClubId.value ? props.controller.clubDetail.value : null)
    );

    const exactEmailAllowed = Vue.computed(() =>
      !!props.controller.accountClubId.value && props.controller.canSensitiveWrite.value
    );

    async function copyPrivateLink() {
      const link = props.controller.issuedReceipt.value?.privateLink || '';
      if (!link) return;
      try {
        await navigator.clipboard?.writeText(link);
        copiedLink.value = true;
        setTimeout(() => { copiedLink.value = false; }, 2500);
      } catch {
        copiedLink.value = false;
      }
    }

    function onboardingInfo(state) {
      return ONBOARDING_META[state] || ONBOARDING_META.inactive;
    }

    function inviteStatusClass(status) {
      return INVITE_STATUS_META[status] || INVITE_STATUS_META.expired;
    }

    function roleLabel(role) {
      return ROLE_LABELS[role] || role;
    }

    function clearAccountSearch() {
      props.controller.accountQuery.value = '';
      props.controller.accountEmailQuery.value = '';
      props.controller.accountClubId.value = '';
      void props.controller.loadAccounts(false);
    }

    function openCreateClubFlow() {
      if (props.controller.activeSection.value !== 'clubs') {
        void props.controller.openSection('clubs').then(() => props.controller.openCreateClub());
      } else {
        props.controller.openCreateClub();
      }
    }

    function appointFromAccount(account) {
      const club = selectedClubForAccounts.value;
      if (!club || !account) return;
      if (!['grant', 'revoke'].includes(account.admin_action)) return;
      props.controller.startSetAdmin({
        organizationId: club.id,
        clubName: club.name,
        administrators: club.administrators,
        userId: account.id,
        displayName: account.display_name,
        grant: account.admin_action === 'grant'
      });
    }

    function removeFromClubDetail(adminRow) {
      const club = props.controller.clubDetail.value;
      if (!club || !adminRow) return;
      props.controller.startSetAdmin({
        organizationId: club.id,
        clubName: club.name,
        administrators: club.administrators,
        userId: adminRow.id,
        displayName: adminRow.display_name,
        grant: false
      });
    }

    return {
      sections, copiedLink, selectedClubForAccounts, exactEmailAllowed,
      copyPrivateLink, onboardingInfo, inviteStatusClass, roleLabel, formatUtc,
      clearAccountSearch, openCreateClubFlow, appointFromAccount, removeFromClubDetail
    };
  },
  template: `
    <section class="min-w-0 max-w-full space-y-4" aria-label="Platform Administration workspace">
      <!-- Distinct Platform Administration Hero & Security Bar -->
      <header class="sd-dark-region sd-navy-hero rounded-2xl border border-slate-700/70 p-4 sm:p-6 shadow-lg">
        <div class="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div class="min-w-0">
            <p class="text-[11px] font-bold uppercase tracking-[0.16em] text-emerald-300">Platform Administration · Club Onboarding</p>
            <h1 class="mt-1 text-2xl font-black tracking-tight text-white sm:text-3xl">Platform Control Center</h1>
            <p class="mt-1 text-xs sm:text-sm text-slate-300">Create clubs, appoint first administrators, inspect scoped account roles, and review platform activity. No child records, exports, or impersonation.</p>
          </div>
          <div class="flex flex-wrap items-center gap-2 min-w-0 lg:shrink-0">
            <span v-if="controller.canSensitiveWrite.value"
              class="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/40 bg-emerald-950/60 px-3 py-1.5 text-xs font-bold text-emerald-200">
              <span aria-hidden="true" class="h-2 w-2 rounded-full bg-emerald-400"></span>
              AAL2 Verified · Writes Ready
            </span>
            <span v-else
              class="inline-flex items-center gap-1.5 rounded-full border border-amber-400/40 bg-amber-950/50 px-3 py-1.5 text-xs font-bold text-amber-200">
              <span aria-hidden="true" class="h-2 w-2 rounded-full bg-amber-400"></span>
              AAL1 Read-Only
            </span>
            <button v-if="!controller.canSensitiveWrite.value" type="button" @click="controller.openStepUp()" :disabled="controller.mfaBusy.value"
              class="rounded-xl bg-emerald-600 hover:bg-emerald-500 px-3.5 py-2 text-xs font-bold text-white transition disabled:opacity-50">
              Verify 2FA (AAL2)
            </button>
            <button type="button" @click="$emit('reload-permissions')"
              class="rounded-xl border border-white/20 bg-white/10 hover:bg-white/15 px-3 py-2 text-xs font-semibold text-white transition">
              Reload permissions
            </button>
          </div>
        </div>
      </header>

      <!-- MFA Step-Up Status Notices -->
      <p v-if="controller.mfaNotice.value" role="status" class="sdl-panel border-emerald-500/40 p-3.5 text-sm text-emerald-300">
        {{ controller.mfaNotice.value }}
      </p>

      <!-- Supabase TOTP Enrollment / Challenge Step-Up Panel -->
      <section v-if="controller.mfaStepUpOpen.value" class="sdl-panel space-y-4 p-4 sm:p-5 border-amber-500/40" aria-label="Two-factor verification">
        <div class="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p class="text-xs font-bold uppercase tracking-wider text-amber-300">Step-Up Security · Supabase TOTP</p>
            <h2 class="mt-1 text-lg font-bold">Verify your authenticator app (AAL2)</h2>
            <p class="mt-1 text-xs sdl-muted">Creating clubs, appointing or removing Club Admins, managing invitations, and exact email lookups require AAL2 on this session. Pending changes are never replayed automatically.</p>
          </div>
          <button type="button" @click="controller.closeStepUp()" :disabled="controller.mfaBusy.value" class="sdl-secondary px-3 py-2 text-xs font-semibold">Close</button>
        </div>

        <div class="sdl-inset p-3 text-xs space-y-1">
          <p>Current assurance level: <strong class="uppercase">{{ controller.aalCurrent.value || 'Checking…' }}</strong> <span v-if="controller.aalNext.value">· Next level: <strong class="uppercase">{{ controller.aalNext.value }}</strong></span></p>
          <p class="sdl-muted">Signed in as {{ accountEmail || 'current operator' }}. AAL2 alone never creates a platform grant.</p>
        </div>

        <p v-if="controller.mfaUnavailable.value" role="status" class="rounded-xl border border-amber-500/40 bg-amber-950/20 p-3 text-sm text-amber-300">
          Two-factor authentication is unavailable on this session or staging Auth configuration. Sensitive platform writes remain disabled.
        </p>

        <!-- Case 1: Operator has verified TOTP factor(s) -->
        <form v-else-if="controller.mfaFactors.value.length > 0 && !controller.mfaEnrollOpen.value" @submit.prevent="controller.verifyTotp()" class="space-y-3">
          <label class="block text-sm font-semibold">Authenticator factor
            <select v-model="controller.mfaSelectedFactorId.value" :disabled="controller.mfaBusy.value"
              class="mt-1 block min-h-11 w-full max-w-md rounded-lg border border-slate-600 bg-slate-950 px-3 py-2 text-sm">
              <option v-for="factor in controller.mfaFactors.value" :key="factor.id" :value="factor.id">
                {{ factor.friendly_name }} (Verified)
              </option>
            </select>
          </label>
          <label class="block text-sm font-semibold">6-digit authenticator code
            <input v-model="controller.mfaCode.value" type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="6"
              placeholder="000000" :disabled="controller.mfaBusy.value"
              class="mt-1 block min-h-11 w-full max-w-xs rounded-lg border border-slate-600 bg-slate-950 px-3 py-2 font-mono text-base tracking-widest"/>
          </label>
          <div class="flex flex-wrap gap-2">
            <button type="submit" :disabled="controller.mfaBusy.value || controller.mfaCode.value.trim().length !== 6"
              class="sdl-primary px-4 py-2.5 text-sm font-bold disabled:opacity-50">
              {{ controller.mfaBusy.value ? 'Verifying…' : 'Verify 6-digit code' }}
            </button>
            <button type="button" @click="controller.closeStepUp()" :disabled="controller.mfaBusy.value" class="sdl-secondary px-4 py-2.5 text-sm">Cancel</button>
          </div>
        </form>

        <!-- Case 2: No verified TOTP factor yet -> explicit opt-in enrollment only -->
        <div v-else-if="!controller.mfaEnrollOpen.value" class="space-y-3">
          <p class="text-sm">No verified authenticator app (TOTP) factor was found for this account.</p>
          <p class="text-xs sdl-muted">Setup is explicit and never runs automatically. Only proceed if you are an authorized platform operator enrolling your authenticator app.</p>
          <label class="block text-sm font-semibold">Device label (optional)
            <input v-model="controller.mfaFriendlyName.value" type="text" maxlength="80" :disabled="controller.mfaBusy.value"
              class="mt-1 block min-h-11 w-full max-w-md rounded-lg border border-slate-600 bg-slate-950 px-3 py-2 text-sm"/>
          </label>
          <button type="button" @click="controller.startTotpEnroll()" :disabled="controller.mfaBusy.value"
            class="sdl-primary px-4 py-2.5 text-sm font-bold disabled:opacity-50">
            {{ controller.mfaBusy.value ? 'Starting setup…' : 'Set up authenticator app (TOTP)' }}
          </button>
        </div>

        <!-- Case 3: Active TOTP Enrollment QR + Private Secret + First Code Verify -->
        <form v-else @submit.prevent="controller.verifyTotp()" class="space-y-4">
          <div class="sdl-inset flex flex-col gap-4 p-4 sm:flex-row sm:items-start">
            <img v-if="controller.mfaEnrollQrSrc.value" :src="controller.mfaEnrollQrSrc.value" alt="Authenticator setup QR code"
              class="h-44 w-44 shrink-0 rounded-xl bg-white p-2 border border-slate-600"/>
            <div class="min-w-0 space-y-2 text-xs">
              <p class="text-sm font-bold">Scan with your authenticator app</p>
              <p class="sdl-muted">Keep this QR code private. Both the QR code and setup key are discarded from memory immediately after verification or cancellation.</p>
              <div v-if="controller.mfaEnrollSecret.value" class="rounded-lg border border-slate-700 bg-slate-950/70 p-2.5">
                <p class="text-[11px] font-semibold sdl-muted">Manual setup key</p>
                <p class="mt-1 break-all font-mono text-xs select-all">{{ controller.mfaEnrollSecret.value }}</p>
              </div>
            </div>
          </div>
          <label class="block text-sm font-semibold">Enter 6-digit code from your app to verify
            <input v-model="controller.mfaCode.value" type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="6"
              placeholder="000000" :disabled="controller.mfaBusy.value"
              class="mt-1 block min-h-11 w-full max-w-xs rounded-lg border border-slate-600 bg-slate-950 px-3 py-2 font-mono text-base tracking-widest"/>
          </label>
          <div class="flex flex-wrap gap-2">
            <button type="submit" :disabled="controller.mfaBusy.value || controller.mfaCode.value.trim().length !== 6"
              class="sdl-primary px-4 py-2.5 text-sm font-bold disabled:opacity-50">
              {{ controller.mfaBusy.value ? 'Verifying…' : 'Verify and activate TOTP' }}
            </button>
            <button type="button" @click="controller.closeStepUp()" :disabled="controller.mfaBusy.value" class="sdl-secondary px-4 py-2.5 text-sm">Cancel setup</button>
          </div>
        </form>

        <p v-if="controller.mfaError.value" role="alert" class="text-sm text-rose-300">{{ controller.mfaError.value }}</p>
      </section>

      <!-- Four-Area Platform Sub-Navigation -->
      <nav class="sdl-tabs flex items-center gap-1.5 overflow-x-auto p-1.5" aria-label="Platform administration sections">
        <button v-for="sec in sections" :key="sec.id" type="button"
          @click="controller.openSection(sec.id)"
          :aria-pressed="controller.activeSection.value === sec.id"
          class="min-h-11 shrink-0 rounded-lg px-4 py-2 text-xs sm:text-sm font-bold transition flex items-center gap-2">
          <span>{{ sec.label }}</span>
          <span v-if="sec.id === 'clubs' && controller.overview.value?.clubs_without_admin > 0"
            class="rounded-full bg-amber-500/20 px-2 py-0.5 text-[11px] font-extrabold text-amber-300">
            {{ controller.overview.value.clubs_without_admin }}
          </span>
        </button>
      </nav>

      <!-- Pending Backend Deployment Banner (Clear Unavailable State) -->
      <section v-if="controller.backendPending.value" role="status" class="sdl-panel border-amber-500/40 p-4 sm:p-5 space-y-2">
        <p class="text-xs font-bold uppercase tracking-wider text-amber-300">Backend Deployment Pending</p>
        <p class="text-sm">Platform Administration RPCs (PA-02 / PA-03) are not yet installed or reachable in this environment. No data was modified.</p>
        <div class="pt-1 flex flex-wrap gap-2">
          <button type="button" @click="controller.initialize()" class="sdl-secondary px-3.5 py-2 text-xs font-semibold">Retry connection</button>
          <button type="button" @click="$emit('reload-permissions')" class="sdl-secondary px-3.5 py-2 text-xs font-semibold">Reload account context</button>
        </div>
      </section>

      <!-- Shared Confirmation Modal/Card for Club Admin Grant / Removal -->
      <section v-if="controller.setAdminPending.value" class="sdl-panel border-amber-500/50 p-4 sm:p-5 space-y-4" aria-label="Confirm Club Admin change">
        <div class="flex flex-wrap items-start justify-between gap-2">
          <div>
            <p class="text-xs font-bold uppercase tracking-wider text-amber-300">Explicit Confirmation Required</p>
            <h2 class="mt-1 text-lg font-bold">
              {{ controller.setAdminPending.value.grant ? 'Appoint Club Admin' : 'Remove Club Admin' }}
            </h2>
          </div>
          <button type="button" @click="controller.cancelSetAdmin()" :disabled="controller.setAdminBusy.value" class="sdl-secondary px-3 py-1.5 text-xs">Cancel</button>
        </div>

        <div class="sdl-inset grid gap-2 p-3.5 text-sm sm:grid-cols-2">
          <div><span class="block text-xs sdl-muted">Account</span><strong>{{ controller.setAdminPending.value.displayName }}</strong><span class="block font-mono text-[11px] sdl-muted break-all">{{ controller.setAdminPending.value.userId }}</span></div>
          <div><span class="block text-xs sdl-muted">Club</span><strong>{{ controller.setAdminPending.value.clubName }}</strong><span class="block text-xs sdl-muted">Action: {{ controller.setAdminPending.value.grant ? 'Grant Club Admin' : 'Revoke Club Admin' }}</span></div>
        </div>

        <p v-if="!controller.setAdminPending.value.grant && controller.setAdminPending.value.administrators !== null && controller.setAdminPending.value.administrators <= 1"
          role="status" class="rounded-xl border border-amber-500/50 bg-amber-950/30 p-3 text-xs sm:text-sm font-semibold text-amber-200">
          Warning: Removing this account will leave {{ controller.setAdminPending.value.clubName }} with no active administrator. The club will return to Needs administrator.
        </p>

        <p v-if="controller.setAdminPending.value.grant" class="text-xs sdl-muted">
          Direct appointment supersedes any pending first-administrator invitation for this club.
        </p>

        <div v-if="!controller.canSensitiveWrite.value" class="rounded-xl border border-amber-500/40 bg-amber-950/20 p-3 text-xs sm:text-sm flex flex-wrap items-center justify-between gap-2">
          <span class="text-amber-200">Two-factor verification (AAL2) is required before confirming this change.</span>
          <button type="button" @click="controller.openStepUp()" class="sdl-primary px-3 py-2 text-xs font-bold">Verify 2FA (AAL2)</button>
        </div>

        <form @submit.prevent="controller.confirmSetAdmin()" class="space-y-3">
          <label class="block text-sm font-semibold">Audit reason (1–500 characters; avoid contact details)
            <textarea v-model="controller.setAdminPending.value.reason" rows="2" maxlength="500" required
              :disabled="controller.setAdminBusy.value"
              placeholder="e.g. Verified club founding administrator onboarding"
              class="mt-1 block w-full rounded-lg border border-slate-600 bg-slate-950 p-3 text-sm"></textarea>
          </label>
          <p v-if="controller.setAdminError.value" role="alert" class="text-sm text-rose-300">{{ controller.setAdminError.value }}</p>
          <div class="flex flex-wrap gap-2">
            <button type="submit" :disabled="controller.setAdminBusy.value || !controller.canSensitiveWrite.value || !controller.setAdminPending.value.reason.trim()"
              class="sdl-primary px-4 py-2.5 text-sm font-bold disabled:opacity-50">
              {{ controller.setAdminBusy.value ? 'Saving…' : (controller.setAdminPending.value.grant ? 'Confirm appointment' : 'Confirm removal') }}
            </button>
            <button type="button" @click="controller.cancelSetAdmin()" :disabled="controller.setAdminBusy.value" class="sdl-secondary px-4 py-2.5 text-sm">Cancel</button>
          </div>
        </form>
      </section>

      <p v-if="controller.setAdminNotice.value" role="status" class="sdl-panel border-emerald-500/40 p-3.5 text-sm text-emerald-300">
        {{ controller.setAdminNotice.value }}
      </p>

      <!-- ========================================================= -->
      <!-- AREA 1: OVERVIEW                                          -->
      <!-- ========================================================= -->
      <section v-if="controller.activeSection.value === 'overview'" class="space-y-4" aria-label="Platform overview">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 class="text-lg font-bold">Platform Overview</h2>
            <p v-if="controller.overview.value?.as_of" class="text-xs sdl-muted">As of {{ formatUtc(controller.overview.value.as_of) }}</p>
          </div>
          <div class="flex flex-wrap gap-2">
            <button type="button" @click="openCreateClubFlow()" class="sdl-primary px-3.5 py-2 text-xs font-bold">+ Create club</button>
            <button type="button" @click="controller.loadOverview()" :disabled="controller.overviewLoading.value" class="sdl-secondary px-3.5 py-2 text-xs font-semibold">
              {{ controller.overviewLoading.value ? 'Refreshing…' : 'Refresh' }}
            </button>
          </div>
        </div>

        <p v-if="controller.overviewError.value && !controller.backendPending.value" role="alert" class="sdl-panel border-rose-500/40 p-4 text-sm text-rose-300">
          {{ controller.overviewError.value }}
        </p>

        <div v-if="controller.overviewLoading.value && !controller.overview.value" class="sdl-panel p-6 text-center text-sm sdl-muted">
          Loading platform totals…
        </div>

        <div v-else-if="controller.overview.value" class="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          <div class="sdl-panel p-4">
            <p class="text-xs font-semibold sdl-muted">Active Clubs</p>
            <p class="mt-1 text-3xl font-black">{{ controller.overview.value.active_clubs }}</p>
          </div>
          <div class="sdl-panel p-4">
            <p class="text-xs font-semibold sdl-muted">Active Teams</p>
            <p class="mt-1 text-3xl font-black">{{ controller.overview.value.active_teams }}</p>
          </div>
          <div class="sdl-panel p-4">
            <p class="text-xs font-semibold sdl-muted">Players</p>
            <p class="mt-1 text-3xl font-black">{{ controller.overview.value.players }}</p>
          </div>
          <div class="sdl-panel p-4">
            <p class="text-xs font-semibold sdl-muted">Accounts</p>
            <p class="mt-1 text-3xl font-black">{{ controller.overview.value.accounts }}</p>
          </div>
          <div class="sdl-panel col-span-2 sm:col-span-1 p-4" :class="controller.overview.value.clubs_without_admin > 0 ? 'border-amber-500/50' : ''">
            <p class="text-xs font-semibold sdl-muted">Awaiting Admin</p>
            <p class="mt-1 text-3xl font-black" :class="controller.overview.value.clubs_without_admin > 0 ? 'text-amber-300' : 'text-emerald-300'">
              {{ controller.overview.value.clubs_without_admin }}
            </p>
          </div>
        </div>

        <!-- Clubs Awaiting an Administrator -->
        <div class="sdl-panel space-y-3 p-4 sm:p-5">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 class="text-base font-bold">Clubs awaiting an administrator</h3>
              <p class="text-xs sdl-muted">Active clubs needing first-administrator appointment, pending invitation acceptance, or review.</p>
            </div>
            <button type="button" @click="controller.openSection('clubs', { needsAdminOnly: true })" class="sdl-secondary px-3 py-2 text-xs font-semibold">
              Open in Clubs
            </button>
          </div>

          <p v-if="controller.clubsLoading.value && !controller.clubsLoaded.value" class="text-sm sdl-muted">Checking clubs…</p>
          <p v-else-if="controller.clubsLoaded.value && !controller.awaitingAdminClubs.value.length" class="sdl-inset p-4 text-sm text-emerald-300">
            All loaded active clubs currently have an active administrator appointed.
          </p>
          <div v-else-if="controller.awaitingAdminClubs.value.length" class="grid gap-2.5 sm:grid-cols-2">
            <div v-for="club in controller.awaitingAdminClubs.value" :key="club.id"
              class="sdl-inset flex flex-wrap items-center justify-between gap-3 p-3.5">
              <div class="flex min-w-0 items-center gap-3">
                <team-crest :name="club.name" size="sm"></team-crest>
                <div class="min-w-0">
                  <p class="truncate font-bold text-sm">{{ club.name }}</p>
                  <div class="mt-1 flex flex-wrap items-center gap-1.5">
                    <span :class="onboardingInfo(club.onboarding).cls" class="rounded-full border px-2 py-0.5 text-[11px] font-semibold">
                      {{ onboardingInfo(club.onboarding).label }}
                    </span>
                    <span class="text-[11px] sdl-muted">{{ club.active_teams }} teams · {{ club.administrators }} admins</span>
                  </div>
                </div>
              </div>
              <button type="button" @click="controller.openSection('clubs', { clubId: club.id })"
                class="sdl-secondary shrink-0 px-3 py-2 text-xs font-semibold">
                Inspect
              </button>
            </div>
          </div>
        </div>
      </section>

      <!-- ========================================================= -->
      <!-- AREA 2: CLUBS                                             -->
      <!-- ========================================================= -->
      <section v-if="controller.activeSection.value === 'clubs'" class="space-y-4" aria-label="Platform clubs">
        <div class="sdl-panel space-y-3 p-4">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h2 class="text-lg font-bold">Clubs</h2>
            <button type="button" @click="controller.openCreateClub()" :disabled="controller.createClubBusy.value"
              class="sdl-primary px-4 py-2 text-xs sm:text-sm font-bold disabled:opacity-50">
              + Create club
            </button>
          </div>
          <form @submit.prevent="controller.loadClubs(false)" class="flex flex-col gap-2 sm:flex-row sm:items-center">
            <label class="sr-only" for="pa-club-search">Search clubs by name</label>
            <input id="pa-club-search" v-model="controller.clubQuery.value" type="search" maxlength="254"
              placeholder="Search active clubs by name…"
              class="min-h-11 flex-1 rounded-lg border border-slate-600 bg-slate-950 px-3 py-2 text-sm"/>
            <div class="flex flex-wrap items-center gap-2">
              <button type="submit" :disabled="controller.clubsLoading.value" class="sdl-primary px-4 py-2.5 text-xs font-bold">Search</button>
              <button type="button" @click="controller.clubFilterNeedsAdmin.value = !controller.clubFilterNeedsAdmin.value"
                :aria-pressed="controller.clubFilterNeedsAdmin.value"
                :class="controller.clubFilterNeedsAdmin.value ? 'sdl-primary' : 'sdl-secondary'"
                class="px-3 py-2.5 text-xs font-semibold">
                Needs admin only
              </button>
              <button type="button" @click="controller.clubQuery.value = ''; controller.clubFilterNeedsAdmin.value = false; controller.loadClubs(false)"
                class="sdl-secondary px-3 py-2.5 text-xs font-semibold">Reset</button>
            </div>
          </form>
        </div>

        <p v-if="controller.createClubNotice.value" role="status" class="sdl-panel border-emerald-500/40 p-3.5 text-sm text-emerald-300">
          {{ controller.createClubNotice.value }}
        </p>

        <!-- Create Club Form -->
        <section v-if="controller.createClubOpen.value" class="sdl-panel space-y-4 border-emerald-500/40 p-4 sm:p-5" aria-label="Create new club">
          <div class="flex items-start justify-between gap-2">
            <div>
              <h3 class="text-base font-bold">Create a new club</h3>
              <p class="text-xs sdl-muted">Creates an active club with a server-generated slug and ID. Appointment is a separate step after creation.</p>
            </div>
            <button type="button" @click="controller.cancelCreateClub()" :disabled="controller.createClubBusy.value" class="sdl-secondary px-3 py-1.5 text-xs">Cancel</button>
          </div>

          <div v-if="!controller.canSensitiveWrite.value" class="rounded-xl border border-amber-500/40 bg-amber-950/20 p-3 text-xs sm:text-sm flex flex-wrap items-center justify-between gap-2">
            <span class="text-amber-200">Creating a club requires two-factor verification (AAL2).</span>
            <button type="button" @click="controller.openStepUp()" class="sdl-primary px-3 py-2 text-xs font-bold">Verify 2FA (AAL2)</button>
          </div>

          <div v-if="!controller.createClubConfirming.value" class="space-y-3">
            <label class="block text-sm font-semibold">Club name (1–120 characters)
              <input v-model="controller.createClubForm.value.name" type="text" maxlength="120" required
                placeholder="e.g. Harbour Youth Baseball Club"
                class="mt-1 block min-h-11 w-full rounded-lg border border-slate-600 bg-slate-950 px-3 py-2 text-sm"/>
            </label>
            <label class="block text-sm font-semibold">Reason (1–500 characters; avoid contact details)
              <textarea v-model="controller.createClubForm.value.reason" rows="2" maxlength="500" required
                placeholder="e.g. Approved 2027 club onboarding"
                class="mt-1 block w-full rounded-lg border border-slate-600 bg-slate-950 p-3 text-sm"></textarea>
            </label>
            <p v-if="controller.createClubError.value" role="alert" class="text-sm text-rose-300">{{ controller.createClubError.value }}</p>
            <div class="flex flex-wrap gap-2">
              <button type="button" @click="controller.reviewCreateClub()" :disabled="controller.createClubBusy.value || !controller.canSensitiveWrite.value"
                class="sdl-primary px-4 py-2.5 text-sm font-bold disabled:opacity-50">Review club creation</button>
              <button type="button" @click="controller.cancelCreateClub()" class="sdl-secondary px-4 py-2.5 text-sm">Cancel</button>
            </div>
          </div>

          <div v-else class="space-y-3">
            <div class="sdl-inset p-3.5 text-sm space-y-1">
              <p class="text-xs font-bold uppercase tracking-wider text-amber-300">Confirm Club Creation</p>
              <p>Club name: <strong>{{ controller.createClubForm.value.name.trim() }}</strong></p>
              <p class="text-xs sdl-muted">Reason: {{ controller.createClubForm.value.reason.trim() }}</p>
            </div>
            <div v-if="controller.createClubUncertain.value" role="status" class="rounded-xl border border-amber-500/40 bg-amber-950/20 p-3 text-xs text-amber-200 space-y-2">
              <p>The previous request outcome was uncertain. Check the Clubs list first; if the club was not created, retry below with the identical request key so duplicates are prevented.</p>
              <button type="button" @click="controller.loadClubs(false)" class="sdl-secondary px-3 py-1.5 text-xs font-semibold">Refresh clubs list</button>
            </div>
            <p v-if="controller.createClubError.value" role="alert" class="text-sm text-rose-300">{{ controller.createClubError.value }}</p>
            <div class="flex flex-wrap gap-2">
              <button type="button" @click="controller.confirmCreateClub()" :disabled="controller.createClubBusy.value || !controller.canSensitiveWrite.value"
                class="sdl-primary px-4 py-2.5 text-sm font-bold disabled:opacity-50">
                {{ controller.createClubBusy.value ? 'Creating…' : (controller.createClubUncertain.value ? 'Retry with same request key' : 'Confirm and create club') }}
              </button>
              <button type="button" @click="controller.createClubConfirming.value = false" :disabled="controller.createClubBusy.value"
                class="sdl-secondary px-4 py-2.5 text-sm">Edit details</button>
            </div>
          </div>
        </section>

        <p v-if="controller.clubsError.value && !controller.backendPending.value" role="alert" class="sdl-panel border-rose-500/40 p-4 text-sm text-rose-300">
          {{ controller.clubsError.value }}
        </p>

        <!-- Master-Detail Clubs Grid -->
        <div class="grid gap-4 lg:grid-cols-12">
          <!-- Club List -->
          <div class="space-y-2.5 lg:col-span-5">
            <p v-if="controller.clubsLoading.value && !controller.clubsLoaded.value" class="sdl-panel p-5 text-center text-sm sdl-muted">Loading clubs…</p>
            <div v-else-if="controller.clubsLoaded.value && !controller.filteredClubs.value.length" class="sdl-panel p-5 text-center space-y-2">
              <p class="text-sm font-semibold">No matching active clubs found.</p>
              <p class="text-xs sdl-muted">Try adjusting your search or filter, or create a new club.</p>
            </div>
            <button v-for="club in controller.filteredClubs.value" :key="club.id" type="button"
              @click="controller.selectClub(club.id)"
              :aria-pressed="controller.selectedClubId.value === club.id"
              :class="controller.selectedClubId.value === club.id ? 'border-emerald-500/60 ring-1 ring-emerald-500/40' : ''"
              class="sdl-panel flex w-full items-start gap-3 p-3.5 text-left transition hover:border-slate-500">
              <team-crest :name="club.name" size="sm"></team-crest>
              <div class="min-w-0 flex-1">
                <div class="flex flex-wrap items-center justify-between gap-1.5">
                  <strong class="truncate text-sm">{{ club.name }}</strong>
                  <span :class="onboardingInfo(club.onboarding).cls" class="rounded-full border px-2 py-0.5 text-[11px] font-semibold">
                    {{ onboardingInfo(club.onboarding).label }}
                  </span>
                </div>
                <p class="mt-0.5 truncate font-mono text-[11px] sdl-muted">{{ club.slug }}</p>
                <p class="mt-1.5 text-xs sdl-muted">
                  {{ club.active_teams }} teams · {{ club.players }} players · {{ club.staff }} staff · {{ club.administrators }} admins
                </p>
              </div>
            </button>
            <button v-if="controller.clubsNextCursor.value" type="button" @click="controller.loadClubs(true)"
              :disabled="controller.clubsLoading.value" class="sdl-secondary w-full py-2.5 text-xs font-semibold disabled:opacity-50">
              {{ controller.clubsLoading.value ? 'Loading…' : 'Load more clubs' }}
            </button>
          </div>

          <!-- Selected Club Detail + First-Admin Invitations -->
          <div class="space-y-4 lg:col-span-7">
            <div v-if="!controller.selectedClubId.value" class="sdl-panel p-6 text-center text-sm sdl-muted">
              Select a club to inspect its administrators and manage first-administrator onboarding.
            </div>
            <template v-else>
              <div class="sdl-panel space-y-4 p-4 sm:p-5">
                <div class="flex flex-wrap items-start justify-between gap-3">
                  <div class="flex min-w-0 items-center gap-3">
                    <team-crest :name="controller.clubDetail.value?.name || 'Club'" size="md"></team-crest>
                    <div class="min-w-0">
                      <h3 class="truncate text-lg font-bold">{{ controller.clubDetail.value?.name || 'Loading club…' }}</h3>
                      <p v-if="controller.clubDetail.value" class="font-mono text-xs sdl-muted">{{ controller.clubDetail.value.slug }} · {{ controller.clubDetail.value.status }}</p>
                    </div>
                  </div>
                  <div class="flex flex-wrap items-center gap-2">
                    <span v-if="controller.clubDetail.value" :class="onboardingInfo(controller.clubDetail.value.onboarding).cls"
                      class="rounded-full border px-2.5 py-1 text-xs font-semibold">
                      {{ onboardingInfo(controller.clubDetail.value.onboarding).label }}
                    </span>
                    <button type="button" @click="controller.loadClubDetail(false); controller.loadClubInvitations(false)"
                      :disabled="controller.clubDetailLoading.value" class="sdl-secondary px-3 py-1.5 text-xs font-semibold">
                      Refresh
                    </button>
                  </div>
                </div>

                <p v-if="controller.clubDetailError.value" role="alert" class="text-sm text-rose-300">{{ controller.clubDetailError.value }}</p>

                <div v-if="controller.clubDetail.value" class="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  <div class="sdl-inset p-3 text-center"><span class="block text-xs sdl-muted">Teams</span><strong class="text-lg">{{ controller.clubDetail.value.active_teams }}</strong></div>
                  <div class="sdl-inset p-3 text-center"><span class="block text-xs sdl-muted">Players</span><strong class="text-lg">{{ controller.clubDetail.value.players }}</strong></div>
                  <div class="sdl-inset p-3 text-center"><span class="block text-xs sdl-muted">Staff</span><strong class="text-lg">{{ controller.clubDetail.value.staff }}</strong></div>
                  <div class="sdl-inset p-3 text-center"><span class="block text-xs sdl-muted">Admins</span><strong class="text-lg">{{ controller.clubDetail.value.administrators }}</strong></div>
                </div>

                <!-- Needs Administrator Guidance Banner -->
                <div v-if="controller.clubDetail.value?.onboarding === 'needs_admin'"
                  class="rounded-xl border border-amber-500/40 bg-amber-950/20 p-3.5 space-y-2.5">
                  <p class="text-sm font-bold text-amber-200">Needs administrator</p>
                  <p class="text-xs text-amber-100/90">This club has no active administrator yet. Appoint an existing verified account or send a first-administrator invitation.</p>
                  <div class="flex flex-wrap gap-2">
                    <button type="button" @click="controller.openSection('accounts', { clubId: controller.clubDetail.value.id })"
                      class="sdl-secondary px-3 py-2 text-xs font-semibold">Appoint existing account</button>
                    <button v-if="controller.canIssueFirstAdminInvite.value" type="button" @click="controller.openInviteForm()"
                      class="sdl-primary px-3 py-2 text-xs font-bold">Invite first Club Admin</button>
                  </div>
                </div>

                <!-- Review Warning Banner (active admin row with no usable account) -->
                <div v-if="controller.clubDetail.value?.onboarding === 'review'"
                  role="status" class="rounded-xl border border-rose-500/40 bg-rose-950/20 p-3.5 text-xs text-rose-200">
                  <strong>Administrator review required:</strong> This club has an active administrator membership whose account is unusable (e.g. suspended or unverified). Resolve that membership below before issuing a first-administrator invitation.
                </div>

                <!-- Current & Historical Club Administrators -->
                <div class="space-y-2.5">
                  <div class="flex flex-wrap items-center justify-between gap-2">
                    <h4 class="text-sm font-bold">Club Administrators (current & historical)</h4>
                    <button v-if="controller.clubDetail.value?.status === 'active'" type="button"
                      @click="controller.openSection('accounts', { clubId: controller.clubDetail.value.id })"
                      class="sdl-secondary px-3 py-1.5 text-xs font-semibold">
                      Search accounts to appoint
                    </button>
                  </div>
                  <p v-if="controller.clubDetailLoading.value && !controller.clubAdmins.value.length" class="text-xs sdl-muted">Loading administrators…</p>
                  <p v-else-if="!controller.clubAdmins.value.length" class="sdl-inset p-3 text-xs sdl-muted">No administrator memberships recorded for this club.</p>
                  <div v-else class="space-y-2">
                    <div v-for="admin in controller.clubAdmins.value" :key="admin.id"
                      class="sdl-inset flex flex-wrap items-center justify-between gap-2 p-3">
                      <div class="min-w-0">
                        <p class="text-sm font-bold">{{ admin.display_name }}</p>
                        <p class="text-xs sdl-muted">
                          Membership: {{ admin.membership_status }} · {{ admin.active ? 'Effective active' : 'Inactive / unusable' }}
                        </p>
                      </div>
                      <button v-if="admin.membership_status === 'active'" type="button"
                        @click="removeFromClubDetail(admin)"
                        class="sdl-secondary px-3 py-1.5 text-xs font-semibold text-rose-300">
                        Remove Club Admin
                      </button>
                    </div>
                  </div>
                  <button v-if="controller.clubAdminsNextCursor.value" type="button" @click="controller.loadClubDetail(true)"
                    :disabled="controller.clubDetailLoading.value" class="sdl-secondary w-full py-2 text-xs font-semibold">
                    Load more administrators
                  </button>
                </div>
              </div>

              <!-- First-Administrator Invitation Center -->
              <div class="sdl-panel space-y-4 p-4 sm:p-5" aria-label="First-administrator invitations">
                <div class="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h4 class="text-base font-bold">First-Administrator Invitations</h4>
                    <p class="text-xs sdl-muted">Used only when a club has no current administrator. Fixed role: Club Admin · 72h expiry · 1 pending offer per club.</p>
                  </div>
                  <button v-if="controller.canIssueFirstAdminInvite.value && !controller.inviteOpen.value" type="button"
                    @click="controller.openInviteForm()" class="sdl-primary px-3.5 py-2 text-xs font-bold">
                    + Invite first Club Admin
                  </button>
                </div>

                <!-- One-Time Memory-Only Private Link Display -->
                <div v-if="controller.issuedReceipt.value?.mode === 'private'" role="status"
                  class="rounded-xl border border-emerald-500/50 bg-emerald-950/30 p-4 space-y-2.5">
                  <p class="text-xs font-bold uppercase tracking-wider text-emerald-300">One-Time Private Club Admin Link (Memory Only)</p>
                  <p class="text-xs text-emerald-100">Copy and share privately with <strong>{{ controller.issuedReceipt.value.email }}</strong>. This link is never persisted and disappears if you leave or clear it.</p>
                  <div class="flex flex-col gap-2 sm:flex-row">
                    <input type="text" readonly :value="controller.issuedReceipt.value.privateLink" aria-label="Private Club Admin invitation link"
                      class="min-h-11 flex-1 rounded-lg border border-emerald-500/40 bg-slate-950 px-3 py-2 font-mono text-xs text-emerald-200"/>
                    <div class="flex gap-2">
                      <button type="button" @click="copyPrivateLink()" class="sdl-primary px-3.5 py-2 text-xs font-bold">
                        {{ copiedLink ? 'Copied' : 'Copy link' }}
                      </button>
                      <button type="button" @click="controller.clearReceipt()" class="sdl-secondary px-3 py-2 text-xs">Clear</button>
                    </div>
                  </div>
                </div>

                <p v-if="controller.inviteNotice.value" role="status" class="rounded-xl border border-emerald-500/30 bg-emerald-950/20 p-3 text-xs sm:text-sm text-emerald-300">
                  {{ controller.inviteNotice.value }}
                </p>
                <p v-if="controller.inviteActionNotice.value" role="status" class="rounded-xl border border-emerald-500/30 bg-emerald-950/20 p-3 text-xs sm:text-sm text-emerald-300">
                  {{ controller.inviteActionNotice.value }}
                </p>

                <!-- Issue First-Administrator Invitation Form -->
                <div v-if="controller.inviteOpen.value" class="sdl-inset space-y-3 p-4">
                  <div class="flex items-start justify-between gap-2">
                    <h5 class="text-sm font-bold">Invite first Club Admin</h5>
                    <button type="button" @click="controller.cancelInviteForm()" :disabled="controller.inviteBusy.value" class="sdl-secondary px-2.5 py-1 text-xs">Cancel</button>
                  </div>

                  <div v-if="!controller.canSensitiveWrite.value" class="rounded-xl border border-amber-500/40 bg-amber-950/20 p-3 text-xs flex flex-wrap items-center justify-between gap-2">
                    <span class="text-amber-200">Issuing an invitation requires AAL2 verification.</span>
                    <button type="button" @click="controller.openStepUp()" class="sdl-primary px-3 py-1.5 text-xs font-bold">Verify 2FA (AAL2)</button>
                  </div>

                  <div v-if="!controller.inviteConfirming.value" class="space-y-3">
                    <label class="block text-xs font-semibold">Recipient email (max 254 characters)
                      <input v-model="controller.inviteForm.value.email" type="email" maxlength="254" required
                        placeholder="club-admin@example.com"
                        class="mt-1 block min-h-11 w-full rounded-lg border border-slate-600 bg-slate-950 px-3 py-2 text-sm"/>
                    </label>
                    <fieldset class="space-y-1.5">
                      <legend class="text-xs font-semibold">Delivery method</legend>
                      <div class="flex flex-wrap gap-2">
                        <button type="button" @click="controller.inviteForm.value.mode = 'email'"
                          :aria-pressed="controller.inviteForm.value.mode === 'email'"
                          :class="controller.inviteForm.value.mode === 'email' ? 'sdl-primary' : 'sdl-secondary'"
                          class="px-3.5 py-2 text-xs font-semibold">Send email</button>
                        <button type="button" @click="controller.inviteForm.value.mode = 'private'"
                          :aria-pressed="controller.inviteForm.value.mode === 'private'"
                          :class="controller.inviteForm.value.mode === 'private' ? 'sdl-primary' : 'sdl-secondary'"
                          class="px-3.5 py-2 text-xs font-semibold">Generate private link</button>
                      </div>
                    </fieldset>
                    <label class="block text-xs font-semibold">Reason (1–500 characters; avoid contact details)
                      <textarea v-model="controller.inviteForm.value.reason" rows="2" maxlength="500" required
                        placeholder="e.g. Initial club administrator invitation"
                        class="mt-1 block w-full rounded-lg border border-slate-600 bg-slate-950 p-2.5 text-sm"></textarea>
                    </label>
                    <p v-if="controller.inviteError.value" role="alert" class="text-xs text-rose-300">{{ controller.inviteError.value }}</p>
                    <div class="flex flex-wrap gap-2">
                      <button type="button" @click="controller.reviewInvite()" :disabled="controller.inviteBusy.value || controller.inviteUncertain.value || !controller.canSensitiveWrite.value"
                        class="sdl-primary px-4 py-2 text-xs font-bold disabled:opacity-50">Review invitation</button>
                      <button type="button" @click="controller.cancelInviteForm()" class="sdl-secondary px-3 py-2 text-xs">Cancel</button>
                    </div>
                  </div>

                  <div v-else class="space-y-3">
                    <div class="rounded-lg border border-amber-500/30 bg-slate-950/60 p-3 text-xs space-y-1">
                      <p class="font-bold text-amber-300">Confirm First-Administrator Invitation</p>
                      <p>Club: <strong>{{ controller.clubDetail.value?.name }}</strong> · Role: <strong>Club Admin</strong></p>
                      <p>Recipient: <strong>{{ controller.inviteForm.value.email.trim().toLowerCase() }}</strong></p>
                      <p>Delivery: <strong>{{ controller.inviteForm.value.mode === 'email' ? 'Email delivery' : 'One-time private link' }}</strong></p>
                      <p class="sdl-muted">Reason: {{ controller.inviteForm.value.reason.trim() }}</p>
                    </div>
                    <p v-if="controller.inviteError.value" role="alert" class="text-xs text-rose-300">{{ controller.inviteError.value }}</p>
                    <div class="flex flex-wrap gap-2">
                      <button type="button" @click="controller.confirmInvite()" :disabled="controller.inviteBusy.value || !controller.canSensitiveWrite.value"
                        class="sdl-primary px-4 py-2 text-xs font-bold disabled:opacity-50">
                        {{ controller.inviteBusy.value ? 'Sending…' : (controller.inviteForm.value.mode === 'email' ? 'Confirm and send email' : 'Confirm and generate link') }}
                      </button>
                      <button type="button" @click="controller.inviteConfirming.value = false" :disabled="controller.inviteBusy.value"
                        class="sdl-secondary px-3 py-2 text-xs">Back</button>
                    </div>
                  </div>
                </div>

                <!-- Uncertain Invitation Outcome Notice -->
                <div v-if="controller.inviteUncertain.value" role="status"
                  class="rounded-xl border border-amber-500/40 bg-amber-950/20 p-3 text-xs text-amber-200 flex flex-wrap items-center justify-between gap-2">
                  <span>Last invitation request outcome was uncertain. Refresh invitation history before issuing or replacing.</span>
                  <button type="button" @click="controller.loadClubInvitations(false)" class="sdl-secondary px-3 py-1.5 text-xs font-semibold">Refresh history</button>
                </div>

                <!-- Pending Replace / Revoke Action Confirmation -->
                <form v-if="controller.inviteActionPending.value" @submit.prevent="controller.commitInvitationAction()"
                  class="sdl-inset border-amber-500/40 space-y-3 p-4">
                  <p class="text-xs font-bold uppercase tracking-wider text-amber-300">
                    {{ controller.inviteActionPending.value.kind === 'replace' ? 'Confirm Invitation Replacement' : 'Confirm Invitation Revocation' }}
                  </p>
                  <p class="text-xs sdl-muted">
                    Invitation rev {{ controller.inviteActionPending.value.row.revision }} · {{ controller.inviteActionPending.value.row.email || 'Email hidden at AAL1' }}.
                    {{ controller.inviteActionPending.value.kind === 'replace' ? 'Rotation invalidates earlier links without extending expiry (60s cooldown, max rev 5).' : 'Revoking immediately cancels this pending offer.' }}
                  </p>
                  <div v-if="controller.inviteActionPending.value.kind === 'replace'" class="flex flex-wrap gap-2">
                    <button type="button" @click="controller.inviteActionPending.value.mode = 'email'"
                      :aria-pressed="controller.inviteActionPending.value.mode === 'email'"
                      :class="controller.inviteActionPending.value.mode === 'email' ? 'sdl-primary' : 'sdl-secondary'"
                      class="px-3 py-1.5 text-xs font-semibold">Resend email</button>
                    <button type="button" @click="controller.inviteActionPending.value.mode = 'private'"
                      :aria-pressed="controller.inviteActionPending.value.mode === 'private'"
                      :class="controller.inviteActionPending.value.mode === 'private' ? 'sdl-primary' : 'sdl-secondary'"
                      class="px-3 py-1.5 text-xs font-semibold">New private link</button>
                  </div>
                  <label class="block text-xs font-semibold">Reason (1–500 characters)
                    <textarea v-model="controller.inviteActionPending.value.reason" rows="2" maxlength="500" required
                      class="mt-1 block w-full rounded-lg border border-slate-600 bg-slate-950 p-2.5 text-sm"></textarea>
                  </label>
                  <p v-if="controller.inviteActionError.value" role="alert" class="text-xs text-rose-300">{{ controller.inviteActionError.value }}</p>
                  <div class="flex flex-wrap gap-2">
                    <button type="submit" :disabled="controller.inviteActionBusy.value || !controller.canSensitiveWrite.value || !controller.inviteActionPending.value.reason.trim()"
                      class="sdl-primary px-4 py-2 text-xs font-bold disabled:opacity-50">
                      {{ controller.inviteActionBusy.value ? 'Saving…' : (controller.inviteActionPending.value.kind === 'replace' ? 'Confirm replace' : 'Confirm revoke') }}
                    </button>
                    <button type="button" @click="controller.cancelInvitationAction()" :disabled="controller.inviteActionBusy.value"
                      class="sdl-secondary px-3 py-2 text-xs">Cancel</button>
                  </div>
                </form>

                <!-- Invitation History List -->
                <p v-if="controller.clubInvitationsError.value" role="alert" class="text-xs text-rose-300">{{ controller.clubInvitationsError.value }}</p>
                <p v-if="controller.clubInvitationsLoading.value && !controller.clubInvitationsLoaded.value" class="text-xs sdl-muted">Loading invitation history…</p>
                <p v-else-if="controller.clubInvitationsLoaded.value && !controller.clubInvitations.value.length" class="sdl-inset p-3 text-xs sdl-muted">
                  No first-administrator invitations recorded for this club.
                </p>
                <div v-else class="space-y-2">
                  <div v-for="inv in controller.clubInvitations.value" :key="inv.id"
                    class="sdl-inset flex flex-col gap-2.5 p-3 sm:flex-row sm:items-center sm:justify-between">
                    <div class="min-w-0 space-y-1">
                      <div class="flex flex-wrap items-center gap-1.5">
                        <span :class="inviteStatusClass(inv.status)" class="rounded-full border px-2 py-0.5 text-[11px] font-semibold capitalize">{{ inv.status }}</span>
                        <span class="text-xs font-semibold">Rev {{ inv.revision }}</span>
                        <span v-if="inv.own_invitation" class="rounded-full border border-slate-600 px-2 py-0.5 text-[10px] sdl-muted">Issued by you</span>
                      </div>
                      <p class="text-xs font-medium break-all">{{ inv.email === null ? 'Recipient email hidden (AAL2 required)' : inv.email }}</p>
                      <p class="text-[11px] sdl-muted">Created {{ formatUtc(inv.created_at) }} · Expires {{ formatUtc(inv.expires_at) }}</p>
                    </div>
                    <div v-if="inv.status === 'pending'" class="flex shrink-0 flex-wrap gap-1.5">
                      <button v-if="controller.canReplaceInvitation(inv)" type="button"
                        @click="controller.startInvitationAction('replace', inv)"
                        :disabled="controller.inviteActionBusy.value || controller.inviteUncertain.value"
                        class="sdl-secondary px-3 py-1.5 text-xs font-semibold disabled:opacity-50">Replace</button>
                      <button v-if="controller.canRevokeInvitation(inv)" type="button"
                        @click="controller.startInvitationAction('revoke', inv)"
                        :disabled="controller.inviteActionBusy.value || controller.inviteUncertain.value"
                        class="sdl-secondary px-3 py-1.5 text-xs font-semibold text-rose-300 disabled:opacity-50">Revoke</button>
                    </div>
                  </div>
                </div>
                <button v-if="controller.clubInvitationsNextCursor.value" type="button" @click="controller.loadClubInvitations(true)"
                  :disabled="controller.clubInvitationsLoading.value" class="sdl-secondary w-full py-2 text-xs font-semibold">
                  Load more invitations
                </button>
              </div>
            </template>
          </div>
        </div>
      </section>

      <!-- ========================================================= -->
      <!-- AREA 3: ACCOUNTS                                          -->
      <!-- ========================================================= -->
      <section v-if="controller.activeSection.value === 'accounts'" class="space-y-4" aria-label="Platform accounts">
        <form @submit.prevent="controller.loadAccounts(false)" class="sdl-panel space-y-3 p-4">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 class="text-lg font-bold">Accounts</h2>
              <p class="text-xs sdl-muted">Search verified accounts, inspect independently scoped roles, and appoint or remove Club Admins for a selected club. Account emails are never returned.</p>
            </div>
          </div>

          <div class="grid gap-3 sm:grid-cols-3">
            <label class="block text-xs font-semibold">Display name search
              <input v-model="controller.accountQuery.value" type="search" maxlength="254"
                placeholder="Search by display name…"
                class="mt-1 block min-h-11 w-full rounded-lg border border-slate-600 bg-slate-950 px-3 py-2 text-sm"/>
            </label>
            <label class="block text-xs font-semibold">Active club context (for admin actions)
              <select v-model="controller.accountClubId.value"
                class="mt-1 block min-h-11 w-full rounded-lg border border-slate-600 bg-slate-950 px-3 py-2 text-sm">
                <option value="">All accounts (no club selected)</option>
                <option v-for="club in controller.clubs.value" :key="club.id" :value="club.id">
                  {{ club.name }} ({{ onboardingInfo(club.onboarding).label }})
                </option>
              </select>
            </label>
            <label class="block text-xs font-semibold">Exact email lookup <span class="sdl-muted">(AAL2 + active club)</span>
              <input v-model="controller.accountEmailQuery.value" type="email" maxlength="254"
                :disabled="!exactEmailAllowed"
                :placeholder="exactEmailAllowed ? 'exact.user@example.com' : 'Select club + verify 2FA (AAL2)'"
                class="mt-1 block min-h-11 w-full rounded-lg border border-slate-600 bg-slate-950 px-3 py-2 text-sm disabled:opacity-50"/>
            </label>
          </div>

          <div class="flex flex-wrap items-center gap-2">
            <button type="submit" :disabled="controller.accountsLoading.value" class="sdl-primary px-4 py-2 text-xs font-bold">
              {{ controller.accountsLoading.value ? 'Searching…' : 'Search accounts' }}
            </button>
            <button type="button" @click="clearAccountSearch()" class="sdl-secondary px-3 py-2 text-xs font-semibold">Reset filters</button>
            <button v-if="controller.accountClubId.value && !controller.canSensitiveWrite.value" type="button"
              @click="controller.openStepUp()" class="sdl-secondary px-3 py-2 text-xs font-semibold text-amber-300">
              Verify 2FA for exact email & admin actions
            </button>
          </div>
          <p v-if="controller.accountsError.value && !controller.backendPending.value" role="alert" class="text-sm text-rose-300">{{ controller.accountsError.value }}</p>
        </form>

        <div class="grid gap-4 lg:grid-cols-12">
          <!-- Account Search Results -->
          <div class="space-y-2.5 lg:col-span-6">
            <p v-if="controller.accountsLoading.value && !controller.accountsLoaded.value" class="sdl-panel p-5 text-center text-sm sdl-muted">Searching accounts…</p>
            <div v-else-if="controller.accountsLoaded.value && !controller.accounts.value.length" class="sdl-panel p-5 text-center text-sm sdl-muted">
              No eligible accounts matched your search criteria.
            </div>
            <div v-for="acc in controller.accounts.value" :key="acc.id"
              :class="controller.selectedAccountId.value === acc.id ? 'border-emerald-500/60 ring-1 ring-emerald-500/40' : ''"
              class="sdl-panel flex flex-col gap-2.5 p-3.5 sm:flex-row sm:items-center sm:justify-between">
              <button type="button" @click="controller.selectAccount(acc.id)" class="min-w-0 flex-1 text-left">
                <p class="truncate text-sm font-bold">{{ acc.display_name }}</p>
                <div class="mt-1 flex flex-wrap items-center gap-1.5 text-[11px]">
                  <span :class="acc.active ? 'border-emerald-500/40 bg-emerald-950/30 text-emerald-300' : 'border-slate-600 bg-slate-900 text-slate-400'"
                    class="rounded-full border px-2 py-0.5 font-semibold">
                    {{ acc.active ? 'Active account' : 'Inactive / ' + acc.profile_status }}
                  </span>
                  <span v-if="acc.admin_action === 'review'" class="rounded-full border border-rose-500/40 bg-rose-950/30 px-2 py-0.5 font-semibold text-rose-300">
                    Needs review
                  </span>
                </div>
              </button>
              <div class="flex shrink-0 flex-wrap items-center gap-1.5">
                <button type="button" @click="controller.selectAccount(acc.id)" class="sdl-secondary px-3 py-1.5 text-xs font-semibold">Inspect roles</button>
                <button v-if="selectedClubForAccounts && acc.admin_action === 'grant'" type="button"
                  @click="appointFromAccount(acc)" class="sdl-primary px-3 py-1.5 text-xs font-bold">
                  Appoint Club Admin
                </button>
                <button v-else-if="selectedClubForAccounts && acc.admin_action === 'revoke'" type="button"
                  @click="appointFromAccount(acc)" class="sdl-secondary px-3 py-1.5 text-xs font-semibold text-rose-300">
                  Remove Club Admin
                </button>
              </div>
            </div>
            <button v-if="controller.accountsNextCursor.value" type="button" @click="controller.loadAccounts(true)"
              :disabled="controller.accountsLoading.value" class="sdl-secondary w-full py-2.5 text-xs font-semibold">
              Load more accounts
            </button>
          </div>

          <!-- Independently Scoped Roles Inspector -->
          <div class="lg:col-span-6">
            <div v-if="!controller.selectedAccountId.value" class="sdl-panel p-6 text-center text-sm sdl-muted">
              Select an account to inspect its independently scoped platform, club, team, and guardian roles.
            </div>
            <div v-else class="sdl-panel space-y-4 p-4 sm:p-5" aria-label="Account role assignments">
              <div class="flex flex-wrap items-start justify-between gap-2">
                <div class="min-w-0">
                  <h3 class="text-base font-bold">{{ controller.selectedAccount.value?.display_name || 'Selected account' }}</h3>
                  <p class="font-mono text-[11px] sdl-muted break-all">{{ controller.selectedAccountId.value }}</p>
                </div>
                <div class="flex flex-wrap gap-2">
                  <button v-if="selectedClubForAccounts && controller.selectedAccount.value?.admin_action === 'grant'" type="button"
                    @click="appointFromAccount(controller.selectedAccount.value)" class="sdl-primary px-3 py-1.5 text-xs font-bold">
                    Appoint for {{ selectedClubForAccounts.name }}
                  </button>
                  <button v-else-if="selectedClubForAccounts && controller.selectedAccount.value?.admin_action === 'revoke'" type="button"
                    @click="appointFromAccount(controller.selectedAccount.value)" class="sdl-secondary px-3 py-1.5 text-xs font-semibold text-rose-300">
                    Remove from {{ selectedClubForAccounts.name }}
                  </button>
                  <button type="button" @click="controller.loadAccountRoles(false)" :disabled="controller.accountRolesLoading.value"
                    class="sdl-secondary px-3 py-1.5 text-xs font-semibold">Refresh</button>
                </div>
              </div>

              <p class="text-[11px] sdl-muted">
                Roles are independently scoped. Guardian indicates verified links only (no child data or contacts). Platform grant status never implies another session's AAL.
              </p>

              <p v-if="controller.accountRolesError.value" role="alert" class="text-xs text-rose-300">{{ controller.accountRolesError.value }}</p>
              <p v-if="controller.accountRolesLoading.value && !controller.accountRolesLoaded.value" class="text-xs sdl-muted">Loading role assignments…</p>
              <p v-else-if="controller.accountRolesLoaded.value && !controller.accountRoles.value.length" class="sdl-inset p-3.5 text-xs sdl-muted">
                No role assignments recorded for this account.
              </p>
              <div v-else class="space-y-2">
                <div v-for="row in controller.accountRoles.value" :key="row.id" class="sdl-inset flex flex-wrap items-center justify-between gap-2 p-3">
                  <div class="min-w-0">
                    <p class="text-sm font-bold">{{ roleLabel(row.role) }}</p>
                    <p class="text-xs sdl-muted">
                      {{ row.club ? row.club : (row.role === 'platform_admin' ? 'Platform scope' : 'No club scope') }}
                      <span v-if="row.team"> · {{ row.team }}</span>
                    </p>
                  </div>
                  <div class="flex items-center gap-1.5 text-[11px]">
                    <span class="rounded-full border border-slate-600 px-2 py-0.5 sdl-muted capitalize">{{ row.status }}</span>
                    <span :class="row.active ? 'border-emerald-500/40 bg-emerald-950/30 text-emerald-300' : 'border-slate-600 bg-slate-900 text-slate-400'"
                      class="rounded-full border px-2 py-0.5 font-semibold">
                      {{ row.active ? 'Active' : 'Inactive' }}
                    </span>
                  </div>
                </div>
              </div>
              <button v-if="controller.accountRolesNextCursor.value" type="button" @click="controller.loadAccountRoles(true)"
                :disabled="controller.accountRolesLoading.value" class="sdl-secondary w-full py-2 text-xs font-semibold">
                Load more roles
              </button>
            </div>
          </div>
        </div>
      </section>

      <!-- ========================================================= -->
      <!-- AREA 4: ACTIVITY                                          -->
      <!-- ========================================================= -->
      <section v-if="controller.activeSection.value === 'activity'" class="space-y-4" aria-label="Platform activity">
        <div class="sdl-panel flex flex-wrap items-center justify-between gap-3 p-4">
          <div>
            <h2 class="text-lg font-bold">Platform Activity</h2>
            <p class="text-xs sdl-muted">Minimized administrative audit log. Reasons, player IDs, and invitation secrets are omitted. Refreshing may include new audit read events.</p>
          </div>
          <button type="button" @click="controller.loadActivity(false)" :disabled="controller.activityLoading.value"
            class="sdl-secondary px-3.5 py-2 text-xs font-semibold">
            {{ controller.activityLoading.value ? 'Refreshing…' : 'Refresh' }}
          </button>
        </div>

        <p v-if="controller.activityError.value && !controller.backendPending.value" role="alert" class="sdl-panel border-rose-500/40 p-4 text-sm text-rose-300">
          {{ controller.activityError.value }}
        </p>

        <p v-if="controller.activityLoading.value && !controller.activityLoaded.value" class="sdl-panel p-6 text-center text-sm sdl-muted">
          Loading administrative history…
        </p>
        <div v-else-if="controller.activityLoaded.value && !controller.activityItems.value.length" class="sdl-panel p-6 text-center text-sm sdl-muted">
          No platform activity events recorded yet.
        </div>
        <div v-else class="space-y-2">
          <article v-for="evt in controller.activityItems.value" :key="evt.id" class="sdl-panel p-3.5 sm:p-4">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <strong class="font-mono text-xs sm:text-sm">{{ evt.action }}</strong>
              <span class="text-xs sdl-muted">{{ formatUtc(evt.occurred_at) }}</span>
            </div>
            <div class="mt-2 grid gap-1.5 text-[11px] sdl-muted sm:grid-cols-3">
              <p class="truncate">Event ID: <span class="font-mono">{{ evt.id }}</span></p>
              <p class="truncate">Actor: <span class="font-mono">{{ evt.actor || '—' }}</span></p>
              <p class="truncate">Club / Target: <span class="font-mono">{{ evt.organization_id || '—' }}{{ evt.target_id ? ' → ' + evt.target_id : '' }}</span></p>
            </div>
          </article>
        </div>
        <button v-if="controller.activityNextCursor.value" type="button" @click="controller.loadActivity(true)"
          :disabled="controller.activityLoading.value" class="sdl-secondary w-full py-2.5 text-xs font-semibold disabled:opacity-50">
          {{ controller.activityLoading.value ? 'Loading…' : 'Load older events' }}
        </button>
      </section>
    </section>
  `
};
