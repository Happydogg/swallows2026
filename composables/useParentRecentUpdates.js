// SDL-UX-003: Authorized Recent Updates aggregator for Parent Home.
// Combines newest guardian-permitted stats/metrics and private videos per linked child.
// Read-only presentation helper; server RPC and Worker enforce all authorization.
import { fetchAuthorizedPlayerHistory } from '../js/authorizedStatsService.js';
import { createPrivateMediaService } from '../js/privateMediaService.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const CATEGORY_LABELS = Object.freeze({
  pitching: 'Pitching clip',
  batting: 'Batting clip',
  throwing: 'Throwing clip'
});

const STATUS_LABELS = Object.freeze({
  approved: 'Approved by Coach',
  pending: 'Pending coach review',
  rejected: 'Needs re-upload'
});

export function summarizeSessionMetrics(row) {
  if (!row || typeof row !== 'object') return '';
  const parts = [];
  if (row.exit_velo != null) parts.push(`Exit velo ${row.exit_velo} km/h`);
  if (row.throwing_velo != null) parts.push(`Throwing ${row.throwing_velo} km/h`);
  if (row.sprint_time != null) parts.push(`Sprint ${row.sprint_time}s`);
  if (row.broad_jump != null) parts.push(`Broad jump ${row.broad_jump} cm`);
  if (row.attack_angle != null) parts.push(`Attack angle ${row.attack_angle}°`);
  if (parts.length < 2 && row.height_cm != null) parts.push(`Height ${row.height_cm} cm`);
  if (parts.length < 2 && row.weight_kg != null) parts.push(`Weight ${row.weight_kg} kg`);
  return parts.slice(0, 2).join(' · ') || 'Performance session recorded';
}

export function buildRecentUpdateEntries(player, { sessions = [], videos = [] } = {}) {
  const entries = [];
  const childName = player?.preferred_name || 'Player';

  if (Array.isArray(sessions) && sessions.length > 0) {
    const newest = [...sessions]
      .filter(s => typeof s?.session_date === 'string' && s.session_date)
      .sort((a, b) => b.session_date.localeCompare(a.session_date))[0];
    if (newest) {
      const ts = Date.parse(newest.session_date + 'T00:00:00Z');
      entries.push({
        id: `stat:${player.id}:${newest.id || newest.session_date}`,
        kind: 'stats',
        playerId: player.id,
        playerName: childName,
        label: `New Metrics · ${childName}`,
        title: summarizeSessionMetrics(newest),
        subtitle: `Recorded on ${newest.session_date}`,
        dateLabel: newest.session_date,
        sortAt: Number.isFinite(ts) ? ts : 0
      });
    }
  }

  if (Array.isArray(videos) && videos.length > 0) {
    const newest = [...videos]
      .filter(v => v?.id && v.status !== 'rejected')
      .sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')))[0];
    if (newest) {
      const parsed = newest.created_at ? Date.parse(newest.created_at) : 0;
      const dateStr = newest.created_at ? String(newest.created_at).slice(0, 10) : '';
      const statusText = STATUS_LABELS[newest.status] || 'Uploaded';
      entries.push({
        id: `video:${player.id}:${newest.id}`,
        kind: 'video',
        playerId: player.id,
        playerName: childName,
        label: `New Video · ${childName}`,
        title: CATEGORY_LABELS[newest.category] || 'Training clip',
        subtitle: dateStr ? `${statusText} · ${dateStr}` : statusText,
        dateLabel: dateStr,
        sortAt: Number.isFinite(parsed) ? parsed : 0
      });
    }
  }

  return entries;
}

export function useParentRecentUpdates({
  auth,
  familyPlayers,
  workspaceMode,
  activeTab,
  mediaOriginAllowed,
  loadStats = fetchAuthorizedPlayerHistory,
  mediaService = null
} = {}) {
  const items = Vue.ref([]);
  const loading = Vue.ref(false);
  let generation = 0;
  let activeAbort = null;
  let disposed = false;

  const videoService = mediaService || createPrivateMediaService({ auth });

  function reset() {
    generation++;
    activeAbort?.abort();
    activeAbort = null;
    items.value = [];
    loading.value = false;
  }

  async function refresh() {
    if (disposed || workspaceMode.value !== 'family' || activeTab.value !== 'home' ||
        !auth.isVerifiedGuardian.value || auth.authError.value) {
      reset();
      return;
    }
    const list = (familyPlayers.value || []).filter(p => UUID.test(String(p?.id || '')));
    if (!list.length) {
      reset();
      return;
    }
    const identity = auth.captureIdentity();
    if (!auth.isCurrentIdentity(identity)) return;

    const version = ++generation;
    activeAbort?.abort();
    const controller = new AbortController();
    activeAbort = controller;
    const isCurrent = () =>
      !disposed &&
      version === generation &&
      auth.isCurrentIdentity(identity) &&
      workspaceMode.value === 'family' &&
      activeTab.value === 'home' &&
      !auth.authError.value;

    loading.value = true;
    try {
      const canFetchVideos = mediaOriginAllowed?.value === true && auth.authReady?.value === true;
      const perPlayer = await Promise.all(list.slice(0, 6).map(async player => {
        const [statsRes, videoRes] = await Promise.allSettled([
          loadStats(player.id, 'guardian', { signal: controller.signal }),
          canFetchVideos ? videoService.list(player.id, { signal: controller.signal }) : Promise.resolve([])
        ]);
        return buildRecentUpdateEntries(player, {
          sessions: statsRes.status === 'fulfilled' ? statsRes.value : [],
          videos: videoRes.status === 'fulfilled' ? videoRes.value : []
        });
      }));
      if (!isCurrent()) return;
      items.value = perPlayer
        .flat()
        .sort((a, b) => b.sortAt - a.sortAt || a.id.localeCompare(b.id));
    } catch {
      if (isCurrent()) items.value = [];
    } finally {
      if (isCurrent()) loading.value = false;
    }
  }

  const scopeDigest = Vue.computed(() => {
    if (workspaceMode.value !== 'family' || activeTab.value !== 'home' ||
        !auth.isVerifiedGuardian.value || auth.authError.value) {
      return '';
    }
    const ids = (familyPlayers.value || []).map(p => p.id).sort().join(',');
    return `${auth.authUser.value?.id || ''}|${ids}|${mediaOriginAllowed?.value === true ? '1' : '0'}`;
  });

  Vue.watch(scopeDigest, value => {
    if (!value) {
      reset();
      return;
    }
    void refresh();
  });

  if (typeof Vue.getCurrentInstance === 'function' ? Vue.getCurrentInstance() : true) {
    Vue.onUnmounted(() => {
      disposed = true;
      reset();
    });
  }

  return { items, loading, refresh, reset };
}
