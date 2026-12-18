import assert from "node:assert/strict";
import test from "node:test";
import type { Session, User } from "@supabase/supabase-js";
import { requestRegistrationCode, requestSignInCode, resendCode, resendSignupCode, startGoogleSignIn, verifyCode, type OtpAuthApi } from "./authActions.ts";
import { isAccountNotFoundError } from "./emailOtp.ts";
import { resolveProfileGate } from "./profileState.ts";
import type { Profile } from "./profiles.ts";

type Call = { method: string; args: unknown };

function stubApi(overrides: Partial<OtpAuthApi> = {}) {
  const calls: Call[] = [];
  const session = { access_token: "a", user: { id: "user-1" } } as unknown as Session;
  const api: OtpAuthApi = {
    signInWithOtp: async (args) => { calls.push({ method: "signInWithOtp", args }); return { error: null }; },
    verifyOtp: async (args) => { calls.push({ method: "verifyOtp", args }); return { data: { session, user: session.user as User }, error: null }; },
    resend: async (args) => { calls.push({ method: "resend", args }); return { error: null }; },
    signInWithOAuth: async (args) => { calls.push({ method: "signInWithOAuth", args }); return { error: null }; },
    ...overrides,
  };
  return { api, calls, session };
}

test("a sign-in code never creates an account: shouldCreateUser is false, email is normalized, no redirect", async () => {
  const { api, calls } = stubApi();
  const result = await requestSignInCode(api, "  Amina@Example.COM ");
  assert.deepEqual(result, { ok: true, data: { email: "amina@example.com" } });
  assert.deepEqual(calls, [{ method: "signInWithOtp", args: { email: "amina@example.com", options: { shouldCreateUser: false } } }]);
  assert.equal("emailRedirectTo" in (calls[0].args as { options: object }).options, false);
});

test("a registration code asks the server to create the account: shouldCreateUser is true", async () => {
  const { api, calls } = stubApi();
  const result = await requestRegistrationCode(api, "  New.User@Example.COM ");
  assert.deepEqual(result, { ok: true, data: { email: "new.user@example.com" } });
  assert.deepEqual(calls, [{ method: "signInWithOtp", args: { email: "new.user@example.com", options: { shouldCreateUser: true } } }]);
  assert.equal("emailRedirectTo" in (calls[0].args as { options: object }).options, false);
});

test("there is no way to pass shouldCreateUser to the sign-in request", async () => {
  const { api, calls } = stubApi();
  // Extra arguments are ignored: sign-in is false whatever the caller passes.
  await (requestSignInCode as unknown as (api: OtpAuthApi, email: string, create: boolean) => Promise<unknown>)(api, "a@example.com", true);
  assert.equal((calls[0].args as { options: { shouldCreateUser: boolean } }).options.shouldCreateUser, false);
});

test("an invalid email makes no network call on either path", async () => {
  const { api, calls } = stubApi();
  for (const request of [requestSignInCode, requestRegistrationCode]) {
    const result = await request(api, "not-an-email");
    assert.equal(result.ok, false);
    assert.equal(!result.ok && result.kind, "validation");
  }
  assert.deepEqual(calls, []);
});

test("a server error while requesting a code is returned, not thrown", async () => {
  const failure = new Error("email rate limit exceeded");
  const { api } = stubApi({ signInWithOtp: async () => ({ error: failure }) });
  const result = await requestSignInCode(api, "a@example.com");
  assert.deepEqual(result, { ok: false, kind: "server", error: failure });
});

test("a thrown network failure is returned, not thrown", async () => {
  const failure = new TypeError("Failed to fetch");
  const { api } = stubApi({ signInWithOtp: async () => { throw failure; } });
  const result = await requestSignInCode(api, "a@example.com");
  assert.deepEqual(result, { ok: false, kind: "server", error: failure });
});

test("a sign-in code is verified with type email, and spaces in a pasted code are tolerated", async () => {
  const { api, calls, session } = stubApi();
  const result = await verifyCode(api, " A@Example.com ", "123 456", "signin");
  assert.equal(result.ok, true);
  assert.equal(result.ok && result.data.session, session);
  assert.deepEqual(calls, [{ method: "verifyOtp", args: { email: "a@example.com", token: "123456", type: "email" } }]);
});

test("a sign-up confirmation code is verified with type signup", async () => {
  const { api, calls } = stubApi();
  await verifyCode(api, "a@example.com", "654321", "signup");
  assert.deepEqual(calls, [{ method: "verifyOtp", args: { email: "a@example.com", token: "654321", type: "signup" } }]);
});

test("an incomplete or non-numeric code makes no network call", async () => {
  const { api, calls } = stubApi();
  for (const code of ["", "12345", "1234567", "12345a", "abcdef"]) {
    const result = await verifyCode(api, "a@example.com", code, "signin");
    assert.equal(result.ok, false);
    assert.equal(!result.ok && result.kind, "validation");
  }
  assert.deepEqual(calls, []);
});

test("a wrong or expired code is returned as a server error", async () => {
  const failure = Object.assign(new Error("Token has expired or is invalid"), { code: "otp_expired" });
  const { api } = stubApi({ verifyOtp: async () => ({ data: { session: null, user: null }, error: failure }) });
  const result = await verifyCode(api, "a@example.com", "123456", "signin");
  assert.deepEqual(result, { ok: false, kind: "server", error: failure });
});

test("a verification that returns no session is treated as a failure", async () => {
  const { api } = stubApi({ verifyOtp: async () => ({ data: { session: null, user: null }, error: null }) });
  const result = await verifyCode(api, "a@example.com", "123456", "signin");
  assert.equal(result.ok, false);
  assert.equal(!result.ok && result.kind, "server");
});

test("a sign-in code is verified with type email and a registration code the same way", async () => {
  for (const purpose of ["signin", "register"] as const) {
    const { api, calls } = stubApi();
    await verifyCode(api, "a@example.com", "123456", purpose);
    assert.deepEqual(calls, [{ method: "verifyOtp", args: { email: "a@example.com", token: "123456", type: "email" } }], purpose);
  }
});

test("resend keeps the purpose: sign-in stays false, registration stays true, password confirmation uses resend", async () => {
  const signin = stubApi();
  await resendCode(signin.api, "a@example.com", "signin");
  assert.deepEqual(signin.calls, [{ method: "signInWithOtp", args: { email: "a@example.com", options: { shouldCreateUser: false } } }]);
  const register = stubApi();
  await resendCode(register.api, "a@example.com", "register");
  assert.deepEqual(register.calls, [{ method: "signInWithOtp", args: { email: "a@example.com", options: { shouldCreateUser: true } } }]);
  const signup = stubApi();
  await resendCode(signup.api, "a@example.com", "signup");
  assert.deepEqual(signup.calls, [{ method: "resend", args: { type: "signup", email: "a@example.com" } }]);
  const direct = stubApi();
  assert.equal((await resendSignupCode(direct.api, "bad")).ok, false);
  assert.deepEqual(direct.calls, []);
});

test("Google sign-in is refused while disabled and makes no network call", async () => {
  const { api, calls } = stubApi();
  const result = await startGoogleSignIn(api, false, "https://gridreceipt.example");
  assert.equal(result.ok, false);
  assert.equal(!result.ok && result.kind, "validation");
  assert.deepEqual(calls, []);
});

test("Google sign-in returns to the app origin only", async () => {
  const { api, calls } = stubApi();
  const result = await startGoogleSignIn(api, true, "https://gridreceipt.example");
  assert.equal(result.ok, true);
  assert.deepEqual(calls, [{ method: "signInWithOAuth", args: { provider: "google", options: { redirectTo: "https://gridreceipt.example" } } }]);
});

test("Google sign-in refuses an insecure or malformed origin", async () => {
  for (const origin of ["http://gridreceipt.example", "javascript:alert(1)", "not a url", ""]) {
    const { api, calls } = stubApi();
    const result = await startGoogleSignIn(api, true, origin);
    assert.equal(result.ok, false, origin);
    assert.deepEqual(calls, [], origin);
  }
  const local = stubApi();
  assert.equal((await startGoogleSignIn(local.api, true, "http://localhost:5173")).ok, true);
});

/**
 * A small in-memory MODEL of how Supabase Auth treats email codes, used to check what the app asks
 * for. It encodes documented behaviour (a known address reuses its user, an unknown address is
 * refused unless creation is requested, creation happens when the code is requested). It is not the
 * real service: the live confirmation is the first item of the manual test matrix in docs/.
 */
function fakeAuthService(existing: Array<{ email: string; id: string }>) {
  const users = new Map(existing.map((user) => [user.email, { ...user }]));
  const codes = new Map<string, string>();
  let nextId = 100;
  const api: OtpAuthApi = {
    signInWithOtp: async ({ email, options }) => {
      if (!users.has(email)) {
        if (!options?.shouldCreateUser) return { error: Object.assign(new Error("Signups not allowed for otp"), { code: "otp_disabled" }) };
        users.set(email, { email, id: `new-user-${nextId++}` });
      }
      codes.set(email, "123456");
      return { error: null };
    },
    verifyOtp: async ({ email, token }) => {
      const user = users.get(email);
      if (!user || codes.get(email) !== token) return { data: { session: null, user: null }, error: Object.assign(new Error("Token has expired or is invalid"), { code: "otp_expired" }) };
      const session = { access_token: "t", user: { id: user.id, email } } as unknown as Session;
      return { data: { session, user: session.user }, error: null };
    },
    resend: async () => ({ error: new Error("not used") }),
    signInWithOAuth: async () => ({ error: null }),
  };
  return { api, users, codes };
}

const EXISTING = { email: "amina@gridreceipt.test", id: "existing-user-id" };
const existingProfile = {} as Profile;

function gateFor(userId: string, profiles: Map<string, Profile>) {
  return resolveProfileGate({ profile: profiles.get(userId) ?? null, profileUserId: userId, profileLoading: false, profileError: null }, userId);
}

test("existing user: a sign-in code signs into the SAME user id and creates nobody", async () => {
  const service = fakeAuthService([EXISTING]);
  const profiles = new Map([[EXISTING.id, existingProfile]]);
  assert.equal((await requestSignInCode(service.api, "Amina@GridReceipt.test")).ok, true);
  const verified = await verifyCode(service.api, "amina@gridreceipt.test", "123456", "signin");
  assert.equal(verified.ok, true);
  assert.equal(verified.ok && verified.data.session.user.id, EXISTING.id);
  assert.equal(service.users.size, 1);
  assert.equal(gateFor(EXISTING.id, profiles), "ready");
});

test("existing user: signing in does not send them back to onboarding", async () => {
  const service = fakeAuthService([EXISTING]);
  await requestSignInCode(service.api, EXISTING.email);
  const verified = await verifyCode(service.api, EXISTING.email, "123456", "signin");
  const userId = verified.ok ? verified.data.session.user.id : "";
  assert.equal(gateFor(userId, new Map([[EXISTING.id, existingProfile]])), "ready");
});

test("sign-in with an unknown address is refused and silently creates no account", async () => {
  const service = fakeAuthService([EXISTING]);
  const result = await requestSignInCode(service.api, "stranger@example.org");
  assert.equal(result.ok, false);
  assert.equal(!result.ok && result.kind, "server");
  assert.equal(!result.ok && result.kind === "server" && isAccountNotFoundError(result.error), true);
  assert.equal(service.users.size, 1);
  assert.equal(service.users.has("stranger@example.org"), false);
  assert.equal(service.codes.size, 0);
});

test("a sign-in resend for an unknown address also never creates an account", async () => {
  const service = fakeAuthService([EXISTING]);
  const result = await resendCode(service.api, "stranger@example.org", "signin");
  assert.equal(result.ok, false);
  assert.equal(service.users.size, 1);
});

test("registration: a new address creates exactly one account, which then needs onboarding", async () => {
  const service = fakeAuthService([EXISTING]);
  const profiles = new Map([[EXISTING.id, existingProfile]]);
  assert.equal((await requestRegistrationCode(service.api, "New.Person@Example.org")).ok, true);
  assert.equal(service.users.size, 2);
  const verified = await verifyCode(service.api, "new.person@example.org", "123456", "register");
  assert.equal(verified.ok, true);
  const newId = verified.ok ? verified.data.session.user.id : "";
  assert.notEqual(newId, EXISTING.id);
  assert.equal(gateFor(newId, profiles), "onboarding");
  assert.equal(gateFor(EXISTING.id, profiles), "ready");
});

test("registration: resending a registration code never creates a second account", async () => {
  const service = fakeAuthService([EXISTING]);
  await requestRegistrationCode(service.api, "new.person@example.org");
  await resendCode(service.api, "new.person@example.org", "register");
  await resendCode(service.api, "NEW.person@example.org", "register");
  assert.equal(service.users.size, 2);
});

test("registration with an address that already has an account signs into it, with no duplicate", async () => {
  const service = fakeAuthService([EXISTING]);
  const profiles = new Map([[EXISTING.id, existingProfile]]);
  assert.equal((await requestRegistrationCode(service.api, EXISTING.email)).ok, true);
  const verified = await verifyCode(service.api, EXISTING.email, "123456", "register");
  assert.equal(verified.ok && verified.data.session.user.id, EXISTING.id);
  assert.equal(service.users.size, 1);
  assert.equal(gateFor(EXISTING.id, profiles), "ready");
});

test("a wrong code never signs anyone in, on either path", async () => {
  const service = fakeAuthService([EXISTING]);
  await requestSignInCode(service.api, EXISTING.email);
  for (const purpose of ["signin", "register"] as const) {
    const result = await verifyCode(service.api, EXISTING.email, "000000", purpose);
    assert.equal(result.ok, false);
  }
});
