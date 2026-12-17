// Candidate Edge Function entrypoint. Package with invitation-email.mjs
// only after the migration, Auth, SMTP, privacy and synthetic acceptance gates.
import { createInviteEmailHandler } from './invitation-email.mjs';
function required(name: string): string {
 const value=Deno.env.get(name);
 if(!value)throw new Error('Required invite service configuration missing');
 return value;
}
Deno.serve(createInviteEmailHandler({
 supabaseUrl:required('SUPABASE_URL'),
 publishableKey:required('SDL_INVITE_PUBLISHABLE_KEY'),
 mailApiKey:required('SDL_INVITE_EMAIL_API_KEY'),
 from:required('SDL_INVITE_FROM'),
 appUrl:required('SDL_INVITE_APP_URL'),
 allowedOrigins:required('SDL_INVITE_ALLOWED_ORIGINS').split(',').map(s=>s.trim()).filter(Boolean)
}));
