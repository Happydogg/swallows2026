// GEM-SDL-UX-004B-01: Additional Club Enrollment (Guardian & Destination Club Admin) + Separate Transfer Panel.
// Clearly distinguishes: (1) Joining an additional club, (2) Joining an additional team in same club,
// and (3) Transferring (which ends source assignment/enrollment).
export const AdditionalEnrollmentPanel = {
  name: 'AdditionalEnrollmentPanel',
  props: {
    controller: { type: Object, required: true },
    mode: { type: String, required: true }, // 'family' | 'admin' | 'manager'
    sourcePlayers: { type: Array, default: () => [] },
    sourceTeams: { type: Array, default: () => [] },
    destinationTeams: { type: Array, default: () => [] },
    transferPlayers: { type: Array, default: () => [] },
    transferFromTeams: { type: Array, default: () => [] }
  },
  setup(props) {
    const canRequestTransfer = Vue.computed(() => props.mode === 'admin' || props.mode === 'manager');
    const canCrossClubTransfer = Vue.computed(() => props.mode === 'admin');
    const transferDestinationMode = Vue.ref('same_club');
    let lastSuggestedName = '';

    // ---- Guardian Additional-Club Source Scoping (FE-04) ----
    const selectedSourcePlayer = Vue.computed(() =>
      (props.sourcePlayers || []).find(p => p.id === props.controller.requestForm.value.sourcePlayerId) || null
    );

    const eligibleSourceTeams = Vue.computed(() => {
      const player = selectedSourcePlayer.value;
      const teams = props.sourceTeams || [];
      if (!player) return [];
      const hasExplicitTeams = Array.isArray(player.team_ids) || Boolean(player.team_id);
      if (hasExplicitTeams) {
        const playerTeamIds = new Set([
          ...(Array.isArray(player.team_ids) ? player.team_ids : []),
          ...(player.team_id ? [player.team_id] : [])
        ]);
        return teams.filter(team => playerTeamIds.has(team.id));
      }
      if (player.organization_id) {
        return teams.filter(team => !team.organization_id || team.organization_id === player.organization_id);
      }
      return teams;
    });

    Vue.watch([selectedSourcePlayer, eligibleSourceTeams], ([player, teams]) => {
      const form = props.controller.requestForm.value;
      if (player) {
        if (!form.preferredName || form.preferredName === lastSuggestedName) {
          form.preferredName = player.preferred_name || '';
          lastSuggestedName = form.preferredName;
        }
      } else {
        lastSuggestedName = '';
      }
      if (!teams.some(team => team.id === form.sourceTeamId)) {
        form.sourceTeamId = teams.length === 1 ? teams[0].id : '';
      }
    }, { immediate: true });

    // ---- Transfer Initiation Scoping (FE-02 & UX-02) ----
    const authorizedFromTeams = Vue.computed(() =>
      (props.transferFromTeams || []).length ? props.transferFromTeams : (props.destinationTeams || [])
    );

    const eligibleTransferPlayers = Vue.computed(() => {
      if (!canRequestTransfer.value) return [];
      const allowedTeamIds = new Set(authorizedFromTeams.value.map(team => team.id));
      if (!allowedTeamIds.size) return [];
      return (props.transferPlayers || []).filter(player => {
        const ids = [
          ...(Array.isArray(player?.team_ids) ? player.team_ids : []),
          ...(player?.team_id ? [player.team_id] : [])
        ];
        return ids.some(id => allowedTeamIds.has(id));
      });
    });

    const selectedTransferPlayer = Vue.computed(() =>
      eligibleTransferPlayers.value.find(p => p.id === props.controller.transferForm.value.playerId) || null
    );

    const eligibleTransferFromTeams = Vue.computed(() => {
      const player = selectedTransferPlayer.value;
      if (!player) return [];
      const playerTeamIds = new Set([
        ...(Array.isArray(player.team_ids) ? player.team_ids : []),
        ...(player.team_id ? [player.team_id] : [])
      ]);
      return authorizedFromTeams.value.filter(team => playerTeamIds.has(team.id));
    });

    const sameClubDestinationTeams = Vue.computed(() => {
      const fromId = props.controller.transferForm.value.fromTeamId;
      const fromTeam = authorizedFromTeams.value.find(team => team.id === fromId) || null;
      const pool = (props.destinationTeams || []).length ? props.destinationTeams : authorizedFromTeams.value;
      if (pool.length <= 1) return [];
      return pool.filter(team =>
        (!fromId || team.id !== fromId) &&
        (!fromTeam?.organization_id || !team.organization_id || team.organization_id === fromTeam.organization_id)
      );
    });

    const useManualDestinationUuid = Vue.computed(() => {
      if (props.mode === 'admin') {
        return transferDestinationMode.value === 'cross_club' || !sameClubDestinationTeams.value.length;
      }
      return transferDestinationMode.value === 'same_club_uuid' || !sameClubDestinationTeams.value.length;
    });

    Vue.watch(eligibleTransferPlayers, players => {
      if (!canRequestTransfer.value) return;
      const form = props.controller.transferForm.value;
      if (form.playerId && !players.some(p => p.id === form.playerId)) {
        form.playerId = '';
        form.fromTeamId = '';
        form.toTeamId = '';
      }
    }, { immediate: true });

    Vue.watch([selectedTransferPlayer, eligibleTransferFromTeams], ([player, teams]) => {
      if (!canRequestTransfer.value) return;
      const form = props.controller.transferForm.value;
      if (!player) {
        if (form.fromTeamId) form.fromTeamId = '';
        return;
      }
      if (!teams.some(team => team.id === form.fromTeamId)) {
        form.fromTeamId = teams.length === 1 ? teams[0].id : '';
      }
    }, { immediate: true });

    Vue.watch(
      [() => props.mode, () => props.controller.transferForm.value.fromTeamId, sameClubDestinationTeams, transferDestinationMode],
      ([mode, fromId, destTeams, destMode]) => {
        if (!canRequestTransfer.value) return;
        const form = props.controller.transferForm.value;
        if (mode === 'manager' && destMode === 'cross_club') {
          transferDestinationMode.value = 'same_club';
          return;
        }
        if (fromId && form.toTeamId === fromId) {
          form.toTeamId = '';
        }
        if (destMode === 'same_club' && destTeams.length) {
          if (form.toTeamId && !destTeams.some(team => team.id === form.toTeamId)) {
            form.toTeamId = '';
          }
        }
      },
      { immediate: true }
    );

    const canSubmitTransferRequest = Vue.computed(() => {
      const form = props.controller.transferForm.value;
      const toId = String(form.toTeamId || '').trim();
      return canRequestTransfer.value &&
        !props.controller.transferBusy.value &&
        Boolean(form.playerId) &&
        Boolean(form.fromTeamId) &&
        Boolean(toId) &&
        toId !== form.fromTeamId &&
        Boolean(String(form.reason || '').trim());
    });

    // ---- Default Transfer Approval Actor per Active Workspace (UX-01) ----
    const defaultTransferApprovalRole = Vue.computed(() =>
      props.mode === 'family' ? 'guardian' : 'destination'
    );

    const allowedTransferApprovalRoles = Vue.computed(() => {
      if (props.mode === 'family') return [{ value: 'guardian', label: 'Guardian' }];
      if (props.mode === 'manager') return [{ value: 'destination', label: 'Destination team (same-club)' }];
      return [{ value: 'destination', label: 'Destination club' }];
    });

    Vue.watch(
      [defaultTransferApprovalRole, () => props.controller.transferApprovalForm.value.asRole],
      ([expected, current]) => {
        if (!allowedTransferApprovalRoles.value.some(opt => opt.value === current)) {
          props.controller.transferApprovalForm.value.asRole = expected;
        }
      },
      { immediate: true }
    );

    const destinationTeamName = teamId =>
      (props.destinationTeams || []).find(t => t.id === teamId)?.name || teamId;

    function setTransferDestinationMode(nextMode) {
      if (props.mode === 'manager' && nextMode === 'cross_club') return;
      if (transferDestinationMode.value !== nextMode) {
        transferDestinationMode.value = nextMode;
        props.controller.transferForm.value.toTeamId = '';
      }
    }

    return {
      canRequestTransfer,
      canCrossClubTransfer,
      transferDestinationMode,
      selectedSourcePlayer,
      eligibleSourceTeams,
      eligibleTransferPlayers,
      selectedTransferPlayer,
      eligibleTransferFromTeams,
      sameClubDestinationTeams,
      useManualDestinationUuid,
      canSubmitTransferRequest,
      allowedTransferApprovalRoles,
      destinationTeamName,
      setTransferDestinationMode
    };
  },
  template: `
    <section class="sdl-panel space-y-4 p-4 sm:p-5" :aria-label="mode === 'manager' ? 'Same-club team transfer' : 'Club enrollment and transfer options'">
      <header v-if="mode !== 'manager'" class="space-y-2">
        <p class="text-[11px] font-bold uppercase tracking-wider text-[#8ad66b]">
          {{ mode === 'family' ? 'Multi-Club Athlete Identity' : 'Independent Destination Club Enrollment' }}
        </p>
        <h2 class="text-lg font-black text-white">
          {{ mode === 'family' ? 'Join an Additional Club' : 'Approve Additional Club Enrollment' }}
        </h2>
        <div class="grid gap-2 text-xs sm:grid-cols-3">
          <div class="sdl-inset border-[#8ad66b]/30 p-2.5">
            <p class="font-bold text-[#8ad66b]">1. Join an additional club</p>
            <p class="mt-0.5 sdl-muted">Keeps your current club, teams, and consent active while linking the same athlete to a second club.</p>
          </div>
          <div class="sdl-inset p-2.5">
            <p class="font-bold text-white">2. Join another team (same club)</p>
            <p class="mt-0.5 sdl-muted">Concurrent teams within the same club are added by your Club Admin in Roster with per-team jerseys.</p>
          </div>
          <div class="sdl-inset p-2.5">
            <p class="font-bold text-amber-200">3. Transfer (separate)</p>
            <p class="mt-0.5 sdl-muted">Transfers move a player out of the source team or close the source club enrollment once approved.</p>
          </div>
        </div>
      </header>

      <header v-else class="space-y-1.5">
        <p class="text-[11px] font-bold uppercase tracking-wider text-amber-200">Same-Club Team Transfer</p>
        <h2 class="text-lg font-black text-white">Request or Approve Same-Club Transfer</h2>
        <p class="text-xs sdl-muted">
          Team Managers can request same-club transfers out of an assigned team and approve incoming same-club transfers into an assigned team. Cross-club transfers and additional-club enrollments require Club Admin permission.
        </p>
      </header>

      <!-- ==================== GUARDIAN: CREATE & REVOKE ADDITIONAL CLUB REQUEST ==================== -->
      <template v-if="mode === 'family'">
        <form @submit.prevent="controller.createAdditionalClubRequest()" class="sdl-inset space-y-3 p-3.5" aria-label="Request additional club enrollment">
          <p class="text-xs text-slate-300">
            Your existing club enrollment, team assignments, and sharing consent will <strong>not</strong> be terminated.
          </p>
          <div class="grid gap-3 sm:grid-cols-2">
            <label class="block text-xs font-semibold text-slate-200">Current club player profile
              <select v-model="controller.requestForm.value.sourcePlayerId" required
                :disabled="controller.guardianBusy.value"
                class="mt-1 block min-h-11 w-full rounded-xl border border-slate-600 bg-slate-950 px-3 py-2 text-sm text-white">
                <option value="">Select active player profile</option>
                <option v-for="p in sourcePlayers" :key="p.id" :value="p.id">
                  {{ p.preferred_name || 'Player' }}<template v-if="p.club_name"> · {{ p.club_name }}</template><template v-if="p.team_name"> · {{ p.team_name }}</template>
                </option>
              </select>
            </label>
            <label class="block text-xs font-semibold text-slate-200">Current active team
              <select v-model="controller.requestForm.value.sourceTeamId" required
                :disabled="controller.guardianBusy.value || !selectedSourcePlayer || !eligibleSourceTeams.length"
                class="mt-1 block min-h-11 w-full rounded-xl border border-slate-600 bg-slate-950 px-3 py-2 text-sm text-white disabled:opacity-60">
                <option value="">{{ !selectedSourcePlayer ? 'Select a player profile first' : (eligibleSourceTeams.length ? 'Select current team' : 'No eligible active team for selected profile') }}</option>
                <option v-for="t in eligibleSourceTeams" :key="t.id" :value="t.id">{{ t.name }}</option>
              </select>
            </label>
            <label class="block text-xs font-semibold text-slate-200">Destination team UUID (provided by new club)
              <input v-model="controller.requestForm.value.destinationTeamId" required autocomplete="off"
                placeholder="00000000-0000-4000-8000-000000000108"
                :disabled="controller.guardianBusy.value"
                class="mt-1 block min-h-11 w-full rounded-xl border border-slate-600 bg-slate-950 px-3 py-2 text-sm text-white" />
            </label>
            <label class="block text-xs font-semibold text-slate-200">Preferred display name for new club
              <input v-model="controller.requestForm.value.preferredName" required maxlength="120" autocomplete="off"
                :disabled="controller.guardianBusy.value"
                class="mt-1 block min-h-11 w-full rounded-xl border border-slate-600 bg-slate-950 px-3 py-2 text-sm text-white" />
            </label>
          </div>
          <p v-if="controller.guardianError.value" role="alert" class="text-xs text-rose-300">{{ controller.guardianError.value }}</p>
          <p v-if="controller.guardianNotice.value" role="status" class="text-xs text-emerald-200">{{ controller.guardianNotice.value }}</p>
          <button type="submit" :disabled="controller.guardianBusy.value"
            class="sdl-primary w-full sm:w-auto px-4 py-2.5 text-sm font-bold disabled:opacity-50">
            {{ controller.guardianBusy.value ? 'Creating request…' : 'Create additional-club request' }}
          </button>
        </form>

        <!-- Private Request ID Receipt + Revoke -->
        <div v-if="controller.issuedRequestId.value" class="sdl-inset space-y-2.5 border-[#8ad66b]/40 p-3.5" role="status">
          <p class="text-xs font-bold uppercase tracking-wider text-[#8ad66b]">Private Enrollment Request ID (Valid 7 Days)</p>
          <input :value="controller.issuedRequestId.value" readonly aria-label="Additional club request ID"
            class="block w-full rounded-xl border border-slate-600 bg-slate-950 px-3 py-2.5 font-mono text-xs text-white" />
          <div class="flex flex-wrap gap-2">
            <button type="button" @click="controller.copyIssuedRequestId()" class="sdl-primary px-3.5 py-2 text-xs font-bold">
              Copy request ID
            </button>
            <button type="button" :disabled="controller.guardianBusy.value"
              @click="controller.revokeAdditionalClubRequest()"
              class="rounded-xl border border-rose-500/45 bg-rose-950/25 px-3.5 py-2 text-xs font-semibold text-rose-200 disabled:opacity-50">
              Revoke request
            </button>
          </div>
        </div>
      </template>

      <!-- ==================== DESTINATION CLUB ADMIN: REVIEW & APPROVE ==================== -->
      <template v-else-if="mode === 'admin'">
        <form @submit.prevent="controller.reviewAdditionalClubRequest()" class="sdl-inset space-y-3 p-3.5" aria-label="Review additional club request">
          <label class="block text-xs font-semibold text-slate-200">Private request ID shared by family
            <input v-model="controller.reviewInputId.value" required autocomplete="off"
              placeholder="Paste request UUID…"
              :disabled="controller.adminBusy.value"
              class="mt-1 block min-h-11 w-full rounded-xl border border-slate-600 bg-slate-950 px-3 py-2 font-mono text-sm text-white" />
          </label>
          <p v-if="controller.adminError.value" role="alert" class="text-xs text-rose-300">{{ controller.adminError.value }}</p>
          <p v-if="controller.adminNotice.value" role="status" class="text-xs text-emerald-200">{{ controller.adminNotice.value }}</p>
          <button type="submit" :disabled="controller.adminBusy.value || !controller.reviewInputId.value.trim()"
            class="sdl-secondary px-4 py-2.5 text-sm font-semibold disabled:opacity-50">
            {{ controller.adminBusy.value ? 'Verifying…' : 'Verify request' }}
          </button>
        </form>

        <form v-if="controller.reviewPreview.value" @submit.prevent="controller.approveAdditionalClubRequest()"
          class="sdl-inset space-y-3 border-[#8ad66b]/40 p-3.5" aria-label="Approve additional club enrollment">
          <div class="space-y-1 text-xs">
            <p class="font-bold uppercase tracking-wider text-[#8ad66b]">Verified Request (No Source-Club Private Data)</p>
            <p class="text-sm font-bold text-white">{{ controller.reviewPreview.value.preferred_name }}</p>
            <p class="sdl-muted">Destination team: {{ destinationTeamName(controller.reviewPreview.value.team_id) }}</p>
            <p v-if="controller.reviewPreview.value.expires_at" class="sdl-muted">Expires: {{ controller.reviewPreview.value.expires_at }}</p>
          </div>
          <div class="grid gap-3 sm:grid-cols-2">
            <label class="block text-xs font-semibold text-slate-200">Destination team jersey (leading zeros preserved, e.g. 07)
              <input v-model="controller.approvalForm.value.jersey" required maxlength="2" pattern="[0-9]{1,2}" inputmode="numeric"
                :disabled="controller.adminBusy.value"
                class="mt-1 block min-h-11 w-full rounded-xl border border-slate-600 bg-slate-950 px-3 py-2 font-mono text-sm text-white" />
            </label>
            <label class="block text-xs font-semibold text-slate-200">Audit reason
              <input v-model="controller.approvalForm.value.reason" required maxlength="500"
                placeholder="e.g. Approved additional academy enrollment"
                :disabled="controller.adminBusy.value"
                class="mt-1 block min-h-11 w-full rounded-xl border border-slate-600 bg-slate-950 px-3 py-2 text-sm text-white" />
            </label>
          </div>
          <button type="submit" :disabled="controller.adminBusy.value"
            class="sdl-primary px-4 py-2.5 text-sm font-bold disabled:opacity-50">
            {{ controller.adminBusy.value ? 'Approving…' : 'Approve & enroll existing athlete' }}
          </button>
        </form>
      </template>

      <!-- ==================== SEPARATE TRANSFER WORKFLOW ==================== -->
      <details class="sdl-inset p-3.5" :open="mode === 'manager' ? true : undefined" aria-label="Separate transfer workflow">
        <summary class="cursor-pointer py-1 text-xs font-bold uppercase tracking-wider text-amber-200">
          {{ mode === 'manager' ? 'Same-Club Transfer Workflow (ends source team assignment)' : 'Separate Workflow: Club or Team Transfer (ends source assignment/enrollment)' }}
        </summary>
        <div class="mt-3 space-y-4">
          <p class="text-xs sdl-muted">
            {{ mode === 'manager'
              ? 'Use same-club transfers when moving an athlete out of your assigned team to another team in the same club. Same-club transfers carry jersey and position and start independent destination team review.'
              : 'Use transfers only when moving an athlete out of a source team or closing a source club enrollment. Same-club transfers carry jersey/position and start independent destination review.' }}
          </p>

          <!-- Initiate Transfer Form (Admin: same-club or cross-club; Team Manager: same-club only) -->
          <form v-if="canRequestTransfer" @submit.prevent="controller.submitTransferRequest()"
            class="space-y-3 rounded-xl border border-slate-700/80 bg-slate-950/40 p-3.5"
            :aria-label="mode === 'manager' ? 'Request same-club transfer' : 'Request transfer'">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <h3 class="text-xs font-bold uppercase tracking-wider text-amber-200">
                {{ mode === 'manager' ? 'Request Same-Club Transfer' : 'Request Transfer' }}
              </h3>
              <div v-if="canCrossClubTransfer" class="flex flex-wrap gap-1.5" role="group" aria-label="Transfer destination scope">
                <button type="button" @click="setTransferDestinationMode('same_club')"
                  :aria-pressed="transferDestinationMode === 'same_club'"
                  :disabled="!sameClubDestinationTeams.length"
                  :class="transferDestinationMode === 'same_club' ? 'sdl-primary' : 'sdl-secondary'"
                  class="rounded-full px-3 py-1 text-[11px] font-bold disabled:opacity-50">
                  Same club
                </button>
                <button type="button" @click="setTransferDestinationMode('cross_club')"
                  :aria-pressed="transferDestinationMode === 'cross_club'"
                  :class="transferDestinationMode === 'cross_club' ? 'sdl-primary' : 'sdl-secondary'"
                  class="rounded-full px-3 py-1 text-[11px] font-bold">
                  Cross-club UUID
                </button>
              </div>
              <div v-else-if="sameClubDestinationTeams.length" class="flex flex-wrap gap-1.5" role="group" aria-label="Same-club destination input mode">
                <button type="button" @click="setTransferDestinationMode('same_club')"
                  :aria-pressed="transferDestinationMode === 'same_club'"
                  :class="transferDestinationMode === 'same_club' ? 'sdl-primary' : 'sdl-secondary'"
                  class="rounded-full px-3 py-1 text-[11px] font-bold">
                  Assigned teams
                </button>
                <button type="button" @click="setTransferDestinationMode('same_club_uuid')"
                  :aria-pressed="transferDestinationMode === 'same_club_uuid'"
                  :class="transferDestinationMode === 'same_club_uuid' ? 'sdl-primary' : 'sdl-secondary'"
                  class="rounded-full px-3 py-1 text-[11px] font-bold">
                  Same-club team UUID
                </button>
              </div>
            </div>

            <div class="grid gap-2.5 sm:grid-cols-2">
              <label class="block text-xs font-semibold text-slate-300">Player to transfer
                <select v-model="controller.transferForm.value.playerId" required
                  :disabled="controller.transferBusy.value || !eligibleTransferPlayers.length"
                  class="mt-1 block min-h-11 w-full rounded-xl border border-slate-600 bg-slate-950 px-3 py-2 text-sm text-white disabled:opacity-60">
                  <option value="">{{ eligibleTransferPlayers.length ? 'Select active roster player' : 'No assigned players in current roster view' }}</option>
                  <option v-for="p in eligibleTransferPlayers" :key="p.id" :value="p.id">
                    {{ p.preferred_name || 'Player' }}<template v-if="p.team_name"> · {{ p.team_name }}</template>
                  </option>
                </select>
              </label>

              <label class="block text-xs font-semibold text-slate-300">Source team
                <select v-model="controller.transferForm.value.fromTeamId" required
                  :disabled="controller.transferBusy.value || !selectedTransferPlayer || !eligibleTransferFromTeams.length"
                  class="mt-1 block min-h-11 w-full rounded-xl border border-slate-600 bg-slate-950 px-3 py-2 text-sm text-white disabled:opacity-60">
                  <option value="">{{ !selectedTransferPlayer ? 'Select a player first' : 'Select source team' }}</option>
                  <option v-for="t in eligibleTransferFromTeams" :key="t.id" :value="t.id">{{ t.name }}</option>
                </select>
              </label>

              <label v-if="!useManualDestinationUuid" class="block text-xs font-semibold text-slate-300">Destination team (same club)
                <select v-model="controller.transferForm.value.toTeamId" required
                  :disabled="controller.transferBusy.value || !controller.transferForm.value.fromTeamId || !sameClubDestinationTeams.length"
                  class="mt-1 block min-h-11 w-full rounded-xl border border-slate-600 bg-slate-950 px-3 py-2 text-sm text-white disabled:opacity-60">
                  <option value="">{{ !controller.transferForm.value.fromTeamId ? 'Select source team first' : 'Select destination team' }}</option>
                  <option v-for="t in sameClubDestinationTeams" :key="t.id" :value="t.id">{{ t.name }}</option>
                </select>
              </label>

              <label v-else class="block text-xs font-semibold text-slate-300">
                {{ mode === 'manager' ? 'Same-club destination team UUID (same club only)' : 'Cross-club destination team UUID' }}
                <input v-model="controller.transferForm.value.toTeamId" required autocomplete="off"
                  placeholder="00000000-0000-4000-8000-000000000108"
                  :disabled="controller.transferBusy.value"
                  class="mt-1 block min-h-11 w-full rounded-xl border border-slate-600 bg-slate-950 px-3 py-2 font-mono text-xs text-white" />
              </label>

              <label class="block text-xs font-semibold text-slate-300">Transfer reason
                <input v-model="controller.transferForm.value.reason" required maxlength="500"
                  placeholder="e.g. Move player to U12 roster"
                  :disabled="controller.transferBusy.value"
                  class="mt-1 block min-h-11 w-full rounded-xl border border-slate-600 bg-slate-950 px-3 py-2 text-sm text-white" />
              </label>
            </div>

            <button type="submit" :disabled="!canSubmitTransferRequest"
              class="sdl-primary px-4 py-2 text-xs font-bold disabled:opacity-50">
              {{ controller.transferBusy.value ? 'Submitting…' : (mode === 'manager' ? 'Request same-club transfer' : 'Request transfer') }}
            </button>
          </form>

          <!-- Issued Transfer Request ID Receipt -->
          <div v-if="canRequestTransfer && controller.transferRequestId.value"
            class="space-y-2 rounded-xl border border-amber-400/40 bg-amber-950/20 p-3" role="status">
            <p class="text-xs font-bold uppercase tracking-wider text-amber-200">Transfer Request ID</p>
            <input :value="controller.transferRequestId.value" readonly aria-label="Transfer request ID"
              class="block w-full rounded-xl border border-slate-600 bg-slate-950 px-3 py-2 font-mono text-xs text-white" />
            <button type="button" @click="controller.copyTransferRequestId()" class="sdl-secondary px-3 py-1.5 text-xs font-semibold">
              Copy transfer ID
            </button>
          </div>

          <!-- Approve Transfer Form -->
          <form @submit.prevent="controller.submitTransferApproval()" class="space-y-2.5" aria-label="Approve transfer">
            <h3 v-if="canRequestTransfer" class="text-xs font-bold uppercase tracking-wider text-slate-200">
              {{ mode === 'manager' ? 'Approve Incoming Same-Club Transfer' : 'Approve Transfer Request' }}
            </h3>
            <div class="grid gap-2.5 sm:grid-cols-2">
              <label class="block text-xs font-semibold text-slate-300">Transfer request UUID
                <input v-model="controller.transferApprovalForm.value.requestId" required autocomplete="off"
                  class="mt-1 block min-h-11 w-full rounded-xl border border-slate-600 bg-slate-950 px-3 py-2 font-mono text-xs text-white" />
              </label>
              <label class="block text-xs font-semibold text-slate-300">Approving as
                <select v-model="controller.transferApprovalForm.value.asRole"
                  class="mt-1 block min-h-11 w-full rounded-xl border border-slate-600 bg-slate-950 px-3 py-2 text-sm text-white">
                  <option v-for="roleOpt in allowedTransferApprovalRoles" :key="roleOpt.value" :value="roleOpt.value">{{ roleOpt.label }}</option>
                </select>
              </label>
              <label v-if="mode === 'admin'" class="block text-xs font-semibold text-slate-300">Destination jersey (optional, cross-club)
                <input v-model="controller.transferApprovalForm.value.jersey" maxlength="2" pattern="[0-9]{1,2}" inputmode="numeric"
                  class="mt-1 block min-h-11 w-full rounded-xl border border-slate-600 bg-slate-950 px-3 py-2 font-mono text-sm text-white" />
              </label>
              <label class="block text-xs font-semibold text-slate-300">Transfer reason
                <input v-model="controller.transferApprovalForm.value.reason" required maxlength="500"
                  class="mt-1 block min-h-11 w-full rounded-xl border border-slate-600 bg-slate-950 px-3 py-2 text-sm text-white" />
              </label>
            </div>
            <p v-if="controller.transferError.value" role="alert" class="text-xs text-rose-300">{{ controller.transferError.value }}</p>
            <p v-if="controller.transferNotice.value" role="status" class="text-xs text-emerald-200">{{ controller.transferNotice.value }}</p>
            <button type="submit" :disabled="controller.transferBusy.value"
              class="sdl-secondary px-4 py-2 text-xs font-semibold disabled:opacity-50">
              {{ controller.transferBusy.value ? 'Submitting…' : (mode === 'manager' ? 'Approve same-club transfer' : 'Approve transfer') }}
            </button>
          </form>
        </div>
      </details>
    </section>
  `
};
