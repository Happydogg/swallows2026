import {VideoLibrary} from '../components/VideoLibrary.js';
import {CoachBatchUpload} from '../components/CoachBatchUpload.js';
import {fictionalVideoPortrait} from './fictionalVideoPortrait.js';
import {useVideoDestinations} from '../composables/useVideoDestinations.js';
import { PerformanceWorkspace } from '../components/PerformanceWorkspace.js';
import {createPilotWorkflowService} from './pilotWorkflowService.js';
import {usePilotWorkspace} from '../composables/usePilotWorkspace.js';
import {PilotWorkspace} from '../components/PilotWorkspace.js';
import {PerformanceInbox} from '../components/PerformanceInbox.js';
// SDL-003: lightweight Vue application coordinator (no bundler required).
// Feature state/commands live in composables, UI in components, I/O in services.
import { translations } from './translations.js';
import { clearPlayerChart } from './chartManager.js';
import { formatImgUrl } from './mediaStorage.js';
import { fetchAllCloudData, fetchVerifiedGuardianPlayers } from './supabaseService.js';
import { fetchGuardianRoster } from './accountContextService.js';
import { fetchCoachRoster } from './coachRosterService.js';
import { fetchAuthorizedPlayerHistory } from './authorizedStatsService.js';
import { createArAnalyzerController } from './arAnalyzer.js';
import { compareJerseys } from '../utils/jerseyUtils.js';
import { useCoachMode } from '../composables/useCoachMode.js';
import { useAuthSession } from '../composables/useAuthSession.js';
import { useManagedRoster } from '../composables/useManagedRoster.js';
import { ManagedRoster } from '../components/ManagedRoster.js';
import { useManagedStaff } from '../composables/useManagedStaff.js';
import { StaffManagementPanel } from '../components/StaffManagementPanel.js';
import { useClubAdministration } from '../composables/useClubAdministration.js';
import { StaffInvitationsPanel } from '../components/StaffInvitationsPanel.js';
import { usePlatformAdministration } from '../composables/usePlatformAdministration.js';
import { PlatformAdminWorkspace } from '../components/PlatformAdminWorkspace.js';
import { usePlayers } from '../composables/usePlayers.js';
import { useSessions } from '../composables/useSessions.js';
import { useEnrollmentAdmin } from '../composables/useEnrollmentAdmin.js';
import { ClubEnrollmentAdmin } from '../components/ClubEnrollmentAdmin.js';
import { useSubmissionWorkspace } from '../composables/useSubmissionWorkspace.js';
import { SubmissionWorkspace } from '../components/SubmissionWorkspace.js';
import { usePrivateMedia } from '../composables/usePrivateMedia.js';
import {useMediaReviewInbox} from '../composables/useMediaReviewInbox.js';
import {resolveReviewScope} from './mediaReviewModel.js';
import {ActionCenter} from '../components/ActionCenter.js';
import {VideoReviewInbox} from '../components/VideoReviewInbox.js';
import { PrivateMediaPanel } from '../components/PrivateMediaPanel.js';
import { MediaConsentPanel } from '../components/MediaConsentPanel.js';
import { MediaPublicationPanel, ClubhouseMediaPanel } from '../components/MediaSharingPanels.js';
import { useVideos } from '../composables/useVideos.js';
import { useAnalytics } from '../composables/useAnalytics.js';
import { useRosterCsv } from '../composables/useRosterCsv.js';
import { LoginLanding } from '../components/LoginLanding.js';
import { AppShell } from '../components/AppShell.js';
import { CoachHome } from '../components/CoachHome.js';
import { ParentHome } from '../components/ParentHome.js';
import { StatsHub } from '../components/StatsHub.js';
import { AuthorizedStatsBoard } from '../components/AuthorizedStatsBoard.js';
import { useAuthorizedStatsBoard } from '../composables/useAuthorizedStatsBoard.js';
import { useParentRecentUpdates } from '../composables/useParentRecentUpdates.js';
import { StagingDataBrowser } from '../components/StagingDataBrowser.js';
import { AvatarManager } from '../components/AvatarManager.js';
import { useAvatarManager } from '../composables/useAvatarManager.js';
import { publicAvatarOrFallback } from './avatarService.js';
import { InviteOnboarding } from '../components/InviteOnboarding.js';
import {SUPABASE_URL,SUPABASE_ANON_KEY,supabaseClient,ATHLETE_V1_ENABLED} from './config.js';
import {createPrivateMediaService} from './privateMediaService.js';
import {useAthleteHistory} from '../composables/useAthleteHistory.js';
import {useAdditionalEnrollment} from '../composables/useAdditionalEnrollment.js';
import {useProfileApproval} from '../composables/useProfileApproval.js';
import {AthleteHistoryPanel} from '../components/AthleteHistoryPanel.js';
import {AdditionalEnrollmentPanel} from '../components/AdditionalEnrollmentPanel.js';
import {ProfileApprovalPanel} from '../components/ProfileApprovalPanel.js';
import {createGuardianOnboardingService} from './guardianOnboardingService.js';
import {useGuardianInvitation} from '../composables/useGuardianInvitation.js';
import {AccountLegalPanel} from '../components/AccountLegalPanel.js';
import {CONSENT02_RELEASE_ACCEPTED,AUTH02_LEGAL_READ_ACCEPTED} from './onboardingConsent02.js';
import {useRegistrationAcceptance} from '../composables/useRegistrationAcceptance.js';
import { GuardianInvitationCenter, AccountFamilyPanel } from '../components/AuthFamilyPanels.js';
import { AppHeader } from '../components/AppHeader.js';
import { TeamOverview } from '../components/TeamOverview.js';
import { CoachTeamRoster } from '../components/CoachTeamRoster.js';
import { PlayerFormModal } from '../components/PlayerFormModal.js';
import { PlayerProfile } from '../components/PlayerProfile.js';
import { SessionFormModal } from '../components/SessionFormModal.js';
import { UploadVideoModal } from '../components/UploadVideoModal.js';
import { ArAnalyzerModal } from '../components/ArAnalyzerModal.js';
import { TeamCrest } from '../components/TeamCrest.js';

const { createApp, ref, onMounted, onUnmounted, markRaw, computed } = Vue;

createApp({
  components: {
    PilotWorkspace, PerformanceInbox, LoginLanding, AppShell, CoachHome, ParentHome, StatsHub, AuthorizedStatsBoard, StagingDataBrowser, AvatarManager, InviteOnboarding, GuardianInvitationCenter, AccountFamilyPanel, AccountLegalPanel, AppHeader, TeamOverview, CoachTeamRoster, PlayerFormModal, PlayerProfile, PrivateMediaPanel, MediaConsentPanel, MediaPublicationPanel, ClubhouseMediaPanel, SubmissionWorkspace, ClubEnrollmentAdmin,
    SessionFormModal, UploadVideoModal, ArAnalyzerModal, ManagedRoster, StaffManagementPanel, StaffInvitationsPanel, PlatformAdminWorkspace, PerformanceWorkspace, ActionCenter, VideoReviewInbox, VideoLibrary, CoachBatchUpload, TeamCrest, AthleteHistoryPanel, AdditionalEnrollmentPanel, ProfileApprovalPanel
  },
  setup() {
    const savedLang = localStorage.getItem('swallows_lang');
    const browserLang = (navigator.language || navigator.userLanguage || 'en').substring(0, 2).toLowerCase();
    const currentLang = ref(savedLang && translations[savedLang] ? savedLang : (translations[browserLang] ? browserLang : 'en'));
    const t = key => translations[currentLang.value]?.[key] || translations.en[key] || key;
    const loading = ref(true);
    const isSaving = ref(false);
    const currentView = ref('overview');
    const overviewTab = ref('roster');
    const activeTab = ref('home');
    const publicationPanel = ref(null);
    const requestedWorkspace = ref('auto');
    const searchQuery = ref('');
    const selectedPlayer = ref(null);
    const players = ref([]);
    const sessions = ref([]);
    const profileHistoryLoading=ref(false),profileHistoryError=ref('');
    let historyRevision=0;
    const drillVideos = ref([]);
    const guardianProfileId=ref(''),guardianProfileSessions=ref([]);
    const analyticsSessions=computed(()=>currentView.value==='player'&&guardianProfileId.value===selectedPlayer.value?.id?guardianProfileSessions.value:sessions.value);
    const coachRoster = ref([]);
    const coachRosterLoading = ref(false);
    const coachRosterError = ref('');
    const coachOrganizationId = ref(''), coachTeamId = ref('');
    const guardianRosterScope = ref({});
    const profileApprovalTeamId = ref('');
    let workspaceRevision = 0;

    let initialInvitation='';
    const invitationEntryStatus=ref('');
    const pendingInvitation=ref(false);
    const onboardingVideoResult=ref(null);
    const auth = useAuthSession({
      onSignedOut:()=>{registration.reset();initialInvitation='';invitationEntryStatus.value='';},
      onInvitation:token=>{initialInvitation=token;registration.begin(token);invitationEntryStatus.value='received';},
      onIdentityChange: previous => {if(previous?.userId){initialInvitation='';registration.reset();invitationEntryStatus.value='';}clearSensitiveState();},
      onVerifiedInvitationSession:()=>{if(initialInvitation){guardianInvitation.begin(initialInvitation);initialInvitation='';invitationEntryStatus.value='';pendingInvitation.value=true;}},
      onContextChange: () => clearSensitiveState(),
      onAuthenticated: async () => {
        const identity = auth.captureIdentity();
        if (auth.isVerifiedGuardian.value && !auth.isTeamCoach.value) {
          submissionWorkspace.changeTab('players');
          currentView.value = 'overview';
        }
        void arAnalyzer.initPoseTracker();
        await loadWorkspace();

      }
    });
    const guardianService=markRaw(createGuardianOnboardingService({client:supabaseClient,captureSession:auth.captureInvitationSession,isCurrentSession:auth.isCurrentInvitationSession,inviteEmailEndpoint:SUPABASE_URL+'/functions/v1/guardian-invitation-email',publishableKey:SUPABASE_ANON_KEY}));
    let redirectStorage;try{redirectStorage=window.sessionStorage;}catch{}
    const registration=useRegistrationAcceptance({service:guardianService,client:supabaseClient,storage:redirectStorage,origin:window.location.origin});
    const guardianInvitation=useGuardianInvitation({auth,service:guardianService,registration,onLinked:async({video}={})=>{const before=auth.captureIdentity();pendingInvitation.value=false;await auth.reloadMemberships();const after=auth.captureIdentity();if(before.userId!==after.userId||before.version!==after.version||!auth.isVerifiedGuardian.value||auth.authError.value)return;requestedWorkspace.value='family';activeTab.value='home';await loadWorkspace();if(auth.isCurrentIdentity(after)&&video?.requested)onboardingVideoResult.value=video;}});
    const avatarManager = useAvatarManager({auth, filterRows: rows => {
      const visible = new Set((workspaceMode.value === 'admin' ? managedRoster.rows.value : visibleStagingPlayers.value).map(row => row.id));
      return rows.filter(row => visible.has(row.id));
    }});
    const avatarForPlayer = player => {
      if (!player) return '';
      return avatarManager.photos.value[player.id] || publicAvatarOrFallback(player.photo_url,player);
    };
    const coachRosterDisplay = computed(() => coachRoster.value.map(row => ({
      ...row, photo_url: avatarForPlayer(row)
    })));
    // Presentation-only selection. Every data request still uses verified server roles.
    const workspaceOptions = computed(() => [
      ...(auth.isTeamCoach.value ? [{id:'coach',label:'Coach'}] : []),
      ...(auth.isVerifiedGuardian.value ? [{id:'family',label:'Family'}] : []),
      ...(auth.isOrgAdmin.value ? [{id:'admin',label:'Club Admin'}] : []),
      ...(auth.isTeamManager.value ? [{id:'manager',label:'Team Manager'}] : []),
      ...(auth.isPlatformAdmin.value ? [{id:'platform',label:'Platform Admin'}] : [])
    ]);
    const workspaceMode = computed(() => {
      if (workspaceOptions.value.some(option => option.id === requestedWorkspace.value)) return requestedWorkspace.value;
      return workspaceOptions.value[0]?.id || 'member';
    });
    const managedRoster = useManagedRoster({auth, mode: workspaceMode, athleteV1Enabled: ATHLETE_V1_ENABLED, onUpdated: () => {
      // A successful roster mutation invalidates cached player projections and photos.
      selectedPlayer.value = null;
      currentView.value = 'overview';
      clearProfileHistory();
      avatarManager.reset();
    }});
    const managedTeamSection = ref('roster');
    const photoDirectoryOpen = ref(false);
    const reconcileManagedContext = async ({
      targetMode = workspaceMode.value,
      targetOrgId = managedRoster.organizationId.value,
      targetTeamId = managedRoster.teamId.value,
      targetSection = managedTeamSection.value,
      archived = false,
      requireTeamPresent = false,
      teamSettingsNotice = ''
    } = {}) => {
      const priorUserId = auth.authUser.value?.id;
      await auth.reloadMemberships();
      if (!priorUserId || auth.authUser.value?.id !== priorUserId || auth.authError.value || !auth.accountContext.value) {
        return false;
      }
      if (!workspaceOptions.value.some(option => option.id === targetMode)) return false;
      clearWorkspaceState();
      requestedWorkspace.value = targetMode;
      activeTab.value = 'team';
      managedTeamSection.value = ['roster', 'staff', 'invites'].includes(targetSection) ? targetSection : 'roster';
      currentView.value = 'overview';
      managedRoster.initialize();
      if (targetOrgId && !managedRoster.chooseOrganization(targetOrgId)) return false;
      if (archived) {
        if (managedRoster.role.value === 'club_admin') managedRoster.chooseTeam('');
        else if (managedRoster.teams.value.length) managedRoster.chooseTeam(managedRoster.teams.value[0].id);
      } else if (targetTeamId) {
        const exists = managedRoster.teams.value.some(team => team.id === targetTeamId);
        if (!exists) {
          if (requireTeamPresent) return false;
        } else {
          managedRoster.chooseTeam(targetTeamId);
        }
      }
      await loadManagedPage();
      if (managedRoster.error.value) return false;
      if (managedTeamSection.value === 'staff' && managedStaff.directoryReady.value) {
        await managedStaff.loadDirectory(false);
      }
      if (teamSettingsNotice) managedStaff.teamSettingsNotice.value = teamSettingsNotice;
      return true;
    };
    const managedStaff = useManagedStaff({
      auth,
      managedRoster,
      onTeamUpdated: async ({ archived = false, teamId: updatedTeamId = '', notice = '' } = {}) =>
        reconcileManagedContext({
          targetMode: workspaceMode.value,
          targetOrgId: managedRoster.organizationId.value,
          targetTeamId: archived ? '' : (updatedTeamId || managedRoster.teamId.value),
          targetSection: managedTeamSection.value,
          archived,
          teamSettingsNotice: notice
        })
    });
    const clubAdmin = useClubAdministration({
      auth,
      managedRoster,
      client: supabaseClient,
      onTeamCreated: async ({ organizationId: orgId, team }) => {
        const ok = await reconcileManagedContext({
          targetMode: 'admin',
          targetOrgId: orgId,
          targetTeamId: team.id,
          targetSection: 'roster',
          requireTeamPresent: true
        });
        if (ok && managedStaff.directoryReady.value) {
          void managedStaff.loadDirectory(false);
        }
        return ok;
      }
    });
    const reconcilePlatformContext = async ({ targetSection = 'overview', targetClubId = '' } = {}) => {
      const priorUserId = auth.authUser.value?.id;
      await auth.reloadMemberships();
      if (!priorUserId || auth.authUser.value?.id !== priorUserId || auth.authError.value || !auth.isPlatformAdmin.value) {
        return false;
      }
      clearWorkspaceState();
      requestedWorkspace.value = 'platform';
      activeTab.value = 'home';
      currentView.value = 'overview';
      await platformAdmin.initialize();
      if (targetSection && targetSection !== 'overview') {
        await platformAdmin.openSection(targetSection, { clubId: targetClubId });
      } else if (targetClubId) {
        await platformAdmin.openSection('clubs', { clubId: targetClubId });
      }
      return true;
    };
    const platformAdmin = usePlatformAdministration({
      auth,
      mode: workspaceMode,
      client: supabaseClient,
      onReloadContext: reconcilePlatformContext
    });
    const managedClubName = computed(() =>
      managedRoster.organizations.value.find(o => o.id === managedRoster.organizationId.value)?.name || 'Authorized club');
    const managedStaffScopeLabel = computed(() => {
      const team = managedRoster.teams.value.find(t => t.id === managedRoster.teamId.value);
      const org = managedRoster.organizations.value.find(o => o.id === managedRoster.organizationId.value);
      return team ? `${org?.name ? org.name + ' · ' : ''}${team.name}` : (org?.name || 'Authorized club');
    });
    const isManagedWorkspace = computed(() => ['admin','manager'].includes(workspaceMode.value));
    const coachOrganizations = computed(() => (auth.accountContext.value?.organizations || []).filter(row => row.roles.includes('coach')));
    const coachTeams = computed(() => (auth.accountContext.value?.teams || []).filter(row => row.roles.includes('coach') &&
      (!coachOrganizationId.value || row.organization_id === coachOrganizationId.value)));
    const coachTeamCount = computed(() => coachTeams.value.filter(row => !coachTeamId.value || row.id === coachTeamId.value).length);
    const ordinaryOrganizations = computed(() => (auth.accountContext.value?.organizations || []).filter(row => row.roles.some(role => role!=='platform_admin')));
    const ordinaryTeams = computed(() => (auth.accountContext.value?.teams || []).filter(row => row.roles.some(role => role!=='platform_admin')));
    const familyGuardianTeams = computed(() => ordinaryTeams.value.filter(team => team.roles.includes('guardian')));
    const familyPlayers = computed(() => {
      if (!auth.isVerifiedGuardian.value || auth.authError.value) return [];
      const authorized = new Set(auth.guardianLinks.value.filter(link => link.status === 'verified').map(link => link.athlete_id));
      return players.value.filter(player => authorized.has(player.athlete_id)).map(player => {
        const scope = guardianRosterScope.value[player.id];
        return {
          ...player,
          ...(scope ? {
            organization_id: scope.organization_id,
            club_name: scope.club_name,
            team_ids: scope.team_ids,
            team_id: scope.team_id,
            team_name: scope.team_name
          } : {}),
          photo_url: avatarForPlayer(player)
        };
      });
    });
    const selectedPlayerApprovalTeams = computed(() => {
      const player = selectedPlayer.value;
      if (!player?.id || auth.authError.value) return [];
      if (workspaceMode.value === 'coach') {
        const assignedIds = new Set(
          coachRoster.value
            .filter(row => row.id === player.id && row.team_id)
            .map(row => row.team_id)
        );
        if (!assignedIds.size && player.team_id) assignedIds.add(player.team_id);
        return coachTeams.value.filter(team => assignedIds.has(team.id));
      }
      if (isManagedWorkspace.value) {
        const assignedIds = new Set([
          ...(Array.isArray(player.team_ids) ? player.team_ids : []),
          ...(player.team_id ? [player.team_id] : [])
        ]);
        return managedRoster.teams.value.filter(team => assignedIds.has(team.id));
      }
      return [];
    });
    Vue.watch(
      [() => selectedPlayer.value?.id || '', workspaceMode, selectedPlayerApprovalTeams],
      ([playerId, , teams], [prevPlayerId] = []) => {
        if (!playerId || !teams.length) {
          profileApprovalTeamId.value = '';
          return;
        }
        if (playerId === prevPlayerId && profileApprovalTeamId.value && teams.some(t => t.id === profileApprovalTeamId.value)) {
          return;
        }
        const preferred = selectedPlayer.value?.team_id || (workspaceMode.value === 'coach' ? coachTeamId.value : managedRoster.teamId.value) || '';
        if (preferred && teams.some(t => t.id === preferred)) {
          profileApprovalTeamId.value = preferred;
        } else if (teams.length === 1) {
          profileApprovalTeamId.value = teams[0].id;
        } else {
          profileApprovalTeamId.value = '';
        }
      },
      { immediate: true, flush: 'sync' }
    );
    const selectProfileApprovalTeam = teamId => {
      if (!teamId) {
        profileApprovalTeamId.value = '';
        return;
      }
      if (selectedPlayerApprovalTeams.value.some(team => team.id === teamId)) {
        profileApprovalTeamId.value = teamId;
      }
    };
    const statsBoard = useAuthorizedStatsBoard({
      auth,coachRoster:coachRosterDisplay,familyPlayers,workspaceMode,activeTab
    });
    const performancePlayers = computed(() => {
      if (auth.authError.value || !auth.authUser.value) return [];
      const rows = isManagedWorkspace.value ? managedRoster.rows.value : statsBoard.players.value;
      const scoped = new Map();
      for (const row of rows) {
        const prior = scoped.get(row.id);
        scoped.set(row.id, ATHLETE_V1_ENABLED && workspaceMode.value === 'coach'
          ? {...row, team_ids: [...new Set([...(prior?.team_ids ?? []),row.team_id].filter(Boolean))]}
          : row);
      }
      return [...scoped.values()];
    });
    const performanceTeams = computed(() => {
      if (workspaceMode.value === 'coach') return coachTeams.value.filter(team=>!coachTeamId.value || team.id===coachTeamId.value);
      if (!ATHLETE_V1_ENABLED) return [];
      if (isManagedWorkspace.value) return managedRoster.teams.value;
      return workspaceMode.value === 'family' ? ordinaryTeams.value.filter(team=>team.roles.includes('guardian')) : [];
    });
    // Staging player projection: never promote viewer choice to authorization.
    const visibleStagingPlayers = computed(() => {
      if (auth.authError.value) return [];
      return workspaceMode.value === 'coach' && auth.isTeamCoach.value
        ? coachRosterDisplay.value
        : workspaceMode.value === 'family' && auth.isVerifiedGuardian.value ? familyPlayers.value : [];
    });
    // Exact browser origins approved by the staging media Worker (SDL-004).
    // This is only a UI guard; the Worker still authenticates and authorizes reads.
    const mediaOriginAllowed = computed(() =>
      ['https://sdl-staging.pages.dev','https://sdl-ux-live.pages.dev',
        'http://127.0.0.1:5500','http://localhost:5500'].includes(window.location.origin)
    );
    const parentRecentUpdates = useParentRecentUpdates({
      auth, familyPlayers, workspaceMode, activeTab, mediaOriginAllowed
    });
    const historyMediaService = markRaw(createPrivateMediaService({ auth }));
    const athleteHistory = useAthleteHistory({
      auth,
      workspaceMode,
      enabled: ATHLETE_V1_ENABLED,
      mediaService: historyMediaService,
      onUnauthorized: () => { void auth.reloadMemberships(); }
    });
    const additionalEnrollment = useAdditionalEnrollment({
      auth,
      enabled: ATHLETE_V1_ENABLED,
      onEnrollmentApproved: () => { void refreshManagedContext(); },
      onTransferCompleted: () => {
        if (isManagedWorkspace.value) void refreshManagedContext();
        else void auth.reloadMemberships();
      },
      onUnauthorized: () => { void auth.reloadMemberships(); }
    });
    const profileApproval = useProfileApproval({
      auth,
      enabled: ATHLETE_V1_ENABLED,
      onUnauthorized: () => { void auth.reloadMemberships(); }
    });
    const ensureFamilyHistoryLoaded = async () => {
      if (!ATHLETE_V1_ENABLED || workspaceMode.value !== 'family' || !auth.isVerifiedGuardian.value || auth.authError.value) return false;
      if (!athleteHistory.athletesLoaded.value) {
        if (athleteHistory.athletesLoading.value) return false;
        const ok = await athleteHistory.loadAthletes();
        if (!ok || !athleteHistory.selectedAthleteId.value) return false;
        return athleteHistory.loadHistory({ append: false });
      }
      if (athleteHistory.selectedAthleteId.value && !athleteHistory.loaded.value && !athleteHistory.loading.value) {
        return athleteHistory.loadHistory({ append: false });
      }
      return true;
    };
    const openFamilyHistory = () => {
      if (navigateTab('team') === false) return;
      void ensureFamilyHistoryLoaded();
    };
    const changeWorkspace = async requested => {
      if (!workspaceOptions.value.some(option => option.id === requested) || requested === workspaceMode.value || !canLeaveBatch()) return;
      clearWorkspaceState();
      requestedWorkspace.value = requested;
      activeTab.value = 'home';
      currentView.value = 'overview';
      await loadWorkspace();
    };
    const coach = useCoachMode(t);
    const analytics = useAnalytics({ players, sessions:analyticsSessions, selectedPlayer, currentView, searchQuery, t });
    const clearProfileHistory = () => {
      historyRevision++;
      profileHistoryLoading.value = false;
      profileHistoryError.value = '';
      sessions.value = [];
      guardianProfileId.value = '';
      guardianProfileSessions.value = [];
      clearPlayerChart();
      analytics.hasChartData.value = false;
      return historyRevision;
    };
    const playerFeature = usePlayers({
      players, sessions, drillVideos, selectedPlayer, currentView,
      expandedSessionIds: analytics.expandedSessionIds,
      isCoach: coach.isCoach, isSaving, t,
      renderPlayerChart: analytics.renderPlayerChart
    });
    const sessionFeature = useSessions({
      sessions, isCoach: coach.isCoach, isSaving, t,
      expandedSessionIds: analytics.expandedSessionIds,
      renderPlayerChart: analytics.renderPlayerChart
    });
    const videoFeature = useVideos({ drillVideos, selectedPlayer, isCoach: coach.isCoach });
    const csvFeature = useRosterCsv({
      players, sessions, isCoach: coach.isCoach,
      getLatestMetric: analytics.getLatestMetric,
      getPlayerDisplayName: playerFeature.getPlayerDisplayName
    });
    const arAnalyzer = createArAnalyzerController({ selectedPlayer });
    const homeReviewScope=computed(()=>resolveReviewScope({
      context:auth.accountContext.value,userId:auth.authUser.value?.id,ready:auth.authReady.value,
      denied:!!auth.authError.value||(workspaceMode.value==='admin'&&managedRoster.denied.value),
      origin:mediaOriginAllowed.value,mode:workspaceMode.value,
      organizationId:workspaceMode.value==='coach'?coachOrganizationId.value:managedRoster.organizationId.value,
      teamId:workspaceMode.value==='coach'?coachTeamId.value:managedRoster.teamId.value
    }));
    const batchPage=ref(null);
    const batchAllowed=computed(()=>mediaOriginAllowed.value&&auth.authReady.value&&!auth.authError.value&&
      workspaceMode.value==='coach'&&auth.isTeamCoach.value&&
      auth.accountContext.value?.user_id===auth.authUser.value?.id&&coachTeams.value.length>0);
    const videos = useVideoDestinations({auth,origin:mediaOriginAllowed,activeTab,workspaceMode,homeReviewScope,batchAllowed});
    const videoCards=[
      {id:'staff',label:'videoStaff',description:'Browse authorized player videos',icon:'▣'},
      {id:'mine',label:'videoMine',description:'Your linked children’s video library',icon:'▶'},
      {id:'shared',label:'videoTeam',description:'Approved shared videos',icon:'▤'},
      {id:'review',label:'videoReview',description:'Review authorized private submissions',icon:'✓'},
      {id:'batch',label:'videoBatchUpload',description:'Upload multiple practice videos',icon:'↑'}
    ];
    const videoDestinations=computed(()=>videoCards.filter(card=>
      card.id==='batch'?batchAllowed.value:videos.primaryDestinations.value.includes(card.id)));
    const videoRoster=computed(()=>(videos.section.value==='mine'?videos.guardianRows.value:videos.staffRows.value)
      .map(player=>({...player,photo_url:fictionalVideoPortrait(player,publicAvatarOrFallback(player.photo_url,player))})));
    const videoSection=videos.section;
    const reviewScope=computed(()=>activeTab.value==='videos'?videos.reviewScope.value:homeReviewScope.value);
    const isVideoLibrary=computed(()=>videoSection.value==='mine'||videoSection.value==='staff'&&videos.teamView.value==='library');
    const clubhouseMediaTeams=computed(()=>videoSection.value==='shared'?videos.guardianTeams.value:
      videoSection.value==='staff'&&videos.teamView.value==='shared'?videos.staffTeams.value:[]);
    const clubhouseScopeKey=computed(()=>videos.revision.value+':'+videos.scopeSignature.value);
    const videoModeration=computed(()=>videoSection.value==='staff'&&['coach','club_admin'].includes(videos.staffScope.value?.role));
    const privateMedia = usePrivateMedia({
      auth, analyzer: arAnalyzer, getReviewScope:()=>activeTab.value==='videos'&&videoSection.value==='review'?reviewScope.value:null,
      players: computed(() => activeTab.value==='videos'
        ? (videoSection.value==='mine'?videos.guardianRows.value:[])
        : (workspaceMode.value==='family'?familyPlayers.value:[])),
      coachRoster: computed(() => activeTab.value==='videos'
        ? (videoSection.value==='staff'&&videos.staffScope.value?.role==='coach'?videos.staffRows.value:[])
        : (workspaceMode.value==='coach'?coachRoster.value:[])),
      managedPlayers: computed(() => activeTab.value==='videos'
        ? (videoSection.value==='staff'&&videos.staffScope.value?.role!=='coach'?videos.staffRows.value:[])
        : (isManagedWorkspace.value?managedRoster.rows.value:[]))
    });
    Vue.watch([videos.scopeSignature,videos.revision],()=>privateMedia.resetMedia(),{flush:'sync'});
    Vue.watch(privateMedia.mediaPlayers,list=>{
      const selected=privateMedia.mediaPlayerId.value;
      if(activeTab.value==='videos'&&isVideoLibrary.value&&selected&&!list.some(player=>player.id===selected))
        privateMedia.resetMedia();
    },{flush:'sync'});
    const reviewQueue=useMediaReviewInbox({auth,scope:reviewScope,activeTab,section:videoSection,privateMedia});
    const videoSectionBusy = computed(() => privateMedia.mediaUploading.value || privateMedia.mediaReviewing.value || privateMedia.mediaArchiving.value || publicationPanel.value?.busy===true);
    const actionCenterStatus=computed(()=>reviewScope.value?(reviewQueue.summaryStatus.value==='idle'?'loading':reviewQueue.summaryStatus.value):'ready');
    const actionCenterItems=computed(()=>reviewScope.value?(reviewQueue.summaryStatus.value==='ready'?reviewQueue.summaryItems.value:[{kind:'video_review',available:true,count:null,required:false}]):workspaceMode.value==='family'&&auth.isVerifiedGuardian.value&&mediaOriginAllowed.value?[{kind:'media_consent',available:true,required:false,description:'Optional team video sharing preferences'}]:[]);
    const canLeaveBatch=()=>activeTab.value!=='videos'||videoSection.value!=='batch'||
      !batchPage.value?.hasPending?.()||window.confirm('Leave Batch Upload? Unconfirmed requests may already have reached the server. The local queue will be cleared.');
    const openActionCenter=target=>{
      if(target?.kind==='video_review'&&homeReviewScope.value&&!videoSectionBusy.value){
        const mode=homeReviewScope.value.role==='coach'?'coach':'admin';
        if(navigateTab('videos')===false)return;
        videos.selectReview(mode,true);changeVideoSection('review');
      }
      else if(target?.kind==='media_consent'&&workspaceMode.value==='family'&&auth.isVerifiedGuardian.value&&mediaOriginAllowed.value)navigateTab('me');
    };
    const canChangeVideoScope=()=>activeTab.value==='videos'&&mediaOriginAllowed.value&&!auth.authError.value&&!videoSectionBusy.value;
    const changeVideoSection=section=>canChangeVideoScope()&&(section===videoSection.value||canLeaveBatch())&&videos.select(section);
    const changeVideoStaff=key=>canChangeVideoScope()&&videoSection.value==='staff'&&videos.selectStaff(key);
    const changeVideoReview=mode=>canChangeVideoScope()&&videoSection.value==='review'&&videos.selectReview(mode);
    const changeVideoTeamView=view=>{
      if(!canChangeVideoScope()||videoSection.value!=='staff'||!['library','shared'].includes(view)||
         (view==='shared'&&!videos.staffTeams.value.length))return false;
      videos.teamView.value=view;return true;
    };
    const submissionWorkspace = useSubmissionWorkspace({
      auth,
      players,
      coachRoster,
      sessions,
      beginProfile: clearProfileHistory,
      onProfile: (player, permitted, navigation) => {
        if (navigation !== historyRevision) return;
        guardianProfileId.value = player.id;
        guardianProfileSessions.value = permitted;
        playerFeature.selectPlayer({...player,photo_url:avatarForPlayer(player)});
        if (mediaOriginAllowed.value) void privateMedia.selectMediaPlayer(player.id);
      },
      onFamilyStatistics: (id,rows,denied=false)=>{if(guardianProfileId.value===id){guardianProfileSessions.value=rows;if(denied){guardianProfileId.value='';selectedPlayer.value=null;currentView.value='overview';clearPlayerChart();analytics.hasChartData.value=false;}else analytics.renderPlayerChart();}},
      onBulkShare:(row,mode)=>pilotWorkspace.share(row,mode,{},false),
      onPrivateVideos: playerId => { void privateMedia.selectMediaPlayer(playerId); }
    });
    const enrollmentAdmin = useEnrollmentAdmin({ auth });
    const pilotWorkspace=usePilotWorkspace({auth,onLinked:async()=>{await auth.reloadMemberships();},onUpdated:()=>{void submissionWorkspace.load();}});
    // Fragments are not sent in HTTP requests. Remove the invitation before any sharing/navigation.
    if(registration.restore()){initialInvitation=registration.context().token;invitationEntryStatus.value='received';}
    if(window.location?.hash?.startsWith('#guardian-invite=')){
      const token=window.location.hash.slice('#guardian-invite='.length);
      window.history?.replaceState(null,'',window.location.pathname+window.location.search);
      if(/^[a-f0-9]{64}$/.test(token)){initialInvitation=token;registration.begin(token);invitationEntryStatus.value='received';}else{registration.reset();initialInvitation='';invitationEntryStatus.value='invalid';}
    }

    const emptyPlayerForm = { ...playerFeature.newPlayer.value };
    const emptySessionForm = { ...sessionFeature.newSession.value };
    const emptyVideoForm = { ...videoFeature.newDrillVideo.value };

    const fetchSafeCoachRoster = async (current) => {
      if (!current()) return;
      coachRoster.value = [];
      coachRosterError.value = '';
      coachRosterLoading.value = true;
      try {
        const roster = await fetchCoachRoster();
        if (current()) coachRoster.value = roster.filter(row => coachTeams.value.some(team => team.id === row.team_id) &&
          (!coachTeamId.value || row.team_id === coachTeamId.value));
      } catch (err) {
        if (current()) coachRosterError.value = err.message || 'Could not retrieve team roster';
      } finally {
        if (current()) coachRosterLoading.value = false;
      }
    };
    const fetchAllData = async () => {
      const identity = auth.captureIdentity();
      const revision = workspaceRevision;
      const current = () => auth.isCurrentIdentity(identity) && revision === workspaceRevision;
      if (!current()) return;
      loading.value = true;
      try {
        // Default-deny: failed membership lookups or accounts with no active coach or
        // verified guardian role never fall through to the legacy unrestricted loader.
        if (auth.authError.value) {
          players.value = [];
          sessions.value = [];
          drillVideos.value = [];
          return;
        }
        if (workspaceMode.value === 'coach' && auth.isTeamCoach.value) {
          // The scoped coach-roster RPC is the only authorized roster entry path.
          // Legacy select('*') on public.sessions returns 403 under staging RLS.
          // Never fall back to unscoped player/session reads when pilot flags are off.
          await fetchSafeCoachRoster(current);
          if(!current())return;
          // Preserve the established dual-role family cards. Links are verified
          // independently; neither projection can grant the other's role.
          const linked = auth.isVerifiedGuardian.value ? await fetchVerifiedGuardianPlayers(auth.guardianLinks.value) : [];
          if (!current()) return;
          players.value=[...new Map([...coachRoster.value,...linked].map(p=>[p.id,p])).values()].sort(compareJerseys);
          sessions.value=[];drillVideos.value=[];
          return;
        }
        if (workspaceMode.value === 'family' && auth.isVerifiedGuardian.value) {
          // Family history is loaded only through the narrow Worker RPC in the workspace.
          const linked = await fetchVerifiedGuardianPlayers(auth.guardianLinks.value);
          if (!current()) return;
          const scopeMap = {};
          if (ATHLETE_V1_ENABLED && auth.accountContext.value?.roles?.includes('guardian')) {
            try {
              const orgNames = new Map((auth.accountContext.value.organizations || []).map(o => [o.id, o.name]));
              let after = null;
              for (let pageIndex = 0; pageIndex < 5; pageIndex++) {
                const page = await fetchGuardianRoster(auth.accountContext.value, { after, limit: 100 });
                if (!current()) return;
                for (const row of page.rows) {
                  scopeMap[row.id] = {
                    organization_id: row.organization_id || null,
                    club_name: orgNames.get(row.organization_id) || '',
                    team_ids: Array.isArray(row.team_ids) ? [...row.team_ids] : [],
                    team_id: Array.isArray(row.team_ids) && row.team_ids.length === 1 ? row.team_ids[0] : '',
                    team_name: row.team_name || ''
                  };
                }
                if (!page.nextAfter) break;
                after = page.nextAfter;
              }
            } catch {
              // Preserve verified guardian player list if optional V1 scope enrichment is unavailable.
            }
          }
          if (!current()) return;
          guardianRosterScope.value = scopeMap;
          players.value = linked.sort(compareJerseys);
          sessions.value = [];
          drillVideos.value = [];
          return;
        }
        // CA/TM use a separate, explicitly scoped RPC, never legacy raw reads.
        if (isManagedWorkspace.value) {
          managedRoster.initialize();
          await managedRoster.fetchPage();
          return;
        }
        // PA-04: Isolated Platform Administration reads (no player/session/media fetches).
        if (workspaceMode.value === 'platform' && auth.isPlatformAdmin.value) {
          players.value = [];
          sessions.value = [];
          drillVideos.value = [];
          await platformAdmin.initialize();
          return;
        }
        // Unlinked users and restricted platform-only accounts receive no data.
        players.value = [];
        sessions.value = [];
        drillVideos.value = [];
      } catch (err) {
        if (!current()) return;
        clearWorkspaceState();
        auth.authError.value = err.message || 'Data request failed';
        console.error('Fetch error:', err);
      } finally {
        if (current()) loading.value = false;
      }
    };
    const loadWorkspace = async () => {
      const identity = auth.captureIdentity(), revision = workspaceRevision;
      const current = () => auth.isCurrentIdentity(identity) && revision === workspaceRevision && !auth.authError.value;
      if (current() && ['coach','family'].includes(workspaceMode.value)) void arAnalyzer.initPoseTracker();
      await fetchAllData();
      if (!current() || workspaceMode.value === 'manager' || workspaceMode.value === 'member' || workspaceMode.value === 'platform') return;
      if (workspaceMode.value === 'admin' && !managedRoster.rows.value.length) return;
      await avatarManager.load();
      if (!current()) return;
      if (workspaceMode.value === 'admin') return;
      if (current()) await submissionWorkspace.load();
      if (current()) await pilotWorkspace.load();
    };
    const changeCoachOrganization = async id => {
      if (workspaceMode.value !== 'coach' || (id && !coachOrganizations.value.some(row=>row.id===id))) return;
      clearWorkspaceState();
      coachOrganizationId.value=id;
      await loadWorkspace();
    };
    const changeCoachTeam = async id => {
      if (workspaceMode.value !== 'coach' || (id && !coachTeams.value.some(row=>row.id===id))) return;
      clearWorkspaceState({keepCoachScope:true});
      coachTeamId.value=id;
      await loadWorkspace();
    };
    const changeManagedOrganization = async id => {
      if (!isManagedWorkspace.value || managedRoster.denied.value || !managedRoster.organizations.value.some(row=>row.id===id)) return;
      clearWorkspaceState({keepManagedScope:true});
      managedRoster.chooseOrganization(id);
      await loadManagedPage();
    };
    const changeManagedTeam = async id => {
      if (!isManagedWorkspace.value || managedRoster.denied.value || (!(managedRoster.role.value==='club_admin' && id==='') && !managedRoster.teams.value.some(row=>row.id===id))) return;
      clearWorkspaceState({keepManagedScope:true});
      managedRoster.chooseTeam(id);
      await loadManagedPage();
    };
    const retryManagedRoster = () => managedRoster.denied.value ? auth.reloadMemberships() : loadManagedPage();
    const loadManagedPage = async (append=false) => {
      const revision = workspaceRevision;
      await managedRoster.fetchPage(append);
      if (revision !== workspaceRevision) return;
      if (managedRoster.error.value) {
        clearProfileHistory(); selectedPlayer.value=null; currentView.value='overview'; avatarManager.reset();
      } else if (workspaceMode.value === 'admin' && managedRoster.rows.value.length) {
        await avatarManager.load();
      }
    };
    const loadMoreManagedRoster = () => loadManagedPage(true);
    const openManagedSection = async section => {
      if (!isManagedWorkspace.value || !['roster', 'staff', 'invites'].includes(section)) return;
      managedTeamSection.value = section;
      if (activeTab.value !== 'team') navigateTab('team');
      if (section === 'staff') {
        if (managedStaff.directoryReady.value && !managedStaff.loaded.value && !managedStaff.loading.value) {
          void managedStaff.loadDirectory(false);
        }
        if (clubAdmin.inviteListReadyScope.value && !clubAdmin.listLoaded.value && !clubAdmin.listLoading.value) {
          void clubAdmin.loadInvitations(false);
        }
      }
      if (section === 'invites' && workspaceMode.value === 'admin' && !managedRoster.teamId.value && managedRoster.teams.value.length === 1) {
        await changeManagedTeam(managedRoster.teams.value[0].id);
      }
    };
    const openInviteForTeam = async targetTeamId => {
      await openManagedSection('staff');
      clubAdmin.openInviteForm(targetTeamId || managedRoster.teamId.value || '');
    };
    const switchManagerToClubAdminStaff = async () => {
      const orgId = managedRoster.organizationId.value;
      const tId = managedRoster.teamId.value;
      await changeWorkspace('admin');
      if (orgId && managedRoster.organizations.value.some(o => o.id === orgId)) {
        await changeManagedOrganization(orgId);
      }
      if (tId && managedRoster.teams.value.some(t => t.id === tId)) {
        await changeManagedTeam(tId);
      }
      await openManagedSection('staff');
    };
    const refreshManagedContext = () => reconcileManagedContext({
      targetMode: workspaceMode.value,
      targetOrgId: managedRoster.organizationId.value,
      targetTeamId: managedRoster.teamId.value,
      targetSection: managedTeamSection.value
    });
    const openManagedPhotos = () => {
      photoDirectoryOpen.value = true;
      navigateTab('me');
    };
    // A convenience route, never a media permission grant. The existing Worker
    // checks the signed-in identity and per-player read access independently.
    const loadAuthorizedHistory = async (id,role) => {
      const version=++historyRevision, identity=auth.captureIdentity();
      if(!auth.isCurrentIdentity(identity)||selectedPlayer.value?.id!==id)return;
      const isCurrent = () => version === historyRevision && auth.isCurrentIdentity(identity)
        && currentView.value === 'player' && selectedPlayer.value?.id === id
        && (role === 'coach'
          ? auth.isTeamCoach.value && coachRoster.value.some(player => player.id === id)
          : familyPlayers.value.some(player => player.id === id));
      profileHistoryLoading.value = true;
      try{
        const result=await fetchAuthorizedPlayerHistory(id,role);
        if(isCurrent()){
          sessions.value=result;
          Vue.nextTick(()=>{if(isCurrent())analytics.renderPlayerChart();});
        }
      }catch(error){
        if(isCurrent()){
          profileHistoryError.value=error.message||'Statistics unavailable.';
          sessions.value=[];
        }
      }finally{
        if(version===historyRevision && auth.isCurrentIdentity(identity))profileHistoryLoading.value=false;
      }
    };
    const refreshPerformanceHistory = id => {
      if (currentView.value==='player' && selectedPlayer.value?.id===id) {
        if (workspaceMode.value==='coach') void loadAuthorizedHistory(id,'coach');
        if (workspaceMode.value==='family') void loadAuthorizedHistory(id,'guardian');
      }
      if (activeTab.value==='stats' && statsBoard.selectedId.value===id) void statsBoard.select(id);
    };
    const openAuthorizedPlayerVideos = async player => {
      if (!auth.authUser.value || auth.authError.value || !player?.id) return;
      const currentlyScoped = visibleStagingPlayers.value.some(row =>
        row.id === player.id && (workspaceMode.value !== 'coach' || row.team_id === player.team_id));
      if (!currentlyScoped) return;
      const identity=auth.captureIdentity(),mode=workspaceMode.value;
      if(navigateTab('videos')===false)return;
      if(!changeVideoSection(mode==='family'?'mine':'staff'))return;
      if(mode==='coach'){
        const scope=videos.staffScopes.value.find(entry=>entry.role==='coach'&&entry.teamId===player.team_id);
        if(!scope||!changeVideoStaff(scope.key))return;
      }
      const signature=videos.scopeSignature.value;
      await Vue.nextTick();
      await videos.load();
      if(auth.isCurrentIdentity(identity)&&signature===videos.scopeSignature.value&&
         privateMedia.mediaPlayers.value.some(row=>row.id===player.id))void privateMedia.selectMediaPlayer(player.id);
    };
    const selectCoachRosterPlayer = player => {
      if (!auth.isTeamCoach.value || workspaceMode.value !== 'coach' || auth.authError.value) return;
      const authorized = coachRoster.value.find(row => row.id === player?.id && row.team_id === player?.team_id);
      if (!authorized) return;
      // The authenticated service supplies private, short-lived signed photos.
      // The coach roster RPC remains narrowly scoped, with no raw profile read.
      const projected={...authorized,photo_url:avatarForPlayer(authorized)};
      clearProfileHistory();
      drillVideos.value=[];
      playerFeature.selectPlayer(projected);
      activeTab.value='team';
      if (mediaOriginAllowed.value) void privateMedia.selectMediaPlayer(authorized.id);
      return loadAuthorizedHistory(authorized.id,'coach');
    };
    // A parent's profile opens through the existing verified-guardian service,
    // not from a card's photo URL or a client-side permission toggle.
    const openFamilyPlayerProfile = player => {
      if (!auth.isVerifiedGuardian.value || workspaceMode.value !== 'family'
        || auth.authError.value || !familyPlayers.value.some(p => p.id === player?.id)) return;
      const selected=familyPlayers.value.find(p=>p.id===player.id);
      clearProfileHistory();
      playerFeature.selectPlayer({...selected,photo_url:avatarForPlayer(selected)});
      activeTab.value='team';
      if(mediaOriginAllowed.value)void privateMedia.selectMediaPlayer(selected.id);
      return loadAuthorizedHistory(selected.id,'guardian');
    };
    // CA/TM can open only the selected roster's read-only projection.
    const openManagedPlayerProfile = player => {
      if (!isManagedWorkspace.value || auth.authError.value) return;
      const managed=managedRoster.rows.value.find(p => p.id === player?.id);
      if (!managed) return;
      clearProfileHistory();
      drillVideos.value=[];
      playerFeature.selectPlayer({...managed,photo_url:workspaceMode.value==='admin'?avatarForPlayer(managed):''});
      if (mediaOriginAllowed.value) void privateMedia.selectMediaPlayer(managed.id);
      activeTab.value='team';
    };
    const leavePlayerProfile = () => {
      currentView.value='overview';
      clearProfileHistory();
      privateMedia.resetMedia();
      selectedPlayer.value=null;
      profileApprovalTeamId.value='';
    };
    const saveLanguage = () => {
      localStorage.setItem('swallows_lang', currentLang.value);
      analytics.renderPlayerChart();
    };
    const triggerPrintReport = () => window.print();
    const clearSensitiveState = () => {
      pendingInvitation.value = false;
      onboardingVideoResult.value=null;
      guardianInvitation.reset();
      activeTab.value = 'home';
      requestedWorkspace.value = 'auto';
      clearWorkspaceState();
    };
    const clearWorkspaceState = ({keepManagedScope=false,keepCoachScope=false}={}) => {
      workspaceRevision++;
      onboardingVideoResult.value=null;
      videos.reset();
      reviewQueue.reset();
      if (keepManagedScope) managedRoster.clear(); else { managedRoster.reset(); managedTeamSection.value = 'roster'; }
      managedStaff.clear();
      clubAdmin.clear();
      platformAdmin.clear();
      photoDirectoryOpen.value = false;
      if (!keepCoachScope) { coachOrganizationId.value=''; coachTeamId.value=''; }
      players.value = [];
      sessions.value = [];
      drillVideos.value = [];
      coachRoster.value = [];
      coachRosterError.value = '';
      guardianRosterScope.value = {};
      selectedPlayer.value = null;
      profileApprovalTeamId.value = '';
      clearProfileHistory();
      currentView.value = 'overview';
      loading.value = false;
      coachRosterLoading.value = false;
      searchQuery.value = '';
      coach.lockCoachMode();
      privateMedia.resetMedia();
      avatarManager.reset();
      statsBoard.reset();
      parentRecentUpdates.reset();
      athleteHistory.reset();
      additionalEnrollment.reset();
      profileApproval.reset();
      submissionWorkspace.reset();
      enrollmentAdmin.reset();
      pilotWorkspace.reset();
      analytics.expandedSessionIds.clear();
      playerFeature.showAddPlayerModal.value = false;
      playerFeature.showEditPlayerModal.value = false;
      playerFeature.editingPlayer.value = null;
      sessionFeature.showLogModal.value = false;
      sessionFeature.showEditSessionModal.value = false;
      sessionFeature.activePlayerForLog.value = null;
      sessionFeature.editingSession.value = null;
      videoFeature.showUploadVideoModal.value = false;
      videoFeature.activePlayerForVideo.value = null;
      videoFeature.selectedVideoFile.value = null;
      playerFeature.newPlayer.value = { ...emptyPlayerForm };
      sessionFeature.newSession.value = { ...emptySessionForm };
      videoFeature.newDrillVideo.value = { ...emptyVideoForm };
      for (const id of Object.keys(playerFeature.failedImgs)) delete playerFeature.failedImgs[id];
    };
    const navigateTab = tab => {
      if (!['home', 'team', 'stats', 'videos', 'me'].includes(tab) || !canLeaveBatch()) return false;
      if(privateMedia.inboxReviewMode.value&&privateMedia.mediaReviewing.value)return false;
      if(privateMedia.inboxReviewMode.value)privateMedia.resetMedia();
      clearProfileHistory();
      activeTab.value = tab;
      currentView.value = 'overview';
      if (tab === 'team' && workspaceMode.value === 'family') {
        submissionWorkspace.changeTab('players');
        void ensureFamilyHistoryLoaded();
      }
      if (tab === 'stats') {
        submissionWorkspace.changeTab(workspaceMode.value === 'coach' ? 'review' : 'players');
        overviewTab.value = 'leaderboard';
      }
      if (tab === 'videos') {
        videos.reset();
        submissionWorkspace.changeTab('submissions');
      }
      if (tab === 'team' && workspaceMode.value === 'coach') overviewTab.value = 'roster';
    };
    Vue.watch(currentView, view => { if (view === 'player') activeTab.value = 'team'; });
    Vue.watch(avatarManager.photos, photos => {
      const id=selectedPlayer.value?.id;
      if (id && photos[id] && selectedPlayer.value.photo_url !== photos[id]) {
        selectedPlayer.value={...selectedPlayer.value,photo_url:photos[id]};
      }
    });
    const dismissInvitePrompt = () => {guardianInvitation.reset();registration.reset();initialInvitation='';invitationEntryStatus.value='';pendingInvitation.value=false;};
    const signInAndLoad = () => auth.signIn();
    const signOutAndClear = () => {initialInvitation='';registration.reset();invitationEntryStatus.value='';return auth.signOut();};
    onMounted(() => auth.initializeAuth());
    onUnmounted(() => { videos.reset();reviewQueue.reset();privateMedia.resetMedia();guardianInvitation.reset();registration.reset();platformAdmin.clear();parentRecentUpdates.reset();athleteHistory.dispose();additionalEnrollment.dispose();profileApproval.dispose();auth.disposeAuth(); submissionWorkspace.dispose(); enrollmentAdmin.dispose();pilotWorkspace.dispose(); });

    return {
      currentLang, t, saveLanguage, loading, isSaving, currentView, overviewTab, activeTab, workspaceMode, familyPlayers, visibleStagingPlayers, coachRosterDisplay, mediaOriginAllowed, statsFamilyCards: submissionWorkspace.cards, navigateTab, changeWorkspace, pendingInvitation, invitationEntryStatus, dismissInvitePrompt, onboardingVideoResult, auth02Available:AUTH02_LEGAL_READ_ACCEPTED, guardianService, registration:markRaw(registration), guardianInvitation:markRaw(guardianInvitation), searchQuery,
      selectedPlayer, players, sessions, profileHistoryLoading, profileHistoryError, drillVideos, coachRoster, coachRosterLoading, coachRosterError, selectCoachRosterPlayer, openAuthorizedPlayerVideos, openFamilyPlayerProfile, openManagedPlayerProfile, leavePlayerProfile, canEditPlayerPhoto: avatarManager.canEdit, avatarManager,
      formatImgUrl, triggerPrintReport,
      ...auth, signInAndLoad, signOutAndClear,
      ...coach, ...analytics, ...playerFeature, ...sessionFeature, ...videoFeature, ...csvFeature,
      ...arAnalyzer,
      selectPlayer: player => {
        if (workspaceMode.value === 'coach') return selectCoachRosterPlayer(player);
        if (workspaceMode.value === 'family') return openFamilyPlayerProfile(player);
       if (isManagedWorkspace.value) return openManagedPlayerProfile(player);
      },
      // Passing the original refs (not Vue-unwrapped copies) maintains DOM/video ownership.
      loginController: markRaw(auth),
       pilotController:markRaw(pilotWorkspace),
      submissionController: markRaw(submissionWorkspace),
      enrollmentAdminController: markRaw(enrollmentAdmin),
      privateMediaController: markRaw(privateMedia), videoSection, videoSectionBusy, changeVideoSection, publicationPanel, isVideoLibrary, videoModeration,
      videos:markRaw(videos),videoDestinations,videoRoster,batchPage,batchAllowed,changeVideoStaff,changeVideoReview,changeVideoTeamView,
      reviewScope,reviewQueue:markRaw(reviewQueue),actionCenterItems,actionCenterStatus,openActionCenter,
      statsBoardController: markRaw(statsBoard), parentRecentUpdates: markRaw(parentRecentUpdates), performancePlayers, performanceTeams, refreshPerformanceHistory,
      athleteV1Enabled: ATHLETE_V1_ENABLED, athleteHistoryController: markRaw(athleteHistory),
      additionalEnrollmentController: markRaw(additionalEnrollment), profileApprovalController: markRaw(profileApproval),
      openFamilyHistory, familyGuardianTeams, selectedPlayerApprovalTeams, profileApprovalTeamId, selectProfileApprovalTeam,
       avatarController: markRaw(avatarManager),
      managedRosterController: markRaw(managedRoster), managedStaffController: markRaw(managedStaff),
      clubAdminController: markRaw(clubAdmin), managedClubName,
      platformAdminController: markRaw(platformAdmin), reconcilePlatformContext,
      managedTeamSection, managedStaffScopeLabel, openManagedSection, openManagedPhotos, openInviteForTeam,
      switchManagerToClubAdminStaff, refreshManagedContext, photoDirectoryOpen,
      workspaceOptions, isManagedWorkspace,
      changeManagedOrganization, changeManagedTeam, retryManagedRoster, loadMoreManagedRoster,
      coachOrganizations, coachTeams, coachOrganizationId, coachTeamId, coachTeamCount,
      changeCoachOrganization, changeCoachTeam, ordinaryOrganizations, ordinaryTeams, clubhouseMediaTeams, clubhouseScopeKey,
      analyzerController: markRaw(arAnalyzer)
    };
  }
}).mount('#app');
