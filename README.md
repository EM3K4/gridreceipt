# GridReceipt

GridReceipt is a community-powered electricity reliability intelligence platform helping households and businesses understand, report, and track electricity reliability in their areas, starting in Nigeria. **Making electricity reliability measurable.**

## Stack

- React, TypeScript, Vite, Tailwind CSS, and Framer Motion
- Supabase Auth, PostgreSQL, and Row Level Security
- Leaflet and OpenStreetMap
- Vite PWA manifest and service worker
- IndexedDB and Cloudflare Pages are planned; offline sync is not implemented yet

## Run locally

1. Install Node.js 22.12+ and npm.
2. Run `npm install`.
3. Copy `.env.example` to `.env.local` and fill in the Supabase project URL and public publishable key. Legacy anon keys are accepted for compatibility. Never put secrets or a service-role key in a `VITE_` variable.
4. In Supabase Auth URL configuration, allow the local Vite origin and each production origin for email confirmation and OAuth redirects.
5. Run `npm run dev` and open the local URL printed by Vite.
6. Run `npm test` for frontend foundation tests and `npm run build` for a production build. Use `npm run preview` to preview `dist/`.

## Authentication and profile setup

The app supports six-digit email codes (separate **Sign in** and **Create account** paths), email/password sign-in as a temporary fallback, persistent SDK-managed sessions, automatic token refresh, sign-out, and a protected authenticated workspace. Missing profiles are created after an authenticated session exists because the deployed database has no auth-user profile trigger.

**Email code.** The person enters an email address and receives a 6-digit code. The code expires after 600 seconds, a new one can be requested after 60 seconds, and five wrong entries require a new code. Sign in requests a code with `shouldCreateUser: false`, so an unknown address is refused and never silently creates an account. Create account requests it with `shouldCreateUser: true`; if that address already has an account it signs into the same account and profile, and nothing is duplicated. The purpose is kept with the challenge across resend, verification and reload. Because sign-in refuses unknown addresses, it reveals whether an address is registered. Rules live in `src/lib/emailOtp.ts`; the Supabase calls are wrapped in `src/lib/authActions.ts`.

**Password fallback.** Existing password accounts keep working unchanged. A password sign-up that needs email confirmation opens the same code screen. It is temporary and can be removed once email codes are the only method.

**Google sign-in (disabled by default).** The code is present but the button stays hidden until `VITE_AUTH_GOOGLE_ENABLED=true` is set at build time. Do not enable it until the Google provider, credentials and redirect URLs are configured in Supabase (see `docs/auth-email-otp-google.md`).

**Email delivery is not verified by the repository.** Codes only arrive if the Supabase project has custom SMTP and a confirmation or magic-link template that includes `{{ .Token }}`. Neither can be checked from code or tests here.

See `docs/auth-email-otp-google.md` for the dashboard checklist, account-linking notes and the manual test matrix.

Onboarding inserts only `id` and `display_name`. PostgreSQL supplies `account_type = 'household'` by default. The client neither sends nor updates `account_type`; the profile screen treats it as read-only. Choosing the business onboarding path expresses intent only. The choice is not stored or submitted as an activation request. A trusted server-side process must assign `business` before business-impact access is enabled.

Only the public project URL and publishable/legacy anon key are used in the browser. The client never bypasses RLS. Client-side role guards avoid unnecessary business-impact queries, but database policies enforce authorization.

## Authenticated data

The signed-in workspace reads:

- Shared rows from the public `areas` directory.
- The user's own `electricity_events` and `expenses`, filtered to the signed-in ID and protected by RLS.
- `business_impact` only when the database profile says `account_type = 'business'`; RLS independently enforces that access.

The authenticated report form inserts an outage into the signed-in user's own `electricity_events` record. It does not collect or display precise coordinates. It uses the database's default `reported_at`, separate from the supplied `started_at`.

The deployed schema has no area-level reliability aggregate, so the authenticated experience shows no community reliability score, live outage state, or inferred supply availability. Areas are displayed as directory references; no reliability class is guessed from isolated PulseCheck responses. Expenses are displayed per currency, never combined across different currencies. Community activity and private individual records are kept separate.

**PulseCheck check-ins.** The dashboard's PulseCheck card asks the person to save their area (only the area goes into `user_locations`, never coordinates). It then joins them to the current hourly check-in for that area through `pulsecheck_join_current_checkin` (migration `20261218150000_pulsecheck_checkin.sql`). That function creates one shared prompt per area and hour, gives each person one delivered assignment, refuses areas the person hasn't saved, and never reopens a closed prompt. Answers (`electricity_available`, `no_electricity`, `unsure`) are inserted under the existing RLS policy, which allows one answer per assignment, only inside the prompt window and only by the assignee. A person can read only their own answers. Until that migration is applied, the card shows that check-ins aren't switched on. Database coverage is in `supabase/tests/pulsecheck_checkin.test.sql`.

**PulseCheck notifications.** People can opt in on the PulseCheck card to be notified when each hourly check-in opens (free Web Push; on iPhone only from the Home Screen app). An Edge Function, `supabase/functions/pulsecheck-notify`, sends them hourly from Supabase Cron, skipping quiet hours and anyone who has already answered. Setup steps, including keys and secrets, are in [docs/pulsecheck-notifications.md](docs/pulsecheck-notifications.md). The opt-in stays hidden until `VITE_VAPID_PUBLIC_KEY` is set.

**Energy expenses.** "Add expense" on the dashboard records a category, amount, currency, payment time and optional note in the signed-in user's own `expenses`, optionally linked to one of their outages. The Activity page can permanently delete an expense after a confirmation. Editing an expense is not implemented; delete it and add it again. The form refuses future payment times and long notes itself, because the database does not. Rules live in `src/lib/expenseReport.ts`; database coverage is in `supabase/tests/expenses_write.test.sql`.

Business-impact creation, trusted business activation, offline IndexedDB persistence/synchronization, and community-level reliability aggregation are not implemented. No fake auth or backend behavior is used.

## Demonstration preview

The sign-in page has an explicit **Explore the demonstration** entry point. It is isolated from the authenticated workspace and uses only fixtures in `src/data/demo.ts`. Sample values and map states are labeled as demonstration data and are never written to Supabase or shown as live values.

## Repository layout

- `src/components/` — authentication, onboarding, app shell, dashboard, maps, and report forms
- `src/hooks/` — authenticated dashboard data loading
- `src/lib/` — Supabase client, session state, profile helpers, and database queries
- `src/data/demo.ts` — isolated layout-only sample values
- `public/` — PWA icons
- `supabase/config.jsonc` — local Supabase CLI configuration
- `supabase/migrations/` — ordered SQL migration history
- `supabase/tests/` — pgTAP database access and integrity tests

## Database and RLS

The hosted project reference is `jfjkvrfvwziwprdhxxhh`. Its schema was inspected read-only during this frontend phase. It contains nine public tables: `profiles`, `areas`, `user_locations`, `electricity_events`, `expenses`, `business_impact`, `pulsecheck_prompts`, `pulsecheck_assignments`, and `pulsecheck_responses`. All nine have RLS enabled. The existing initial migration represents this deployed foundation; do not reapply it. This frontend task did not apply SQL, add migrations, or change the remote schema.

Important database decisions:

- Only `areas` is available to anonymous reads. Profiles, locations, outages, expenses, business-impact records, assignments, prompts, and responses are private according to their policies.
- Profiles are owner-scoped. The authenticated role can insert `id`, `display_name`, and `avatar_url`; `account_type` defaults to `household`. Authenticated clients cannot insert or update the account type.
- Business-impact insert/update policies require the user's profile to have the trusted `business` account type. A household user cannot grant that access in the browser.
- Outages are one record with `started_at` and nullable `restored_at`. The server supplies `reported_at`, the report-submission time.
- PulseCheck responses are snapshots with separate observation/submission times. Offline submissions are constrained by delivery, ownership, cancellation, and original observation window rules.
- No private user coordinates are queried for the map or included in public views.

`supabase/tests/initial_schema_rls.test.sql` includes database tests for anonymous private-data denial, household business-impact denial, owner isolation, outage lifecycle, and PulseCheck workflows. Run all of the database tests with `bash scripts/test-database.sh` (needs Docker; use Git Bash on Windows). It applies every migration to a disposable container with no network, so it never touches your local Supabase data. Don't use `npx supabase db reset` for this: it erases the local database. Pull requests run the same script, plus the type check, unit tests and build, in `.github/workflows/checks.yml`. This project was not modified remotely in this phase.

### Migration workflow

The repository uses the checked-in Supabase CLI `config.jsonc` format. CLI v3.4+ initializes new projects with JSONC; retain the current configuration format unless intentionally migrating it. Create each future schema change as a new timestamped migration with `npx supabase migration new <descriptive_name>`. Review the SQL and pgTAP tests, run them locally, commit the migration and tests together, and use an explicit remote dry run before any separately approved deployment. Never edit a migration that has already been applied to a shared database.

## Maps and PWA

OpenStreetMap tiles are attributed in the UI and require network access. Markers use only public area centroids; user locations are not queried or displayed. The PWA plugin generates a manifest and precached app shell. IndexedDB-based report storage, tile caching, and offline synchronization are future work.
