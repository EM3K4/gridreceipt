// The parts of the hourly PulseCheck notifier that do not touch the network or the database.

import type { PushTarget, SendResult } from "./webpush.ts";

export interface NotifyTarget extends PushTarget {
  subscription_id: string;
}

export interface NotifySummary {
  targets: number;
  sent: string[];
  gone: string[];
  failed: string[];
}

/** West Africa Time has no daylight saving, so a fixed offset is exact. */
export const WAT_OFFSET_HOURS = 1;

/**
 * Parses quiet hours written as "22-7" (from 22:00 up to 07:00 local time). Empty or "off" turns them
 * off. Anything else is rejected rather than guessed at.
 */
export function parseQuietHours(spec: string | undefined): { start: number; end: number } | null {
  const text = (spec ?? "22-7").trim().toLowerCase();
  if (text === "" || text === "off") return null;
  const match = /^(\d{1,2})-(\d{1,2})$/.exec(text);
  if (!match) throw new Error(`invalid quiet hours "${spec}"; use a form like 22-7, or off`);
  const start = Number(match[1]);
  const end = Number(match[2]);
  if (start > 23 || end > 23) throw new Error(`invalid quiet hours "${spec}"; hours run 0-23`);
  return start === end ? null : { start, end };
}

export function localHour(at: Date, offsetHours = WAT_OFFSET_HOURS): number {
  return (((at.getUTCHours() + offsetHours) % 24) + 24) % 24;
}

export function isQuietHour(at: Date, quiet: { start: number; end: number } | null, offsetHours = WAT_OFFSET_HOURS): boolean {
  if (!quiet) return false;
  const hour = localHour(at, offsetHours);
  return quiet.start < quiet.end ? hour >= quiet.start && hour < quiet.end : hour >= quiet.start || hour < quiet.end;
}

/** The hour a check-in belongs to, as the database's date_trunc('hour', now()) sees it. */
export function hourStart(at: Date): Date {
  const start = new Date(at);
  start.setUTCMinutes(0, 0, 0);
  return start;
}

/** Seconds left in the hour, so an undelivered notification is dropped once its check-in has closed. */
export function secondsLeftInHour(at: Date): number {
  return Math.max(60, Math.floor((hourStart(at).getTime() + 3_600_000 - at.getTime()) / 1000));
}

export function checkInMessage(at: Date) {
  return {
    title: "PulseCheck",
    body: "Is the electricity on where you are? This hour's check-in is open.",
    url: "/app",
    tag: `pulsecheck-${hourStart(at).toISOString().slice(0, 13)}`,
  };
}

export function testMessage() {
  return {
    title: "PulseCheck notifications are on",
    body: "This is a test. You'll be told when each hourly check-in opens.",
    url: "/app",
    tag: "pulsecheck-test",
  };
}

/** Sends to every target with limited concurrency and sorts the outcomes for bookkeeping. */
export async function notifyAll(
  targets: NotifyTarget[],
  send: (target: NotifyTarget) => Promise<SendResult>,
  concurrency = 10,
): Promise<NotifySummary> {
  const summary: NotifySummary = { targets: targets.length, sent: [], gone: [], failed: [] };
  let next = 0;
  const worker = async () => {
    while (next < targets.length) {
      const target = targets[next++];
      try {
        const result = await send(target);
        if (result.ok) summary.sent.push(target.subscription_id);
        else if (result.gone) summary.gone.push(target.subscription_id);
        else summary.failed.push(target.subscription_id);
      } catch {
        summary.failed.push(target.subscription_id);
      }
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(concurrency, targets.length)) }, worker));
  return summary;
}

/** Compares secrets without stopping at the first differing character. */
export function secretsMatch(given: string | null, expected: string | undefined): boolean {
  if (!given || !expected) return false;
  let diff = given.length ^ expected.length;
  for (let i = 0; i < Math.max(given.length, expected.length); i++) {
    diff |= (given.charCodeAt(i) || 0) ^ (expected.charCodeAt(i) || 0);
  }
  return diff === 0;
}
