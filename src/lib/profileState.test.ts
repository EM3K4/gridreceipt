import assert from "node:assert/strict";
import test from "node:test";
import { initialAuthSessionState, reduceAuthSession } from "./authState.ts";
import type { Profile } from "./profiles.ts";
import {
  initialProfileState,
  reduceProfileState,
  resolveProfileGate,
  shouldRevalidateProfile,
  type ProfileState,
} from "./profileState.ts";

// These tests exercise the pure state logic that AuthProvider and App use. There is no DOM test
// environment in this project, so the component wiring itself (effects and their dependencies) is
// not rendered here.

const profileOf = (id: string, overrides: Partial<Profile> = {}): Profile => ({
  id,
  display_name: `Name ${id}`,
  account_type: "household",
  avatar_url: null,
  created_at: "2026-12-01T10:00:00.000Z",
  updated_at: "2026-12-01T10:00:00.000Z",
  ...overrides,
});

const sessionFor = (id: string) => ({ access_token: `token-${id}-${Math.random()}`, user: { id } }) as never;

const gateOf = (state: ProfileState, userId: string) =>
  resolveProfileGate(
    { profile: state.profile, profileUserId: state.profileUserId, profileLoading: state.loading, profileError: state.error },
    userId,
  );

const loadedFor = (id: string, overrides: Partial<Profile> = {}): ProfileState =>
  reduceProfileState(reduceProfileState(initialProfileState, { type: "LOAD_STARTED" }), {
    type: "LOADED",
    userId: id,
    profile: profileOf(id, overrides),
  });

test("tab refocus (SIGNED_IN for the same user) revalidates silently and never shows the loader", () => {
  const loaded = loadedFor("user-1");
  const auth = reduceAuthSession(initialAuthSessionState, "SIGNED_IN", sessionFor("user-1"));
  assert.equal(gateOf(loaded, "user-1"), "ready");

  // supabase-js re-emits SIGNED_IN with a new session object when a hidden tab becomes visible.
  const refocused = sessionFor("user-1");
  assert.equal(shouldRevalidateProfile("SIGNED_IN", auth.session?.user.id ?? null, refocused.user.id, loaded.loading), true);
  const authAfter = reduceAuthSession(auth, "SIGNED_IN", refocused);
  assert.equal(authAfter.session, refocused);

  // The silent revalidation returns an equal profile: state is unchanged (same reference), so nothing re-renders.
  const revalidated = reduceProfileState(loaded, { type: "REVALIDATED", userId: "user-1", profile: profileOf("user-1") });
  assert.equal(revalidated, loaded);
  assert.equal(revalidated.loading, false);
  assert.equal(gateOf(revalidated, "user-1"), "ready");
});

test("token refresh and user updates keep the loaded profile and update it in place", () => {
  for (const event of ["TOKEN_REFRESHED", "USER_UPDATED"] as const) {
    let state = loadedFor("user-1");
    assert.equal(shouldRevalidateProfile(event, "user-1", "user-1", state.loading), true, `${event} should revalidate`);

    const gates: string[] = [gateOf(state, "user-1")];
    state = reduceProfileState(state, {
      type: "REVALIDATED",
      userId: "user-1",
      profile: profileOf("user-1", { account_type: "business", updated_at: "2026-12-02T10:00:00.000Z" }),
    });
    gates.push(gateOf(state, "user-1"));

    assert.deepEqual(gates, ["ready", "ready"], `${event} must never pass through the loader`);
    assert.equal(state.profile?.account_type, "business");
    assert.equal(state.profileUserId, "user-1");
    assert.equal(state.loading, false);
  }
});

test("revalidation is skipped while a foreground load is in flight", () => {
  assert.equal(shouldRevalidateProfile("SIGNED_IN", "user-1", "user-1", true), false);

  // A result that still arrives during a foreground load is ignored.
  const loading = reduceProfileState(loadedFor("user-1"), { type: "LOAD_STARTED" });
  assert.equal(loading.loading, true);
  assert.equal(reduceProfileState(loading, { type: "REVALIDATED", userId: "user-1", profile: profileOf("user-1") }), loading);
});

test("a stale revalidation does not overwrite a newer saved profile", () => {
  const saved = reduceProfileState(loadedFor("user-1"), {
    type: "PROFILE_SAVED",
    userId: "user-1",
    profile: profileOf("user-1", { display_name: "Newer name", updated_at: "2026-12-03T10:00:00.000Z" }),
  });
  const afterStale = reduceProfileState(saved, {
    type: "REVALIDATED",
    userId: "user-1",
    profile: profileOf("user-1", { display_name: "Older name", updated_at: "2026-12-01T10:00:00.000Z" }),
  });
  assert.equal(afterStale, saved);
  assert.equal(afterStale.profile?.display_name, "Newer name");
});

test("a revalidation that finds no profile sends the user to onboarding without a loader", () => {
  const state = reduceProfileState(loadedFor("user-1"), { type: "REVALIDATED", userId: "user-1", profile: null });
  assert.equal(gateOf(state, "user-1"), "onboarding");
  assert.equal(state.loading, false);
});

test("a successful revalidation recovers from an earlier load error", () => {
  const failed = reduceProfileState(initialProfileState, { type: "LOAD_FAILED", userId: "user-1", message: "offline" });
  assert.equal(gateOf(failed, "user-1"), "error");
  const recovered = reduceProfileState(failed, { type: "REVALIDATED", userId: "user-1", profile: profileOf("user-1") });
  assert.equal(gateOf(recovered, "user-1"), "ready");
  assert.equal(recovered.error, null);
});

test("a first sign-in is a foreground load, not a silent revalidation", () => {
  assert.equal(shouldRevalidateProfile("SIGNED_IN", null, "user-1", false), false);

  // Before the load effect runs, the profile belongs to nobody, so the gate shows the loader.
  assert.equal(gateOf(initialProfileState, "user-1"), "loading");
  const loading = reduceProfileState(initialProfileState, { type: "LOAD_STARTED" });
  assert.equal(gateOf(loading, "user-1"), "loading");
  const loaded = reduceProfileState(loading, { type: "LOADED", userId: "user-1", profile: profileOf("user-1") });
  assert.equal(gateOf(loaded, "user-1"), "ready");
});

test("a new user with no profile row goes to onboarding, then to the workspace once saved", () => {
  const noProfile = reduceProfileState(reduceProfileState(initialProfileState, { type: "LOAD_STARTED" }), {
    type: "LOADED",
    userId: "user-1",
    profile: null,
  });
  assert.equal(gateOf(noProfile, "user-1"), "onboarding");

  // A save for a different user is ignored; the matching one is applied.
  assert.equal(reduceProfileState(noProfile, { type: "PROFILE_SAVED", userId: "user-2", profile: profileOf("user-2") }), noProfile);
  const created = reduceProfileState(noProfile, { type: "PROFILE_SAVED", userId: "user-1", profile: profileOf("user-1") });
  assert.equal(gateOf(created, "user-1"), "ready");
});

test("switching to a different user clears the old profile and ignores late results for the old user", () => {
  const userA = loadedFor("user-a");
  let auth = reduceAuthSession(initialAuthSessionState, "SIGNED_IN", sessionFor("user-a"));

  const sessionB = sessionFor("user-b");
  // A different user is not a revalidation; the foreground load handles it.
  assert.equal(shouldRevalidateProfile("SIGNED_IN", "user-a", "user-b", false), false);
  auth = reduceAuthSession(auth, "SIGNED_IN", sessionB);
  assert.equal(auth.session, sessionB);

  let state = reduceProfileState(userA, { type: "LOAD_STARTED" });
  assert.equal(state.profile, null);
  assert.equal(state.profileUserId, null);
  assert.equal(gateOf(state, "user-b"), "loading");

  // A slow revalidation for user A arrives mid-load, and again after user B loads. Both are ignored.
  const lateA = { type: "REVALIDATED", userId: "user-a", profile: profileOf("user-a") } as const;
  assert.equal(reduceProfileState(state, lateA), state);
  state = reduceProfileState(state, { type: "LOADED", userId: "user-b", profile: profileOf("user-b") });
  assert.equal(gateOf(state, "user-b"), "ready");
  assert.equal(reduceProfileState(state, lateA), state);
  assert.equal(state.profile?.id, "user-b");
});

test("sign-out clears the profile and a late revalidation cannot bring it back", () => {
  const loaded = loadedFor("user-1");
  let auth = reduceAuthSession(initialAuthSessionState, "SIGNED_IN", sessionFor("user-1"));

  assert.equal(shouldRevalidateProfile("SIGNED_OUT", "user-1", null, false), false);
  auth = reduceAuthSession(auth, "SIGNED_OUT", null);
  assert.equal(auth.session, null);
  assert.equal(auth.sessionEnded, true);

  const reset = reduceProfileState(loaded, { type: "RESET" });
  assert.equal(reset, initialProfileState);
  assert.equal(reduceProfileState(reset, { type: "REVALIDATED", userId: "user-1", profile: profileOf("user-1") }), reset);
  assert.equal(reduceProfileState(reset, { type: "RESET" }), reset);
});

test("events other than sign-in, token refresh and user update never trigger revalidation", () => {
  for (const event of ["SIGNED_OUT", "INITIAL_SESSION", "PASSWORD_RECOVERY", "MFA_CHALLENGE_VERIFIED", "CLEAR_SESSION_NOTICE"]) {
    assert.equal(shouldRevalidateProfile(event, "user-1", "user-1", false), false, event);
  }
});

test("a failed foreground load shows the error screen, and retry shows the loader again", () => {
  const failed = reduceProfileState(reduceProfileState(initialProfileState, { type: "LOAD_STARTED" }), {
    type: "LOAD_FAILED",
    userId: "user-1",
    message: "offline",
  });
  assert.equal(gateOf(failed, "user-1"), "error");
  assert.equal(gateOf(reduceProfileState(failed, { type: "LOAD_STARTED" }), "user-1"), "loading");
});
