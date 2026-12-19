import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * What the device can do about PulseCheck notifications.
 * - unconfigured: this deployment has no VAPID public key, so the feature stays hidden.
 * - unsupported: the browser has no service worker or Push API.
 * - needs-install: iPhone/iPad Safari, which only allows push from a Home Screen app.
 * - blocked: the person denied notifications for this site in the browser.
 * - available: notifications can be turned on.
 */
export type PushAvailability = "unconfigured" | "unsupported" | "needs-install" | "blocked" | "available";

export interface PushEnvironment {
  vapidPublicKey: string | undefined;
  hasServiceWorker: boolean;
  hasPushManager: boolean;
  hasNotification: boolean;
  permission: NotificationPermission | null;
  isAppleMobile: boolean;
  isStandalone: boolean;
}

export interface PushSubscriptionLike {
  endpoint: string;
  toJSON(): { endpoint?: string; keys?: Record<string, string> };
  unsubscribe(): Promise<boolean>;
}

export interface PushRegistrationLike {
  pushManager: {
    getSubscription(): Promise<PushSubscriptionLike | null>;
    subscribe(options: { userVisibleOnly: boolean; applicationServerKey: Uint8Array<ArrayBuffer> }): Promise<PushSubscriptionLike>;
  };
}

export interface NotificationLike {
  permission: NotificationPermission;
  requestPermission(): Promise<NotificationPermission>;
}

export function readPushEnvironment(vapidPublicKey: string | undefined): PushEnvironment {
  const nav = typeof navigator === "undefined" ? undefined : navigator;
  const hasNotification = typeof Notification !== "undefined";
  const userAgent = nav?.userAgent ?? "";
  // iPadOS reports itself as a Mac; touch support tells them apart.
  const isAppleMobile = /iPhone|iPad|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && (nav?.maxTouchPoints ?? 0) > 1);
  const isStandalone = typeof window !== "undefined"
    && (window.matchMedia?.("(display-mode: standalone)").matches || (nav as Navigator & { standalone?: boolean } | undefined)?.standalone === true);
  return {
    vapidPublicKey: vapidPublicKey?.trim() || undefined,
    hasServiceWorker: !!nav && "serviceWorker" in nav,
    hasPushManager: typeof window !== "undefined" && "PushManager" in window,
    hasNotification,
    permission: hasNotification ? Notification.permission : null,
    isAppleMobile,
    isStandalone: !!isStandalone,
  };
}

export function pushAvailability(env: PushEnvironment): PushAvailability {
  if (!env.vapidPublicKey) return "unconfigured";
  if (env.isAppleMobile && !env.isStandalone) return "needs-install";
  if (!env.hasServiceWorker || !env.hasPushManager || !env.hasNotification) return "unsupported";
  if (env.permission === "denied") return "blocked";
  return "available";
}

export function base64UrlToBytes(value: string): Uint8Array<ArrayBuffer> {
  const normalized = value.trim().replace(/-/g, "+").replace(/_/g, "/").replace(/=+$/, "");
  const binary = atob(normalized + "=".repeat((4 - (normalized.length % 4)) % 4));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/** The arguments for pulsecheck_push_subscribe, or an error if the browser gave an incomplete subscription. */
export function subscribeArgs(subscription: PushSubscriptionLike) {
  const json = subscription.toJSON();
  const endpoint = json.endpoint ?? subscription.endpoint;
  const p256dh = json.keys?.p256dh;
  const auth = json.keys?.auth;
  if (!endpoint || !p256dh || !auth) throw new Error("The browser returned an incomplete push subscription.");
  return { p_endpoint: endpoint, p_p256dh: p256dh, p_auth: auth };
}

export type EnableResult = { ok: true } | { ok: false; reason: "denied" | "dismissed" };

/**
 * Asks for permission (call only from a click), subscribes this browser and saves the subscription.
 * Reuses an existing browser subscription when there is one.
 */
export async function enablePush(
  client: SupabaseClient, registration: PushRegistrationLike, notification: NotificationLike, vapidPublicKey: string,
): Promise<EnableResult> {
  const permission = notification.permission === "granted" ? "granted" : await notification.requestPermission();
  if (permission !== "granted") return { ok: false, reason: permission === "denied" ? "denied" : "dismissed" };
  const subscription = await registration.pushManager.getSubscription()
    ?? await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: base64UrlToBytes(vapidPublicKey) });
  const { error } = await client.rpc("pulsecheck_push_subscribe", subscribeArgs(subscription));
  if (error) throw error;
  return { ok: true };
}

/** Removes this browser's saved subscription, then unsubscribes it in the browser. */
export async function disablePush(client: SupabaseClient, registration: PushRegistrationLike): Promise<void> {
  const subscription = await registration.pushManager.getSubscription();
  if (!subscription) return;
  const { error } = await client.from("push_subscriptions").delete().eq("endpoint", subscription.endpoint);
  if (error) throw error;
  await subscription.unsubscribe();
}

/**
 * Whether notifications are on for this browser. When they are, the saved subscription is refreshed,
 * so a subscription the browser rotated, or one that moved accounts on a shared device, stays current.
 */
export async function syncPush(client: SupabaseClient, registration: PushRegistrationLike, permission: NotificationPermission | null): Promise<boolean> {
  if (permission !== "granted") return false;
  const subscription = await registration.pushManager.getSubscription();
  if (!subscription) return false;
  const { error } = await client.rpc("pulsecheck_push_subscribe", subscribeArgs(subscription));
  if (error) throw error;
  return true;
}

/** Asks the server to send a test notification to the signed-in person's own browsers. */
export async function sendTestPush(client: SupabaseClient): Promise<number> {
  const { data, error } = await client.functions.invoke<{ sent?: number }>("pulsecheck-notify", { body: { mode: "test" } });
  if (error) throw error;
  return data?.sent ?? 0;
}

export function describePushError(error: unknown): string {
  const message = error instanceof Error ? error.message : typeof error === "object" && error && "message" in error ? String((error as { message: unknown }).message) : "";
  if (/AbortError|push service error|Registration failed/i.test(message)) return "Your browser's push service refused the request. Try again later.";
  if (/23514|push_subscriptions_endpoint/i.test(message) || (typeof error === "object" && error && (error as { code?: string }).code === "23514")) return "This browser's push service isn't supported for check-in notifications.";
  if (/PGRST202|42883|Could not find the function/i.test(message)) return "Check-in notifications aren't switched on yet.";
  if (/Failed to send a request|FunctionsFetchError|Failed to fetch|NetworkError/i.test(message)) return "We couldn't reach GridReceipt. Check your connection and try again.";
  return "We couldn't update notifications. Please try again.";
}
