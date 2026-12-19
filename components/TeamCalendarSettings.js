// CAL-05: Calendar management panel embedded inside Club Admin / Team Manager Team Settings.
// Supports opaque approved calendar connect/switch/disconnect, versioned saves,
// manual refresh with 5-minute cooldown, and synchronization status display.
import {
  calendarStateMeta,
  formatTimestamp,
  formatCoverageDate
} from '../js/calendarService.js';

const BADGE_CLASSES = Object.freeze({
  ok: 'border-[#8ad66b]/35 bg-[#418b31]/20 text-[#8ad66b]',
  info: 'border-cyan-400/35 bg-cyan-950/40 text-cyan-200',
  warn: 'border-amber-400/40 bg-amber-950/35 text-amber-200',
  error: 'border-rose-400/40 bg-rose-950/35 text-rose-200',
  neutral: 'border-white/15 bg-white/5 text-slate-300'
});

function formatCooldown(seconds) {
  const total = Math.max(0, Number(seconds) || 0);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  if (mins > 0) return `${mins}m ${String(secs).padStart(2, '0')}s`;
  return `${secs}s`;
}

export const TeamCalendarSettings = {
  name: 'TeamCalendarSettings',
  props: {
    controller: { type: Object, required: true },
    teamId: { type: String, required: true },
    teamName: { type: String, default: '' }
  },
  emits: ['refresh-permissions'],
  setup(props) {
    const teamState = Vue.computed(() => props.controller.settingsTeamMeta.value?.state || 'not_configured');
    const stateMeta = Vue.computed(() => calendarStateMeta(teamState.value));
    const badgeClass = Vue.computed(() => BADGE_CLASSES[stateMeta.value.tone] || BADGE_CLASSES.neutral);

    const currentBindingLabel = Vue.computed(() => {
      const id = props.controller.settingsBindingId.value;
      if (!id) return 'Not connected';
      return props.controller.settingsBindingChoices.value.find(choice => choice.id === id)?.label || 'Connected calendar';
    });

    const isConnected = Vue.computed(() => Boolean(props.controller.settingsBindingId.value));
    const hasChoices = Vue.computed(() => (props.controller.settingsBindingChoices.value || []).length > 0);

    const draftChanged = Vue.computed(() => {
      const draft = props.controller.settingsDraftBindingId.value;
      if (!draft) return false;
      return draft !== props.controller.settingsBindingId.value;
    });

    const canSubmitBinding = Vue.computed(() =>
      props.controller.settingsLoaded.value &&
      !props.controller.settingsBusy.value &&
      !props.controller.settingsRefreshBusy.value &&
      hasChoices.value &&
      Boolean(props.controller.settingsDraftBindingId.value) &&
      (!isConnected.value || draftChanged.value)
    );

    const canDisconnect = Vue.computed(() =>
      props.controller.settingsLoaded.value &&
      !props.controller.settingsBusy.value &&
      !props.controller.settingsRefreshBusy.value &&
      isConnected.value
    );

    const canRefreshNow = Vue.computed(() =>
      props.controller.settingsLoaded.value &&
      !props.controller.settingsBusy.value &&
      !props.controller.settingsRefreshBusy.value &&
      !['not_configured', 'disconnected'].includes(teamState.value) &&
      !props.controller.isRefreshCooldownActive.value
    );

    const lastSyncedText = Vue.computed(() =>
      formatTimestamp(props.controller.settingsLastSuccessfulAt.value) || 'Not synced yet'
    );

    const lastAttemptText = Vue.computed(() =>
      formatTimestamp(props.controller.settingsLastAttemptAt.value) || 'No attempts yet'
    );

    const coverageText = Vue.computed(() =>
      formatCoverageDate(props.controller.settingsTeamMeta.value?.coverageEnd)
    );

    const retryAtText = Vue.computed(() =>
      formatTimestamp(props.controller.settingsRetryAt.value)
    );

    const cooldownLabel = Vue.computed(() =>
      formatCooldown(props.controller.cooldownRemainingSeconds.value)
    );

    function submitConnectOrSwitch() {
      if (!canSubmitBinding.value) return;
      void props.controller.configureCalendar(props.controller.settingsDraftBindingId.value);
    }

    function confirmDisconnect() {
      if (!canDisconnect.value) return;
      void props.controller.configureCalendar(null);
    }

    function triggerRefresh() {
      if (!canRefreshNow.value) return;
      void props.controller.refreshCalendar();
    }

    Vue.watch(
      () => [props.teamId, props.controller.canManageSettings.value],
      ([id, canManage]) => {
        if (!canManage || !id) {
          props.controller.clearSettings();
          return;
        }
        void props.controller.loadSettings(id);
      },
      { immediate: true }
    );

    return {
      teamState,
      stateMeta,
      badgeClass,
      currentBindingLabel,
      isConnected,
      hasChoices,
      draftChanged,
      canSubmitBinding,
      canDisconnect,
      canRefreshNow,
      lastSyncedText,
      lastAttemptText,
      coverageText,
      retryAtText,
      cooldownLabel,
      submitConnectOrSwitch,
      confirmDisconnect,
      triggerRefresh
    };
  },
  template: `
    <section class="space-y-3.5 border-t border-white/10 pt-4" aria-label="Team calendar settings">
      <div class="flex flex-wrap items-start justify-between gap-2">
        <div class="min-w-0">
          <div class="flex flex-wrap items-center gap-2">
            <h3 class="text-sm sm:text-base font-bold text-white">Team Calendar</h3>
            <span v-if="controller.settingsLoaded.value"
              :class="badgeClass"
              class="rounded-full border px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider">
              {{ controller.settingsTeamMeta.value?.refreshInProgress ? 'Syncing' : stateMeta.label }}
            </span>
          </div>
          <p class="mt-0.5 text-xs sdl-muted">
            Connect an approved club calendar for {{ teamName || 'this team' }} or trigger a manual sync.
          </p>
        </div>

        <button type="button"
          :disabled="controller.settingsLoading.value || controller.settingsBusy.value"
          @click="controller.loadSettings(teamId)"
          class="sdl-secondary px-3 py-1.5 text-xs font-semibold disabled:opacity-50">
          {{ controller.settingsLoading.value ? 'Checking…' : 'Check status' }}
        </button>
      </div>

      <!-- Loading -->
      <p v-if="controller.settingsLoading.value && !controller.settingsLoaded.value" role="status"
        class="sdl-inset p-3.5 text-xs sdl-muted">
        Loading calendar connection status…
      </p>

      <!-- Access Denied / Session Expired -->
      <div v-else-if="controller.settingsDenied.value || controller.settingsAuthRequired.value" role="alert"
        class="space-y-2 rounded-xl border border-rose-600/50 bg-rose-950/30 p-3.5 text-xs text-rose-200">
        <p>{{ controller.settingsError.value }}</p>
        <button v-if="controller.settingsDenied.value" type="button" @click="$emit('refresh-permissions')"
          class="sdl-secondary px-3 py-1.5 text-xs font-semibold">Refresh account permissions</button>
      </div>

      <!-- Loaded Settings -->
      <template v-else-if="controller.settingsLoaded.value">
        <!-- Synchronization Status Summary -->
        <dl class="grid grid-cols-1 gap-2 sm:grid-cols-3 text-xs" aria-label="Synchronization status">
          <div class="sdl-inset p-3">
            <dt class="text-[11px] sdl-muted">Connected calendar</dt>
            <dd class="mt-1 truncate font-bold text-white">{{ currentBindingLabel }}</dd>
          </div>
          <div class="sdl-inset p-3">
            <dt class="text-[11px] sdl-muted">Last synchronized</dt>
            <dd class="mt-1 font-semibold text-white">{{ lastSyncedText }}</dd>
          </div>
          <div class="sdl-inset p-3">
            <dt class="text-[11px] sdl-muted">Sync status</dt>
            <dd class="mt-1 font-semibold text-white">
              {{ controller.settingsTeamMeta.value?.refreshInProgress ? 'Refresh in progress' : stateMeta.label }}
              <span v-if="coverageText" class="block text-[11px] font-normal sdl-muted">Through {{ coverageText }}</span>
              <span v-else class="block text-[11px] font-normal sdl-muted">Last attempt: {{ lastAttemptText }}</span>
            </dd>
          </div>
        </dl>

        <!-- Notices & Errors -->
        <p v-if="controller.settingsNotice.value" role="status"
          class="rounded-xl border border-[#8ad66b]/40 bg-[#418b31]/18 p-3 text-xs text-emerald-200">
          {{ controller.settingsNotice.value }}
        </p>
        <p v-if="controller.settingsError.value" role="alert"
          class="rounded-xl border border-rose-600/50 bg-rose-950/30 p-3 text-xs text-rose-200">
          {{ controller.settingsError.value }}
        </p>

        <!-- Approved Calendar Selector (Opaque Choices Only) -->
        <div class="sdl-inset space-y-3 p-3.5">
          <template v-if="hasChoices">
            <label class="block text-xs font-semibold text-slate-200">
              Approved calendar
              <select v-model="controller.settingsDraftBindingId.value"
                :disabled="controller.settingsBusy.value || controller.settingsRefreshBusy.value"
                class="mt-1.5 block min-h-11 w-full rounded-xl border border-slate-600 bg-slate-950 px-3 py-2 text-sm text-white">
                <option value="" disabled>Select an approved calendar</option>
                <option v-for="choice in controller.settingsBindingChoices.value" :key="choice.id" :value="choice.id">
                  {{ choice.label }}{{ choice.id === controller.settingsBindingId.value ? ' (Connected)' : '' }}
                </option>
              </select>
            </label>

            <div class="flex flex-wrap items-center gap-2">
              <button type="button" :disabled="!canSubmitBinding" @click="submitConnectOrSwitch"
                class="sdl-primary px-4 py-2.5 text-xs sm:text-sm font-bold disabled:opacity-50">
                <template v-if="controller.settingsBusy.value">Saving…</template>
                <template v-else-if="!isConnected">Connect calendar</template>
                <template v-else-if="draftChanged">Switch calendar</template>
                <template v-else>Connected</template>
              </button>

              <button type="button" :disabled="!canRefreshNow" @click="triggerRefresh"
                class="sdl-secondary px-4 py-2.5 text-xs sm:text-sm font-semibold disabled:opacity-50">
                <template v-if="controller.settingsRefreshBusy.value">Queueing refresh…</template>
                <template v-else-if="controller.isRefreshCooldownActive.value">Refresh in {{ cooldownLabel }}</template>
                <template v-else>Refresh now</template>
              </button>

              <button v-if="isConnected && !controller.settingsDisconnectConfirm.value" type="button"
                :disabled="!canDisconnect" @click="controller.settingsDisconnectConfirm.value = true"
                class="rounded-xl border border-rose-500/45 bg-rose-950/25 px-3.5 py-2.5 text-xs font-semibold text-rose-200 transition hover:bg-rose-950/45 disabled:opacity-50">
                Disconnect
              </button>
            </div>

            <!-- Cooldown Hint -->
            <p v-if="controller.isRefreshCooldownActive.value" role="status" class="text-[11px] text-amber-200">
              Manual refresh cooldown ({{ Math.round((controller.settingsCooldownSeconds.value || 300) / 60) }} min) active.
              Next refresh available in {{ cooldownLabel }}<span v-if="retryAtText"> ({{ retryAtText }})</span>.
            </p>
          </template>

          <p v-else class="text-xs sdl-muted">
            No approved calendars are currently available for this team. Ask your club administrator to register an approved calendar binding.
          </p>

          <!-- Disconnect Confirmation -->
          <div v-if="controller.settingsDisconnectConfirm.value && isConnected" role="group" aria-label="Confirm disconnect calendar"
            class="space-y-2.5 rounded-xl border border-rose-500/50 bg-rose-950/25 p-3">
            <p class="text-xs font-semibold text-rose-200">
              Disconnect "{{ currentBindingLabel }}" from {{ teamName || 'this team' }}? Families and coaches will no longer see upcoming events until a calendar is reconnected.
            </p>
            <div class="flex flex-wrap gap-2">
              <button type="button" :disabled="controller.settingsBusy.value" @click="confirmDisconnect"
                class="rounded-xl border border-rose-400/60 bg-rose-700/80 px-3.5 py-2 text-xs font-bold text-white hover:bg-rose-600 disabled:opacity-50">
                {{ controller.settingsBusy.value ? 'Disconnecting…' : 'Confirm disconnect' }}
              </button>
              <button type="button" :disabled="controller.settingsBusy.value" @click="controller.settingsDisconnectConfirm.value = false"
                class="sdl-secondary px-3.5 py-2 text-xs font-semibold">
                Cancel
              </button>
            </div>
          </div>
        </div>
      </template>

      <!-- Generic Load Error -->
      <div v-else-if="controller.settingsError.value" role="alert"
        class="space-y-2 rounded-xl border border-rose-600/50 bg-rose-950/30 p-3.5 text-xs text-rose-200">
        <p>{{ controller.settingsError.value }}</p>
        <button type="button" @click="controller.loadSettings(teamId)"
          class="sdl-secondary px-3 py-1.5 text-xs font-semibold">Retry</button>
      </div>
    </section>
  `
};
