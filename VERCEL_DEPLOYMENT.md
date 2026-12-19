# PaisaBasket on Vercel

- Production: https://paisabasket.vercel.app
- Latest deployment: https://paisabasket-ddhe5tfge-keshav10137-8438.vercel.app
- Deployment ID: `dpl_CBa5w7HmdRrvgm2a1o59Y34m4JC5` (READY)
- Project: `prj_U7xkgEuV7wwsGd73snx95o10K1Nx`
- Team: `team_68SH3i5VN5GkihpHvzQSncIG` (`keshav10137-8438`)
- Framework: Next.js; Node.js 24; `npm ci`; `npm run build`.
- Source: the reviewed local working tree, uploaded through the Vercel connector. This repository has no commit or Git remote, so automatic Git deployments are not configured.
- Source upload SHA-256: `6698d2deaffd3a4850348a0d0b843d18d96af2edfa478a99c585c2d71e5b3dfe`.

## Access and mobile installation

Vercel Authentication remains enabled, as requested. Visitors must authenticate with an authorized Vercel account before reaching the application. The browser check reached the Vercel login screen; authenticated production application flows were not exercised in that browser.

The mobile version is an installable web app served by the same deployment. After passing Vercel Authentication, visit `/install` for Android and iOS home-screen instructions. A web manifest, 192px/512px icons, maskable icon, and Apple touch icon are included. This is not an Android APK or an App Store release. Internet access is required; offline price caching and background push are not configured.

## Production integrations still needed

Local Supabase points to `127.0.0.1`. The connected Supabase account returned no hosted projects. Local environment files and credentials were excluded from the upload. Authentication, saved baskets, and merchant sessions therefore remain unconfigured on this deployment. Demo comparison works without these integrations and is labeled `Demo data — not verified live`.

In the Vercel project settings, add the hosted project's `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` to Production. Apply the repository's Supabase migrations to that hosted project, retaining RLS. See `SUPABASE_SETUP.md` and `MERCHANT_PILOT_SETUP.md` for authentication and merchant assignment.

Supabase Authentication → URL Configuration:

- Site URL: `https://paisabasket.vercel.app`
- Redirect URL: `https://paisabasket.vercel.app/auth/callback**`
- If the team alias is used: `https://paisabasket-keshav10137-8438.vercel.app/auth/callback**`

The `**` permits the callback's `next` query parameter. Email confirmation also requires the user to pass Vercel Authentication. Enable the Email provider and email confirmation for the hosted project.

For AI explanations, configure server-only `GROQ_API_KEY` and optional `GROQ_MODEL` in Vercel. No local secrets were copied. Without the key, the deterministic explanation fallback remains available. Redeploy after setting production variables; the public Supabase variables are embedded during the build.

Online payment is paused: the existing app-wide payee has no verified merchant binding and the prior Razorpay endpoint generated simulated orders. Payment entry points return 503 `PAYMENT_UNAVAILABLE`; no payment-provider deployment or transaction was performed.

## Verification

- 88 tests passed; lint passed; local production build passed.
- Vercel production build reached READY in about 53 seconds.
- Deployment protection was confirmed through the browser's Vercel login redirect.
- Runtime error log query found no entries during the initial deployment window; this is not a substitute for authenticated production testing.
