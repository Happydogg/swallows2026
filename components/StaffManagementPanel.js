// SDL-UX-002-ADMIN-02: Scoped Staff & Role delegation panel for Club Admins and Team Managers.
// Renders only server-returned eligible staff and server-derived allowed_action controls.
export const StaffManagementPanel = {
  name: 'StaffManagementPanel',
  props: {
    controller: { type: Object, required: true },
    scopeLabel: { type: String, default: '' }
  },
  setup(props) {
    const search = Vue.ref('');
    const expandedId = Vue.ref('');

    const initials = name => {
      const parts = String(name || 'S').trim().split(/\s+/).filter(Boolean);
      return parts.slice(0, 2).map(part => part[0]).join('').toUpperCase() || 'ST';
    };

    const roleLabel = role => role === 'manager' ? 'Team Manager' : 'Coach';
    const teamNameFor = id => props.controller.teams.value.find(team => team.id === id)?.name || 'Team';

    const visibleMembers = Vue.computed(() => {
      const query = search.value.trim().toLowerCase();
      if (!query) return props.controller.members.value;
      return props.controller.members.value.filter(member => member.name.toLowerCase().includes(query));
    });

    const activeBadges = member =>
      (member.assignments || []).filter(entry => entry.state === 'assigned');

    const unavailableBadges = member =>
      (member.assignments || []).filter(entry => entry.state === 'unavailable');

    const assignmentsForTeam = (member, teamId) =>
      (member.assignments || []).filter(entry => entry.team_id === teamId);

    const hasInteractiveActions = member =>
      (member.assignments || []).some(entry => entry.allowed_action === 'grant' || entry.allowed_action === 'revoke');

    const toggleExpand = id => {
      expandedId.value = expandedId.value === id ? '' : id;
    };

    Vue.watch(
      () => [props.controller.directoryReady.value, props.controller.role.value, props.controller.organizationId.value, props.controller.teamId.value],
      ([ready]) => {
        expandedId.value = '';
        search.value = '';
        if (ready && !props.controller.loaded.value && !props.controller.loading.value) {
          void props.controller.loadDirectory(false);
        }
      },
      { immediate: true }
    );

    return {
      search, expandedId, initials, roleLabel, teamNameFor,
      visibleMembers, activeBadges, unavailableBadges, assignmentsForTeam,
      hasInteractiveActions, toggleExpand
    };
  },
  template: `
    <section class="space-y-4" aria-label="Staff role management">
      <div class="sdl-panel space-y-3 p-4 sm:p-5">
        <div class="flex flex-wrap items-start justify-between gap-3">
          <div class="min-w-0">
            <p class="text-xs font-bold uppercase tracking-wider text-emerald-400">
              {{ controller.role.value === 'club_admin' ? 'Club staff roles' : 'Team coaches' }}
            </p>
            <h2 class="sdl-section-title mt-0.5 text-white">
              {{ controller.role.value === 'club_admin' ? 'Assign Team Managers & Coaches' : 'Assign Team Coaches' }}
            </h2>
            <p class="mt-1 text-xs sdl-muted">
              <template v-if="controller.role.value === 'club_admin'">
                Assign or revoke Team Manager and Coach roles for active teams in {{ scopeLabel || 'this club' }}.
                Only existing active club staff are shown; self-delegation and Club Admin promotion remain server-protected.
              </template>
              <template v-else>
                Assign or revoke Coaches for {{ scopeLabel || 'your assigned team' }}.
                Team Manager assignments require a Club Admin.
              </template>
            </p>
          </div>
          <button type="button" :disabled="controller.loading.value || controller.writeBusy.value || !controller.directoryReady.value"
            @click="controller.loadDirectory(false)"
            class="sdl-secondary px-3.5 py-2 text-xs font-semibold disabled:opacity-50">
            {{ controller.loading.value ? 'Refreshing…' : 'Refresh staff' }}
          </button>
        </div>

        <p v-if="controller.directoryRequiresTeam.value && !controller.teamId.value"
          class="sdl-inset p-3.5 text-sm text-amber-200">
          Select a specific team above to load the staff directory.
        </p>

        <p v-if="controller.writeNotice.value" role="status"
          class="rounded-xl border border-emerald-700/60 bg-emerald-950/30 p-3 text-sm text-emerald-200">
          {{ controller.writeNotice.value }}
        </p>

        <div v-if="controller.writeError.value" role="alert"
          class="space-y-2 rounded-xl border border-rose-700/60 bg-rose-950/30 p-3 text-sm text-rose-200">
          <p>{{ controller.writeError.value }}</p>
          <button type="button" @click="controller.loadDirectory(false)"
            :disabled="controller.loading.value || controller.writeBusy.value"
            class="sdl-secondary px-3 py-1.5 text-xs font-semibold">Refresh staff directory</button>
        </div>

        <form v-if="controller.pendingChange.value" @submit.prevent="controller.commitStaffChange()"
          class="space-y-3 rounded-xl border border-amber-500/60 bg-amber-950/20 p-4"
          aria-label="Confirm staff role change">
          <h3 class="text-base font-bold text-white">
            {{ controller.pendingChange.value.grant ? 'Confirm role assignment' : 'Confirm role revocation' }}
          </h3>
          <p class="text-sm text-slate-200">
            <template v-if="controller.pendingChange.value.grant">
              Assign <strong>{{ controller.pendingChange.value.targetName }}</strong> as
              <strong>{{ roleLabel(controller.pendingChange.value.targetRole) }}</strong>
              for <strong>{{ controller.pendingChange.value.teamName }}</strong>.
            </template>
            <template v-else>
              Revoke <strong>{{ roleLabel(controller.pendingChange.value.targetRole) }}</strong>
              access for <strong>{{ controller.pendingChange.value.targetName }}</strong>
              on <strong>{{ controller.pendingChange.value.teamName }}</strong>.
            </template>
          </p>
          <p class="text-xs text-amber-200">
            Other independent roles (such as Family or other teams) are preserved. A revoked team-role pair requires administrative review before reuse. All changes are recorded in the club audit log.
          </p>
          <label class="block text-sm font-semibold">Reason (required, 1–500 characters)
            <textarea v-model="controller.pendingChange.value.reason" required minlength="1" maxlength="500" rows="2"
              placeholder="e.g. Assigned as U12 Coach for Spring season"
              :disabled="controller.writeBusy.value"
              class="mt-1.5 block w-full rounded-lg border border-slate-600 bg-slate-950 p-3 text-sm"></textarea>
          </label>
          <p v-if="!controller.pendingChange.value.reason.trim()" class="text-xs sdl-muted">
            Enter a short reason above, then tap Confirm role update to save.
          </p>
          <div class="flex flex-wrap gap-2">
            <button type="submit"
              :disabled="controller.writeBusy.value || controller.loading.value || !controller.pendingChange.value.reason.trim()"
              class="sdl-primary px-4 py-2.5 text-sm font-semibold disabled:opacity-50">
              {{ controller.writeBusy.value ? 'Saving…' : 'Confirm role update' }}
            </button>
            <button type="button" :disabled="controller.writeBusy.value" @click="controller.cancelStaffChange()"
              class="sdl-secondary px-4 py-2.5 text-sm font-semibold">Cancel</button>
          </div>
        </form>

        <div v-if="controller.error.value" role="alert"
          class="space-y-2 rounded-xl border border-rose-700/60 bg-rose-950/30 p-4 text-sm text-rose-200">
          <p>{{ controller.error.value }}</p>
          <button type="button" @click="controller.loadDirectory(false)"
            class="sdl-secondary px-3.5 py-2 text-xs font-semibold">Retry</button>
        </div>

        <p v-else-if="controller.loading.value && !controller.members.value.length" role="status"
          class="rounded-xl border border-slate-700/70 p-4 text-sm sdl-muted">
          Loading eligible staff directory…
        </p>

        <template v-else-if="controller.loaded.value">
          <label v-if="controller.members.value.length > 3" class="block text-xs font-semibold sdl-muted">
            Search staff by name
            <input v-model="search" type="search" placeholder="Search staff name…"
              class="mt-1 block w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm" />
          </label>

          <p v-if="!controller.members.value.length" class="sdl-inset p-4 text-sm sdl-muted">
            No other eligible active staff members were found in this scope.
            Your own account is excluded to prevent self-delegation.
          </p>
          <p v-else-if="!visibleMembers.length" class="p-3 text-sm sdl-muted">
            No loaded staff members match your search.
          </p>

          <div v-else class="grid gap-3 sm:grid-cols-2">
            <article v-for="member in visibleMembers" :key="member.id" class="sdl-inset space-y-3 p-3.5">
              <div class="flex items-center gap-3">
                <span aria-hidden="true"
                  class="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-blue-950 text-xs font-black text-cyan-200">
                  {{ initials(member.name) }}
                </span>
                <div class="min-w-0 flex-1">
                  <p class="truncate font-bold text-white">{{ member.name }}</p>
                  <div class="mt-1 flex flex-wrap gap-1">
                    <span v-for="badge in activeBadges(member)" :key="badge.team_id + ':' + badge.role"
                      class="rounded-full border border-emerald-500/40 bg-emerald-950/40 px-2 py-0.5 text-[11px] font-semibold text-emerald-200">
                      {{ roleLabel(badge.role) }} · {{ teamNameFor(badge.team_id) }}
                    </span>
                    <span v-for="badge in unavailableBadges(member)" :key="'u:' + badge.team_id + ':' + badge.role"
                      class="rounded-full border border-amber-500/40 bg-amber-950/30 px-2 py-0.5 text-[11px] font-semibold text-amber-200">
                      {{ roleLabel(badge.role) }} ({{ teamNameFor(badge.team_id) }}) · Review needed
                    </span>
                    <span v-if="!activeBadges(member).length && !unavailableBadges(member).length"
                      class="text-xs sdl-muted">No active team roles in this scope</span>
                  </div>
                </div>
                <button v-if="hasInteractiveActions(member)" type="button"
                  :aria-expanded="expandedId === member.id"
                  @click="toggleExpand(member.id)"
                  class="sdl-secondary shrink-0 px-3 py-2 text-xs font-semibold">
                  {{ expandedId === member.id ? 'Done' : 'Roles ▾' }}
                </button>
              </div>

              <div v-if="expandedId === member.id" class="space-y-2.5 border-t border-slate-700/70 pt-3">
                <div v-for="team in controller.teams.value" :key="team.id" class="space-y-1.5">
                  <p class="text-xs font-bold uppercase tracking-wider sdl-muted">{{ team.name }}</p>
                  <div class="flex flex-wrap gap-2">
                    <template v-for="entry in assignmentsForTeam(member, team.id)" :key="entry.role">
                      <button v-if="entry.allowed_action === 'grant'" type="button"
                        :disabled="controller.writeBusy.value || controller.loading.value"
                        @click="controller.prepareStaffChange({ member, team, targetRole: entry.role, grant: true })"
                        class="sdl-secondary px-3 py-1.5 text-xs font-semibold disabled:opacity-50">
                        + Assign {{ roleLabel(entry.role) }}
                      </button>
                      <button v-else-if="entry.allowed_action === 'revoke'" type="button"
                        :disabled="controller.writeBusy.value || controller.loading.value"
                        @click="controller.prepareStaffChange({ member, team, targetRole: entry.role, grant: false })"
                        class="rounded-xl border border-rose-500/50 bg-rose-950/30 px-3 py-1.5 text-xs font-semibold text-rose-200 disabled:opacity-50">
                        Revoke {{ roleLabel(entry.role) }}
                      </button>
                      <span v-else-if="entry.state === 'unavailable'"
                        class="rounded-xl border border-amber-500/40 bg-amber-950/20 px-3 py-1.5 text-xs font-semibold text-amber-200">
                        {{ roleLabel(entry.role) }} · Unavailable (review)
                      </span>
                      <span v-else-if="entry.state === 'assigned'"
                        class="rounded-xl border border-slate-600 px-3 py-1.5 text-xs sdl-muted">
                        {{ roleLabel(entry.role) }} · Assigned
                      </span>
                    </template>
                  </div>
                </div>
              </div>
            </article>
          </div>

          <button v-if="controller.nextCursor.value" type="button"
            :disabled="controller.loading.value || controller.writeBusy.value"
            @click="controller.loadDirectory(true)"
            class="sdl-secondary w-full py-2.5 text-sm font-semibold disabled:opacity-50">
            {{ controller.loading.value ? 'Loading…' : 'Load more staff' }}
          </button>
        </template>
      </div>
    </section>
  `
};
