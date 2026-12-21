// GEM-SDL-UX-004B-01: Additional Club Enrollment (Guardian & Destination Club Admin) + Separate Transfer Panel.
// Clearly distinguishes: (1) Joining an additional club, (2) Joining an additional team in same club,
// and (3) Transferring (which ends source assignment/enrollment).
export const AdditionalEnrollmentPanel = {
  name: 'AdditionalEnrollmentPanel',
  props: {
    controller: { type: Object, required: true },
    mode: { type: String, required: true }, // 'family' | 'admin'
    sourcePlayers: { type: Array, default: () => [] },
    sourceTeams: { type: Array, default: () => [] },
    destinationTeams: { type: Array, default: () => [] }
  },
  setup(props) {
    const selectedSourcePlayer = Vue.computed(() =>
      props.sourcePlayers.find(p => p.id === props.controller.requestForm.value.sourcePlayerId) || null
    );

    Vue.watch(selectedSourcePlayer, player => {
      if (player && !props.controller.requestForm.value.preferredName) {
        props.controller.requestForm.value.preferredName = player.preferred_name || '';
      }
      if (player?.team_id && !props.controller.requestForm.value.sourceTeamId) {
        props.controller.requestForm.value.sourceTeamId = player.team_id;
      }
    });

    const destinationTeamName = teamId =>
      props.destinationTeams.find(t => t.id === teamId)?.name || teamId;

    return { selectedSourcePlayer, destinationTeamName };
  },
  template: `
    <section class="sdl-panel space-y-4 p-4 sm:p-5" aria-label="Club enrollment and transfer options">
      <header class="space-y-2">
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
                  {{ p.preferred_name || 'Player' }}<template v-if="p.team_name"> · {{ p.team_name }}</template>
                </option>
              </select>
            </label>
            <label class="block text-xs font-semibold text-slate-200">Current active team
              <select v-model="controller.requestForm.value.sourceTeamId" required
                :disabled="controller.guardianBusy.value"
                class="mt-1 block min-h-11 w-full rounded-xl border border-slate-600 bg-slate-950 px-3 py-2 text-sm text-white">
                <option value="">Select current team</option>
                <option v-for="t in sourceTeams" :key="t.id" :value="t.id">{{ t.name }}</option>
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
      <details class="sdl-inset p-3.5" aria-label="Separate transfer workflow">
        <summary class="cursor-pointer py-1 text-xs font-bold uppercase tracking-wider text-amber-200">
          Separate Workflow: Club or Team Transfer (ends source assignment/enrollment)
        </summary>
        <div class="mt-3 space-y-3">
          <p class="text-xs sdl-muted">
            Use transfers only when moving an athlete out of a source team or closing a source club enrollment. Same-club transfers carry jersey/position and start independent destination review.
          </p>
          <form @submit.prevent="controller.submitTransferApproval()" class="space-y-2.5">
            <div class="grid gap-2.5 sm:grid-cols-2">
              <label class="block text-xs font-semibold text-slate-300">Transfer request UUID
                <input v-model="controller.transferApprovalForm.value.requestId" required autocomplete="off"
                  class="mt-1 block min-h-11 w-full rounded-xl border border-slate-600 bg-slate-950 px-3 py-2 font-mono text-xs text-white" />
              </label>
              <label class="block text-xs font-semibold text-slate-300">Approving as
                <select v-model="controller.transferApprovalForm.value.asRole"
                  class="mt-1 block min-h-11 w-full rounded-xl border border-slate-600 bg-slate-950 px-3 py-2 text-sm text-white">
                  <option value="guardian">Guardian</option>
                  <option value="destination">Destination club</option>
                </select>
              </label>
              <label class="block text-xs font-semibold text-slate-300">Destination jersey (optional)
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
              {{ controller.transferBusy.value ? 'Submitting…' : 'Approve transfer' }}
            </button>
          </form>
        </div>
      </details>
    </section>
  `
};
