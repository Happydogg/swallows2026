// Prepared staging target only. Never provision a bucket or deploy automatically.
import { bindings, defineConfig } from 'cf/config';
import {deploymentBaseline,mediaFlagBindings,preservedObservability} from './deploymentPreservation.mjs';
const baseline=deploymentBaseline();
const observability=preservedObservability(baseline);
export default defineConfig({
  accountId: '702be60427145f59fa040e5250602bd7',
  worker: {
    name: 'sdl-r2-staging-gate',
    entrypoint: './index.mjs',
    compatibilityDate: '2026-11-16',
    workersDev: true,
    previewUrls: false,
    compatibilityFlags: [],
    logpush: false,
    tailConsumers: [],
    // Leave domains/triggers/routes UNSET: preserve existing unmanaged routes.
    env: {
      MEDIA_BUCKET: bindings.r2({ name: 'sdl-media-staging' }),
      SUPABASE_URL: bindings.json('https://wvurolqbjhuckkkjiiiv.supabase.co'),
      SUPABASE_PUBLISHABLE_KEY: bindings.secret(),
      SUPABASE_SECRET_KEY: bindings.secret(),
      SUBMISSIONS_ENABLED: bindings.json('false'),
      ...Object.fromEntries(Object.entries(mediaFlagBindings(baseline))
        .map(([name,binding])=>[name,bindings.json(binding.value)]))
    },
    // Local build without a baseline is NOT release-ready. Never opt into tracing.
    ...(observability==null?{}:{observability})
  }
});
