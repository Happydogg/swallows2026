// Scoped Club Admin / Team Manager roster & Team Hub. All writes require a separate server RPC.
import { TeamCrest } from './TeamCrest.js';

export const ManagedRoster = {
  name: 'ManagedRoster',
  components: { TeamCrest },
  props: {
    controller: { type: Object, required: true },
    staffController: { type: Object, default: null },
    clubAdminController: { type: Object, default: null },
    athleteV1Enabled: { type: Boolean, default: false },
    avatarPhotos: { type: Object, default: () => ({}) },
    home: Boolean,
    scopeOnly: Boolean,
    section: { type: String, default: 'roster' }
  },
  emits: ['organization', 'team', 'retry', 'more', 'open-profile', 'navigate', 'open-section', 'open-photos', 'invite-staff-for-team', 'refresh-context'],
  setup(props, { emit }) {
    const search = Vue.ref('');
    const managedPlayerId = Vue.ref('');

    const visible = Vue.computed(() => props.controller.rows.value.filter(row =>
      `${row.preferred_name} ${row.jersey}`.toLowerCase().includes(search.value.trim().toLowerCase())));

    const activeOrg = Vue.computed(() =>
      props.controller.organizations.value.find(o => o.id === props.controller.organizationId.value) || null);

    const activeTeam = Vue.computed(() =>
      props.controller.teams.value.find(t => t.id === props.controller.teamId.value) || null);

    const heroName = Vue.computed(() =>
      activeTeam.value?.name || activeOrg.value?.name || 'Club');

    const settingsTargetTeam = Vue.computed(() =>
      activeTeam.value || (props.controller.teams.value.length === 1 ? props.controller.teams.value[0] : null));

    const toggleManage = id => {
      managedPlayerId.value = managedPlayerId.value === id ? '' : id;
    };

    const canToggleTeam = (row, teamId) =>
      props.controller.role.value === 'club_admin' || row.team_ids.includes(teamId);

    const openTeamFromHome = teamId => {
      emit('team', teamId);
      emit('open-section', 'roster');
    };

    Vue.watch(() => [props.controller.organizationId.value, props.controller.teamId.value, props.section], () => {
      managedPlayerId.value = '';
    });

    const v1Enabled = Vue.computed(() =>
      Boolean(props.athleteV1Enabled || props.controller.athleteV1Enabled?.value));

    return {
      search, managedPlayerId, visible, activeOrg, activeTeam, heroName,
      settingsTargetTeam, toggleManage, canToggleTeam, openTeamFromHome, v1Enabled
    };
  },
  template: `
    <section class="space-y-4" aria-label="Authorized administrative roster">
      <!-- ==================== HOME DASHBOARD ==================== -->
      <template v-if="home && !scopeOnly">
        <header class="sd-dark-region sd-navy-hero sdl-panel flex flex-wrap items-center justify-between gap-3 p-4 sm:p-5">
          <div class="flex min-w-0 items-center gap-3.5">
            <team-crest :name="heroName" size="lg"></team-crest>
            <div class="min-w-0">
              <p class="text-xs font-bold uppercase tracking-widest text-emerald-300">
                {{ controller.role.value === 'club_admin' ? 'Club Admin' : 'Team Manager' }}
              </p>
              <h1 class="mt-0.5 truncate text-2xl font-black text-white">
                {{ controller.role.value === 'club_admin' ? 'Club Admin Dashboard' : 'Team Manager Dashboard' }}
              </h1>
              <p class="mt-0.5 truncate text-xs text-slate-200">
                {{ activeOrg?.name || 'Authorized club' }}<template v-if="activeTeam"> · {{ activeTeam.name }}</template>
                · {{ controller.teams.value.length }} {{ controller.teams.value.length === 1 ? 'team' : 'teams' }}
              </p>
            </div>
          </div>
          <button type="button" class="sdl-primary px-4 py-2.5 text-sm font-semibold" @click="$emit('open-section','roster')">
            Open team roster
          </button>
        </header>

        <!-- Club switcher pills (only when multiple clubs) -->
        <div v-if="controller.organizations.value.length > 1" class="flex items-center gap-1.5 overflow-x-auto pb-0.5" role="group" aria-label="Club selector">
          <button v-for="org in controller.organizations.value" :key="org.id" type="button"
            :disabled="controller.denied.value"
            :aria-pressed="controller.organizationId.value === org.id"
            @click="$emit('organization', org.id)"
            :class="controller.organizationId.value === org.id ? 'sdl-primary' : 'sdl-secondary'"
            class="inline-flex shrink-0 items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-bold disabled:opacity-50">
            <team-crest :name="org.name" size="xs"></team-crest>
            <span>{{ org.name }}</span>
          </button>
        </div>

        <!-- Quick Operations Actions -->
        <div v-if="!controller.denied.value && controller.organizations.value.length"
          :class="controller.role.value === 'club_admin' ? 'grid grid-cols-2 gap-2.5 sm:grid-cols-5' : 'grid grid-cols-3 gap-2.5'"
          aria-label="Quick operations">
          <button v-if="clubAdminController?.canCreateTeam?.value" type="button" @click="clubAdminController.openCreateTeam()"
            class="sdl-panel flex flex-col items-start gap-2 border-emerald-500/40 p-3.5 text-left transition hover:border-emerald-400">
            <span aria-hidden="true" class="grid h-9 w-9 place-items-center rounded-xl bg-emerald-950/70 text-base font-black text-emerald-300">+</span>
            <div>
              <p class="text-sm font-bold">Create team</p>
              <p class="text-xs sdl-muted">New club team</p>
            </div>
          </button>
          <button type="button" @click="$emit('open-section','roster')"
            class="sdl-panel flex flex-col items-start gap-2 p-3.5 text-left transition hover:border-emerald-500/60">
            <span aria-hidden="true" class="grid h-9 w-9 place-items-center rounded-xl bg-emerald-950/60 text-base text-emerald-300">👥</span>
            <div>
              <p class="text-sm font-bold">Manage roster</p>
              <p class="text-xs sdl-muted">Players &amp; teams</p>
            </div>
          </button>
          <button type="button" @click="$emit('open-section','staff')"
            class="sdl-panel flex flex-col items-start gap-2 p-3.5 text-left transition hover:border-emerald-500/60">
            <span aria-hidden="true" class="grid h-9 w-9 place-items-center rounded-xl bg-blue-950/70 text-base text-cyan-200">🛡️</span>
            <div>
              <p class="text-sm font-bold">{{ controller.role.value === 'club_admin' ? 'Staff & roles' : 'Team coaches' }}</p>
              <p class="text-xs sdl-muted">{{ controller.role.value === 'club_admin' ? 'Managers & Coaches' : 'Assign Coaches' }}</p>
            </div>
          </button>
          <button type="button" @click="$emit('open-section','invites')"
            class="sdl-panel flex flex-col items-start gap-2 p-3.5 text-left transition hover:border-emerald-500/60">
            <span aria-hidden="true" class="grid h-9 w-9 place-items-center rounded-xl bg-blue-950/70 text-base text-cyan-200">✉</span>
            <div>
              <p class="text-sm font-bold">Guardian invites</p>
              <p class="text-xs sdl-muted">Private family links</p>
            </div>
          </button>
          <button v-if="controller.role.value === 'club_admin'" type="button" @click="$emit('open-photos')"
            class="sdl-panel flex flex-col items-start gap-2 p-3.5 text-left transition hover:border-emerald-500/60">
            <span aria-hidden="true" class="grid h-9 w-9 place-items-center rounded-xl bg-amber-950/50 text-base text-amber-300">📷</span>
            <div>
              <p class="text-sm font-bold">Player photos</p>
              <p class="text-xs sdl-muted">Avatar directory</p>
            </div>
          </button>
        </div>

        <!-- Inline Create Team Form on Club Admin Home (available even with 0 teams) -->
        <form v-if="clubAdminController?.createTeamOpen?.value" @submit.prevent="clubAdminController.submitCreateTeam()"
          class="sdl-panel space-y-3 border-emerald-500/50 p-4" aria-label="Create club team">
          <div class="flex items-start justify-between gap-2">
            <div>
              <h2 class="text-base font-bold text-white">Create team</h2>
              <p class="text-xs sdl-muted">Club: <strong>{{ activeOrg?.name || 'Authorized club' }}</strong> · Creation grants no staff roles yet.</p>
            </div>
            <button type="button" :disabled="clubAdminController.createTeamBusy.value"
              @click="clubAdminController.cancelCreateTeam()" class="sdl-secondary px-3 py-1.5 text-xs font-semibold">Close</button>
          </div>
          <label class="block text-sm font-semibold">Team name (1–120 characters)
            <input v-model="clubAdminController.createTeamForm.value.name" required minlength="1" maxlength="120" autocomplete="off"
              placeholder="e.g. Swallows U14"
              :disabled="clubAdminController.createTeamBusy.value"
              class="mt-1.5 block w-full rounded-lg border border-slate-600 bg-slate-950 p-3 text-sm" />
          </label>
          <label class="block text-sm font-semibold">Reason (required, 1–500 characters)
            <textarea v-model="clubAdminController.createTeamForm.value.reason" required minlength="1" maxlength="500" rows="2"
              placeholder="e.g. New Spring 2027 U14 division"
              :disabled="clubAdminController.createTeamBusy.value"
              class="mt-1.5 block w-full rounded-lg border border-slate-600 bg-slate-950 p-3 text-sm"></textarea>
          </label>
          <p v-if="clubAdminController.createTeamError.value" role="alert" class="rounded-lg border border-rose-700/60 bg-rose-950/30 p-3 text-sm text-rose-200">
            {{ clubAdminController.createTeamError.value }}
          </p>
          <div class="flex flex-wrap gap-2">
            <button type="submit"
              :disabled="clubAdminController.createTeamBusy.value || !clubAdminController.createTeamForm.value.name.trim() || !clubAdminController.createTeamForm.value.reason.trim()"
              class="sdl-primary px-4 py-2.5 text-sm font-semibold disabled:opacity-50">
              {{ clubAdminController.createTeamBusy.value ? 'Creating…' : 'Confirm create team' }}
            </button>
            <button type="button" :disabled="clubAdminController.createTeamBusy.value"
              @click="clubAdminController.cancelCreateTeam()" class="sdl-secondary px-4 py-2.5 text-sm font-semibold">Cancel</button>
          </div>
        </form>

        <!-- Teams in Club Jump Cards -->
        <section v-if="controller.teams.value.length && !controller.denied.value" class="space-y-2.5" aria-label="Authorized teams">
          <div class="flex items-center justify-between">
            <h2 class="text-xs font-bold uppercase tracking-wider sdl-muted">
              {{ controller.role.value === 'club_admin' ? 'Teams in club' : 'Assigned teams' }}
            </h2>
            <button type="button" @click="$emit('open-section','roster')" class="text-xs font-bold text-emerald-400 hover:underline">
              Open all ›
            </button>
          </div>
          <div class="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            <button v-for="team in controller.teams.value" :key="team.id" type="button"
              @click="openTeamFromHome(team.id)"
              class="sdl-panel flex items-center gap-3 p-3.5 text-left transition hover:border-emerald-500/60">
              <team-crest :name="team.name" size="md"></team-crest>
              <div class="min-w-0 flex-1">
                <p class="truncate text-sm font-bold">{{ team.name }}</p>
                <p class="text-xs sdl-muted">Tap to open roster</p>
              </div>
              <span aria-hidden="true" class="text-sm sdl-muted">›</span>
            </button>
          </div>
        </section>

        <!-- Error / Loading / Empty / Summary -->
        <div v-if="controller.error.value" role="alert" class="rounded-xl border border-rose-600/50 bg-rose-950/30 p-4 text-rose-200">
          <p>{{ controller.error.value }}</p>
          <button type="button" class="mt-3 rounded-lg bg-slate-800 px-4 py-2 font-bold" @click="$emit('retry')">
            {{ controller.denied.value ? 'Refresh permissions' : 'Retry' }}
          </button>
        </div>
        <p v-else-if="controller.loading.value && !controller.rows.value.length" role="status" class="p-4 text-sm sdl-muted">Loading authorized roster…</p>
        <p v-else-if="!controller.organizations.value.length || (controller.role.value === 'manager' && !controller.teams.value.length)"
          class="sdl-panel p-5 text-sm sdl-muted">No authorized teams or clubs are available.</p>
        <div v-else class="grid grid-cols-2 gap-3" aria-label="Roster summary">
          <div class="sdl-panel p-4">
            <p class="text-xs sdl-muted">Authorized teams in club</p>
            <p class="mt-1.5 text-2xl font-black">{{ controller.teams.value.length }}</p>
          </div>
          <div class="sdl-panel p-4">
            <p class="text-xs sdl-muted">Players loaded{{ controller.nextAfter.value ? ' (more available)' : '' }}</p>
            <p class="mt-1.5 text-2xl font-black">{{ controller.rows.value.length }}</p>
          </div>
        </div>

        <p v-if="controller.role.value === 'manager'" class="sdl-inset px-3.5 py-2.5 text-xs sdl-muted">
          Coaching statistics, video approvals and publishing stay separated under the Coach role.
        </p>
      </template>

      <!-- ==================== STATS SCOPE-ONLY BAR ==================== -->
      <template v-else-if="scopeOnly">
        <div v-if="controller.organizations.value.length > 1 || controller.teams.value.length > 1"
          class="space-y-2" aria-label="Roster scope filter">
          <div v-if="controller.organizations.value.length > 1" class="flex items-center gap-1.5 overflow-x-auto pb-0.5" role="group" aria-label="Club">
            <button v-for="org in controller.organizations.value" :key="org.id" type="button"
              :disabled="controller.denied.value" :aria-pressed="controller.organizationId.value === org.id"
              @click="$emit('organization', org.id)"
              :class="controller.organizationId.value === org.id ? 'sdl-primary' : 'sdl-secondary'"
              class="inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-bold">
              <team-crest :name="org.name" size="xs"></team-crest><span>{{ org.name }}</span>
            </button>
          </div>
          <div v-if="controller.teams.value.length > 1" class="flex items-center gap-1.5 overflow-x-auto pb-0.5" role="group" aria-label="Team">
            <button v-if="controller.role.value === 'club_admin'" type="button"
              :disabled="controller.denied.value" :aria-pressed="controller.teamId.value === ''"
              @click="$emit('team', '')"
              :class="controller.teamId.value === '' ? 'sdl-primary' : 'sdl-secondary'"
              class="shrink-0 rounded-full px-3.5 py-1.5 text-xs font-bold">All teams ({{ controller.teams.value.length }})</button>
            <button v-for="team in controller.teams.value" :key="team.id" type="button"
              :disabled="controller.denied.value" :aria-pressed="controller.teamId.value === team.id"
              @click="$emit('team', team.id)"
              :class="controller.teamId.value === team.id ? 'sdl-primary' : 'sdl-secondary'"
              class="inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-bold">
              <team-crest :name="team.name" size="xs"></team-crest><span>{{ team.name }}</span>
            </button>
          </div>
        </div>
        <div v-if="controller.error.value" role="alert" class="rounded-xl border border-rose-600/50 bg-rose-950/30 p-4 text-rose-200">
          <p>{{ controller.error.value }}</p>
          <button type="button" class="mt-3 rounded-lg bg-slate-800 px-4 py-2 font-bold" @click="$emit('retry')">
            {{ controller.denied.value ? 'Refresh permissions' : 'Retry' }}
          </button>
        </div>
      </template>

      <!-- ==================== TEAM HUB (ROSTER / STAFF / INVITES) ==================== -->
      <template v-else>
        <header class="sd-dark-region sd-navy-hero sdl-panel flex flex-wrap items-center justify-between gap-3 p-4 sm:p-5">
          <div class="flex min-w-0 items-center gap-3.5">
            <team-crest :name="heroName" size="lg"></team-crest>
            <div class="min-w-0">
              <p class="text-xs font-bold uppercase tracking-widest text-emerald-300">
                {{ activeOrg?.name || 'Authorized club' }}
              </p>
              <h1 class="mt-0.5 truncate text-2xl font-black text-white">
                {{ controller.role.value === 'club_admin' ? 'Club Admin Roster' : 'Team Manager Roster' }}
              </h1>
              <p class="mt-0.5 truncate text-xs text-slate-200">
                {{ activeTeam ? activeTeam.name : (controller.teams.value.length + ' authorized team(s)') }}
              </p>
            </div>
          </div>
          <div class="flex flex-wrap gap-2">
            <button v-if="clubAdminController?.canCreateTeam?.value && !clubAdminController.createTeamOpen.value"
              type="button" :disabled="clubAdminController.createTeamBusy.value"
              class="sdl-secondary px-3.5 py-2.5 text-sm font-semibold disabled:opacity-50"
              @click="clubAdminController.openCreateTeam()">+ Create team</button>
            <button v-if="section === 'roster' && !controller.denied.value && controller.teams.value.length && !controller.registrationOpen.value"
              type="button" :disabled="controller.writeBusy.value || controller.loading.value"
              class="sdl-primary px-4 py-2.5 text-sm font-semibold disabled:opacity-50"
              @click="controller.openRegistration()">+ Register player</button>
          </div>
        </header>

        <!-- Create Team Form on Team Hub (available even when club has 0 teams) -->
        <form v-if="clubAdminController?.createTeamOpen?.value" @submit.prevent="clubAdminController.submitCreateTeam()"
          class="sdl-panel space-y-3 border-emerald-500/50 p-4" aria-label="Create club team">
          <div class="flex items-start justify-between gap-2">
            <div>
              <h2 class="text-base font-bold text-white">Create team</h2>
              <p class="text-xs sdl-muted">Club: <strong>{{ activeOrg?.name || 'Authorized club' }}</strong> · Server sets active status and slug. Creation grants no staff roles yet.</p>
            </div>
            <button type="button" :disabled="clubAdminController.createTeamBusy.value"
              @click="clubAdminController.cancelCreateTeam()" class="sdl-secondary px-3 py-1.5 text-xs font-semibold">Close</button>
          </div>
          <label class="block text-sm font-semibold">Team name (1–120 characters)
            <input v-model="clubAdminController.createTeamForm.value.name" required minlength="1" maxlength="120" autocomplete="off"
              placeholder="e.g. Swallows U14"
              :disabled="clubAdminController.createTeamBusy.value"
              class="mt-1.5 block w-full rounded-lg border border-slate-600 bg-slate-950 p-3 text-sm" />
          </label>
          <label class="block text-sm font-semibold">Reason (required, 1–500 characters)
            <textarea v-model="clubAdminController.createTeamForm.value.reason" required minlength="1" maxlength="500" rows="2"
              placeholder="e.g. New Spring 2027 U14 division"
              :disabled="clubAdminController.createTeamBusy.value"
              class="mt-1.5 block w-full rounded-lg border border-slate-600 bg-slate-950 p-3 text-sm"></textarea>
          </label>
          <p v-if="clubAdminController.createTeamError.value" role="alert" class="rounded-lg border border-rose-700/60 bg-rose-950/30 p-3 text-sm text-rose-200">
            {{ clubAdminController.createTeamError.value }}
          </p>
          <div class="flex flex-wrap gap-2">
            <button type="submit"
              :disabled="clubAdminController.createTeamBusy.value || !clubAdminController.createTeamForm.value.name.trim() || !clubAdminController.createTeamForm.value.reason.trim()"
              class="sdl-primary px-4 py-2.5 text-sm font-semibold disabled:opacity-50">
              {{ clubAdminController.createTeamBusy.value ? 'Creating…' : 'Confirm create team' }}
            </button>
            <button type="button" :disabled="clubAdminController.createTeamBusy.value"
              @click="clubAdminController.cancelCreateTeam()" class="sdl-secondary px-4 py-2.5 text-sm font-semibold">Cancel</button>
          </div>
        </form>

        <!-- Post-Creation Banner with Next-Step Actions & Read-Only Refresh Fallback -->
        <div v-if="clubAdminController?.createdTeam?.value" role="status"
          class="space-y-2.5 rounded-xl border border-emerald-600/60 bg-emerald-950/25 p-4" aria-label="Created team next steps">
          <div class="flex items-start justify-between gap-2">
            <div>
              <p class="text-xs font-bold uppercase tracking-wider text-emerald-300">
                {{ clubAdminController.createdTeam.value.replayed ? 'Team already created' : 'Team created' }}
              </p>
              <p class="mt-0.5 text-sm font-bold text-white">{{ clubAdminController.createdTeam.value.name }}</p>
              <p class="text-xs sdl-muted">Creation grants no staff roles yet. Assign existing club staff or invite new staff below.</p>
            </div>
            <button type="button" @click="clubAdminController.createdTeam.value = null"
              class="sdl-secondary px-2.5 py-1 text-xs font-semibold">Dismiss</button>
          </div>
          <p v-if="clubAdminController.createdTeam.value.reconcileFailed" role="alert" class="text-xs text-amber-200">
            The team was created, but refreshing teams did not finish. Use Refresh teams below (this will not create a duplicate team).
          </p>
          <div class="flex flex-wrap gap-2">
            <button v-if="clubAdminController.createdTeam.value.reconcileFailed" type="button"
              @click="$emit('refresh-context')" class="sdl-primary px-3.5 py-2 text-xs font-bold">Refresh teams</button>
            <template v-else>
              <button type="button" @click="$emit('open-section','staff')" class="sdl-primary px-3.5 py-2 text-xs font-bold">Assign existing staff</button>
              <button type="button" @click="$emit('invite-staff-for-team', clubAdminController.createdTeam.value.id)" class="sdl-secondary px-3.5 py-2 text-xs font-bold">Invite staff</button>
            </template>
          </div>
        </div>

        <!-- 3-Segment Team Hub Switcher -->
        <nav v-if="!controller.denied.value && controller.organizations.value.length"
          class="sdl-tabs grid grid-cols-3 gap-1 p-1" aria-label="Team workspace sections">
          <button type="button" :aria-pressed="section === 'roster'" @click="$emit('open-section','roster')"
            class="min-h-11 rounded-lg px-2 py-2 text-xs font-bold sm:text-sm">
            Roster ({{ controller.rows.value.length }})
          </button>
          <button type="button" :aria-pressed="section === 'staff'" @click="$emit('open-section','staff')"
            class="min-h-11 rounded-lg px-2 py-2 text-xs font-bold sm:text-sm">
            {{ controller.role.value === 'club_admin' ? 'Staff' : 'Coaches' }}
          </button>
          <button type="button" :aria-pressed="section === 'invites'" @click="$emit('open-section','invites')"
            class="min-h-11 rounded-lg px-2 py-2 text-xs font-bold sm:text-sm">
            Invites
          </button>
        </nav>

        <!-- Clean 1-Tap Club & Team Pills + Team Settings Trigger -->
        <div v-if="!controller.denied.value && (controller.organizations.value.length > 1 || controller.teams.value.length > 0)"
          class="space-y-2">
          <div v-if="controller.organizations.value.length > 1" class="flex items-center gap-1.5 overflow-x-auto pb-0.5" role="group" aria-label="Club">
            <button v-for="org in controller.organizations.value" :key="org.id" type="button"
              :aria-pressed="controller.organizationId.value === org.id"
              @click="$emit('organization', org.id)"
              :class="controller.organizationId.value === org.id ? 'sdl-primary' : 'sdl-secondary'"
              class="inline-flex shrink-0 items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-bold">
              <team-crest :name="org.name" size="xs"></team-crest><span>{{ org.name }}</span>
            </button>
          </div>
          <div class="flex flex-wrap items-center gap-1.5" role="group" aria-label="Team">
            <button v-if="controller.role.value === 'club_admin' && controller.teams.value.length > 1" type="button"
              :aria-pressed="controller.teamId.value === ''"
              @click="$emit('team', '')"
              :class="controller.teamId.value === '' ? 'sdl-primary' : 'sdl-secondary'"
              class="shrink-0 rounded-full px-3.5 py-2 text-xs font-bold">All teams ({{ controller.teams.value.length }})</button>
            <button v-for="team in controller.teams.value" :key="team.id" type="button"
              :aria-pressed="controller.teamId.value === team.id"
              @click="$emit('team', team.id)"
              :class="controller.teamId.value === team.id ? 'sdl-primary' : 'sdl-secondary'"
              class="inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-2 text-xs font-bold">
              <team-crest :name="team.name" size="xs"></team-crest><span>{{ team.name }}</span>
            </button>
            <button v-if="staffController && settingsTargetTeam" type="button"
              @click="staffController.teamSettingsOpen.value ? staffController.cancelTeamSettings() : staffController.openTeamSettings(settingsTargetTeam)"
              class="sdl-secondary ml-auto shrink-0 rounded-full px-3 py-2 text-xs font-semibold">
              ⚙ Team settings
            </button>
          </div>
        </div>

        <!-- Inline Team Settings Drawer (sdl_v5_team_settings) -->
        <div v-if="staffController?.teamSettingsNotice?.value" role="status"
          class="space-y-2 rounded-xl border border-emerald-700/60 bg-emerald-950/30 p-3 text-sm text-emerald-200">
          <p>{{ staffController.teamSettingsNotice.value }}</p>
          <div v-if="staffController.teamSettingsRefreshFailed?.value" class="space-y-2 pt-1">
            <p role="alert" class="text-xs text-amber-200">{{ staffController.teamSettingsError.value }}</p>
            <button type="button" @click="$emit('refresh-context')" class="sdl-secondary px-3 py-1.5 text-xs font-semibold">Refresh teams</button>
          </div>
        </div>
        <form v-if="staffController?.teamSettingsOpen?.value" @submit.prevent="staffController.saveTeamSettings()"
          class="sdl-panel space-y-3 border-cyan-500/40 p-4" aria-label="Team settings editor">
          <div class="flex items-start justify-between gap-2">
            <div>
              <h2 class="text-base font-bold">Team settings · {{ staffController.teamSettings.value.originalName }}</h2>
              <p class="text-xs sdl-muted">
                {{ controller.role.value === 'club_admin' ? 'Rename or archive this team. Archiving is off by default and requires separate confirmation. All changes are audited.' : 'Rename your assigned team. Archiving requires a Club Admin.' }}
              </p>
            </div>
            <button type="button" :disabled="staffController.teamSettingsBusy.value"
              @click="staffController.cancelTeamSettings()" class="sdl-secondary px-3 py-1.5 text-xs font-semibold">Close</button>
          </div>
          <label class="block text-sm font-semibold">Team name
            <input v-model="staffController.teamSettings.value.name" required minlength="1" maxlength="120"
              :disabled="staffController.teamSettingsBusy.value"
              class="mt-1.5 block w-full rounded-lg border border-slate-600 bg-slate-950 p-3 text-sm" />
          </label>
          <div v-if="controller.role.value === 'club_admin'" class="space-y-2 rounded-xl border border-slate-700/80 bg-slate-950/50 p-3">
            <label class="flex items-center gap-2.5 text-sm font-semibold text-amber-200">
              <input v-model="staffController.teamSettings.value.archive" type="checkbox"
                @change="!staffController.teamSettings.value.archive && (staffController.teamSettings.value.archiveConfirmed = false)"
                :disabled="staffController.teamSettingsBusy.value" class="h-5 w-5 rounded" />
              <span>Archive this team (removes from active team lists; historical records preserved)</span>
            </label>
            <label v-if="staffController.teamSettings.value.archive" class="flex items-center gap-2.5 rounded-lg border border-rose-500/50 bg-rose-950/30 p-2.5 text-xs font-semibold text-rose-200">
              <input v-model="staffController.teamSettings.value.archiveConfirmed" type="checkbox"
                :disabled="staffController.teamSettingsBusy.value" class="h-5 w-5 rounded" />
              <span>I confirm archiving "{{ staffController.teamSettings.value.originalName }}" (active team assignments will no longer appear in active selectors).</span>
            </label>
          </div>
          <label class="block text-sm font-semibold">Reason (required, 1–500 characters)
            <textarea v-model="staffController.teamSettings.value.reason" required minlength="1" maxlength="500" rows="2"
              placeholder="e.g. Updated division name for 2026 Fall season"
              :disabled="staffController.teamSettingsBusy.value"
              class="mt-1.5 block w-full rounded-lg border border-slate-600 bg-slate-950 p-3 text-sm"></textarea>
          </label>
          <p v-if="staffController.teamSettingsError.value" role="alert" class="text-sm text-rose-300">
            {{ staffController.teamSettingsError.value }}
          </p>
          <div class="flex flex-wrap gap-2">
            <button type="submit"
              :disabled="staffController.teamSettingsBusy.value || !staffController.teamSettings.value.name.trim() || !staffController.teamSettings.value.reason.trim() || (staffController.teamSettings.value.archive && !staffController.teamSettings.value.archiveConfirmed)"
              class="sdl-primary px-4 py-2.5 text-sm font-semibold disabled:opacity-50">
              {{ staffController.teamSettingsBusy.value ? 'Saving…' : (staffController.teamSettings.value.archive ? 'Confirm archive' : 'Save team name') }}
            </button>
            <button type="button" :disabled="staffController.teamSettingsBusy.value"
              @click="staffController.cancelTeamSettings()" class="sdl-secondary px-4 py-2.5 text-sm font-semibold">Cancel</button>
          </div>
        </form>

        <!-- ==================== ROSTER SECTION CONTENT ==================== -->
        <template v-if="section === 'roster'">
          <!-- Register Player Form -->
          <section v-if="controller.registrationOpen.value && !controller.denied.value && controller.teams.value.length"
            class="sdl-panel space-y-3 p-4" aria-label="Scoped roster management">
            <form @submit.prevent="controller.registerPlayer()" class="space-y-3">
              <h2 class="font-bold">Register player in an authorized team</h2>
              <p class="text-xs sdl-muted">Only preferred name and jersey are registered here. Family identity and photo details require their own approved workflows.</p>
              <label class="block text-sm font-semibold">Team
                <select v-model="controller.registration.value.teamId" required
                  :disabled="controller.writeBusy.value" class="mt-1.5 block w-full rounded-lg border border-slate-600 bg-slate-950 p-3">
                  <option value="" disabled>Select an authorized team</option>
                  <option v-for="team in controller.teams.value" :key="team.id" :value="team.id">{{ team.name }}</option>
                </select>
              </label>
              <div class="grid gap-3 sm:grid-cols-3">
                <label class="block text-sm font-semibold sm:col-span-2">Preferred player name
                  <input v-model="controller.registration.value.name" required minlength="1" maxlength="120" autocomplete="off"
                    :disabled="controller.writeBusy.value" class="mt-1.5 block w-full rounded-lg border border-slate-600 bg-slate-950 p-3" />
                </label>
                <label class="block text-sm font-semibold">Jersey number
                  <input v-model="controller.registration.value.jersey" required maxlength="2" inputmode="numeric"
                    pattern="[0-9]{1,2}" :disabled="controller.writeBusy.value"
                    class="mt-1.5 block w-full rounded-lg border border-slate-600 bg-slate-950 p-3" />
                </label>
              </div>
              <label class="block text-sm font-semibold">Registration reason
                <textarea v-model="controller.registration.value.reason" required minlength="1" maxlength="500" rows="2"
                  :disabled="controller.writeBusy.value" class="mt-1.5 block w-full rounded-lg border border-slate-600 bg-slate-950 p-3"></textarea>
              </label>
              <div class="flex flex-wrap gap-2">
                <button type="submit" :disabled="controller.writeBusy.value || controller.loading.value"
                  class="sdl-primary px-4 py-2.5 text-sm font-semibold disabled:opacity-50">
                  {{ controller.writeBusy.value ? 'Submitting…' : 'Confirm registration' }}</button>
                <button type="button" :disabled="controller.writeBusy.value" @click="controller.cancelRegistration()"
                  class="sdl-secondary px-4 py-2.5 text-sm font-semibold">Cancel</button>
              </div>
            </form>
          </section>

          <p v-if="controller.writeNotice.value" role="status"
            class="rounded-xl border border-emerald-800 bg-emerald-950/30 p-3 text-sm text-emerald-200">{{ controller.writeNotice.value }}</p>
          <div v-if="controller.writeError.value" role="alert"
            class="space-y-2 rounded-xl border border-rose-800 bg-rose-950/30 p-3 text-sm text-rose-200">
            <p>{{ controller.writeError.value }}</p>
            <button type="button" @click="controller.fetchPage()"
              :disabled="controller.writeBusy.value || controller.loading.value || controller.denied.value"
              class="sdl-secondary px-4 py-2 text-xs font-semibold disabled:opacity-50">Refresh authorized roster</button>
          </div>

          <form v-if="v1Enabled && controller.teamProfileDraft?.value" @submit.prevent="controller.saveTeamProfile()"
            class="space-y-3 rounded-xl border border-cyan-500/50 bg-slate-900/80 p-4" aria-label="Edit team-specific jersey and position">
            <div class="flex items-start justify-between gap-2">
              <div>
                <h2 class="font-bold text-white">Team jersey &amp; position · {{ controller.teamProfileDraft.value.teamName }}</h2>
                <p class="text-xs sdl-muted">
                  Editing <strong>{{ controller.teamProfileDraft.value.playerName }}</strong> for <strong>{{ controller.teamProfileDraft.value.teamName }}</strong> only. Leading zeros (e.g. 07) are preserved and checked for team conflicts. Other teams stay unchanged.
                </p>
              </div>
              <button type="button" :disabled="controller.writeBusy.value" @click="controller.cancelTeamProfileEdit()"
                class="sdl-secondary px-3 py-1.5 text-xs font-semibold">Close</button>
            </div>
            <div class="grid gap-3 sm:grid-cols-2">
              <label class="block text-sm font-semibold">Team jersey (1–2 digits, leading zeros kept)
                <input v-model="controller.teamProfileDraft.value.jersey" required maxlength="2" pattern="[0-9]{1,2}" inputmode="numeric"
                  :disabled="controller.writeBusy.value"
                  class="mt-1.5 block w-full rounded-lg border border-slate-600 bg-slate-950 p-3 font-mono text-sm" />
              </label>
              <label class="block text-sm font-semibold">Team position (leave blank to clear)
                <input v-model="controller.teamProfileDraft.value.position" maxlength="60" placeholder="e.g. P, SS, OF"
                  :disabled="controller.writeBusy.value"
                  class="mt-1.5 block w-full rounded-lg border border-slate-600 bg-slate-950 p-3 text-sm" />
              </label>
            </div>
            <label class="block text-sm font-semibold">Audit reason (required)
              <textarea v-model="controller.teamProfileDraft.value.reason" required minlength="1" maxlength="500" rows="2"
                placeholder="e.g. Assigned jersey #07 and pitcher position for U10 team"
                :disabled="controller.writeBusy.value"
                class="mt-1.5 block w-full rounded-lg border border-slate-600 bg-slate-950 p-3 text-sm"></textarea>
            </label>
            <div class="flex flex-wrap gap-2">
              <button type="submit" :disabled="controller.writeBusy.value || controller.loading.value"
                class="sdl-primary px-4 py-2.5 text-sm font-semibold disabled:opacity-50">
                {{ controller.writeBusy.value ? 'Saving…' : 'Save team jersey & position' }}
              </button>
              <button type="button" :disabled="controller.writeBusy.value" @click="controller.cancelTeamProfileEdit()"
                class="sdl-secondary px-4 py-2.5 text-sm font-semibold">Cancel</button>
            </div>
          </form>

          <form v-if="controller.pendingChange.value" @submit.prevent="controller.commitRosterChange()"
            class="space-y-3 rounded-xl border border-amber-600/60 bg-amber-950/20 p-4" aria-label="Confirm team membership change">
            <h2 class="font-bold">Review team assignment</h2>
            <p class="text-sm">{{ controller.pendingChange.value.add ? 'Add' : 'End assignment for' }}
              <strong>{{ controller.pendingChange.value.playerName }}</strong> {{ controller.pendingChange.value.add ? 'to' : 'from' }}
              <strong>{{ controller.pendingChange.value.teamName }}</strong>.</p>
            <p class="text-xs text-amber-200">Ending a team membership preserves the athlete and historical records. This is not a club departure.</p>
            <label class="block text-sm font-semibold">Reason
              <textarea v-model="controller.pendingChange.value.reason" required minlength="1" maxlength="500" rows="2"
                :disabled="controller.writeBusy.value" class="mt-1.5 block w-full rounded-lg border border-slate-600 bg-slate-950 p-3"></textarea>
            </label>
            <div class="flex flex-wrap gap-2">
              <button type="submit" :disabled="controller.writeBusy.value || controller.loading.value"
                class="sdl-primary px-4 py-2.5 text-sm font-semibold disabled:opacity-50">Confirm team change</button>
              <button type="button" :disabled="controller.writeBusy.value" @click="controller.cancelRosterChange()"
                class="sdl-secondary px-4 py-2.5 text-sm font-semibold">Cancel</button>
            </div>
          </form>

          <div v-if="controller.error.value" role="alert" class="rounded-xl border border-rose-600/50 bg-rose-950/30 p-4 text-rose-200">
            <p>{{ controller.error.value }}</p>
            <button type="button" class="mt-3 rounded-lg bg-slate-800 px-4 py-2 font-bold" @click="$emit('retry')">
              {{ controller.denied.value ? 'Refresh permissions' : 'Retry' }}
            </button>
          </div>
          <p v-else-if="controller.loading.value && !controller.rows.value.length" role="status" class="p-4 text-sm sdl-muted">Loading authorized roster…</p>
          <p v-else-if="!controller.organizations.value.length || (controller.role.value === 'manager' && !controller.teams.value.length)"
            class="sdl-panel p-5 text-sm sdl-muted">No authorized teams or clubs are available.</p>
          <p v-else-if="!controller.rows.value.length" class="sdl-panel p-5 text-sm sdl-muted">No players in this authorized scope.</p>
          <template v-else>
            <p v-if="v1Enabled && !controller.teamId.value && controller.role.value === 'club_admin' && controller.teams.value.length > 1"
              class="sdl-inset px-3.5 py-2.5 text-xs text-slate-300">
              Select a specific team above to view and edit authoritative team-specific jerseys and positions.
            </p>
            <div class="flex flex-wrap items-end justify-between gap-2">
              <label class="block min-w-[220px] flex-1 text-xs font-semibold sdl-muted">Search loaded players
                <input v-model="search" type="search" placeholder="Search name or #jersey…"
                  class="mt-1 block w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm" />
              </label>
              <p class="pb-1 text-xs sdl-muted">{{ controller.rows.value.length }} loaded players{{ controller.nextAfter.value ? ' · more available' : '' }}</p>
            </div>
            <p v-if="!visible.length" class="p-3 text-sm sdl-muted">No loaded players match your search.</p>
            <div class="grid gap-3 sm:grid-cols-2">
              <article v-for="row in visible" :key="row.id" class="sdl-panel space-y-3 p-3.5">
                <div class="flex items-center gap-3">
                  <button type="button" @click="$emit('open-profile',row)"
                    class="flex min-w-0 flex-1 items-center gap-3 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-300">
                    <span class="grid h-12 w-12 shrink-0 place-items-center overflow-hidden rounded-xl bg-blue-950 font-mono text-sm font-black text-cyan-300">
                      <img v-if="avatarPhotos[row.id]" :src="avatarPhotos[row.id]" alt="" class="h-full w-full object-cover object-top" referrerpolicy="no-referrer" />
                      <span v-else>{{ !v1Enabled || controller.teamId.value ? '#' + (row.jersey || '–') : (row.team_ids.length + 'T') }}</span>
                    </span>
                    <span class="min-w-0 flex-1">
                      <span class="block truncate font-bold">{{ row.preferred_name || 'Player' }}</span>
                      <span class="block truncate text-xs sdl-muted">
                        <span v-if="(!v1Enabled || controller.teamId.value) && avatarPhotos[row.id]" class="font-mono font-semibold">#{{ row.jersey || '–' }} · </span>
                        {{ row.team_name || 'Club roster' }}
                      </span>
                      <span class="block truncate text-xs sdl-muted">
                        <template v-if="!v1Enabled || controller.teamId.value">{{ row.position || 'Position not set' }} · {{ row.throws || '–' }}/{{ row.bats || '–' }}</template>
                        <template v-else>{{ row.team_ids.length }} team{{ row.team_ids.length === 1 ? '' : 's' }} · {{ row.throws || '–' }}/{{ row.bats || '–' }}</template>
                      </span>
                    </span>
                  </button>
                  <button type="button" :aria-expanded="managedPlayerId === row.id"
                    :disabled="controller.writeBusy.value || controller.loading.value || controller.denied.value"
                    @click="toggleManage(row.id)"
                    class="sdl-secondary shrink-0 px-3 py-2 text-xs font-semibold disabled:opacity-50">
                    {{ managedPlayerId === row.id ? 'Done' : 'Manage ▾' }}
                  </button>
                </div>

                <!-- On-Demand Team Assignment Drawer -->
                <div v-if="managedPlayerId === row.id" class="space-y-2.5 border-t border-slate-700/70 pt-3">
                  <p class="text-xs font-bold uppercase tracking-wider sdl-muted">Team assignments</p>
                  <div class="flex flex-wrap gap-1.5">
                    <template v-for="team in controller.teams.value" :key="team.id">
                      <button v-if="canToggleTeam(row, team.id)" type="button"
                        :disabled="controller.writeBusy.value || controller.loading.value || controller.denied.value"
                        @click="controller.prepareRosterChange(row, team.id)"
                        :class="row.team_ids.includes(team.id)
                          ? 'border-rose-500/50 bg-rose-950/30 text-rose-200'
                          : 'border-emerald-500/50 bg-emerald-950/30 text-emerald-200'"
                        class="rounded-full border px-3 py-1.5 text-xs font-semibold disabled:opacity-50">
                        {{ row.team_ids.includes(team.id) ? 'End ' + team.name : '+ Add to ' + team.name }}
                      </button>
                    </template>
                  </div>
                  <div class="flex flex-wrap gap-2 pt-1">
                    <button v-if="v1Enabled && controller.teamId.value && row.team_ids.includes(controller.teamId.value)" type="button"
                      :disabled="controller.writeBusy.value || controller.loading.value"
                      @click="controller.openTeamProfileEdit(row, controller.teamId.value)"
                      class="sdl-secondary px-3.5 py-2 text-xs font-semibold disabled:opacity-50">
                      Edit team jersey &amp; position
                    </button>
                    <button type="button" @click="$emit('open-profile', row)" class="sdl-primary px-3.5 py-2 text-xs font-semibold">View profile</button>
                  </div>
                </div>
              </article>
            </div>
            <button v-if="controller.nextAfter.value" type="button" :disabled="controller.loading.value"
              class="sdl-secondary w-full p-3 font-semibold disabled:opacity-50" @click="$emit('more')">
              {{ controller.loading.value ? 'Loading…' : 'Load more players' }}
            </button>
          </template>
        </template>
      </template>
    </section>`
};
