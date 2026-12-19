import assert from "node:assert/strict";
import test from "node:test";
import {
  checkInMessage, isQuietHour, localHour, notifyAll, parseQuietHours, secondsLeftInHour, secretsMatch, type NotifyTarget,
} from "./pulsecheckNotify.ts";

const at = (utcHour: number, minute = 0) => new Date(Date.UTC(2026, 11, 19, utcHour, minute));

test("local hour is West Africa Time (UTC+1, no daylight saving)", () => {
  assert.equal(localHour(at(5)), 6);
  assert.equal(localHour(at(23)), 0);
});

test("quiet hours default to 22:00-07:00 WAT and wrap past midnight", () => {
  const quiet = parseQuietHours(undefined);
  assert.deepEqual(quiet, { start: 22, end: 7 });
  assert.equal(isQuietHour(at(20, 59), quiet), false, "21:59 WAT is not quiet");
  assert.equal(isQuietHour(at(21), quiet), true, "22:00 WAT is quiet");
  assert.equal(isQuietHour(at(3), quiet), true, "04:00 WAT is quiet");
  assert.equal(isQuietHour(at(5, 59), quiet), true, "06:59 WAT is quiet");
  assert.equal(isQuietHour(at(6), quiet), false, "07:00 WAT is not quiet");
});

test("quiet hours can be a same-day range or switched off; nonsense is rejected", () => {
  const midday = parseQuietHours("12-14");
  assert.equal(isQuietHour(at(11), midday), true);
  assert.equal(isQuietHour(at(13), midday), false);
  assert.equal(parseQuietHours("off"), null);
  assert.equal(parseQuietHours(""), null);
  assert.equal(parseQuietHours("5-5"), null);
  assert.equal(isQuietHour(at(3), null), false);
  assert.throws(() => parseQuietHours("10pm-7am"), /invalid quiet hours/);
  assert.throws(() => parseQuietHours("22-24"), /0-23/);
});

test("notifications expire with their hour and are tagged by hour", () => {
  assert.equal(secondsLeftInHour(at(5, 0)), 3600);
  assert.equal(secondsLeftInHour(at(5, 30)), 1800);
  assert.equal(secondsLeftInHour(new Date(Date.UTC(2026, 11, 19, 5, 59, 50))), 60, "never below a minute");
  assert.equal(checkInMessage(at(5, 2)).tag, "pulsecheck-2026-12-19T05");
  assert.equal(checkInMessage(at(5, 2)).url, "/app");
});

test("notifyAll sorts outcomes, survives thrown errors and respects the concurrency limit", async () => {
  const targets: NotifyTarget[] = ["ok-1", "gone-1", "fail-1", "throw-1", "ok-2"].map((id) => ({
    subscription_id: id, endpoint: `https://push.example.test/${id}`, p256dh: "k", auth: "a",
  }));
  let active = 0;
  let peak = 0;
  const summary = await notifyAll(targets, async (target) => {
    active++; peak = Math.max(peak, active);
    await new Promise((resolve) => setTimeout(resolve, 5));
    active--;
    if (target.subscription_id.startsWith("throw")) throw new Error("network down");
    if (target.subscription_id.startsWith("gone")) return { status: 410, ok: false, gone: true };
    if (target.subscription_id.startsWith("fail")) return { status: 500, ok: false, gone: false };
    return { status: 201, ok: true, gone: false };
  }, 2);
  assert.equal(summary.targets, 5);
  assert.deepEqual(summary.sent.sort(), ["ok-1", "ok-2"]);
  assert.deepEqual(summary.gone, ["gone-1"]);
  assert.deepEqual(summary.failed.sort(), ["fail-1", "throw-1"]);
  assert.equal(peak, 2);
  assert.deepEqual(await notifyAll([], async () => ({ status: 201, ok: true, gone: false })), { targets: 0, sent: [], gone: [], failed: [] });
});

test("the cron secret must match exactly and be configured", () => {
  assert.equal(secretsMatch("s3cret-value", "s3cret-value"), true);
  assert.equal(secretsMatch("s3cret-valuE", "s3cret-value"), false);
  assert.equal(secretsMatch("s3cret", "s3cret-value"), false);
  assert.equal(secretsMatch(null, "s3cret-value"), false);
  assert.equal(secretsMatch("anything", undefined), false);
  assert.equal(secretsMatch("", ""), false);
});
