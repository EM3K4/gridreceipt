import { createContext, useCallback, useContext, useEffect, useMemo, useReducer, useState, type ReactNode } from "react";
import type { Session, User } from "@supabase/supabase-js";
import { isSupabaseConfigured, supabase } from "../lib/supabase";
import { createOwnProfile, getOwnProfile, updateOwnDisplayName, type Profile } from "../lib/profiles";
import { initialAuthSessionState, reduceAuthSession, type AuthSessionEvent } from "../lib/authState";

interface AuthContextValue {
  configured: boolean;
  loading: boolean;
  session: Session | null;
  user: User | null;
  profile: Profile | null;
  profileUserId: string | null;
  profileLoading: boolean;
  profileError: string | null;
  sessionEnded: boolean;
  signUp: (email: string, password: string) => Promise<boolean>;
  signIn: (email: string, password: string) => Promise<void>;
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
  const [profile, setProfile] = useState<Profile | null>(null);
  const [profileUserId, setProfileUserId] = useState<string | null>(null);
  const [profileLoading, setProfileLoading] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [profileRevision, setProfileRevision] = useState(0);

  useEffect(() => {
    if (!supabase) {
      dispatchAuth({ event: "INITIAL_SESSION", session: null });
      return;
    }

    let disposed = false;
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, nextSession) => {
      dispatchAuth({ event, session: nextSession });
      if (event === "SIGNED_IN" || event === "TOKEN_REFRESHED" || event === "USER_UPDATED") {
        setProfileRevision((revision) => revision + 1);
      }
    });

    void supabase.auth.getSession().then(({ data, error }) => {
      if (disposed) return;
      if (error) setProfileError("We could not restore your saved session. Please sign in again.");
      dispatchAuth({ event: "INITIAL_SESSION", session: data.session });
    }).catch(() => {
      if (!disposed) {
        dispatchAuth({ event: "INITIAL_SESSION", session: null });
        setProfileError("We could not restore your saved session. Please sign in again.");
      }
    });

    return () => {
      disposed = true;
      subscription.unsubscribe();
    };
  }, []);

  const user = session?.user ?? null;

  useEffect(() => {
    let active = true;
    if (loading) return () => { active = false; };
    if (!supabase || !user) {
      setProfile(null);
      setProfileUserId(null);
      setProfileLoading(false);
      setProfileError(null);
      return () => { active = false; };
    }
    setProfile(null);
    setProfileUserId(null);
    setProfileLoading(true);
    setProfileError(null);
    void getOwnProfile(supabase, user.id).then((nextProfile) => {
      if (active) {
        setProfile(nextProfile);
        setProfileUserId(user.id);
      }
    }).catch(() => {
      if (active) {
        setProfileUserId(user.id);
        setProfileError("We couldn't load your profile. Check your connection and try again.");
      }
    }).finally(() => {
      if (active) setProfileLoading(false);
    });
    return () => { active = false; };
  }, [loading, user?.id, profileRevision]);

  const reloadProfile = useCallback(async () => {
    setProfileRevision((revision) => revision + 1);
  }, []);

  const signUp = useCallback(async (email: string, password: string) => {
    if (!supabase) throw new Error("Supabase is not configured. Add the project URL and public key to .env.local.");
    const { data, error } = await supabase.auth.signUp({ email: email.trim(), password, options: { emailRedirectTo: window.location.origin } });
    if (error) throw error;
    return !data.session;
  }, []);

  const signIn = useCallback(async (email: string, password: string) => {
    if (!supabase) throw new Error("Supabase is not configured. Add the project URL and public key to .env.local.");
    const { data, error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    if (error) throw error;
    dispatchAuth({ event: "SIGNED_IN", session: data.session });
  }, []);

  const signOut = useCallback(async () => {
    if (supabase) {
      const { error } = await supabase.auth.signOut();
      if (error) throw error;
    }
    dispatchAuth({ event: "SIGNED_OUT", session: null });
    dispatchAuth({ event: "CLEAR_SESSION_NOTICE", session: null });
    setProfile(null);
    setProfileUserId(null);
  }, []);

  const createProfile = useCallback(async (displayName: string) => {
    if (!supabase || !user) throw new Error("Sign in before creating a profile.");
    const newProfile = await createOwnProfile(supabase, user.id, displayName);
    setProfile(newProfile);
    setProfileUserId(user.id);
    setProfileError(null);
    return newProfile;
  }, [user?.id]);

  const saveDisplayName = useCallback(async (displayName: string) => {
    if (!supabase || !user) throw new Error("Sign in before updating your profile.");
    setProfile(await updateOwnDisplayName(supabase, user.id, displayName));
  }, [user?.id]);

  const value = useMemo<AuthContextValue>(() => ({
    configured: isSupabaseConfigured,
    loading,
    session,
    user,
    profile,
    profileUserId,
    profileLoading,
    profileError,
    sessionEnded: authState.sessionEnded,
    signUp,
    signIn,
    signOut,
    createProfile,
    saveDisplayName,
    reloadProfile,
    clearSessionEnded: () => dispatchAuth({ event: "CLEAR_SESSION_NOTICE", session }),
  }), [loading, session, user, profile, profileUserId, profileLoading, profileError, authState.sessionEnded, signUp, signIn, signOut, createProfile, saveDisplayName, reloadProfile]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const value = useContext(AuthContext);
  if (!value) throw new Error("useAuth must be used inside AuthProvider.");
  return value;
}
