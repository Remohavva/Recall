# Recall — independent edition

This is a portable single-owner web application. It uses no ChatGPT service at runtime: the dashboard, authentication, database, scheduling, internet discovery, AI verification and browser notifications are independent. The original Recall UI is preserved. A small Node.js backend is shared by both deployment targets rather than introducing a new frontend framework.

## Choose your mode

| Component | Own cloud accounts | Own computer |
|---|---|---|
| UI/API | Vercel Node.js functions | Node.js HTTP server (or Docker) |
| Data | Supabase PostgreSQL | Node SQLite, persistent file |
| Scheduler | Supabase Cron + pg_net | Node process every minute |
| AI | Gemini API | Gemini or Ollama |
| Search | Brave API / permitted RSS | Brave, RSS, or your own SearXNG |
| Notifications | Browser Web Push | Browser Web Push |
| Access | Personal app password, signed cookie | Same |

Cloud and local databases are separate by default. Import the same backup into the deployment you choose as primary. If you use both independently, new records will not sync. Alternatively set STORE=supabase on the local server with the same Supabase credentials and set DISABLE_LOCAL_WORKER=true so the Vercel/Supabase scheduler remains the only researcher. Keep credentials server-side; don't expose the local app publicly.

## A. Run on your PC (Windows or other OS)

1. Install Node.js 22.13+ (24 recommended), and open the extracted project in VS Code.
2. In PowerShell:

   ```powershell
   npm install
   Copy-Item .env.example .env
   npm run keys
   ```

   Paste the generated APP_PASSWORD, SESSION_SECRET, WORKER_SECRET, VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY values in your **local** .env. Keep the same key values after restarting. Set VAPID_SUBJECT to your contact mailto: address. Never share the secrets in a chat, commit, or screenshot. The generated app password is the sign-in password.

3. For Gemini, create a key in your own Google AI Studio account, choose an available suitable free-tier model and set GEMINI_API_KEY and GEMINI_MODEL. No paid model or automatic billing fallback is used. The dashboard accepts manual reminders without AI. To use a local model, install Ollama and download a model that supports JSON responses; then set AI_PROVIDER=ollama, OLLAMA_MODEL to that installed model, and OLLAMA_URL=http://localhost:11434. Local Ollama needs sufficient RAM and CPU/GPU. With Docker Desktop, use http://host.docker.internal:11434 (or an appropriate reachable container host).

4. For broad web search, optionally create a Brave Search API key and set BRAVE_SEARCH_API_KEY, or set SEARXNG_URL to your own SearXNG server with its JSON format enabled. The application does not provision either service. ENABLE_NEWS_RSS=true enables a best-effort Google News RSS discovery fallback. Only accessible original pages can trigger verified matches; opaque RSS links, blocked sites and search snippets alone do not. You can add an explicit official source URL even without general search credentials.

5. Run:

   ```powershell
   npm start
   ```

6. Open http://localhost:3000, sign in, navigate to Settings → Import data, and choose migration-backup.json. This private snapshot includes your existing tracker and check history. Import is idempotent by IDs; it queues trackers for fresh checks.
7. Settings → Enable activates Web Push on a supported browser. On localhost, supported desktop browsers can use secure-context service workers. Remote devices require HTTPS; don't open this app to the internet over plain HTTP or forward the port without a proper secured reverse proxy.
8. Keep this process running. If the PC sleeps, is shut down, or loses Internet, timed reminders/research stop until it resumes.

### Docker option
Set up .env as above and run `docker compose up -d --build` (requires Docker Compose). The named volume persists SQLite. The Compose port is restricted to loopback by default. Stop with `docker compose down` (do not add -v unless you intentionally want to remove data). Start on a trusted host with a properly configured HTTPS reverse proxy if phone access is needed.

## B. Cloud setup: your own Vercel and Supabase accounts

1. Create a private GitHub repository and push the **code only**. Keep .env, database files and migration-backup.json OUT of Git. .gitignore already excludes them. No ChatGPT Site repository identity is included.
2. Create a Supabase project on the Free plan in your own account. In SQL Editor execute supabase/schema.sql. Copy the project URL and service_role/server secret key into your private environment; never expose the key to the browser. The schema enables RLS, removes anon/authenticated permissions and only allows the privileged backend to read/write the single-owner document.
3. Create a Vercel project, import the private Git repository, choose **Other** / no framework preset, and confirm the supplied vercel.json build and output settings. In Vercel Settings → Environment Variables set STORE=supabase, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, APP_PASSWORD, SESSION_SECRET, WORKER_SECRET, GEMINI_API_KEY and GEMINI_MODEL as applicable, plus search and VAPID settings from .env.example. Do not use the public/anon key for SUPABASE_SERVICE_ROLE_KEY.
4. Deploy. Open the Vercel HTTPS URL. Sign in using your app password, and test a new scheduled reminder and import migration-backup.json in Settings.
5. In Supabase SQL Editor, use supabase/cron.sql after replacing the two placeholders with the deployed Vercel origin and WORKER_SECRET. The worker secret is stored in your Supabase Vault, not source control. This creates a minute-level scheduled HTTP call; it processes scheduled reminders and at most one eligible tracker each invocation. Check the Supabase Cron job history and the Recall check history. A successful cron SQL run means HTTP was queued, so inspect the HTTP response / app history as well to confirm the Vercel function actually succeeded.
6. Register browser push on each device. PWA install support depends on the browser/OS; use Add to Home Screen when available. iOS Web Push requires a supported installed Home Screen app.
7. Run an explicit test with a future timed reminder and a real tracker on the deployed service. Only after both are confirmed, disable the old Recall hourly automation and stop using its Site. Do not delete or unpublish the original until your data and notifications are verified.

## Cost controls and limitations

- Target: no monthly spend within free allowances. Verify current plans/quota in your own account. Vercel personal usage and Supabase free project limits or inactivity pausing can affect availability. Supabase cron status and Vercel execution limits are not delivery guarantees.
- Brave Search has historically offered monthly credits; current pricing/eligibility can change or require a payment method. Set provider-side spending controls; do not enable auto-recharge. The defaults cap discovery requests at 20/day and 800/month; these are per-app counters, not a billing guarantee. AI calls default to 20/day; no paid search grounding is enabled. Use only a model explicitly covered by your own plan.
- Search and source-fetching are best-effort. No broad access to private social posts, paywalls, CAPTCHAs or blocked websites. Only research permitted public sources. Some websites require browser-side JavaScript and will not yield usable text. RSS fallback is not a full search engine. Set a credible source URL and/or configure a search provider.
- Source evidence must be an exact quote from retrieved text before alerts are allowed. AI can still misinterpret dates and context; inspect original links for urgent decisions. Dedupe uses the generated event key and tracker ID. Similar events described with a different event key may produce duplicate alerts.
- No guarantee of instant alerts. Cloud scheduler runs every minute but each tracker is limited by selected interval, due queue, retries, quotas and service health. Local process cannot run while the machine is off. Web Push requires valid VAPID keys, HTTPS or localhost, browser permission and a supported push endpoint.
- This version deliberately uses a server-verified single-owner password rather than Supabase Auth and a versioned JSONB state row rather than many relational tables. It is designed for personal low-volume use, not multi-user public deployment. The SQLite and Supabase adapters share the same logical state; CAS guards against overwriting simultaneous edits. Checks retain the newest 500.
- Local search and model services are not included in the ZIP; you install/configure them separately. The web-push dependency is installed via npm. No secret keys are included.

## Testing
Run `npm test`. Seven tests cover recurrence and due alerts, deduplication, import, optimistic concurrency, evidence matching, private-IP filtering, auth/CSRF, background worker and the Supabase REST adapter with a mocked API. Localhost sign-in and restoration of the actual backup were tested against the independent SQLite server. Production Supabase/Vercel, Gemini/Ollama, search and real Web Push deliveries still require testing in your accounts. Node and frontend syntax checks and a static build were completed.

## Key official setup docs
- Vercel Node functions: https://vercel.com/docs/functions/runtimes/node-js
- Supabase Cron: https://supabase.com/docs/guides/cron
- Supabase pg_net: https://supabase.com/docs/guides/database/extensions/pg_net
- Gemini API: https://ai.google.dev/gemini-api/docs
- Brave Search pricing: https://api-dashboard.search.brave.com/documentation/pricing
- Web Push: https://github.com/web-push-libs/web-push
