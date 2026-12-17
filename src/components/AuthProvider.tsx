import { createContext, useCallback, useContext, useEffect, useMemo, useReducer, useRef, useState, type ReactNode } from "react";
import type { Session, User } from "@supabase/supabase-js";
import { initialCallbackError, isSupabaseConfigured, supabase, supabaseConfigProblem } from "../lib/supabase";
import { createOwnProfile, getOwnProfile, updateOwnDisplayName, type Profile } from "../lib/profiles";
import { initialAuthSessionState, reduceAuthSession, type AuthSessionEvent } from "../lib/authState";
import { initialProfileState, reduceProfileState, shouldRevalidateProfile } from "../lib/profileState";
import { requestRegistrationCode, requestSignInCode, resendCode, startGoogleSignIn, verifyCode, type ActionResult } from "../lib/authActions";
import { isGoogleAuthEnabled } from "../lib/authConfig";
import { clearStoredChallenge, sessionStorageOrNull, type OtpPurpose } from "../lib/emailOtp";
import { messageForCallbackError } from "../lib/oauthCallback";

const RESTORE_FAILED_MESSAGE = "We could not restore your saved session. Please sign in again.";
const googleEnabled = isGoogleAuthEnabled(import.meta.env.VITE_AUTH_GOOGLE_ENABLED);
const unconfigured = (): ActionResult<never> => ({ ok: false, kind: "validation", message: supabaseConfigProblem ?? "Supabase is not configured." });

interface AuthContextValue {
  configured: boolean;
  configProblem: string | null;
  loading: boolean;
  session: Session | null;
  user: User | null;
  profile: Profile | null;
  profileUserId: string | null;
  profileLoading: boolean;
  profileError: string | null;
  sessionEnded: boolean;
  /** Google sign-in is only offered when VITE_AUTH_GOOGLE_ENABLED is exactly "true". */
  googleEnabled: boolean;
  /** A message about a failed redirect or session restore, shown on the sign-in page. */
  authNotice: string | null;
  clearAuthNotice: () => void;
  signUp: (email: string, password: string) => Promise<boolean>;
  signIn: (email: string, password: string) => Promise<void>;
  /** Code for an existing account. Never creates one. */
  requestSignInEmailCode: (email: string) => Promise<ActionResult<{ email: string }>>;
  /** Code that creates the account when it is verified. */
  requestRegistrationEmailCode: (email: string) => Promise<ActionResult<{ email: string }>>;
  resendEmailCode: (email: string, purpose: OtpPurpose) => Promise<ActionResult<{ email: string }>>;
  verifyEmailCode: (email: string, code: string, purpose: OtpPurpose) => Promise<ActionResult<unknown>>;
  signInWithGoogle: () => Promise<ActionResult<undefined>>;
  signOut: () => Promise<void>;
  createProfile: (displayName: string) => Promise<Profile>;
  saveDisplayName: (displayName: string) => Promise<void>;
  reloadProfile: () => Promise<void>;
  clearSessionEnded: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);
type AuthAction = { event: AuthSessionEvent; session: Session | null };

export function AuthProvider({ children }: { children: ReactNode }) {
  const [authState, dispatchAuth] = useReducer((state: typeof initialAuthSessionState, action: AuthAction) => reduceAuthSession(state, action.event, action.session), initialAuthSessionState);
  const { session } = authState;
  const loading = !authState.initialized;
  const [profileState, dispatchProfile] = useReducer(reduceProfileState, initialProfileState);
  const { profile, profileUserId, loading: profileLoading, error: profileError } = profileState;
  // Explicit retry: a foreground reload that shows the loader.
  const [profileReloadRequest, setProfileReloadRequest] = useState(0);
  // Silent revalidation (tab refocus, token refresh): updates the profile in place.
  const [profileRevalidation, setProfileRevalidation] = useState(0);
  const [authNotice, setAuthNotice] = useState<string | null>(() => initialCallbackError ? messageForCallbackError(initialCallbackError) : null);

  const user = session?.user ?? null;
  const userId = user?.id ?? null;

  // The auth listener below is registered once, so it reads current values through refs.
  const userIdRef = useRef<string | null>(userId);
  const profileLoadingRef = useRef(profileLoading);
  useEffect(() => {
    userIdRef.current = userId;
    profileLoadingRef.current = profileLoading;
  });

  useEffect(() => {
    if (!supabase) {
      dispatchAuth({ event: "INITIAL_SESSION", session: null });
      return;
    }

    let disposed = false;
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, nextSession) => {
      dispatchAuth({ event, session: nextSession });
      // supabase-js re-emits SIGNED_IN whenever a hidden tab becomes visible and emits
      // TOKEN_REFRESHED periodically. For the user who is already signed in, revalidate the
      // profile silently instead of clearing it. A new or different user is handled by the
      // foreground load below, which is keyed on the user id.
      if (shouldRevalidateProfile(event, userIdRef.current, nextSession?.user?.id ?? null, profileLoadingRef.current)) {
        setProfileRevalidation((revision) => revision + 1);
      }
    });

    void supabase.auth.getSession().then(({ data, error }) => {
      if (disposed) return;
      if (error) {
        dispatchProfile({ type: "SESSION_RESTORE_FAILED", message: RESTORE_FAILED_MESSAGE });
        setAuthNotice(RESTORE_FAILED_MESSAGE);
      }
      dispatchAuth({ event: "INITIAL_SESSION", session: data.session });
    }).catch(() => {
      if (!disposed) {
        dispatchAuth({ event: "INITIAL_SESSION", session: null });
        dispatchProfile({ type: "SESSION_RESTORE_FAILED", message: RESTORE_FAILED_MESSAGE });
        setAuthNotice(RESTORE_FAILED_MESSAGE);
      }
    });

    return () => {
      disposed = true;
      subscription.unsubscribe();
    };
  }, []);

  // Foreground load: runs when auth is ready and the signed-in user changes (or on explicit retry).
  // It deliberately does not depend on session or token changes.
  useEffect(() => {
    if (loading) return;
    if (!supabase || !userId) {
      dispatchProfile({ type: "RESET" });
      return;
    }
    let active = true;
    dispatchProfile({ type: "LOAD_STARTED" });
    void getOwnProfile(supabase, userId).then((nextProfile) => {
      if (active) dispatchProfile({ type: "LOADED", userId, profile: nextProfile });
    }).catch(() => {
      if (active) dispatchProfile({ type: "LOAD_FAILED", userId, message: "We couldn't load your profile. Check your connection and try again." });
    });
    return () => { active = false; };
  }, [loading, userId, profileReloadRequest]);

  // Silent revalidation: keeps the loaded profile and the mounted workspace. A failed request
  // leaves the existing profile in place; the next event or a manual retry revalidates again.
  useEffect(() => {
    if (profileRevalidation === 0) return;
    const currentUserId = userIdRef.current;
    if (!supabase || !currentUserId) return;
    let active = true;
    void getOwnProfile(supabase, currentUserId).then((nextProfile) => {
      if (active) dispatchProfile({ type: "REVALIDATED", userId: currentUserId, profile: nextProfile });
    }).catch(() => undefined);
    return () => { active = false; };
  }, [profileRevalidation]);

  const reloadProfile = useCallback(async () => {
    setProfileReloadRequest((request) => request + 1);
  }, []);

  const signUp = useCallback(async (email: string, password: string) => {
    if (!supabase) throw new Error(supabaseConfigProblem ?? "Supabase is not configured.");
    const { data, error } = await supabase.auth.signUp({ email: email.trim(), password, options: { emailRedirectTo: window.location.origin } });
    if (error) throw error;
    return !data.session;
  }, []);

  const signIn = useCallback(async (email: string, password: string) => {
    if (!supabase) throw new Error(supabaseConfigProblem ?? "Supabase is not configured.");
    const { data, error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    if (error) throw error;
    dispatchAuth({ event: "SIGNED_IN", session: data.session });
  }, []);

  const requestSignInEmailCode = useCallback((email: string) => supabase ? requestSignInCode(supabase.auth, email) : Promise.resolve(unconfigured()), []);

  const requestRegistrationEmailCode = useCallback((email: string) => supabase ? requestRegistrationCode(supabase.auth, email) : Promise.resolve(unconfigured()), []);

  const resendEmailCode = useCallback((email: string, purpose: OtpPurpose) => supabase ? resendCode(supabase.auth, email, purpose) : Promise.resolve(unconfigured()), []);

  const verifyEmailCode = useCallback(async (email: string, code: string, purpose: OtpPurpose): Promise<ActionResult<unknown>> => {
    if (!supabase) return unconfigured();
    const result = await verifyCode(supabase.auth, email, code, purpose);
    // Same as the password path: make the signed-in state visible immediately. The auth listener also reports it.
    if (result.ok) dispatchAuth({ event: "SIGNED_IN", session: result.data.session });
    return result;
  }, []);

  const signInWithGoogle = useCallback(() => supabase ? startGoogleSignIn(supabase.auth, googleEnabled, window.location.origin) : Promise.resolve(unconfigured()), []);

  const signOut = useCallback(async () => {
    if (supabase) {
      const { error } = await supabase.auth.signOut();
      if (error) throw error;
    }
    clearStoredChallenge(sessionStorageOrNull());
    dispatchAuth({ event: "SIGNED_OUT", session: null });
    dispatchAuth({ event: "CLEAR_SESSION_NOTICE", session: null });
    dispatchProfile({ type: "RESET" });
  }, []);

  const createProfile = useCallback(async (displayName: string) => {
    if (!supabase || !userId) throw new Error("Sign in before creating a profile.");
    const newProfile = await createOwnProfile(supabase, userId, displayName);
    dispatchProfile({ type: "PROFILE_SAVED", userId, profile: newProfile });
    return newProfile;
  }, [userId]);

  const saveDisplayName = useCallback(async (displayName: string) => {
    if (!supabase || !userId) throw new Error("Sign in before updating your profile.");
    const updated = await updateOwnDisplayName(supabase, userId, displayName);
    dispatchProfile({ type: "PROFILE_SAVED", userId, profile: updated });
  }, [userId]);

  const value = useMemo<AuthContextValue>(() => ({
    configured: isSupabaseConfigured,
    configProblem: supabaseConfigProblem,
    loading,
    session,
    user,
    profile,
    profileUserId,
    profileLoading,
    profileError,
    sessionEnded: authState.sessionEnded,
    googleEnabled,
    authNotice,
    clearAuthNotice: () => setAuthNotice(null),
    signUp,
    signIn,
    requestSignInEmailCode,
    requestRegistrationEmailCode,
    resendEmailCode,
    verifyEmailCode,
    signInWithGoogle,
    signOut,
    createProfile,
    saveDisplayName,
    reloadProfile,
    clearSessionEnded: () => dispatchAuth({ event: "CLEAR_SESSION_NOTICE", session }),
  }), [loading, session, user, profile, profileUserId, profileLoading, profileError, authState.sessionEnded, authNotice, signUp, signIn, requestSignInEmailCode, requestRegistrationEmailCode, resendEmailCode, verifyEmailCode, signInWithGoogle, signOut, createProfile, saveDisplayName, reloadProfile]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const value = useContext(AuthContext);
  if (!value) throw new Error("useAuth must be used inside AuthProvider.");
  return value;
}
