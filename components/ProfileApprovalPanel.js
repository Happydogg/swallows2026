// GEM-SDL-UX-004B-01: Independent Club Profile & Team Profile Approval Panel.
// Presents club-level approval (preferred_name, bats, throws) and team-level approval (jersey, position)
// separately using exact expected snapshots so Team A edits never invalidate Team B approval.
export const ProfileApprovalPanel = {
  name: 'ProfileApprovalPanel',
  props: {
    controller: { type: Object, required: true },
    playerId: { type: String, required: true },
    teams: { type: Array, default: () => [] },
    selectedTeamId: { type: String, default: '' },
    canReviewClub: { type: Boolean, default: false },
    canReviewTeam: { type: Boolean, default: false }
  },
  emits: ['select-team', 'refresh-permissions'],
  setup(props, { emit }) {
    const localSelectedTeamId = Vue.ref(props.selectedTeamId || '');

    Vue.watch(() => props.selectedTeamId, value => {
      localSelectedTeamId.value = value || '';
    });

    Vue.watch(() => props.playerId, () => {
      localSelectedTeamId.value = props.selectedTeamId || '';
    });

    Vue.watch(() => props.teams, list => {
      if (localSelectedTeamId.value && !(list || []).some(t => t.id === localSelectedTeamId.value)) {
        localSelectedTeamId.value = '';
      }
    });

    const activeTeamId = Vue.computed(() => {
      const candidate = localSelectedTeamId.value || props.selectedTeamId;
      if (candidate && props.teams.some(t => t.id === candidate)) return candidate;
      if (props.teams.length === 1) return props.teams[0].id;
      return '';
    });

    const activeTeamName = Vue.computed(() =>
      props.teams.find(t => t.id === activeTeamId.value)?.name || 'Selected team'
    );

    function chooseTeam(id) {
      if (id && !props.teams.some(t => t.id === id)) return;
      localSelectedTeamId.value = id || '';
      emit('select-team', id || '');
    }

    Vue.watch(
      () => [props.playerId, activeTeamId.value, props.controller.enabled.value],
      ([pid, tid, on]) => {
        if (!on || !pid) return;
        void props.controller.loadProfile(pid, tid || null);
      },
      { immediate: true }
    );

    return { activeTeamId, activeTeamName, chooseTeam };
  },
  template: `
    <section class="sdl-panel space-y-4 p-4 sm:p-5" aria-label="Independent Clubhouse profile approval">
      <header class="flex flex-wrap items-start justify-between gap-2">
        <div class="min-w-0">
          <p class="text-[11px] font-bold uppercase tracking-wider text-[#8ad66b]">Split Profile Review</p>
          <h3 class="mt-0.5 text-base font-bold text-white">Club &amp; Team Clubhouse Approvals</h3>
          <p class="mt-0.5 text-xs sdl-muted">
            Clubhouse presentation requires club approval, team approval for the selected team, and active guardian sharing consent.
          </p>
        </div>
        <span v-if="controller.profile.value"
          :class="controller.profile.value.approved ? 'border-[#8ad66b]/40 bg-[#418b31]/22 text-[#8ad66b]' : 'border-amber-400/40 bg-amber-950/30 text-amber-200'"
          class="rounded-full border px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider">
          {{ controller.profile.value.approved ? 'Both scopes approved' : 'Review incomplete' }}
        </span>
      </header>

      <!-- Team Selector when athlete has multiple teams -->
      <div v-if="teams.length > 1" class="flex flex-wrap items-center gap-1.5" role="group" aria-label="Select team for profile review">
        <button v-for="team in teams" :key="team.id" type="button"
          :aria-pressed="activeTeamId === team.id"
          @click="chooseTeam(team.id)"
          :class="activeTeamId === team.id ? 'sdl-primary' : 'sdl-secondary'"
          class="rounded-full px-3.5 py-1.5 text-xs font-bold">
          {{ team.name }}
        </button>
      </div>

      <p v-if="controller.loading.value" role="status" class="text-xs sdl-muted">Loading independent profile snapshots…</p>
      <p v-if="controller.notice.value" role="status" class="rounded-xl border border-[#8ad66b]/35 bg-[#418b31]/18 p-3 text-xs text-emerald-200">{{ controller.notice.value }}</p>
      <div v-if="controller.error.value" role="alert" class="space-y-2 rounded-xl border border-rose-600/50 bg-rose-950/30 p-3 text-xs text-rose-200">
        <p>{{ controller.error.value }}</p>
        <button v-if="controller.denied.value" type="button" @click="$emit('refresh-permissions')" class="sdl-secondary px-3 py-1.5 text-xs font-semibold">Refresh permissions</button>
      </div>

      <div v-if="controller.profile.value" class="grid gap-3 md:grid-cols-2">
        <!-- 1. Club-Level Profile Approval -->
        <article class="sdl-inset space-y-3 p-3.5" aria-label="Club profile approval">
          <div class="flex items-center justify-between gap-2">
            <h4 class="text-sm font-bold text-white">Club Profile</h4>
            <span :class="controller.profile.value.club_approved ? 'border-[#8ad66b]/40 bg-[#418b31]/22 text-[#8ad66b]' : 'border-white/15 bg-white/5 text-slate-300'"
              class="rounded-full border px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider">
              {{ controller.profile.value.club_approved ? 'Approved' : 'Not approved' }}
            </span>
          </div>
          <dl class="space-y-1 text-xs">
            <div class="flex justify-between gap-2"><dt class="sdl-muted">Display name</dt><dd class="font-semibold text-white">{{ controller.profile.value.club_profile?.preferred_name || controller.profile.value.preferred_name || '—' }}</dd></div>
            <div class="flex justify-between gap-2"><dt class="sdl-muted">Bats / Throws</dt><dd class="font-semibold text-white">{{ controller.profile.value.club_profile?.bats || '—' }} / {{ controller.profile.value.club_profile?.throws || '—' }}</dd></div>
          </dl>
          <p class="text-[11px] sdl-muted">Editing club fields affects club approval only, never team jersey or position approval.</p>
          <template v-if="canReviewClub">
            <label class="flex items-start gap-2 text-xs text-slate-200">
              <input v-model="controller.clubConfirmed.value" type="checkbox" class="mt-0.5 h-4 w-4 shrink-0" />
              <span>I reviewed this club display snapshot (no private family data included).</span>
            </label>
            <div class="flex flex-wrap gap-2">
              <button type="button" :disabled="controller.busy.value || !controller.clubConfirmed.value"
                @click="controller.reviewClub(true)"
                class="sdl-primary px-3.5 py-2 text-xs font-bold disabled:opacity-50">
                Approve club profile
              </button>
              <button type="button" :disabled="controller.busy.value || !controller.profile.value.club_approved"
                @click="controller.reviewClub(false)"
                class="sdl-secondary px-3.5 py-2 text-xs font-semibold disabled:opacity-50">
                Revoke club approval
              </button>
            </div>
          </template>
        </article>

        <!-- 2. Team-Level Profile Approval -->
        <article class="sdl-inset space-y-3 p-3.5" aria-label="Team profile approval">
          <div class="flex items-center justify-between gap-2">
            <h4 class="text-sm font-bold text-white">Team Profile · {{ activeTeamName }}</h4>
            <span v-if="!controller.profile.value.team_selection_required"
              :class="controller.profile.value.team_approved ? 'border-[#8ad66b]/40 bg-[#418b31]/22 text-[#8ad66b]' : 'border-white/15 bg-white/5 text-slate-300'"
              class="rounded-full border px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider">
              {{ controller.profile.value.team_approved ? 'Approved' : 'Not approved' }}
            </span>
          </div>

          <p v-if="controller.profile.value.team_selection_required" class="text-xs text-amber-200">
            Select a specific team above to review its independent jersey number and position.
          </p>
          <template v-else>
            <dl class="space-y-1 text-xs">
              <div class="flex justify-between gap-2">
                <dt class="sdl-muted">Team jersey</dt>
                <dd class="font-mono font-bold text-[#8ad66b]">{{ controller.profile.value.team_profile?.jersey != null ? '#' + controller.profile.value.team_profile.jersey : 'Not set' }}</dd>
              </div>
              <div class="flex justify-between gap-2">
                <dt class="sdl-muted">Team position</dt>
                <dd class="font-semibold text-white">{{ controller.profile.value.team_profile?.position || 'Not set' }}</dd>
              </div>
            </dl>
            <p class="text-[11px] sdl-muted">Editing or revoking this team’s jersey/position affects only {{ activeTeamName }}; other concurrent teams remain independent.</p>
            <template v-if="canReviewTeam && controller.profile.value.team_profile">
              <label class="flex items-start gap-2 text-xs text-slate-200">
                <input v-model="controller.teamConfirmed.value" type="checkbox" class="mt-0.5 h-4 w-4 shrink-0" />
                <span>I reviewed {{ activeTeamName }}’s jersey and position snapshot.</span>
              </label>
              <div class="flex flex-wrap gap-2">
                <button type="button" :disabled="controller.busy.value || !controller.teamConfirmed.value"
                  @click="controller.reviewTeam(true)"
                  class="sdl-primary px-3.5 py-2 text-xs font-bold disabled:opacity-50">
                  Approve team profile
                </button>
                <button type="button" :disabled="controller.busy.value || !controller.profile.value.team_approved"
                  @click="controller.reviewTeam(false)"
                  class="sdl-secondary px-3.5 py-2 text-xs font-semibold disabled:opacity-50">
                  Revoke team approval
                </button>
              </div>
            </template>
          </template>
        </article>
      </div>
    </section>
  `
};
