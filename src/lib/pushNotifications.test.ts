import assert from "node:assert/strict";
import test from "node:test";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  base64UrlToBytes, describePushError, disablePush, enablePush, pushAvailability, sendTestPush, subscribeArgs, syncPush,
  type NotificationLike, type PushEnvironment, type PushRegistrationLike, type PushSubscriptionLike,
} from "./pushNotifications.ts";

const env = (overrides: Partial<PushEnvironment> = {}): PushEnvironment => ({
  vapidPublicKey: "BPublicKey", hasServiceWorker: true, hasPushManager: true, hasNotification: true,
  permission: "default", isAppleMobile: false, isStandalone: false, ...overrides,
});

function fakeSubscription(endpoint = "https://push.example.test/sub-1"): PushSubscriptionLike & { unsubscribed: boolean } {
  return {
    endpoint, unsubscribed: false,
    toJSON: () => ({ endpoint, keys: { p256dh: "P".repeat(87), auth: "a".repeat(22) } }),
    async unsubscribe() { this.unsubscribed = true; return true; },
  };
}

function fakeRegistration(existing: PushSubscriptionLike | null) {
  const calls: unknown[] = [];
  const registration: PushRegistrationLike = {
    pushManager: {
      getSubscription: async () => existing,
      subscribe: async (options) => { calls.push(options); return fakeSubscription("https://push.example.test/new"); },
    },
  };
  return { registration, calls };
}

function fakeClient(result: { error?: unknown; data?: unknown } = {}) {
  const calls: { op: string; args: unknown[] }[] = [];
  const builder = {
    delete: () => { calls.push({ op: "delete", args: [] }); return builder; },
    eq: (...args: unknown[]) => { calls.push({ op: "eq", args }); return Promise.resolve({ error: result.error ?? null }); },
  };
  const client = {
    rpc: async (...args: unknown[]) => { calls.push({ op: "rpc", args }); return { data: "id", error: result.error ?? null }; },
    from: (...args: unknown[]) => { calls.push({ op: "from", args }); return builder; },
    functions: { invoke: async (...args: unknown[]) => { calls.push({ op: "invoke", args }); return { data: result.data ?? null, error: result.error ?? null }; } },
  };
  return { client: client as unknown as SupabaseClient, calls };
}

const notification = (permission: NotificationPermission, answer: NotificationPermission = permission) => {
  const asked: boolean[] = [];
  const value: NotificationLike = { permission, requestPermission: async () => { asked.push(true); return answer; } };
  return { value, asked };
};

test("availability: hidden without a VAPID key, install-first on iPhone, blocked when denied", () => {
  assert.equal(pushAvailability(env({ vapidPublicKey: undefined })), "unconfigured");
  assert.equal(pushAvailability(env({ isAppleMobile: true, isStandalone: false })), "needs-install");
  assert.equal(pushAvailability(env({ isAppleMobile: true, isStandalone: true })), "available");
  assert.equal(pushAvailability(env({ isAppleMobile: true, isStandalone: true, hasPushManager: false })), "unsupported", "an older iOS Home Screen app");
  assert.equal(pushAvailability(env({ hasServiceWorker: false })), "unsupported");
  assert.equal(pushAvailability(env({ hasNotification: false })), "unsupported");
  assert.equal(pushAvailability(env({ permission: "denied" })), "blocked");
  assert.equal(pushAvailability(env({ permission: "granted" })), "available");
});

test("base64url VAPID keys decode to raw bytes", () => {
  assert.deepEqual([...base64UrlToBytes("AQID_-8")], [1, 2, 3, 255, 239]);
});

test("subscription arguments carry the endpoint and both keys, or fail loudly", () => {
  assert.deepEqual(subscribeArgs(fakeSubscription()), { p_endpoint: "https://push.example.test/sub-1", p_p256dh: "P".repeat(87), p_auth: "a".repeat(22) });
  const broken = { ...fakeSubscription(), toJSON: () => ({ endpoint: "https://push.example.test/x", keys: {} }) };
  assert.throws(() => subscribeArgs(broken), /incomplete/);
});

test("turning on asks permission, subscribes with the VAPID key and saves through the RPC", async () => {
  const { registration, calls: subscribeCalls } = fakeRegistration(null);
  const { client, calls } = fakeClient();
  const perm = notification("default", "granted");
  assert.deepEqual(await enablePush(client, registration, perm.value, "AQID"), { ok: true });
  assert.equal(perm.asked.length, 1);
  assert.deepEqual(subscribeCalls, [{ userVisibleOnly: true, applicationServerKey: new Uint8Array([1, 2, 3]) }]);
  assert.deepEqual(calls, [{ op: "rpc", args: ["pulsecheck_push_subscribe", { p_endpoint: "https://push.example.test/new", p_p256dh: "P".repeat(87), p_auth: "a".repeat(22) }] }]);
});

test("turning on reuses an existing browser subscription and doesn't ask again when already granted", async () => {
  const { registration, calls: subscribeCalls } = fakeRegistration(fakeSubscription());
  const { client, calls } = fakeClient();
  const perm = notification("granted");
  assert.deepEqual(await enablePush(client, registration, perm.value, "AQID"), { ok: true });
  assert.equal(perm.asked.length, 0);
  assert.equal(subscribeCalls.length, 0);
  assert.equal((calls[0].args[1] as { p_endpoint: string }).p_endpoint, "https://push.example.test/sub-1");
});

test("a refused or dismissed permission saves nothing", async () => {
  for (const [answer, reason] of [["denied", "denied"], ["default", "dismissed"]] as const) {
    const { registration, calls: subscribeCalls } = fakeRegistration(null);
    const { client, calls } = fakeClient();
    assert.deepEqual(await enablePush(client, registration, notification("default", answer).value, "AQID"), { ok: false, reason });
    assert.equal(subscribeCalls.length, 0);
    assert.equal(calls.length, 0);
  }
});

test("a database error while saving is reported", async () => {
  const { registration } = fakeRegistration(fakeSubscription());
  const { client } = fakeClient({ error: { message: "boom" } });
  await assert.rejects(enablePush(client, registration, notification("granted").value, "AQID"));
});

test("turning off deletes this browser's row first, then unsubscribes the browser", async () => {
  const subscription = fakeSubscription();
  const { client, calls } = fakeClient();
  await disablePush(client, fakeRegistration(subscription).registration);
  assert.deepEqual(calls, [
    { op: "from", args: ["push_subscriptions"] }, { op: "delete", args: [] }, { op: "eq", args: ["endpoint", "https://push.example.test/sub-1"] },
  ]);
  assert.equal(subscription.unsubscribed, true);
});

test("if deleting the row fails, the browser stays subscribed so the person can retry", async () => {
  const subscription = fakeSubscription();
  const { client } = fakeClient({ error: { message: "offline" } });
  await assert.rejects(disablePush(client, fakeRegistration(subscription).registration));
  assert.equal(subscription.unsubscribed, false);
});

test("sync refreshes the saved subscription only when permission and a subscription exist", async () => {
  const { client, calls } = fakeClient();
  assert.equal(await syncPush(client, fakeRegistration(fakeSubscription()).registration, "granted"), true);
  assert.equal(calls.length, 1);
  assert.equal(await syncPush(client, fakeRegistration(null).registration, "granted"), false);
  assert.equal(await syncPush(client, fakeRegistration(fakeSubscription()).registration, "default"), false);
  assert.equal(calls.length, 1);
});

test("a test send calls the notifier in test mode and reports how many browsers got it", async () => {
  const { client, calls } = fakeClient({ data: { sent: 2 } });
  assert.equal(await sendTestPush(client), 2);
  assert.deepEqual(calls, [{ op: "invoke", args: ["pulsecheck-notify", { body: { mode: "test" } }] }]);
});

test("push errors become plain messages", () => {
  assert.match(describePushError(new Error("AbortError: Registration failed - push service error")), /push service refused/);
  assert.match(describePushError({ message: "Could not find the function public.pulsecheck_push_subscribe" }), /aren't switched on/);
  assert.match(describePushError(new Error("Failed to send a request to the Edge Function")), /couldn't reach/);
  assert.match(describePushError("weird"), /couldn't update notifications/);
});
