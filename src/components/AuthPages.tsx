import { useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowRight, Building2, Check, Home, KeyRound, Mail, ShieldCheck, Zap } from "lucide-react";
import { isLikelyInAppBrowser } from "../lib/authConfig";
import { messageForAuthError } from "../lib/authMessages";
import { suggestedDisplayName } from "../lib/displayName";
import {
  OTP_RESEND_COOLDOWN_SECONDS, applyServerCooldown, attemptsExhausted, canResend, clearStoredChallenge, formatCountdown, isExpired,
  isAccountNotFoundError, isInvalidOtpError, isValidEmail, loadStoredChallenge, parseRetryAfterSeconds, recordWrongAttempt, sanitizeOtpInput, saveChallenge,
  secondsUntilExpiry, secondsUntilResend, sessionStorageOrNull, startChallenge, submitBlockReason, type OtpChallenge,
} from "../lib/emailOtp";
import { useAuth } from "./AuthProvider";

const ACCOUNT_NOT_FOUND_MESSAGE = "We couldn't find a GridReceipt account for that email. Check the address, or choose Create account to register it.";

/**
 * Re-renders every second while `active` and returns the real current time on each render, so
 * countdowns are computed from timestamps and cannot drift or lag behind a state change.
 */
function useNow(active: boolean) {
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!active) return;
    const timer = window.setInterval(() => setTick((tick) => tick + 1), 1000);
    return () => window.clearInterval(timer);
  }, [active]);
  return Date.now();
}

function CodeEntryForm({ challenge, onChallenge, onCancel }: { challenge: OtpChallenge; onChallenge: (next: OtpChallenge) => void; onCancel: () => void }) {
  const { verifyEmailCode, resendEmailCode } = useAuth();
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const now = useNow(true);

  useEffect(() => { inputRef.current?.focus(); }, []);

  const expired = isExpired(challenge, now);
  const exhausted = attemptsExhausted(challenge);
  const needsNewCode = expired || exhausted;
  const remaining = secondsUntilExpiry(challenge, now);
  const resendIn = secondsUntilResend(challenge, now);
  // Announced politely, and only when the minute changes, so a screen reader is not read every second.
  const coarseStatus = expired ? "This code has expired." : `The code expires in about ${Math.max(1, Math.ceil(remaining / 60))} ${remaining > 60 ? "minutes" : "minute"}.`;

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    setError(null);
    setInfo(null);
    const block = submitBlockReason(challenge, code, Date.now());
    if (block === "expired") { setError("That code has expired. Request a new one."); return; }
    if (block === "attempts") { setError("Too many incorrect codes. Request a new code."); return; }
    if (block === "incomplete") { setError("Enter the 6-digit code from your email."); return; }
    setBusy(true);
    try {
      const result = await verifyEmailCode(challenge.email, code, challenge.purpose);
      if (result.ok) {
        clearStoredChallenge(sessionStorageOrNull());
        return;
      }
      if (result.kind === "validation") { setError(result.message); return; }
      if (isInvalidOtpError(result.error)) {
        const next = recordWrongAttempt(challenge);
        onChallenge(next);
        setCode("");
        setError(attemptsExhausted(next) ? "Too many incorrect codes. Request a new code." : messageForAuthError(result.error));
        inputRef.current?.focus();
      } else {
        setError(messageForAuthError(result.error));
      }
    } finally {
      setBusy(false);
    }
  };

  const resend = async () => {
    if (busy || !canResend(challenge, Date.now())) return;
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      const result = await resendEmailCode(challenge.email, challenge.purpose);
      if (result.ok) {
        onChallenge(startChallenge(challenge.email, challenge.purpose, Date.now()));
        setCode("");
        setInfo("A new code was sent. It replaces any earlier code.");
        inputRef.current?.focus();
      } else if (result.kind === "validation") {
        setError(result.message);
      } else {
        const wait = parseRetryAfterSeconds(result.error);
        if (wait) {
          onChallenge(applyServerCooldown(challenge, Date.now(), wait));
          setError(`Please wait ${wait} seconds before requesting another code.`);
        } else if (challenge.purpose === "signin" && isAccountNotFoundError(result.error)) {
          setError(ACCOUNT_NOT_FOUND_MESSAGE);
        } else {
          setError(messageForAuthError(result.error));
        }
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div className="auth-card-kicker">{challenge.purpose === "signin" ? "SIGN IN" : "CREATE ACCOUNT"}</div>
      <h2>{challenge.purpose === "signin" ? "Enter your sign-in code" : challenge.purpose === "register" ? "Verify your email to create your account" : "Confirm your email"}</h2>
      <p className="auth-card-intro">We sent a 6-digit code to <strong>{challenge.email}</strong>. It can take a minute to arrive, so check your spam folder too.</p>
      {error && <div className="auth-message auth-message--error" role="alert">{error}</div>}
      {info && <div className="auth-message auth-message--success" role="status">{info}</div>}
      <form onSubmit={submit} className="auth-form" noValidate>
        <label htmlFor="auth-code">6-digit code</label>
        <input
          id="auth-code"
          ref={inputRef}
          className="auth-code-input"
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="[0-9]*"
          value={code}
          onChange={(event) => setCode(sanitizeOtpInput(event.target.value))}
          placeholder="••••••"
          aria-describedby="auth-code-help"
          aria-invalid={error ? true : undefined}
          // readOnly while a request is in flight (not disabled), so the field keeps focus and can be refocused after an error.
          readOnly={busy}
          disabled={needsNewCode}
        />
        <p id="auth-code-help" className="auth-hint">
          {expired ? "This code has expired. Send a new one below." : exhausted ? "Too many incorrect codes. Send a new one below." : <>Expires in <strong>{formatCountdown(remaining)}</strong>. Only the newest code works.</>}
        </p>
        <span className="sr-only" role="status" aria-live="polite">{coarseStatus}</span>
        <button className="button-primary auth-submit" type="submit" disabled={busy || needsNewCode}>{busy ? "Please wait…" : "Verify and continue"}<ArrowRight size={16} /></button>
      </form>
      <div className="auth-code-actions">
        <button type="button" className="auth-link-button" onClick={() => void resend()} disabled={busy || resendIn > 0}>{resendIn > 0 ? `Resend code in ${resendIn}s` : needsNewCode ? "Send a new code" : "Resend code"}</button>
        <button type="button" className="auth-link-button" onClick={onCancel} disabled={busy}>Use a different email</button>
      </div>
      {challenge.purpose === "register" && <p className="auth-hint">Your account is created when this code is verified. If this email already has a GridReceipt account, you'll be signed in to it instead and nothing is duplicated.</p>}
      {challenge.purpose === "signup" && <p className="auth-hint">This confirms the account you just created with a password. If the email has a link instead of a code, open the link on this device, then sign in.</p>}
    </>
  );
}

export function AuthLanding({ onDemo }: { onDemo: () => void }) {
  const { configured, configProblem, sessionEnded, clearSessionEnded, authNotice, clearAuthNotice, googleEnabled, signIn, signUp, requestSignInEmailCode, requestRegistrationEmailCode, signInWithGoogle } = useAuth();
  const [method, setMethod] = useState<"code" | "password">("code");
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [accountNotFound, setAccountNotFound] = useState(false);
  const [challenge, setChallenge] = useState<OtpChallenge | null>(() => loadStoredChallenge(sessionStorageOrNull(), Date.now()));
  const inAppBrowser = typeof navigator !== "undefined" && isLikelyInAppBrowser(navigator.userAgent);

  const updateChallenge = (next: OtpChallenge | null) => {
    setChallenge(next);
    if (next) saveChallenge(sessionStorageOrNull(), next);
    else clearStoredChallenge(sessionStorageOrNull());
  };

  const clearFeedback = () => { setError(null); setAccountNotFound(false); };
  const chooseMethod = (next: "code" | "password") => { setMethod(next); clearFeedback(); };
  const chooseMode = (next: "signin" | "signup") => { setMode(next); clearFeedback(); };

  // Sign in and Create account are separate requests: only registration may create a user.
  const submitCodeRequest = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    clearFeedback();
    setBusy(true);
    const registering = mode === "signup";
    const purpose = registering ? "register" : "signin";
    try {
      const result = await (registering ? requestRegistrationEmailCode(email) : requestSignInEmailCode(email));
      if (result.ok) {
        updateChallenge(startChallenge(result.data.email, purpose, Date.now()));
      } else if (result.kind === "validation") {
        setError(result.message);
      } else {
        const wait = parseRetryAfterSeconds(result.error);
        if (wait) {
          // A code was sent moments ago (for example before a reload). Let the person enter it, and keep the server's wait.
          const now = Date.now();
          const sentAt = now - Math.max(0, OTP_RESEND_COOLDOWN_SECONDS - wait) * 1000;
          updateChallenge(applyServerCooldown(startChallenge(email, purpose, sentAt), now, wait));
        } else if (!registering && isAccountNotFoundError(result.error)) {
          setError(ACCOUNT_NOT_FOUND_MESSAGE);
          setAccountNotFound(true);
        } else {
          setError(messageForAuthError(result.error));
        }
      }
    } finally {
      setBusy(false);
    }
  };

  const submitPassword = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    if (!isValidEmail(email)) {
      setError("Enter a valid email address.");
      return;
    }
    if (password.length < 8) {
      setError("Password must be at least 8 characters.");
      return;
    }
    setBusy(true);
    try {
      if (mode === "signup") {
        const needsConfirmation = await signUp(email, password);
        // The confirmation email may carry a code. Offer the same code screen instead of a dead-end message.
        if (needsConfirmation) updateChallenge(startChallenge(email, "signup", Date.now()));
      } else {
        await signIn(email, password);
      }
    } catch (requestError) {
      setError(messageForAuthError(requestError));
    } finally {
      setBusy(false);
    }
  };

  const continueWithGoogle = async () => {
    if (busy) return;
    setError(null);
    setBusy(true);
    try {
      const result = await signInWithGoogle();
      if (!result.ok) setError(result.kind === "validation" ? result.message : messageForAuthError(result.error));
    } finally {
      setBusy(false);
    }
  };

  const passwordMethod = method === "password";

  return (
    <main className="auth-landing">
      <section className="auth-story">
        <div className="auth-brand"><span className="brand-mark"><Zap size={19} fill="currentColor" /></span><span>grid<span>receipt</span></span></div>
        <div className="auth-story-copy">
          <span className="eyebrow"><i className="eyebrow-line" /> ELECTRICITY, MADE VISIBLE</span>
          <h1>Know what reliability <em>really looks like.</em></h1>
          <p>Build a clearer picture of electricity in your area with transparent community reports and data you can trust.</p>
          <div className="auth-trust-list">
            <div><ShieldCheck size={17} /><span>Private records protected by database access policies</span></div>
            <div><Zap size={16} /><span>Reports distinguish what you observed from when you submitted it</span></div>
            <div><Home size={16} /><span>Built for households and businesses across Nigeria</span></div>
          </div>
        </div>
        <div className="auth-story-foot">Making electricity reliability measurable.</div>
      </section>

      <section className="auth-form-side">
        <div className="auth-card">
          {sessionEnded && <div className="auth-message auth-message--info" role="status">Your session ended. Sign in again to continue.<button type="button" onClick={clearSessionEnded} aria-label="Dismiss">×</button></div>}
          {authNotice && <div className="auth-message auth-message--error" role="alert">{authNotice}<button type="button" onClick={clearAuthNotice} aria-label="Dismiss">×</button></div>}
          {!configured && <div className="auth-message auth-message--error" role="alert">Authentication is not configured. {configProblem}</div>}

          {challenge ? (
            <CodeEntryForm challenge={challenge} onChallenge={updateChallenge} onCancel={() => { updateChallenge(null); setError(null); }} />
          ) : (
            <>
              <div className="auth-card-kicker">YOUR GRIDRECEIPT ACCOUNT</div>
              <h2>{mode === "signin" ? "Welcome back" : "Create your account"}</h2>
              <p className="auth-card-intro">{passwordMethod
                ? (mode === "signin" ? "Sign in to see your reports and personal energy records." : "Start with a secure account. You can set up your profile next.")
                : (mode === "signin" ? "Enter the email you registered with. We'll send a 6-digit code to sign you in." : "We'll email a 6-digit code to verify your address and create your account.")}</p>

              <div className="auth-method-tabs" role="group" aria-label="Sign in or create an account">
                <button type="button" className={`auth-method-tab${mode === "signin" ? " auth-method-tab--active" : ""}`} aria-pressed={mode === "signin"} onClick={() => chooseMode("signin")}>Sign in</button>
                <button type="button" className={`auth-method-tab${mode === "signup" ? " auth-method-tab--active" : ""}`} aria-pressed={mode === "signup"} onClick={() => chooseMode("signup")}>Create account</button>
              </div>

              {error && (
                <div className="auth-message auth-message--error" role="alert">
                  {error}
                  {accountNotFound && <button type="button" className="auth-link-button auth-message-action" onClick={() => chooseMode("signup")}>Create an account with this email</button>}
                </div>
              )}

              {passwordMethod ? (
                <>
                  <form onSubmit={submitPassword} className="auth-form" noValidate>
                    <label htmlFor="auth-email">Email address</label>
                    <input id="auth-email" type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} placeholder="you@example.com" disabled={!configured || busy} />
                    <label htmlFor="auth-password">Password</label>
                    <div className="auth-password-wrap"><KeyRound size={15} /><input id="auth-password" type="password" autoComplete={mode === "signin" ? "current-password" : "new-password"} required minLength={8} value={password} onChange={(event) => setPassword(event.target.value)} placeholder="At least 8 characters" disabled={!configured || busy} /></div>
                    <button className="button-primary auth-submit" type="submit" disabled={!configured || busy}>{busy ? "Please wait…" : mode === "signin" ? "Sign in" : "Create account"}<ArrowRight size={16} /></button>
                  </form>
                  <p className="auth-hint">Password sign-in is a temporary option. Email codes are the main way to sign in.</p>
                </>
              ) : (
                <form onSubmit={submitCodeRequest} className="auth-form" noValidate>
                  <label htmlFor="auth-code-email">Email address</label>
                  <input id="auth-code-email" type="email" autoComplete="email" inputMode="email" required value={email} onChange={(event) => setEmail(event.target.value)} placeholder="you@example.com" disabled={!configured || busy} />
                  <button className="button-primary auth-submit" type="submit" disabled={!configured || busy}>{busy ? "Please wait…" : mode === "signin" ? "Email me a sign-in code" : "Email me a code to create my account"}<ArrowRight size={16} /></button>
                </form>
              )}

              <div className="auth-method-switch">
                <button type="button" className="auth-link-button" onClick={() => chooseMethod(passwordMethod ? "code" : "password")}>
                  {passwordMethod ? <><Mail size={13} /> Use an email code instead</> : <><KeyRound size={13} /> Use a password instead (temporary)</>}
                </button>
              </div>

              {googleEnabled && (
                <>
                  <div className="auth-separator"><span>OR</span></div>
                  <button type="button" className="auth-google-button" onClick={() => void continueWithGoogle()} disabled={!configured || busy || inAppBrowser}>Continue with Google</button>
                  {inAppBrowser && <p className="auth-hint">Google sign-in doesn't work inside this app's built-in browser. Open GridReceipt in Chrome or Safari, or use an email code.</p>}
                </>
              )}
            </>
          )}

          <div className="auth-separator"><span>OR</span></div>
          <button type="button" className="auth-demo-button" onClick={onDemo}>Explore the demonstration <ArrowRight size={15} /></button>
          <div className="auth-secure-note"><ShieldCheck size={14} /> Private account data is always requested through your signed-in session and database policies.</div>
        </div>
        <footer className="auth-footer">© GridReceipt · Data with context, never guesswork.</footer>
      </section>
    </main>
  );
}

export function OnboardingPage() {
  const { user, createProfile, signOut, profileError, reloadProfile } = useAuth();
  // A sign-in provider such as Google may supply a name. It only pre-fills the field: the person reviews and submits it.
  const [displayName, setDisplayName] = useState(() => suggestedDisplayName(user?.user_metadata));
  const [intent, setIntent] = useState<"household" | "business">("household");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [signOutError, setSignOutError] = useState("");

  const exit = async () => {
    setSignOutError("");
    try { await signOut(); }
    catch { setSignOutError("Sign out could not be completed. Check your connection and try again."); }
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (displayName.trim().length < 2) {
      setError("Enter a display name with at least 2 characters.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await createProfile(displayName);
    } catch (requestError) {
      setError(messageForAuthError(requestError));
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="onboarding-page">
      <header className="onboarding-top"><div className="auth-brand"><span className="brand-mark"><Zap size={18} fill="currentColor" /></span><span>grid<span>receipt</span></span></div><button className="button-muted" onClick={() => void exit()}>Sign out</button></header>
      <section className="onboarding-card">
        <div className="onboarding-step">ACCOUNT SETUP <span>01 / 01</span></div>
        <div className="onboarding-icon"><Home size={20} /></div>
        <h1>Let’s set up your profile.</h1>
        <p className="onboarding-intro">Choose how you plan to use GridReceipt. Every new profile starts as a household account.</p>
        {profileError && <div className="auth-message auth-message--error" role="alert">{profileError}<button className="inline-retry" onClick={() => void reloadProfile()}>Retry</button></div>}
        {error && <div className="auth-message auth-message--error" role="alert">{error}</div>}
        {signOutError && <div className="auth-message auth-message--error" role="alert">{signOutError}</div>}
        <form onSubmit={submit} className="onboarding-form">
          <label htmlFor="display-name">Display name</label>
          <input id="display-name" autoComplete="name" maxLength={80} required value={displayName} onChange={(event) => setDisplayName(event.target.value)} placeholder="How should we address you?" disabled={busy} />
          <span className="onboarding-label">I’m using GridReceipt as a…</span>
          <div className="account-choice-grid">
            <button type="button" className={`account-choice${intent === "household" ? " account-choice--selected" : ""}`} onClick={() => setIntent("household")} aria-pressed={intent === "household"}>
              <Home size={18} /><strong>Household</strong><span>Track personal outages and electricity expenses.</span>{intent === "household" && <Check size={15} className="account-choice-check" />}
            </button>
            <button type="button" className={`account-choice${intent === "business" ? " account-choice--selected" : ""}`} onClick={() => setIntent("business")} aria-pressed={intent === "business"}>
              <Building2 size={18} /><strong>Business</strong><span>Record operational impact after trusted activation.</span>{intent === "business" && <Check size={15} className="account-choice-check" />}
            </button>
          </div>
          <div className="business-activation-note"><ShieldCheck size={15} /><span>Account type is assigned by trusted server-side operations. This onboarding never sends or writes an account type.</span></div>
          <button className="button-primary onboarding-submit" type="submit" disabled={busy}>{busy ? "Creating profile…" : "Finish profile setup"}<ArrowRight size={16} /></button>
        </form>
        <p className="onboarding-email">Signed in as <strong>{user?.email}</strong></p>
      </section>
    </main>
  );
}

export function AuthLoading() {
  return <div className="auth-loading" role="status"><span className="brand-mark"><Zap size={18} fill="currentColor" /></span><div><strong>GridReceipt</strong><p>Restoring your secure session…</p></div></div>;
}

export function ProfileLoading({ message = "Loading your account…" }: { message?: string }) {
  return <div className="auth-loading" role="status"><span className="brand-mark"><Zap size={18} fill="currentColor" /></span><div><strong>GridReceipt</strong><p>{message}</p></div></div>;
}
