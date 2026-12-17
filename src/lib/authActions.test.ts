import assert from "node:assert/strict";
import test from "node:test";
import type { Session, User } from "@supabase/supabase-js";
import { requestSignInCode, resendCode, resendSignupCode, startGoogleSignIn, verifyCode, type OtpAuthApi } from "./authActions.ts";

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

test("requesting a code sends a normalized email, creates the user if needed, and sends no redirect", async () => {
  const { api, calls } = stubApi();
  const result = await requestSignInCode(api, "  Amina@Example.COM ");
  assert.deepEqual(result, { ok: true, data: { email: "amina@example.com" } });
  assert.deepEqual(calls, [{ method: "signInWithOtp", args: { email: "amina@example.com", options: { shouldCreateUser: true } } }]);
  assert.equal("emailRedirectTo" in (calls[0].args as { options: object }).options, false);
});

test("an invalid email makes no network call", async () => {
  const { api, calls } = stubApi();
  const result = await requestSignInCode(api, "not-an-email");
  assert.equal(result.ok, false);
  assert.equal(!result.ok && result.kind, "validation");
  assert.deepEqual(calls, []);
});

test("shouldCreateUser can be turned off", async () => {
  const { api, calls } = stubApi();
  await requestSignInCode(api, "a@example.com", false);
  assert.deepEqual((calls[0].args as { options: unknown }).options, { shouldCreateUser: false });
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

test("resend uses the call that matches the kind of code in progress", async () => {
  const signin = stubApi();
  await resendCode(signin.api, "a@example.com", "signin");
  assert.deepEqual(signin.calls.map((call) => call.method), ["signInWithOtp"]);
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
