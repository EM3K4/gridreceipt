# GridReceipt

GridReceipt is a community-powered electricity reliability intelligence platform. This repository currently contains the project foundation only; application screens and runtime code have not been started.

## Approved architecture

- React, TypeScript and Vite for the client application
- Mobile-first Progressive Web App
- Supabase for PostgreSQL, authentication and Row Level Security
- Tailwind CSS for styling
- Framer Motion for motion
- IndexedDB for offline persistence and synchronization
- Leaflet with OpenStreetMap for maps
- Cloudflare Pages for deployment

Dependencies are intentionally not installed yet. Add them in a staged implementation when the relevant application work begins.

## Getting started

1. Install a current Node.js LTS release and npm.
2. Copy `.env.example` to `.env.local` and fill in the values for your own Supabase project.
3. Install dependencies after the initial app scaffold is approved and added.
4. Run the development and build scripts defined in `package.json` once it exists.

Never commit `.env.local`, real API keys, access tokens, service role keys, or other credentials. The browser app must use only the Supabase anon/publishable key; keep service role credentials in trusted server-side environments.

## Environment variables

See `.env.example` for the client-side variables planned for the Vite app. Vite exposes variables prefixed with `VITE_` to browser code, so only public values belong there. Do not add secrets to any `VITE_` variable.

## Repository layout

- `src/` — future React and TypeScript application source
- `public/` — future static assets and PWA metadata
- `docs/` — architecture and implementation notes as they are approved
- `.env.example` — placeholder-only environment variable template

## Architecture notes

- Keep the client mobile-first and resilient to intermittent connectivity.
- Persist queued reports and synchronization state in IndexedDB; define conflict and retry behavior before implementing sync.
- Enforce access and data policies in PostgreSQL with Supabase Row Level Security. Client-side checks are not an authorization boundary.
- Use Leaflet with OpenStreetMap and document tile attribution and any provider constraints when maps are implemented.
- Deploy the static Vite output to Cloudflare Pages after build configuration is established.

## Implementation scope

This foundation does not include UI, database schema, authentication flows, map screens, service workers, or deployment configuration. Those will be delivered in focused stages.

## Supabase development and migration workflow

The local Supabase CLI configuration is in `supabase/config.jsonc`, and ordered SQL migrations live in `supabase/migrations/`. The configured local project name is `GridReceipt`; the hosted Supabase project reference is `jfjkvrfvwziwprdhxxhh`.

The scaffold was generated with Supabase CLI 3.6.0, whose default format is JSONC. The CLI recognizes both `config.jsonc` and `config.toml`; validate the checked-in file locally with `npx supabase config validate`. This command does not contact the Supabase API. If a tool requires TOML, the CLI can convert formats with `npx supabase config convert --to toml` (conversion keeps a `.bak` copy, so review and clean up the backup deliberately).

Keep migrations synchronized through Git:

1. Create each schema change as a new, timestamped migration with `npx supabase migration new <descriptive_name>`; do not edit a migration after it has been applied to any shared database. Validate the local CLI configuration with `npx supabase config validate` after config changes.
2. Review the SQL before applying it. Use `npx supabase db reset` to rebuild the local database from committed migrations when a local Supabase stack is running.
3. Commit and share migration files before deploying them. After linking and authenticating the CLI to the intended hosted project, preview pending changes with `npx supabase db push --remote --dry-run`.
4. Apply to the hosted database only after review and explicit deployment approval, using `npx supabase db push --remote`. In CLI v3, database commands target the local database by default; `--remote` explicitly selects the linked hosted project.
5. Avoid making schema changes directly in the Dashboard. If an out-of-band change is necessary, reconcile it into a reviewed migration before proceeding so Git remains the shared source of migration history.

The initial migration file is an empty, comment-only placeholder. No tables or policies have been defined, and no SQL has been applied to the hosted project.
