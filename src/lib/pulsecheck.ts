import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * PulseCheck: point-in-time electricity check-ins for an area the person has saved.
 *
 * Delivery goes through the `pulsecheck_join_current_checkin` database function (one shared prompt
 * per area and hour, one assignment per person). Answers are inserted directly under the existing
 * RLS policy, which enforces ownership, delivery, the prompt window and cancellation; the unique
 * constraint allows one answer per assignment. Every read here is the person's own rows only.
 */

export type PulseResponseValue = "electricity_available" | "no_electricity" | "unsure";
export const PULSE_RESPONSE_VALUES: readonly PulseResponseValue[] = ["electricity_available", "no_electricity", "unsure"];

export const PULSE_RESPONSE_LABELS: Record<PulseResponseValue, string> = {
  electricity_available: "Electricity available",
  no_electricity: "No electricity",
  unsure: "Not sure",
};

export type AssignmentStatus = "assigned" | "delivered" | "responded" | "expired" | "cancelled";

export interface SavedArea {
  id: string;
  area_id: string;
  created_at: string;
}

export interface PulseCheckIn {
  assignment_id: string;
  prompt_id: string;
  area_id: string;
  scheduled_at: string;
  expires_at: string;
  assignment_status: AssignmentStatus;
  delivered_at: string | null;
  responded_at: string | null;
  /** The database clock when the check-in was returned. */
  server_time: string;
}

export interface PulseResponse {
  assignment_id: string;
  response_value: PulseResponseValue;
  observed_at: string;
  submitted_at: string;
}

export type CheckInState = "answerable" | "answered" | "expired" | "unavailable";

/** What the person can do with a check-in at `now`. Mirrors the database rules; the database still decides. */
export function checkInState(checkIn: Pick<PulseCheckIn, "assignment_status" | "scheduled_at" | "expires_at" | "delivered_at">, now: Date): CheckInState {
  const time = now.getTime();
  // Once the window ends, an answered check-in gives way to the next hour's, so the card never sits on an old answer.
  if (checkIn.assignment_status === "responded") return time >= Date.parse(checkIn.expires_at) ? "expired" : "answered";
  if (checkIn.assignment_status === "cancelled" || checkIn.assignment_status === "assigned" || !checkIn.delivered_at) return "unavailable";
  if (time >= Date.parse(checkIn.expires_at)) return "expired";
  if (time < Date.parse(checkIn.scheduled_at)) return "unavailable";
  return "answerable";
}

/** Whole minutes left in the check-in window, never negative. */
export function minutesLeft(checkIn: Pick<PulseCheckIn, "expires_at">, now: Date) {
  return Math.max(0, Math.ceil((Date.parse(checkIn.expires_at) - now.getTime()) / 60000));
}

/**
 * How far the database clock is ahead of this device, measured when a check-in arrives. The
 * device time at receipt is later than the server's, so this errs towards an earlier estimate.
 */
export function clockOffsetMs(serverTimeIso: string, receivedAt: Date) {
  const offset = Date.parse(serverTimeIso) - receivedAt.getTime();
  return Number.isFinite(offset) ? offset : 0;
}

const OBSERVATION_MARGIN_MS = 1000;

/**
 * The observation time to send. The response policy refuses one later than the database clock or
 * outside the prompt window, so a device whose clock runs fast would otherwise be refused. The
 * estimate is the device time corrected by the measured offset, a second early, and never before
 * delivery (which is itself inside the window) or at or after the window's end.
 */
export function observedAtFor(checkIn: Pick<PulseCheckIn, "delivered_at" | "scheduled_at" | "expires_at">, deviceNow: Date, offsetMs: number) {
  const estimate = deviceNow.getTime() + offsetMs - OBSERVATION_MARGIN_MS;
  const earliest = Date.parse(checkIn.delivered_at ?? checkIn.scheduled_at);
  const latest = Date.parse(checkIn.expires_at) - OBSERVATION_MARGIN_MS;
  return new Date(Math.max(earliest, Math.min(estimate, latest)));
}

export function isPulseResponseValue(value: unknown): value is PulseResponseValue {
  return typeof value === "string" && (PULSE_RESPONSE_VALUES as readonly string[]).includes(value);
}

/** The columns a client may send. `submitted_at` is left to the database. */
export function responseInsertPayload(userId: string, assignmentId: string, value: PulseResponseValue, observedAt: Date) {
  return { assignment_id: assignmentId, respondent_id: userId, response_value: value, observed_at: observedAt.toISOString() };
}

/** The saved location used for check-ins: the most recently saved one. `locations` may be in any order. */
export function pickHomeLocation(locations: readonly SavedArea[]): SavedArea | null {
  if (!locations.length) return null;
  return [...locations].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))[0];
}

function readString(value: unknown, key: string) {
  if (typeof value !== "object" || value === null) return "";
  const field = (value as Record<string, unknown>)[key];
  return typeof field === "string" ? field : "";
}

/** Turns a failed PulseCheck request into a message a person can act on. */
export function describePulseError(error: unknown, action: "join" | "respond" | "save-area") {
  const code = readString(error, "code");
  const message = readString(error, "message");
  const text = `${message} ${readString(error, "details")}`;

  if (readString(error, "name") === "RequestTimeoutError" || message.startsWith("RequestTimeoutError:")) {
    return action === "respond"
      ? "The request took too long, so we can't confirm your answer was saved. Refresh before answering again."
      : "The request took too long. Check your connection and try again.";
  }
  if (/failed to fetch|networkerror|network request failed|load failed/i.test(text)) return "We couldn't reach GridReceipt. Check your connection and try again.";
  // The database function is missing: the PulseCheck migration has not been applied to this project.
  if (code === "PGRST202" || code === "42883" || /could not find the function/i.test(text)) return "Check-ins aren't switched on for this GridReceipt project yet.";
  if (code === "23505" || text.includes("pulsecheck_responses_one_per_assignment")) return "You've already answered this check-in.";
  if (code === "55000") return "This hour's check-in for your area is closed. A new one opens on the hour.";
  if (code === "42501" || /row-level security|permission denied/i.test(text)) {
    if (action === "respond") return "This check-in has closed or is no longer yours to answer. Refresh to get the current one.";
    if (action === "join") return "Save this area as yours before checking in.";
    return "Your account isn't permitted to do that. Sign out and back in, then try again.";
  }
  if (action === "respond") return "We couldn't save your answer. Please try again.";
  if (action === "save-area") return "We couldn't save your area. Please try again.";
  return "We couldn't start a check-in. Please try again.";
}

/** The person's saved areas. Coordinates are never requested. */
export async function fetchSavedAreas(client: SupabaseClient, userId: string) {
  const { data, error } = await client
    .from("user_locations")
    .select("id,area_id,created_at")
    .eq("owner_id", userId)
    .order("created_at", { ascending: false });
  if (error) throw error;
  return (data ?? []) as SavedArea[];
}

/**
 * Saves the person's check-in area. Only the area is stored, no coordinates. Changing area updates
 * the existing saved location instead of adding another row, so repeated changes never pile up.
 */
export async function saveCheckInArea(client: SupabaseClient, userId: string, areaId: string, existing: SavedArea | null) {
  if (existing?.area_id === areaId) return existing;
  const query = existing
    ? client.from("user_locations").update({ area_id: areaId }).eq("id", existing.id).eq("owner_id", userId)
    : client.from("user_locations").insert({ owner_id: userId, area_id: areaId });
  const { data, error } = await query.select("id,area_id,created_at").single();
  if (error) throw error;
  return data as SavedArea;
}

/** Joins (or rejoins) the current hourly check-in for a saved area. Safe to call repeatedly. */
export async function joinCurrentCheckIn(client: SupabaseClient, areaId: string) {
  const { data, error } = await client.rpc("pulsecheck_join_current_checkin", { p_area_id: areaId });
  if (error) throw error;
  const row = Array.isArray(data) ? data[0] : data;
  if (!row) throw new Error("No check-in was returned.");
  return row as PulseCheckIn;
}

export async function fetchOwnResponse(client: SupabaseClient, assignmentId: string) {
  const { data, error } = await client
    .from("pulsecheck_responses")
    .select("assignment_id,response_value,observed_at,submitted_at")
    .eq("assignment_id", assignmentId)
    .maybeSingle();
  if (error) throw error;
  return data as PulseResponse | null;
}

export async function submitPulseResponse(client: SupabaseClient, userId: string, assignmentId: string, value: PulseResponseValue, observedAt: Date) {
  if (!isPulseResponseValue(value)) throw new Error("Unknown answer.");
  const { data, error } = await client
    .from("pulsecheck_responses")
    .insert(responseInsertPayload(userId, assignmentId, value, observedAt))
    .select("assignment_id,response_value,observed_at,submitted_at")
    .single();
  if (error) throw error;
  return data as PulseResponse;
}
