// PulseCheck notifier (Supabase Edge Function).
//
// POST with header `x-pulsecheck-cron-secret` (from Supabase Cron, once an hour): notifies every
// subscribed browser whose owner has a saved area and has not answered this hour's check-in.
// POST with a signed-in user's `Authorization: Bearer <access token>` and body {"mode":"test"}:
// sends a test notification to that user's own browsers only.
//
// Secrets (Supabase dashboard > Edge Functions > Secrets, never in the frontend):
//   VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT, PULSECHECK_CRON_SECRET
//   PULSECHECK_QUIET_HOURS (optional, West Africa Time, default "22-7"; "off" to disable)
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase.

import { createClient } from "jsr:@supabase/supabase-js@2";
import { sendWebPush, type VapidKeys } from "../_shared/webpush.ts";
import {
  checkInMessage, isQuietHour, notifyAll, parseQuietHours, secondsLeftInHour, secretsMatch, testMessage,
  type NotifyTarget,
} from "../_shared/pulsecheckNotify.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
}

function requireEnv(name: string): string {
  const value = Deno.env.get(name);
  if (!value) throw new Error(`missing secret ${name}`);
  return value;
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (request.method !== "POST") return json({ error: "method not allowed" }, 405);

  let vapid: VapidKeys;
  let admin;
  try {
    vapid = { publicKey: requireEnv("VAPID_PUBLIC_KEY"), privateKey: requireEnv("VAPID_PRIVATE_KEY"), subject: requireEnv("VAPID_SUBJECT") };
    admin = createClient(requireEnv("SUPABASE_URL"), requireEnv("SUPABASE_SERVICE_ROLE_KEY"), {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  } catch (error) {
    console.error(String(error));
    return json({ error: "notifications are not configured" }, 503);
  }

  const now = new Date();
  const isCron = secretsMatch(request.headers.get("x-pulsecheck-cron-secret"), Deno.env.get("PULSECHECK_CRON_SECRET"));

  if (isCron) {
    let quiet;
    try { quiet = parseQuietHours(Deno.env.get("PULSECHECK_QUIET_HOURS")); }
    catch (error) { console.error(String(error)); return json({ error: "invalid quiet hours setting" }, 500); }
    if (isQuietHour(now, quiet)) return json({ skipped: "quiet hours" });

    const { data, error } = await admin.rpc("pulsecheck_push_targets", { p_at: now.toISOString() });
    if (error) { console.error("targets", error.message); return json({ error: "could not load targets" }, 500); }
    const targets = (data ?? []) as NotifyTarget[];
    const message = JSON.stringify(checkInMessage(now));
    const summary = await notifyAll(targets, (target) =>
      sendWebPush(target, message, vapid, { ttl: secondsLeftInHour(now), urgency: "normal", topic: "pulsecheck" }));
    await recordResults(admin, summary.sent, summary.gone, summary.failed, now);
    return json({ targets: summary.targets, sent: summary.sent.length, removed: summary.gone.length, failed: summary.failed.length });
  }

  // Test send for the signed-in caller.
  const token = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  let body: { mode?: string } = {};
  try { body = await request.json(); } catch { /* handled below */ }
  if (!token || body.mode !== "test") return json({ error: "unauthorized" }, 401);
  const { data: userData, error: userError } = await admin.auth.getUser(token);
  if (userError || !userData.user) return json({ error: "unauthorized" }, 401);

  const { data: rows, error: rowsError } = await admin
    .from("push_subscriptions")
    .select("id, endpoint, p256dh, auth")
    .eq("user_id", userData.user.id);
  if (rowsError) { console.error("test subscriptions", rowsError.message); return json({ error: "could not load your browsers" }, 500); }
  const targets = (rows ?? []).map((row) => ({ subscription_id: row.id, endpoint: row.endpoint, p256dh: row.p256dh, auth: row.auth }));
  const message = JSON.stringify(testMessage());
  const summary = await notifyAll(targets, (target) => sendWebPush(target, message, vapid, { ttl: 300, urgency: "high" }));
  await recordResults(admin, summary.sent, summary.gone, summary.failed, now);
  return json({ targets: summary.targets, sent: summary.sent.length, removed: summary.gone.length, failed: summary.failed.length });
});

// deno-lint-ignore no-explicit-any
async function recordResults(admin: any, sent: string[], gone: string[], failed: string[], now: Date) {
  if (sent.length) {
    const { error } = await admin.from("push_subscriptions").update({ last_sent_at: now.toISOString(), failure_count: 0 }).in("id", sent);
    if (error) console.error("record sent", error.message);
  }
  if (gone.length) {
    const { error } = await admin.from("push_subscriptions").delete().in("id", gone);
    if (error) console.error("remove gone", error.message);
  }
  if (failed.length) {
    const { data, error } = await admin.from("push_subscriptions").select("id, failure_count").in("id", failed);
    if (error) { console.error("read failures", error.message); return; }
    for (const row of data ?? []) {
      const { error: updateError } = await admin.from("push_subscriptions").update({ failure_count: row.failure_count + 1 }).eq("id", row.id);
      if (updateError) console.error("record failure", updateError.message);
    }
  }
}
