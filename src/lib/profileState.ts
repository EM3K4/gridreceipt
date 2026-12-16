import type { AuthSessionEvent } from "./authState";
import type { Profile } from "./profiles";

/**
 * Profile loading state, kept separate from the auth session so that a silent
 * revalidation (tab refocus, token refresh) can update the profile in place
 * instead of clearing it and sending the whole workspace back to a loader.
 *
 * - A foreground load (LOAD_STARTED) is for a new or different user, or an explicit retry.
 *   It clears the profile and shows the loader.
 * - A revalidation (REVALIDATED) is silent. It never clears a loaded profile.
 */
export interface ProfileState {
  profile: Profile | null;
  /** The user id the profile (or load error) belongs to. */
  profileUserId: string | null;
  /** True only while a foreground load is in flight. */
  loading: boolean;
  error: string | null;
}

export const initialProfileState: ProfileState = {
  profile: null,
  profileUserId: null,
  loading: false,
  error: null,
};

export type ProfileAction =
  | { type: "RESET" }
  | { type: "LOAD_STARTED" }
  | { type: "LOADED"; userId: string; profile: Profile | null }
  | { type: "LOAD_FAILED"; userId: string; message: string }
  | { type: "REVALIDATED"; userId: string; profile: Profile | null }
  | { type: "PROFILE_SAVED"; userId: string; profile: Profile }
  | { type: "SESSION_RESTORE_FAILED"; message: string };

function sameProfile(a: Profile | null, b: Profile | null) {
  if (a === b) return true;
  if (!a || !b) return false;
  return a.id === b.id
    && a.display_name === b.display_name
    && a.account_type === b.account_type
    && a.avatar_url === b.avatar_url
    && a.created_at === b.created_at
    && a.updated_at === b.updated_at;
}

export function reduceProfileState(state: ProfileState, action: ProfileAction): ProfileState {
  switch (action.type) {
    case "RESET":
      return state.profile === null && state.profileUserId === null && !state.loading && state.error === null
        ? state
        : initialProfileState;
    case "LOAD_STARTED":
      return { profile: null, profileUserId: null, loading: true, error: null };
    case "LOADED":
      return { profile: action.profile, profileUserId: action.userId, loading: false, error: null };
    case "LOAD_FAILED":
      return { profile: null, profileUserId: action.userId, loading: false, error: action.message };
    case "REVALIDATED": {
      // Ignore results for a user who is no longer current, or that arrive during a foreground load.
      if (state.loading || state.profileUserId !== action.userId) return state;
      // Ignore a revalidation that is older than what we already hold (for example, a slow
      // request that finished after the person saved a new display name).
      if (state.profile && action.profile && Date.parse(action.profile.updated_at) < Date.parse(state.profile.updated_at)) return state;
      if (state.error === null && sameProfile(state.profile, action.profile)) return state;
      return { ...state, profile: action.profile, error: null };
    }
    case "PROFILE_SAVED":
      if (state.profileUserId !== action.userId) return state;
      return { profile: action.profile, profileUserId: action.userId, loading: false, error: null };
    case "SESSION_RESTORE_FAILED":
      return { ...state, error: action.message };
  }
}

const REVALIDATING_EVENTS: ReadonlySet<string> = new Set<AuthSessionEvent>(["SIGNED_IN", "TOKEN_REFRESHED", "USER_UPDATED"]);

/**
 * Decides whether an auth event for the user who is already signed in should trigger a silent
 * profile revalidation. supabase-js re-emits SIGNED_IN whenever a hidden tab becomes visible, and
 * emits TOKEN_REFRESHED periodically, so these must never reset the loaded profile.
 *
 * A different user, a first sign-in, or a sign-out is not a revalidation: those are handled by the
 * foreground load keyed on the user id.
 */
export function shouldRevalidateProfile(
  event: string,
  currentUserId: string | null,
  nextUserId: string | null,
  foregroundLoadInFlight: boolean,
) {
  return REVALIDATING_EVENTS.has(event)
    && currentUserId !== null
    && currentUserId === nextUserId
    && !foregroundLoadInFlight;
}

export type ProfileGate = "loading" | "error" | "onboarding" | "ready";

export interface ProfileGateInput {
  profile: Profile | null;
  profileUserId: string | null;
  profileLoading: boolean;
  profileError: string | null;
}

/** Which screen a signed-in user sees. "ready" renders the authenticated workspace. */
export function resolveProfileGate(input: ProfileGateInput, userId: string): ProfileGate {
  if (input.profileLoading || input.profileUserId !== userId) return "loading";
  if (input.profileError) return "error";
  if (!input.profile) return "onboarding";
  return "ready";
}
