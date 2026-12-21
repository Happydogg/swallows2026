// GEM-SDL-UX-004B-01: Additional Club Enrollment (Guardian + Independent Destination Club Admin)
// and separate Transfer workflow controller. Never merges additional enrollment with transfer semantics.
import { ATHLETE_V1_ENABLED } from '../js/config.js';
import { createAthleteEnrollmentService } from '../js/athleteEnrollmentService.js';

export function useAdditionalEnrollment({
  auth,
  enabled = ATHLETE_V1_ENABLED,
  service = null,
  onEnrollmentApproved = () => {},
  onTransferCompleted = () => {},
  onUnauthorized = null,
  onForbidden = null
} = {}) {
  const isEnabled = Vue.computed(() => Boolean(Vue.unref(enabled)));
  const api = service || createAthleteEnrollmentService({ auth, athleteV1Enabled: () => isEnabled.value });

  // Guardian: Join Additional Club (preserves source club, assignments, and consent)
  const requestForm = Vue.ref({
    sourcePlayerId: '',
    sourceTeamId: '',
    destinationTeamId: '',
    preferredName: ''
  });
  const issuedRequestId = Vue.ref('');
  const issuedRequestMeta = Vue.ref(null);
  const guardianBusy = Vue.ref(false);
  const guardianError = Vue.ref('');
  const guardianNotice = Vue.ref('');

  // Independent Destination Club Admin: Review & Approve Additional Club Enrollment
  const reviewInputId = Vue.ref('');
  const reviewPreview = Vue.ref(null);
  const approvalForm = Vue.ref({ jersey: '', reason: '' });
  const approvedPlayerId = Vue.ref('');
  const adminBusy = Vue.ref(false);
  const adminError = Vue.ref('');
  const adminNotice = Vue.ref('');

  // Separate Transfer Workflow (same-club move or cross-club transfer closing source enrollment)
  const transferForm = Vue.ref({ playerId: '', fromTeamId: '', toTeamId: '', reason: '' });
  const transferRequestId = Vue.ref('');
  const transferApprovalForm = Vue.ref({ requestId: '', asRole: 'guardian', jersey: '', reason: '' });
  const transferCompleted = Vue.ref(null);
  const transferBusy = Vue.ref(false);
  const transferError = Vue.ref('');
  const transferNotice = Vue.ref('');

  let epoch = 0;
  let activeAbort = null;

  function reset() {
    epoch++;
    activeAbort?.abort();
    activeAbort = null;
    requestForm.value = { sourcePlayerId: '', sourceTeamId: '', destinationTeamId: '', preferredName: '' };
    issuedRequestId.value = '';
    issuedRequestMeta.value = null;
    guardianBusy.value = false;
    guardianError.value = '';
    guardianNotice.value = '';
    reviewInputId.value = '';
    reviewPreview.value = null;
    approvalForm.value = { jersey: '', reason: '' };
    approvedPlayerId.value = '';
    adminBusy.value = false;
    adminError.value = '';
    adminNotice.value = '';
    transferForm.value = { playerId: '', fromTeamId: '', toTeamId: '', reason: '' };
    transferRequestId.value = '';
    transferApprovalForm.value = { requestId: '', asRole: 'guardian', jersey: '', reason: '' };
    transferCompleted.value = null;
    transferBusy.value = false;
    transferError.value = '';
    transferNotice.value = '';
  }

  function handleAccessError(cause) {
    if (cause.status === 401) {
      reset();
      onUnauthorized?.(cause);
      return true;
    }
    if (cause.status === 403) {
      reviewPreview.value = null;
      issuedRequestId.value = '';
      onForbidden?.(cause);
      return true;
    }
    return false;
  }

  async function runScoped(busyRef, errRef, noticeRef, work) {
    if (!isEnabled.value || busyRef.value || auth?.authError?.value) return null;
    const identity = auth?.captureIdentity?.();
    const rev = ++epoch;
    activeAbort?.abort();
    const controller = new AbortController();
    activeAbort = controller;
    const isCurrent = () =>
      rev === epoch &&
      activeAbort === controller &&
      (!identity || auth.isCurrentIdentity(identity));

    busyRef.value = true;
    errRef.value = '';
    noticeRef.value = '';
    try {
      const result = await work(controller.signal);
      if (!isCurrent()) return null;
      return result;
    } catch (cause) {
      if (!isCurrent() || cause?.name === 'AbortError') return null;
      handleAccessError(cause);
      errRef.value = cause.message || 'Operation could not be completed.';
      return null;
    } finally {
      if (activeAbort === controller) {
        activeAbort = null;
        busyRef.value = false;
      }
    }
  }

  async function createAdditionalClubRequest() {
    const form = { ...requestForm.value };
    const reqId = await runScoped(guardianBusy, guardianError, guardianNotice, signal =>
      api.requestAdditionalClub({
        sourcePlayerId: form.sourcePlayerId,
        sourceTeamId: form.sourceTeamId,
        destinationTeamId: form.destinationTeamId,
        preferredName: form.preferredName,
        signal
      })
    );
    if (!reqId) return false;
    issuedRequestId.value = reqId;
    issuedRequestMeta.value = {
      destinationTeamId: form.destinationTeamId,
      preferredName: form.preferredName.trim()
    };
    guardianNotice.value = 'Private additional-club request created (valid 7 days). Share this request ID only with the destination Club Admin. Your existing club memberships and consent stay active.';
    return true;
  }

  async function revokeAdditionalClubRequest(requestId = issuedRequestId.value) {
    if (!requestId) return false;
    const ok = await runScoped(guardianBusy, guardianError, guardianNotice, signal =>
      api.revokeAdditionalClub({ requestId, signal })
    );
    if (!ok) return false;
    if (issuedRequestId.value === requestId) {
      issuedRequestId.value = '';
      issuedRequestMeta.value = null;
    }
    guardianNotice.value = 'Additional-club enrollment request revoked. Existing club memberships are unchanged.';
    return true;
  }

  async function copyIssuedRequestId() {
    if (!issuedRequestId.value) return false;
    try {
      await navigator.clipboard.writeText(issuedRequestId.value);
      guardianNotice.value = 'Private request ID copied. Share it directly with the destination Club Admin.';
      return true;
    } catch {
      guardianNotice.value = 'Copy the private request ID manually to share with the destination Club Admin.';
      return false;
    }
  }

  async function reviewAdditionalClubRequest(requestId = reviewInputId.value) {
    reviewPreview.value = null;
    approvedPlayerId.value = '';
    const preview = await runScoped(adminBusy, adminError, adminNotice, signal =>
      api.reviewAdditionalClub({ requestId, signal })
    );
    if (!preview) return false;
    reviewPreview.value = preview;
    approvalForm.value = { jersey: '', reason: '' };
    adminNotice.value = 'Request verified. Confirm the destination team jersey and audit reason to enroll this existing athlete.';
    return true;
  }

  async function approveAdditionalClubRequest() {
    const preview = reviewPreview.value;
    if (!preview?.request_id) return false;
    const form = { ...approvalForm.value };
    const playerId = await runScoped(adminBusy, adminError, adminNotice, signal =>
      api.approveAdditionalClub({
        requestId: preview.request_id,
        jersey: form.jersey,
        reason: form.reason,
        signal
      })
    );
    if (!playerId) return false;
    approvedPlayerId.value = playerId;
    reviewPreview.value = null;
    reviewInputId.value = '';
    approvalForm.value = { jersey: '', reason: '' };
    adminNotice.value = 'Athlete enrolled in your club with an independent player profile and fresh consent scope. Existing source-club memberships remain active.';
    onEnrollmentApproved({ playerId, teamId: preview.team_id });
    return true;
  }

  async function submitTransferRequest() {
    const form = { ...transferForm.value };
    const reqId = await runScoped(transferBusy, transferError, transferNotice, signal =>
      api.requestTransfer({
        playerId: form.playerId,
        fromTeamId: form.fromTeamId,
        toTeamId: form.toTeamId,
        reason: form.reason,
        signal
      })
    );
    if (!reqId) return false;
    transferRequestId.value = reqId;
    transferNotice.value = 'Transfer request created. Cross-club transfers close source enrollment only after required approvals; same-club transfers move team assignment and start fresh team profile review.';
    return true;
  }

  async function copyTransferRequestId() {
    if (!transferRequestId.value) return false;
    try {
      await navigator.clipboard.writeText(transferRequestId.value);
      transferNotice.value = 'Transfer request ID copied.';
      return true;
    } catch {
      transferNotice.value = 'Copy the transfer request ID manually to share with the approving party.';
      return false;
    }
  }

  async function submitTransferApproval() {
    const form = { ...transferApprovalForm.value };
    const completed = await runScoped(transferBusy, transferError, transferNotice, signal =>
      api.approveTransfer({
        requestId: form.requestId,
        asRole: form.asRole,
        jersey: form.jersey || null,
        reason: form.reason,
        signal
      })
    );
    if (completed === null) return false;
    transferCompleted.value = Boolean(completed);
    transferNotice.value = completed
      ? 'Transfer completed. Historical provenance is preserved.'
      : 'Transfer approval recorded. Awaiting the other required party before movement completes.';
    if (completed) onTransferCompleted({ requestId: form.requestId });
    return true;
  }

  function dispose() {
    reset();
  }

  if (typeof Vue.getCurrentInstance === 'function' ? Vue.getCurrentInstance() : true) {
    Vue.onUnmounted(dispose);
  }

  return {
    enabled: isEnabled,
    // Guardian Additional Club
    requestForm,
    issuedRequestId,
    issuedRequestMeta,
    guardianBusy,
    guardianError,
    guardianNotice,
    createAdditionalClubRequest,
    revokeAdditionalClubRequest,
    copyIssuedRequestId,
    // Destination Club Admin Additional Club
    reviewInputId,
    reviewPreview,
    approvalForm,
    approvedPlayerId,
    adminBusy,
    adminError,
    adminNotice,
    reviewAdditionalClubRequest,
    approveAdditionalClubRequest,
    // Separate Transfers
    transferForm,
    transferRequestId,
    transferApprovalForm,
    transferCompleted,
    transferBusy,
    transferError,
    transferNotice,
    submitTransferRequest,
    copyTransferRequestId,
    submitTransferApproval,
    // Lifecycle
    reset,
    dispose
  };
}
