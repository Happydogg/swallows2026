// CONSENT-03 owner-approved viewing-only MVP. This gate is independent of AUTH-02.
// Do not enable until SDL-004 verifies effective consent, publication, viewing,
// withdrawal, and denies teammate downloads at every server entry point.
export const CLUBHOUSE_VIEW_BACKEND_ACCEPTED=false;
export const CLUBHOUSE_TEAM_DOWNLOADS=false;
export function requireClubhouseViewing(){if(!CLUBHOUSE_VIEW_BACKEND_ACCEPTED)throw Object.assign(new Error('Team viewing is unavailable pending backend verification.'),{status:503});}
export function denyTeamDownload(){throw Object.assign(new Error('Teammate downloads are not available in the MVP.'),{status:403});}
