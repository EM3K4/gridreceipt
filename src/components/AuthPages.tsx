import { useState, type FormEvent } from "react";
import { ArrowRight, Building2, Check, Home, KeyRound, ShieldCheck, Zap } from "lucide-react";
import { useAuth } from "./AuthProvider";

function messageForAuthError(error: unknown) {
  if (!(error instanceof Error)) return "We couldn't complete that request. Please try again.";
  const message = error.message.toLowerCase();
  if (message.includes("invalid login credentials")) return "That email and password combination was not recognized.";
  if (message.includes("already registered")) return "An account already exists for this email. Try signing in instead.";
  if (message.includes("password")) return "Please use a longer password and try again.";
  return error.message;
}

export function AuthLanding({ onDemo }: { onDemo: () => void }) {
  const { configured, sessionEnded, clearSessionEnded, signIn, signUp } = useAuth();
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmationEmail, setConfirmationEmail] = useState<string | null>(null);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    setConfirmationEmail(null);
    if (!email.trim() || !/^\S+@\S+\.\S+$/.test(email.trim())) {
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
        if (needsConfirmation) setConfirmationEmail(email.trim());
      } else {
        await signIn(email, password);
      }
    } catch (requestError) {
      setError(messageForAuthError(requestError));
    } finally {
      setBusy(false);
    }
  };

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
          <div className="auth-card-kicker">YOUR GRIDRECEIPT ACCOUNT</div>
          <h2>{mode === "signin" ? "Welcome back" : "Create your account"}</h2>
          <p className="auth-card-intro">{mode === "signin" ? "Sign in to see your reports and personal energy records." : "Start with a secure account. You can set up your profile next."}</p>

          {sessionEnded && <div className="auth-message auth-message--info" role="status">Your session ended. Sign in again to continue.<button type="button" onClick={clearSessionEnded} aria-label="Dismiss">×</button></div>}
          {!configured && <div className="auth-message auth-message--error" role="alert">Authentication is not configured yet. Add <code>VITE_SUPABASE_URL</code> and a public publishable key to <code>.env.local</code>, then restart Vite.</div>}
          {error && <div className="auth-message auth-message--error" role="alert">{error}</div>}
          {confirmationEmail && <div className="auth-message auth-message--success" role="status">Check <strong>{confirmationEmail}</strong> for the confirmation email. After confirming, return here and sign in to finish your profile.</div>}

          <form onSubmit={submit} className="auth-form">
            <label htmlFor="auth-email">Email address</label>
            <input id="auth-email" type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} placeholder="you@example.com" disabled={!configured || busy} />
            <label htmlFor="auth-password">Password</label>
            <div className="auth-password-wrap"><KeyRound size={15} /><input id="auth-password" type="password" autoComplete={mode === "signin" ? "current-password" : "new-password"} required minLength={8} value={password} onChange={(event) => setPassword(event.target.value)} placeholder="At least 8 characters" disabled={!configured || busy} /></div>
            <button className="button-primary auth-submit" type="submit" disabled={!configured || busy}>{busy ? "Please wait…" : mode === "signin" ? "Sign in" : "Create account"}<ArrowRight size={16} /></button>
          </form>

          <div className="auth-mode-switch">{mode === "signin" ? "New to GridReceipt?" : "Already have an account?"}<button type="button" onClick={() => { setMode(mode === "signin" ? "signup" : "signin"); setError(null); setConfirmationEmail(null); }}>{mode === "signin" ? "Create account" : "Sign in"}</button></div>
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
  const [displayName, setDisplayName] = useState("");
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
