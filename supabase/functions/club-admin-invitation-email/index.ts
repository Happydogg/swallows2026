// Staging initial Club Admin invitation delivery. Same verified sender and caller-JWT pattern as guardian invitations.
import { createClubAdminEmailHandler } from '../_shared/invitation-email.mjs';
function required(name: string): string {
 const value=Deno.env.get(name);
 if(!value)throw new Error('Required invite service configuration missing');
 return value;
}
Deno.serve(createClubAdminEmailHandler({
 supabaseUrl:required('SUPABASE_URL'),
 publishableKey:required('SDL_INVITE_PUBLISHABLE_KEY'),
 mailApiKey:required('SDL_INVITE_EMAIL_API_KEY'),
 from:required('SDL_INVITE_FROM'),
 appUrl:'https://sdl004-staff.sdl-ux-preview.pages.dev/',
 allowedOrigins:required('SDL_INVITE_ALLOWED_ORIGINS').split(',').map(s=>s.trim()).filter(Boolean)
}));
