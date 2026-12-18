// SDL-004: Scoped Staff Invitations & History UI for Club Admins and Team Managers.
// Keeps Guardian Invites completely separate; respects Club Admin vs Team Manager boundaries.
export const StaffInvitationsPanel = {
  name: 'StaffInvitationsPanel',
  props: {
    controller: { type: Object, required: true },
    clubName: { type: String, default: '' }
  },
  emits: ['switch-admin'],
  setup(props) {
    const copyStatus = Vue.ref('');

    const statusBadgeClass = status => ({
      pending: 'border-amber-500/50 bg-amber-950/30 text-amber-200',
      accepted: 'border-emerald-500/50 bg-emerald-950/30 text-emerald-200',
      expired: 'border-slate-500/50 bg-slate-800 text-slate-300',
      revoked: 'border-rose-500/50 bg-rose-950/30 text-rose-200',
      invalidated: 'border-rose-500/50 bg-rose-950/30 text-rose-200'
    }[status] || 'border-slate-600 text-slate-300');

    const statusLabel = status => ({
      pending: 'Pending',
      accepted: 'Accepted',
      expired: 'Expired',
      revoked: 'Revoked',
      invalidated: 'Invalidated'
    }[status] || status);

    const roleLabel = role => role === 'manager' ? 'Team Manager' : 'Coach';

    const teamNameFor = id =>
      props.controller.inviteEligibleTeams.value.find(team => team.id === id)?.name || 'Team';

    async function copyPrivateLink() {
      const link = props.controller.issuedReceipt.value?.privateLink;
      if (!link) return;
      try {
        await navigator.clipboard.writeText(link);
        copyStatus.value = 'Private invitation link copied.';
      } catch {
        copyStatus.value = 'Select and copy the private link manually.';
      }
    }

    Vue.watch(
      () => [
        props.controller.inviteListReadyScope.value,
        props.controller.role.value,
        props.controller.organizationId.value,
        props.controller.teamId.value
      ],
      ([ready]) => {
        copyStatus.value = '';
        if (ready && !props.controller.listLoaded.value && !props.controller.listLoading.value) {
          void props.controller.loadInvitations(false);
        }
      },
      { immediate: true }
    );

    Vue.watch(() => props.controller.issuedReceipt.value, () => { copyStatus.value = ''; });

    return { copyStatus, statusBadgeClass, statusLabel, roleLabel, teamNameFor, copyPrivateLink };
  },
  template: `
    <section class="space-y-4" aria-label="Staff invitations">
      <!-- Dual-role routing notice: Club Admin who is currently viewing Manager workspace -->
      <div v-if="controller.managerAlsoClubAdmin.value" class="sdl-panel space-y-3 p-4 sm:p-5">
        <p class="text-xs font-bold uppercase tracking-wider text-cyan-300">Club Admin scope available</p>
        <h2 class="sdl-section-title text-white">Manage staff invitations in Club Admin</h2>
        <p class="text-sm sdl-muted">
          You also hold Club Admin permissions for {{ clubName || 'this club' }}. To keep Team Manager and Club Admin authority cleanly separated, manage staff invitations from your Club Admin workspace.
        </p>
        <button type="button" @click="$emit('switch-admin')" class="sdl-primary px-4 py-2.5 text-sm font-semibold">
          Switch to Club Admin workspace
        </button>
      </div>

      <div v-else class="sdl-panel space-y-4 p-4 sm:p-5">
        <div class="flex flex-wrap items-start justify-between gap-3">
          <div class="min-w-0">
            <p class="text-xs font-bold uppercase tracking-wider text-emerald-400">
              {{ controller.role.value === 'club_admin' ? 'Club staff onboarding' : 'Team coach invitations' }}
            </p>
            <h2 class="sdl-section-title mt-0.5 text-white">Invite staff &amp; invitation history</h2>
            <p class="mt-1 text-xs sdl-muted">
              <template v-if="controller.role.value === 'club_admin'">
                Invite new external or existing Sideline Diary users as Coaches or Team Managers across active teams in {{ clubName || 'this club' }}. Invitations expire after 72 hours.
              </template>
              <template v-else>
                Invite existing Sideline Diary users as Coaches on your assigned active team(s). New external accounts and Team Manager invitations require a Club Admin.
              </template>
            </p>
          </div>
          <div class="flex flex-wrap gap-2">
            <button v-if="!controller.inviteOpen.value && controller.inviteEligibleTeams.value.length"
              type="button"
              :disabled="controller.inviteBusy.value || controller.inviteUncertain.value || controller.actionBusy.value"
              @click="controller.openInviteForm()"
              class="sdl-primary px-3.5 py-2 text-xs font-bold disabled:opacity-50">
              + Invite staff
            </button>
            <button type="button"
              :disabled="controller.listLoading.value || !controller.inviteListReadyScope.value"
              @click="controller.loadInvitations(false)"
              class="sdl-secondary px-3.5 py-2 text-xs font-semibold disabled:opacity-50">
              {{ controller.listLoading.value ? 'Refreshing…' : 'Refresh invitations' }}
            </button>
          </div>
        </div>

        <!-- Manager needs a selected team -->
        <p v-if="!controller.inviteListReadyScope.value" class="sdl-inset p-3.5 text-sm text-amber-200">
          Select an authorized team above to view and manage staff invitations.
        </p>

        <!-- Ephemeral Private Link / Email Delivery Receipt (in-memory only) -->
        <div v-if="controller.issuedReceipt.value" class="space-y-2.5 rounded-xl border border-emerald-600/60 bg-emerald-950/25 p-4" role="status" aria-label="Staff invitation receipt">
          <div class="flex items-start justify-between gap-2">
            <div>
              <p v-if="controller.issuedReceipt.value.mode === 'private'" class="text-xs font-bold uppercase tracking-wider text-emerald-300">
                Private staff invitation link ready
              </p>
              <p v-else-if="controller.issuedReceipt.value.delivery_status === 'accepted'" class="text-xs font-bold uppercase tracking-wider text-emerald-300">
                ✓ Staff invitation email accepted for delivery
              </p>
              <p v-else class="text-xs font-bold uppercase tracking-wider text-amber-300">
                ⚠ Invitation created · email delivery failed
              </p>
              <p class="mt-1 text-sm font-semibold break-all text-white">
                {{ controller.issuedReceipt.value.email }} · Revision {{ controller.issuedReceipt.value.revision }}
              </p>
              <p v-if="controller.issuedReceipt.value.expires_at" class="text-xs sdl-muted">
                Valid until {{ controller.issuedReceipt.value.expires_at }}
              </p>
            </div>
            <button type="button" @click="controller.clearReceipt()" class="sdl-secondary px-3 py-1.5 text-xs font-semibold">
              Close
            </button>
          </div>

          <template v-if="controller.issuedReceipt.value.mode === 'private'">
            <input :value="controller.issuedReceipt.value.privateLink" readonly aria-label="Staff private invitation link"
              class="w-full rounded-lg border border-slate-600 bg-slate-950 p-3 text-xs font-mono" />
            <div class="flex flex-wrap items-center gap-2">
              <button type="button" @click="copyPrivateLink" class="sdl-primary px-4 py-2 text-xs font-bold">
                Copy private link
              </button>
              <span v-if="copyStatus" role="status" class="text-xs text-emerald-200">{{ copyStatus }}</span>
            </div>
            <p class="text-xs sdl-muted">
              This link is kept in memory only and will be cleared when you close it, navigate away, change scope, or sign out.
            </p>
          </template>
          <p v-else-if="controller.issuedReceipt.value.delivery_status === 'failed'" role="alert" class="text-xs text-amber-200">
            The invitation may still be pending. Refresh invitation history below and use Replace to send another email or switch to a private link.
          </p>
        </div>

        <!-- Notices / Alerts -->
        <p v-if="controller.inviteNotice.value && !controller.issuedReceipt.value" role="status"
          class="rounded-xl border border-emerald-700/60 bg-emerald-950/30 p-3 text-sm text-emerald-200">
          {{ controller.inviteNotice.value }}
        </p>
        <p v-if="controller.actionNotice.value && !controller.issuedReceipt.value" role="status"
          class="rounded-xl border border-emerald-700/60 bg-emerald-950/30 p-3 text-sm text-emerald-200">
          {{ controller.actionNotice.value }}
        </p>
        <div v-if="controller.inviteError.value || controller.actionError.value" role="alert"
          class="space-y-2 rounded-xl border border-rose-700/60 bg-rose-950/30 p-3 text-sm text-rose-200">
          <p>{{ controller.inviteError.value || controller.actionError.value }}</p>
          <button v-if="controller.inviteUncertain.value" type="button" @click="controller.loadInvitations(false)"
            class="sdl-secondary px-3 py-1.5 text-xs font-semibold">
            Refresh invitation history
          </button>
        </div>

        <!-- ==================== INVITE STAFF FORM (2-STEP CONFIRM) ==================== -->
        <form v-if="controller.inviteOpen.value" @submit.prevent="controller.inviteConfirming.value ? controller.confirmInvite() : controller.reviewInvite()"
          class="sdl-inset space-y-3.5 p-4" aria-label="New staff invitation">
          <div class="flex items-start justify-between gap-2">
            <div>
              <h3 class="text-base font-bold text-white">
                {{ controller.inviteConfirming.value ? 'Review & confirm staff invitation' : 'Invite staff member' }}
              </h3>
              <p class="text-xs sdl-muted">
                Club: <strong>{{ clubName || 'Authorized club' }}</strong>
                <template v-if="controller.role.value === 'manager'"> · Existing Sideline Diary accounts only</template>
              </p>
            </div>
            <button type="button" :disabled="controller.inviteBusy.value" @click="controller.cancelInviteForm()"
              class="sdl-secondary px-3 py-1.5 text-xs font-semibold">Cancel</button>
          </div>

          <!-- Step 1: Draft Inputs -->
          <template v-if="!controller.inviteConfirming.value">
            <label class="block text-sm font-semibold">Recipient email address
              <input v-model="controller.inviteForm.value.email" type="email" required maxlength="254" autocomplete="off"
                placeholder="coach@example.com"
                :disabled="controller.inviteBusy.value"
                class="mt-1.5 block w-full rounded-lg border border-slate-600 bg-slate-950 p-3 text-sm" />
            </label>

            <fieldset class="space-y-2">
              <legend class="text-sm font-semibold">
                Team &amp; role assignments ({{ controller.inviteForm.value.assignments.length }} selected · choose 1–10)
              </legend>
              <div class="space-y-2">
                <div v-for="team in controller.inviteEligibleTeams.value" :key="team.id"
                  class="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-700/80 bg-slate-950/60 p-3">
                  <span class="text-sm font-semibold text-white">{{ team.name }}</span>
                  <div class="flex flex-wrap gap-2">
                    <button v-for="r in controller.allowedInviteRoles.value" :key="team.id + ':' + r" type="button"
                      :aria-pressed="controller.hasInviteAssignment(team.id, r)"
                      :disabled="controller.inviteBusy.value || (!controller.hasInviteAssignment(team.id, r) && controller.inviteForm.value.assignments.length >= 10)"
                      @click="controller.toggleInviteAssignment(team.id, r)"
                      :class="controller.hasInviteAssignment(team.id, r) ? 'sdl-primary' : 'sdl-secondary'"
                      class="rounded-full px-3 py-1.5 text-xs font-bold disabled:opacity-40">
                      {{ controller.hasInviteAssignment(team.id, r) ? '✓ ' : '+ ' }}{{ roleLabel(r) }}
                    </button>
                  </div>
                </div>
              </div>
            </fieldset>

            <fieldset class="space-y-2">
              <legend class="text-sm font-semibold">Delivery method</legend>
              <div class="grid grid-cols-2 gap-2">
                <button type="button" :aria-pressed="controller.inviteForm.value.mode === 'email'"
                  :disabled="controller.inviteBusy.value"
                  @click="controller.inviteForm.value.mode = 'email'"
                  :class="controller.inviteForm.value.mode === 'email' ? 'sdl-primary' : 'sdl-secondary'"
                  class="px-3 py-2.5 text-xs font-bold sm:text-sm">
                  Email invitation
                </button>
                <button type="button" :aria-pressed="controller.inviteForm.value.mode === 'private'"
                  :disabled="controller.inviteBusy.value"
                  @click="controller.inviteForm.value.mode = 'private'"
                  :class="controller.inviteForm.value.mode === 'private' ? 'sdl-primary' : 'sdl-secondary'"
                  class="px-3 py-2.5 text-xs font-bold sm:text-sm">
                  Private link
                </button>
              </div>
            </fieldset>

            <label class="block text-sm font-semibold">Reason (required, 1–500 characters)
              <textarea v-model="controller.inviteForm.value.reason" required minlength="1" maxlength="500" rows="2"
                placeholder="e.g. Onboarding assistant coach for Spring season"
                :disabled="controller.inviteBusy.value"
                class="mt-1.5 block w-full rounded-lg border border-slate-600 bg-slate-950 p-3 text-sm"></textarea>
            </label>

            <div class="flex flex-wrap gap-2">
              <button type="submit"
                :disabled="controller.inviteBusy.value || controller.inviteUncertain.value || !controller.inviteForm.value.email.trim() || !controller.inviteForm.value.assignments.length || !controller.inviteForm.value.reason.trim()"
                class="sdl-primary px-4 py-2.5 text-sm font-semibold disabled:opacity-50">
                Review invitation
              </button>
              <button type="button" @click="controller.cancelInviteForm()" class="sdl-secondary px-4 py-2.5 text-sm font-semibold">
                Cancel
              </button>
            </div>
          </template>

          <!-- Step 2: Explicit Confirmation Summary -->
          <template v-else>
            <dl class="grid gap-2 text-sm sm:grid-cols-2">
              <div class="rounded-lg border border-slate-700/70 bg-slate-950/60 p-2.5">
                <dt class="text-xs sdl-muted">Club</dt>
                <dd class="mt-0.5 font-semibold text-white">{{ clubName || 'Authorized club' }}</dd>
              </div>
              <div class="rounded-lg border border-slate-700/70 bg-slate-950/60 p-2.5">
                <dt class="text-xs sdl-muted">Recipient email</dt>
                <dd class="mt-0.5 break-all font-semibold text-white">{{ controller.inviteForm.value.email.trim().toLowerCase() }}</dd>
              </div>
              <div class="rounded-lg border border-slate-700/70 bg-slate-950/60 p-2.5">
                <dt class="text-xs sdl-muted">Delivery method</dt>
                <dd class="mt-0.5 font-semibold text-white">
                  {{ controller.inviteForm.value.mode === 'email' ? 'Email invitation' : 'Private link (copy manually)' }}
                </dd>
              </div>
              <div class="rounded-lg border border-slate-700/70 bg-slate-950/60 p-2.5">
                <dt class="text-xs sdl-muted">Assignments</dt>
                <dd class="mt-1 flex flex-wrap gap-1">
                  <span v-for="a in controller.inviteForm.value.assignments" :key="a.team_id + ':' + a.role"
                    class="rounded-full border border-emerald-500/40 bg-emerald-950/40 px-2 py-0.5 text-xs font-semibold text-emerald-200">
                    {{ roleLabel(a.role) }} · {{ teamNameFor(a.team_id) }}
                  </span>
                </dd>
              </div>
            </dl>
            <p class="text-xs sdl-muted">
              All selected roles are granted together when the recipient verifies their email and confirms acceptance. Valid for 72 hours.
            </p>
            <div class="flex flex-wrap gap-2">
              <button type="submit" :disabled="controller.inviteBusy.value || controller.inviteUncertain.value"
                class="sdl-primary px-4 py-2.5 text-sm font-semibold disabled:opacity-50">
                {{ controller.inviteBusy.value ? 'Sending…' : (controller.inviteForm.value.mode === 'email' ? 'Confirm & send email' : 'Confirm & create link') }}
              </button>
              <button type="button" :disabled="controller.inviteBusy.value"
                @click="controller.inviteConfirming.value = false"
                class="sdl-secondary px-4 py-2.5 text-sm font-semibold">Edit details</button>
            </div>
          </template>
        </form>

        <!-- ==================== REPLACE / REVOKE CONFIRMATION ==================== -->
        <form v-if="controller.pendingAction.value" @submit.prevent="controller.commitInvitationAction()"
          class="space-y-3 rounded-xl border border-amber-500/60 bg-amber-950/20 p-4"
          aria-label="Confirm staff invitation change">
          <h3 class="text-base font-bold text-white">
            {{ controller.pendingAction.value.kind === 'replace' ? 'Replace staff invitation' : 'Revoke staff invitation' }}
          </h3>
          <p class="text-sm text-slate-200">
            <template v-if="controller.pendingAction.value.kind === 'replace'">
              Replace pending invitation for <strong>{{ controller.pendingAction.value.row.email }}</strong>
              (revision {{ controller.pendingAction.value.row.revision }} of 5).
              The previous link stops working immediately; the original 72-hour expiry stays unchanged.
            </template>
            <template v-else>
              Revoke pending invitation for <strong>{{ controller.pendingAction.value.row.email }}</strong>.
              Any already-accepted staff roles remain managed in Staff &amp; roles.
            </template>
          </p>

          <div v-if="controller.pendingAction.value.kind === 'replace'" class="grid grid-cols-2 gap-2">
            <button type="button" :aria-pressed="controller.pendingAction.value.mode === 'email'"
              :disabled="controller.actionBusy.value"
              @click="controller.pendingAction.value.mode = 'email'"
              :class="controller.pendingAction.value.mode === 'email' ? 'sdl-primary' : 'sdl-secondary'"
              class="px-3 py-2 text-xs font-bold">
              Resend by email
            </button>
            <button type="button" :aria-pressed="controller.pendingAction.value.mode === 'private'"
              :disabled="controller.actionBusy.value"
              @click="controller.pendingAction.value.mode = 'private'"
              :class="controller.pendingAction.value.mode === 'private' ? 'sdl-primary' : 'sdl-secondary'"
              class="px-3 py-2 text-xs font-bold">
              New private link
            </button>
          </div>

          <label class="block text-sm font-semibold">Reason (required, 1–500 characters)
            <textarea v-model="controller.pendingAction.value.reason" required minlength="1" maxlength="500" rows="2"
              :placeholder="controller.pendingAction.value.kind === 'replace' ? 'e.g. Resending after missed email' : 'e.g. Role no longer needed'"
              :disabled="controller.actionBusy.value"
              class="mt-1.5 block w-full rounded-lg border border-slate-600 bg-slate-950 p-3 text-sm"></textarea>
          </label>
          <div class="flex flex-wrap gap-2">
            <button type="submit"
              :disabled="controller.actionBusy.value || !controller.pendingAction.value.reason.trim()"
              class="sdl-primary px-4 py-2.5 text-sm font-semibold disabled:opacity-50">
              {{ controller.actionBusy.value ? 'Saving…' : (controller.pendingAction.value.kind === 'replace' ? 'Confirm replacement' : 'Confirm revoke') }}
            </button>
            <button type="button" :disabled="controller.actionBusy.value" @click="controller.cancelInvitationAction()"
              class="sdl-secondary px-4 py-2.5 text-sm font-semibold">Cancel</button>
          </div>
        </form>

        <!-- ==================== INVITATION HISTORY LIST ==================== -->
        <template v-if="controller.inviteListReadyScope.value">
          <div v-if="controller.listError.value" role="alert"
            class="space-y-2 rounded-xl border border-rose-700/60 bg-rose-950/30 p-3 text-sm text-rose-200">
            <p>{{ controller.listError.value }}</p>
            <button type="button" @click="controller.loadInvitations(false)" class="sdl-secondary px-3 py-1.5 text-xs font-semibold">Retry</button>
          </div>
          <p v-else-if="controller.listLoading.value && !controller.invitations.value.length" role="status" class="p-3 text-sm sdl-muted">
            Loading staff invitations…
          </p>
          <p v-else-if="controller.listLoaded.value && !controller.invitations.value.length" class="sdl-inset p-4 text-sm sdl-muted">
            No staff invitations found in this scope yet.
          </p>
          <div v-else-if="controller.invitations.value.length" class="space-y-2.5">
            <article v-for="inv in controller.invitations.value" :key="inv.id" class="sdl-inset space-y-2.5 p-3.5 text-sm">
              <div class="flex flex-wrap items-start justify-between gap-2">
                <div class="min-w-0 flex-1">
                  <p class="break-all font-bold text-white">{{ inv.email }}</p>
                  <p class="mt-0.5 text-xs sdl-muted">
                    Rev {{ inv.revision }}/5 · Expires {{ inv.expires_at }}
                  </p>
                </div>
                <span :class="statusBadgeClass(inv.status)" class="rounded-full border px-2.5 py-0.5 text-xs font-semibold">
                  {{ statusLabel(inv.status) }}
                </span>
              </div>
              <div class="flex flex-wrap gap-1.5">
                <span v-for="a in inv.assignments" :key="a.team_id + ':' + a.role"
                  class="rounded-full border border-slate-600 bg-slate-950 px-2.5 py-0.5 text-xs font-semibold text-slate-200">
                  {{ roleLabel(a.role) }} · {{ a.name }}
                </span>
              </div>
              <div v-if="inv.status === 'pending' && (controller.canReplaceInvitation(inv) || controller.canRevokeInvitation(inv))"
                class="flex flex-wrap gap-2 pt-1">
                <button v-if="controller.canReplaceInvitation(inv)" type="button"
                  :disabled="controller.actionBusy.value || controller.inviteUncertain.value"
                  @click="controller.startInvitationAction('replace', inv)"
                  class="sdl-secondary px-3 py-1.5 text-xs font-semibold disabled:opacity-50">
                  Replace
                </button>
                <button v-if="controller.canRevokeInvitation(inv)" type="button"
                  :disabled="controller.actionBusy.value || controller.inviteUncertain.value"
                  @click="controller.startInvitationAction('revoke', inv)"
                  class="rounded-xl border border-rose-500/50 bg-rose-950/30 px-3 py-1.5 text-xs font-semibold text-rose-200 disabled:opacity-50">
                  Revoke
                </button>
              </div>
              <p v-if="inv.status === 'pending' && !inv.own_invitation" class="text-xs sdl-muted">
                Issued by another administrator (only the original issuer can replace; Club Admins can revoke).
              </p>
              <p v-if="inv.status === 'pending' && inv.own_invitation && inv.revision >= 5" class="text-xs text-amber-200">
                Maximum replacement revision (5) reached. Revoke and issue a fresh invitation if needed.
              </p>
              <p v-if="inv.status === 'accepted'" class="text-xs sdl-muted">
                Accepted — manage ongoing access in Staff &amp; roles above.
              </p>
            </article>
            <button v-if="controller.nextCursor.value" type="button"
              :disabled="controller.listLoading.value"
              @click="controller.loadInvitations(true)"
              class="sdl-secondary w-full py-2.5 text-sm font-semibold disabled:opacity-50">
              {{ controller.listLoading.value ? 'Loading…' : 'Load more invitations' }}
            </button>
          </div>
        </template>
      </div>
    </section>
  `
};
