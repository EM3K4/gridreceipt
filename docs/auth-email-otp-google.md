# Email code and Google sign-in

This note describes what the app does, what must be configured in the Supabase and Google dashboards before it works for real people, and how to test it. Nothing in the repository changes dashboard settings, migrations or RLS policies.

## What is implemented

| Area | Behaviour |
| --- | --- |
| Email code: **Sign in** | `signInWithOtp` with `shouldCreateUser: false` and no redirect URL, then `verifyOtp` with `type: "email"`. An address with no account is refused (nothing is created) and the UI offers "Create an account with this email". |
| Email code: **Create account** | `signInWithOtp` with `shouldCreateUser: true` and no redirect URL, then `verifyOtp` with `type: "email"`. If the address already has an account, its owner is signed into that same account; no duplicate is created. |
| Challenge purpose | `signin`, `register` (or `signup` for a password sign-up awaiting confirmation) is stored with the challenge in `sessionStorage`, so resend, verification and a page reload all use the original path. A sign-in resend can never create an account. |
| Code rules | 6 digits, 600 s expiry, 60 s resend cooldown, 5 wrong entries before a new code is required. The server's own wait (from its error text) overrides the local cooldown. |
| Expiry display | A countdown computed from timestamps. It is advisory: the server decides whether a code is valid. |
| Persistence | `{email, purpose, requestedAt, resendAvailableAt, wrongAttempts}` in `sessionStorage` so a reload keeps the code screen. The code itself is never stored. Cleared on success, "use a different email" and sign-out. |
| Password fallback | Unchanged sign-in. A password sign-up that needs confirmation opens the code screen (`verifyOtp` with `type: "signup"`). |
| Google | `signInWithOAuth` returning to this app's own origin only. Hidden unless `VITE_AUTH_GOOGLE_ENABLED` is exactly `true`. Refused for non-https origins (localhost excepted). Embedded in-app browsers get a hint to use an email code instead. |
| Sign-in flow | PKCE. Tokens never appear in the address bar. A link must be opened in the browser that requested it. |
| Callback errors | `error`, `error_code` and `error_description` in the return URL are read once at start-up, shown as fixed wording, and removed from the address bar. The URL's own text is never displayed. |
| Session restore failure | The existing "could not restore your saved session" message is now visible on the sign-in page. |
| Profiles | Unchanged. `profiles.id` is the auth user id and the primary key, so a second profile for one user is impossible. Onboarding still sends only `id` and `display_name`; a provider-supplied name only pre-fills the field. |

## Existing users

Every private table is keyed on the auth user id. An email code for an address that already has an account signs into that same user (on either path), so its profile, outages and sessions are untouched. This should be confirmed in a staging project or with the existing account before relying on it (see the test matrix).

## Dashboard checklist (not done by this change)

Complete these in the Supabase and Google dashboards. None can be verified from this repository.

- [ ] **Custom SMTP.** The built-in email service is limited to a few messages per hour for the whole project and is not suitable for real sign-ups. Configure a sender domain with SPF, DKIM and DMARC.
- [ ] **Email templates.** Add `{{ .Token }}` to both the **Magic link** and **Confirm sign up** templates, and say the code expires in 10 minutes. A template that has only `{{ .ConfirmationURL }}` sends a link, and the code screen will have nothing to enter.
- [ ] **Email OTP settings.** Length 6, expiry 600 seconds. Confirm the per-user send interval (the app assumes 60 seconds).
- [ ] **Confirm email.** Record whether it is on. This decides how unverified password sign-ups behave.
- [ ] **URL configuration.** Site URL, plus additional redirect URLs for production, any preview domain and `http://localhost:5173`.
- [ ] **Google provider (only when ready to enable Google).** Create a Web application OAuth client. Add the app origins as authorized JavaScript origins. Set the authorized redirect URI to the callback URL shown on the Supabase Google provider page. Enter the client ID and secret in the Supabase dashboard only. Configure the consent screen; in testing mode only listed test users can sign in. Follow Google's branding rules for the button before launch.
- [ ] Then set `VITE_AUTH_GOOGLE_ENABLED=true` for that build.

Local `supabase/config.jsonc` still has `otp_expiry = 3600` and `site_url` on port 3000. It affects only the local CLI stack and was deliberately left unchanged. Never run `supabase config push` against the hosted project.

## Account linking

Supabase links identities that share a verified email into one user. That keeps a person's profile when they later use Google with the same address. Risks to check before enabling Google:

- If **Confirm email** is off on the hosted project, a password account could exist for an email address its owner never verified. Test in staging: create an unconfirmed password user, sign in with Google using the same email, then check the identities and whether the password still works.
- Keep **manual identity linking** off.
- A Google account with a different email creates a separate user with an empty profile. There is no merge in this change.

## Manual test matrix

Run against a Supabase project with SMTP and templates configured. Tick each only after observing it.

- [ ] Existing confirmed user: request a code, verify, and land in the workspace as the same user id with the same profile and records.
- [ ] New address: request a code, verify, land on onboarding, finish setup, and confirm exactly one profile row exists.
- [ ] Wrong code shows a friendly message and clears the field. Five wrong codes require a new code.
- [ ] A code older than 10 minutes is rejected. "Send a new code" works afterwards.
- [ ] Resend is disabled for 60 seconds. A new code invalidates the previous one.
- [ ] Reloading on the code screen restores it. "Use a different email" clears it.
- [ ] Pasting `123 456` yields `123456`. One-time-code autofill works on iOS and Android.
- [ ] Password sign-in still works for the existing user. A password sign-up reaches the code screen and, with the template updated, can be confirmed with the code.
- [ ] Signed-in session survives a reload and a token refresh. Sign-out clears it.
- [ ] Google (once enabled): sign in with the same email as the existing user and confirm the same user id; cancel the consent screen and see the friendly message; check iOS Safari, an installed iOS PWA, Android Chrome and a WhatsApp or Facebook in-app browser.
- [ ] Open a stale callback URL such as `/?error=access_denied&error_code=otp_expired` and see fixed wording with the parameters removed.

## Automated coverage

`npm test` covers the pure rules (code length, expiry, cooldown, attempt limit, stored-challenge parsing, clock skew), the exact Supabase call shapes with a stub client, callback error parsing, the Google flag and redirect-origin rules, in-app browser detection, display-name suggestion and error-message mapping. The sign-in screens were also exercised in a real browser against a stubbed Supabase API during development; that script is not part of the repository, and no real project or email delivery was involved.

## Sign in and Create account are separate paths

- Because sign-in passes `shouldCreateUser: false`, Supabase answers an unknown address with an error, so the app can tell a visitor that address has no account. This is a deliberate trade-off: it reveals whether an address is registered, in exchange for never creating an account from the sign-in screen. The password form already behaves similarly through its own error handling.
- Test matrix additions: (1) sign in with the existing user's email and confirm the same user id and no onboarding; (2) sign in with an unregistered address and confirm no new row appears in Auth users; (3) Create account with a new address, verify, and confirm exactly one user and one profile after onboarding; (4) Create account with the existing user's email and confirm the same id and no duplicate; (5) request a code, reload the page, resend and verify, and confirm the same path is used throughout; (6) confirm a newly created user's first code verifies with `type: "email"`, which is assumed from the Supabase docs and not yet verified live.
