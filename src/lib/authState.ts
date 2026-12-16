import type { Session } from "@supabase/supabase-js";

export type AuthSessionEvent = "INITIAL_SESSION" | "SIGNED_IN" | "SIGNED_OUT" | "TOKEN_REFRESHED" | "USER_UPDATED" | "PASSWORD_RECOVERY" | "MFA_CHALLENGE_VERIFIED" | "CLEAR_SESSION_NOTICE";

export interface AuthSessionState {
  session: Session | null;
  initialized: boolean;
  sessionEnded: boolean;
}

export const initialAuthSessionState: AuthSessionState = {
  session: null,
  initialized: false,
  sessionEnded: false,
};

export function reduceAuthSession(state: AuthSessionState, event: AuthSessionEvent, session: Session | null): AuthSessionState {
  if (event === "CLEAR_SESSION_NOTICE") return { ...state, sessionEnded: false };
  if (event === "INITIAL_SESSION") return { session, initialized: true, sessionEnded: false };
  if (event === "SIGNED_OUT") return { session: null, initialized: true, sessionEnded: state.sessionEnded || Boolean(state.session) };
  return { session, initialized: true, sessionEnded: session ? false : state.sessionEnded };
}
