// Mirrors the SQL allowlist tests in supabase/tests/pulsecheck_push.test.sql.
import assert from "node:assert/strict";
import test from "node:test";
import { isAllowedPushEndpoint } from "./pushEndpoint.ts";

test("real browser push service endpoints are accepted", () => {
  for (const endpoint of [
    "https://fcm.googleapis.com/fcm/send/abc:APA91b",
    "https://fcm.googleapis.com/wp/abc",
    "https://updates.push.services.mozilla.com/wpush/v2/gAAAA",
    "https://web.push.apple.com/QGcV",
    "https://wns2-par02p.notify.windows.com/w/?token=abc",
    "https://FCM.googleapis.com:443/fcm/send/abc",
  ]) assert.equal(isAllowedPushEndpoint(endpoint), true, endpoint);
});

test("anything else is refused, including look-alikes and URL tricks", () => {
  for (const endpoint of [
    "https://attacker.example/collect",
    "https://fcm.googleapis.com.attacker.example/fcm/send/x",
    "https://fcm.googleapis.com@attacker.example/fcm/send/x",
    "https://user:pass@fcm.googleapis.com/fcm/send/x",
    "https://fcm.googleapis.com:8443/fcm/send/x",
    "http://fcm.googleapis.com/fcm/send/x",
    "https://attacker.example/?next=https://fcm.googleapis.com/",
    "https://notify.windows.com.attacker.example/w/",
    "https://fcm.googleapis.com",
    "https://127.0.0.1/fcm/send/x",
    "https://[::1]/fcm/send/x",
    "https://fcm.googleapis.com/fcm/send/x#frag",
    "https://fcm.googleapis.com/ /x",
    "https://fcm.googleapis.com\\@attacker.example/x",
    "https://fcm.googleapis.com/" + "a".repeat(1024),
    "not a url",
  ]) assert.equal(isAllowedPushEndpoint(endpoint), false, endpoint);
});
