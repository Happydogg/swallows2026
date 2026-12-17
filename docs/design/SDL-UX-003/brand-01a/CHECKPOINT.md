# SDL-UX-003-BRAND-01A | Design foundation checkpoint

Date: 2026-12-17. Owner authorized bounded frontend implementation in isolation, not release deployment. This batch is a review candidate, not a completed rebrand.

## Verified baseline (GitHub and Cloudflare reads)

| Site | Tracked branch | Canonical source SHA | Successful deployment ID |
| --- | --- | --- | --- |
| sdl-staging | sdl-staging | 55278f2f5419d721a949ee90e0b3f932ad2c291e | d9a26738-5973-47fa-a385-e1097f5c5b74 |
| sdl-ux-live | task/sdl-005-batch-01-ux-live | 55278f2f5419d721a949ee90e0b3f932ad2c291e | 7e0cc431-d64d-4a03-986a-a66632873d68 |
| sdl-ux-preview | feature/SDL-UX-002-login-redesign | 4590f86c458cacc461f45a8e62aeeda470e8646e | 67e0150c-7988-4104-b7ce-a37edc045eef |

All three tracked branch heads match the stated deployments. Pages Git integration has production-branch automatic deployment enabled, preview deployments disabled for all three. Use 55278f2 as the initial branch parent, not older preview. Do not push to any of the above release branches. Open draft PRs #23 (Videos, overlaps index/app/translations/private media), #21 (P0/P1, overlaps index/app/action and media), #7 (RBAC), #11 (staff contract); #20 and #6 also remain open. Reconcile before eventual integration; do not merge or close them here. No current branch-specific full overlap review beyond named PR file lists. VisionSpeed and scientific work are out of scope.

## Visual reference provenance

Retrieved original visible pixels using the project Library image viewer, not the historical archive: image-gen-1.png (1254x1254 logo: navy notebook, three binding rings, red baseball seam, green field/white stripe, golden bookmark and two-color wordmark) and image-gen-2.png (mobile Home/Team/Me concept: white surfaces, deep navy headers, green accents, five destinations). The raw-byte materialization path failed. SVG assets are manual visual recreations with outlined approximate Inter lettering; they are NOT the original artwork or an exact trace. Owner review required before adoption. Exact source PNG or original SVG should be reattached/exported for pixel fidelity. Chinese public name 场边日记 remains provisional; do not silently replace existing Traditional Chinese locale wording. Preserve approved logo motif, do not introduce new logo or trademark assertions.

## Confirmed source inventory (initial pass, not exhaustive repository audit)

- index.html L6 page title, L7 logo.png favicon, L146 member Home welcome; L65-85 legacy shared dark CSS tokens; inline Me L195-256 and hidden AppHeader. No manifest/service worker found in tree (logo.png only); do not introduce installation/PWA behavior here. Static exporter emits a staging 404 title (SDL staging), which can be reviewed separately.
- components/AppShell.js L52-53 desktop wordmark/image; L75-77 mobile wordmark/image. Existing verified role workspace selector, five destinations, sign-out; preserve emits and props.
- components/AppHeader.js L15-16 old logo alt/wordmark; currently mounted hidden, retain events. components/LoginLanding.js L32 accessible label, L41-42 desktop wordmark/image, L83-84 mobile wordmark/image; preserve invite/password/forms and handlers.
- js/translations.js L28/221/414 appTitle EN/ZH/JA. Preserve keys and locale persistence (`swallows_lang` in app.js L70/533) and internal config/package name. Do not globally replace team names.
- components/VideoPlayerHero.js L18 public brand text; restyle only at 01E. No interaction changes. Existing VideoLibrary, PrivateMediaPanel, consent/publication/shared panels and review queue remain intact.
- CoachHome, ParentHome, ManagedRoster, CoachTeamRoster, TeamOverview inspected. Existing scope/counts and actions must remain authorized. Home v1.1 three events and grouped Chouseisan responses are pending backend; no synthetic information in real views.
- StatsHub, AuthorizedStatsBoard, PerformanceWorkspace, PlayerProfile inspected. Preserve record forms, corrections, revisions, plots and permissions. Me is in index.html; preserve AvatarManager, preferences, verified scopes, collapsed tools and session actions.
- Existing frontend export allowlists index.html, logo.png, components, composables, js, utils and assets/demo-players. Supports js/html/png plus restricted synthetic demo SVG/JPEG, NOT general CSS or new brand SVG. Do not put tokens.css in exported roots prematurely. Future 01B needs narrowly reviewed static-asset allowlist changes and checks; no backend logic or permission change. Current files in this folder are intentionally outside static export.

## Batch 01A deliverables and design decisions

Opt-in scoped CSS .sd-theme, light/dark variants, semantic surface/text/control tokens, spacing, typography, focus, 44px controls, reduced motion. Brand approximations navy #073456, field #418B31, bookmark #FFB82D, stitch #BF4138; semantic green #286C29 for contrast. Colors are proposed approximations from visual reference, not an exact sampled color specification. No global Tailwind class substitutions; existing dark interfaces are preserved. Standalone preview uses fictional demo team/names, explicit sample labels, three event disclosures, response counts not player headcounts, coach roster/reviews/disabled quick stats example, Guardian linked player first and no invented progress. No networking or auth. Navigation illustration is intentionally nonfunctional. No mock data in app. No additional top-level tabs. Logo variants: symbol, stacked and horizontal for light/dark, app icon; PNG exports and browser screenshots provided in review package. SVG wordmark uses outlined font approximations, no font files distributed.

## Proposed file-level batches (not implemented)

01B: AppShell, LoginLanding, AppHeader, index.html metadata and member welcome, translations; narrow exporter asset allowlist and static safety tests. Review title/404/branding text, preserve internal IDs, locale storage, auth/role events. Keep explicit legacy dark styles until contrast verified per surface.
01C: CoachHome, ParentHome, ManagedRoster, TeamOverview, CoachTeamRoster, PlayerHeroCard, ActionCenter, index role mounting, presentation only. Calendar/Chouseisan via SDL-004 contract after verification; hide unavailable integrations, counts from existing authorized data. No roster matching, no player attendance headcount, no new RLS/RPC. Quick stats direct record navigation requires contract verification.
01D: StatsHub, AuthorizedStatsBoard, PerformanceWorkspace, PlayerProfile and existing chart presentation. No GameChanger/VisionSpeed/AI Coach feature implementation.
01E: VideoPlayerHero and other presentation surfaces only, Me inline and authorized settings components; preserve frozen Videos navigation, lifecycle, consent/download, playback controls, batch and photo management.
01F: authenticated role matrix, all five tabs and player profile; 320/390/768/desktop plus actual iOS/Android, localization, empty/loading/error/denied, permissions, photo directory, measurement corrections, private media regression; appropriate existing suites on reconciled release baseline. Owner acceptance separate from deployment.

## Actual QA

Local Chromium Playwright on the standalone self-contained preview (set_content because file URL navigation was blocked): 16/16 configurations (4 widths x 2 roles x 2 themes), no horizontal overflow, 44px or greater rendered button/summary heights, role switch visibility, event expand/collapse, loaded logo, no page errors or HTTP requests. 20/20 explicit semantic WCAG contrast pairs passed (4.5:1 for normal text, 3:1 control border/focus); not full application accessibility certification. Captured coach/guardian 390px light, coach 390px dark, coach 1365px light. Inspected logo bounding boxes and preview screenshots; corrected initial clipped font-dependent wordmark by outlining and missing separation on unavailable attendance. No authenticated or physical-device tests. Full application regression not run for design-only files (no runtime modifications); mandatory before release batch. See qa-results.json. No deployment or changes to existing runtime app, backend, domains, identifiers or active branches. No scheduler, integration, or real youth data introduced.

## Release/rollback and next action

Keep this batch in isolated draft PR. No release branch update or deployment. Rollback is simply not adopting the new folder; any future adoption must be separated by batch and revertable from the pinned baseline; verify release branch heads and deployment ID again at acceptance. Exact artwork needs source export or owner approval of recreation before shipping. Next: SDL-000 reconcile active branch ownership and accept 01A candidate; then 01B shell/login only with actual regression and role review. No separate approval needed for design-only work already authorized; release requires separate approval. Report status: approved direction, implemented isolated assets/tokens/preview, locally tested prototype, not staging-verified/owner-accepted as implementation/production-deployed.
