# PulseCheck notifications

PulseCheck can notify people when each hourly check-in opens, using free Web Push.

## Status

**Live on the hosted project since 19 December 2026.** A read-only check on 25 December 2026 found:

- the migration applied, with the table and its access rules matching this repository;
- the `pulsecheck-notify` function deployed;
- the hourly job active, with no missed or failed runs;
- the latest sends accepted by the push services, and quiet hours working.

"Accepted" means the push service took the message, not that a device displayed it.

**Don't repeat the setup below on the hosted project.** A new VAPID key pair would invalidate every saved
subscription. The steps are for a new project, or for rebuilding this one.

**Local development sends nothing.** The local database has the table, but no hourly job, and the local
function has no notification keys. The opt-in stays hidden unless `VITE_VAPID_PUBLIC_KEY` is set.

## How it works

1. On the PulseCheck card, the person taps **Notify me each hour**. The browser asks for permission,
   subscribes, and the subscription is saved through `pulsecheck_push_subscribe` (table
   `push_subscriptions`; no area or location is stored with it).
2. At minute 0 of every hour, Supabase Cron calls the Edge Function `pulsecheck-notify` with a secret
   header.
3. The function skips quiet hours (default 22:00 to 07:00 West Africa Time), asks
   `pulsecheck_push_targets` for people who have a saved area and haven't answered this hour, and
   sends each browser "Is the electricity on where you are? This hour's check-in is open."
   Notifications expire with the hour. Subscriptions the push service reports as gone are deleted.
4. Tapping the notification brings an open GridReceipt tab to `/app` and focuses it, or opens `/app`
   in a new window; the card then joins the check-in as before.

Only endpoints of the browser push services are accepted (Firebase Cloud Messaging for Chrome,
Edge, Opera and Samsung Internet; Mozilla for Firefox; Apple for Safari; WNS for legacy Edge). The
database refuses any other endpoint, and the function checks again and never follows redirects, so
it can't be used to send requests to other servers. A browser using some other push service sees
"This browser's push service isn't supported".

Where it arrives with GridReceipt closed: Android (Chrome, Edge, Firefox) and desktop browsers while
the browser is running. On iPhone and iPad (iOS 16.4 or later) only after **Add to Home Screen**, and
only when opened from there.

## One-time setup (already done on the hosted project)

All of these are production changes for the project owner to make. On a new project, nothing is sent until
every step is done.

### 1. Generate a VAPID key pair (keep the private key secret)

```powershell
node -e "const c=require('crypto');const {publicKey,privateKey}=c.generateKeyPairSync('ec',{namedCurve:'prime256v1'});const j=publicKey.export({format:'jwk'});const raw=Buffer.concat([Buffer.from([4]),Buffer.from(j.x,'base64url'),Buffer.from(j.y,'base64url')]);console.log('VAPID_PUBLIC_KEY='+raw.toString('base64url'));console.log('VAPID_PRIVATE_KEY='+privateKey.export({format:'jwk'}).d)"
```

Generate it once. Changing the key pair later invalidates every saved subscription.

### 2. Apply the migration

Apply `supabase/migrations/20261219120000_pulsecheck_push.sql` to the hosted project (for example
`npx supabase db push` from a linked checkout, or paste it into the SQL editor).

### 3. Set the Edge Function secrets

```powershell
npx supabase secrets set VAPID_PUBLIC_KEY=<public> VAPID_PRIVATE_KEY=<private> VAPID_SUBJECT=mailto:<contact address> PULSECHECK_CRON_SECRET=<long random string>
```

Optional: `PULSECHECK_QUIET_HOURS=22-7` (West Africa Time; `off` to send all day).
`SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are provided to functions automatically.

### 4. Deploy the function

```powershell
npx supabase functions deploy pulsecheck-notify --no-verify-jwt
```

The function checks the cron secret, or the caller's session for test sends, itself.

### 5. Set the public key on Vercel and redeploy

Add `VITE_VAPID_PUBLIC_KEY=<public>` (the public key only) to the Vercel project's Production
environment variables, then redeploy so Vite includes it.

### 6. Check it on a real device

Sign in, tap **Notify me each hour**, allow notifications, then **Send a test**. It should arrive
within seconds. Try it on Android Chrome and on an iPhone with GridReceipt added to the Home Screen.

### 7. Schedule the hourly send

Run this once in the SQL editor, with your project URL and the same cron secret:

```sql
create extension if not exists pg_cron;
create extension if not exists pg_net;

select vault.create_secret('https://<project-ref>.supabase.co', 'pulsecheck_project_url');
select vault.create_secret('<PULSECHECK_CRON_SECRET>', 'pulsecheck_cron_secret');

select cron.schedule(
  'pulsecheck-notify-hourly',
  '0 * * * *',
  $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'pulsecheck_project_url')
           || '/functions/v1/pulsecheck-notify',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-pulsecheck-cron-secret',
      (select decrypted_secret from vault.decrypted_secrets where name = 'pulsecheck_cron_secret')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 10000
  );
  $$
);
```

## Checking and stopping it

Run these in the SQL editor:

```sql
-- Did the job run?
select status, start_time from cron.job_run_details order by start_time desc limit 5;

-- What did the function answer? For example {"targets":3,"sent":3,"removed":0,"failed":0}
select created, status_code, content from net._http_response order by created desc limit 5;
```

A job marked `succeeded` only means the request was queued, so check the function's answer too.

To stop the hourly send: `select cron.unschedule('pulsecheck-notify-hourly');`.

## Free-tier usage

One function call per hour (about 720 a month) plus one push request per subscribed browser per hour
outside quiet hours. Browser push services don't charge.
