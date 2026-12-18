import type { ElectricityEvent } from "./data";

/** Pure helpers for creating and restoring outage reports. No network access. */

export const DESCRIPTION_MAX_LENGTH = 1000;
// Guards against a mistyped year in a datetime-local field (for example 0026).
const EARLIEST_PLAUSIBLE_TIME = Date.UTC(2000, 0, 1);

export type ValidationResult<T> = { ok: true; value: T } | { ok: false; message: string };

const fail = (message: string): { ok: false; message: string } => ({ ok: false, message });

const pad = (value: number) => String(value).padStart(2, "0");

/** Value for an `<input type="datetime-local">`, in the viewer's local time, to the minute. */
export function toDateTimeLocalValue(date: Date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** Parses a datetime-local value as local time. Returns null when empty or invalid. */
export function parseDateTimeLocal(value: string): Date | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.valueOf()) ? null : date;
}

export interface OutageReportInput {
  areaId: string;
  /** A datetime-local value. */
  startedAt: string;
  description: string;
}

export interface ValidOutageReport {
  areaId: string;
  /** ISO 8601 UTC timestamp. */
  startedAt: string;
  description: string;
}

export function validateOutageReport(input: OutageReportInput, areas: ReadonlyArray<{ id: string }>, now: Date): ValidationResult<ValidOutageReport> {
  if (!areas.length) return fail("There are no areas available to attach to this report yet.");
  if (!input.areaId || !areas.some((area) => area.id === input.areaId)) return fail("Choose the area where the outage happened.");
  const started = parseDateTimeLocal(input.startedAt);
  if (!started) return fail("Enter when the outage started.");
  if (started.getTime() > now.getTime()) return fail("The outage start time must be in the past or present.");
  if (started.getTime() < EARLIEST_PLAUSIBLE_TIME) return fail("Check the year of the outage start time.");
  const description = input.description.trim();
  if (description.length > DESCRIPTION_MAX_LENGTH) return fail(`Keep the description to ${DESCRIPTION_MAX_LENGTH} characters or fewer.`);
  return { ok: true, value: { areaId: input.areaId, startedAt: started.toISOString(), description } };
}

export function isOutageOngoing(event: Pick<ElectricityEvent, "restored_at">) {
  return event.restored_at === null;
}

/**
 * Validates marking an existing, ongoing outage as restored. The database also enforces
 * `restored_at >= started_at`; the future-time check is applied here only.
 */
export function validateRestoration(event: Pick<ElectricityEvent, "started_at" | "restored_at">, restoredAt: string, now: Date): ValidationResult<{ restoredAt: string }> {
  if (!isOutageOngoing(event)) return fail("This outage already has a restoration time recorded.");
  const restored = parseDateTimeLocal(restoredAt);
  if (!restored) return fail("Enter when power was restored.");
  if (restored.getTime() < new Date(event.started_at).getTime()) return fail("Restoration can't be earlier than when the outage started.");
  if (restored.getTime() > now.getTime()) return fail("The restoration time must be in the past or present.");
  return { ok: true, value: { restoredAt: restored.toISOString() } };
}

/** The elapsed time between two of the person's own timestamps, for example "2 h 15 min". */
export function formatDuration(startIso: string, endIso: string) {
  const minutes = Math.floor((new Date(endIso).getTime() - new Date(startIso).getTime()) / 60000);
  if (!Number.isFinite(minutes) || minutes < 0) return "";
  if (minutes < 1) return "under a minute";
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return minutes % 60 ? `${hours} h ${minutes % 60} min` : `${hours} h`;
  const days = Math.floor(hours / 24);
  return hours % 24 ? `${days} d ${hours % 24} h` : `${days} d`;
}

function readString(value: unknown, key: string) {
  if (typeof value !== "object" || value === null) return "";
  const field = (value as Record<string, unknown>)[key];
  return typeof field === "string" ? field : "";
}

/** Turns a failed create or restore request into a message a person can act on. */
export function describeOutageError(error: unknown, action: "report" | "restore") {
  const code = readString(error, "code");
  const name = readString(error, "name");
  const text = `${readString(error, "message")} ${readString(error, "details")}`;

  if (name === "OutageNotRestorableError") return "This report was already marked restored or is no longer available. Your records have been refreshed.";
  if (text.includes("electricity_events_reported_after_start_check")) return "That start time is later than the server's clock. Check your device's date and time, then try again.";
  if (text.includes("electricity_events_interval_check")) return "Restoration can't be earlier than when the outage started.";
  if (code === "23503" || text.includes("electricity_events_area_id_fkey")) return "That area is no longer available. Refresh the page and choose another area.";
  if (code === "42501" || /row-level security|permission denied/i.test(text)) return "Your account isn't permitted to do that. Sign out and back in, then try again.";
  // A database request comes back from postgrest-js as a plain object with no `name`; it names the
  // failure in the message instead ("RequestTimeoutError: The request timed out."). Accept both shapes.
  const timedOut = name === "RequestTimeoutError" || readString(error, "message").startsWith("RequestTimeoutError:");
  if (timedOut) return action === "report"
    ? "The request took too long, so we can't confirm it was saved. Check your Activity page before trying again, to avoid a duplicate report."
    : "The request took too long, so we can't confirm it was saved. Refresh your records before trying again.";
  if (/failed to fetch|networkerror|network request failed|load failed/i.test(text)) return "We couldn't reach GridReceipt. Check your connection and try again.";
  return action === "report"
    ? "We couldn't save this report. Please try again."
    : "We couldn't record the restoration. Please try again.";
}
