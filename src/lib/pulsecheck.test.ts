import assert from "node:assert/strict";
import test from "node:test";
import type { SupabaseClient } from "@supabase/supabase-js";
import { RequestTimeoutError } from "./fetchTimeout.ts";
import {
  checkInState, describePulseError, fetchSavedAreas, isPulseResponseValue, joinCurrentCheckIn, minutesLeft, pickHomeAreaId,
  responseInsertPayload, saveCheckInArea, submitPulseResponse, type PulseCheckIn,
} from "./pulsecheck.ts";

const NOW = new Date("2026-12-18T14:20:00Z");
const checkIn = (overrides: Partial<PulseCheckIn> = {}): PulseCheckIn => ({
  assignment_id: "as-1", prompt_id: "pr-1", area_id: "area-1",
  scheduled_at: "2026-12-18T14:00:00Z", expires_at: "2026-12-18T15:00:00Z",
  assignment_status: "delivered", delivered_at: "2026-12-18T14:19:00Z", responded_at: null,
  ...overrides,
});

test("a delivered check-in inside its window can be answered", () => {
  assert.equal(checkInState(checkIn(), NOW), "answerable");
  assert.equal(minutesLeft(checkIn(), NOW), 40);
});

test("an answered check-in cannot be answered again", () => {
  assert.equal(checkInState(checkIn({ assignment_status: "responded", responded_at: "2026-12-18T14:21:00Z" }), NOW), "answered");
});

test("a check-in is expired from the instant its window ends", () => {
  assert.equal(checkInState(checkIn(), new Date("2026-12-18T15:00:00Z")), "expired");
  assert.equal(checkInState(checkIn(), new Date("2026-12-18T14:59:59Z")), "answerable");
  assert.equal(minutesLeft(checkIn(), new Date("2026-12-18T16:00:00Z")), 0);
});

test("cancelled, undelivered or not-yet-open check-ins are unavailable", () => {
  assert.equal(checkInState(checkIn({ assignment_status: "cancelled" }), NOW), "unavailable");
  assert.equal(checkInState(checkIn({ assignment_status: "assigned", delivered_at: null }), NOW), "unavailable");
  assert.equal(checkInState(checkIn(), new Date("2026-12-18T13:59:00Z")), "unavailable");
});

test("only the three database answer values are accepted", () => {
  for (const value of ["electricity_available", "no_electricity", "unsure"]) assert.equal(isPulseResponseValue(value), true);
  for (const value of ["available", "", null, 1]) assert.equal(isPulseResponseValue(value), false);
});

test("the answer payload carries only client-writable columns", () => {
  assert.deepEqual(responseInsertPayload("user-1", "as-1", "no_electricity", NOW), {
    assignment_id: "as-1", respondent_id: "user-1", response_value: "no_electricity", observed_at: NOW.toISOString(),
  });
});

test("the most recently saved area is the check-in area", () => {
  assert.equal(pickHomeAreaId([]), null);
  assert.equal(pickHomeAreaId([
    { id: "l1", area_id: "old", created_at: "2026-12-01T00:00:00Z" },
    { id: "l2", area_id: "new", created_at: "2026-12-10T00:00:00Z" },
  ]), "new");
});

test("errors become actionable messages", () => {
  assert.match(describePulseError({ code: "PGRST202", message: "Could not find the function public.pulsecheck_join_current_checkin" }, "join"), /aren't switched on/);
  assert.match(describePulseError({ code: "23505", message: "duplicate key value violates unique constraint \"pulsecheck_responses_one_per_assignment\"" }, "respond"), /already answered/);
  assert.match(describePulseError({ code: "42501", message: "new row violates row-level security policy" }, "respond"), /closed or is no longer yours/);
  assert.match(describePulseError({ code: "42501", message: "pulsecheck: area is not one of your saved areas" }, "join"), /Save this area/);
  assert.match(describePulseError({ code: "55000", message: "pulsecheck: the check-in for this hour is closed" }, "join"), /closed/);
  assert.match(describePulseError(new TypeError("Failed to fetch"), "join"), /couldn't reach/);
});

test("a timeout warns that an answer may already be saved, in both error shapes", () => {
  const failure = new RequestTimeoutError();
  // The plain object @supabase/postgrest-js returns when the wrapped fetch rejects.
  const postgrestShape = { message: `${failure.name}: ${failure.message}`, details: "", hint: "", code: "" };
  for (const error of [failure, postgrestShape]) assert.match(describePulseError(error, "respond"), /can't confirm your answer was saved/);
});

/** A minimal stand-in for the query builder: records what was asked and resolves with `result`. */
function fakeClient(result: { data: unknown; error: unknown }) {
  const calls: { method: string; args: unknown[] }[] = [];
  const builder: Record<string, unknown> = {};
  for (const method of ["select", "insert", "eq", "order", "single", "maybeSingle"]) {
    builder[method] = (...args: unknown[]) => { calls.push({ method, args }); return builder; };
  }
  builder.then = (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) => Promise.resolve(result).then(resolve, reject);
  const client = {
    from: (table: string) => { calls.push({ method: "from", args: [table] }); return builder; },
    rpc: (name: string, params: unknown) => { calls.push({ method: "rpc", args: [name, params] }); return Promise.resolve(result); },
  };
  return { client: client as unknown as SupabaseClient, calls };
}

test("saved areas are read for the signed-in owner without coordinates", async () => {
  const { client, calls } = fakeClient({ data: [], error: null });
  await fetchSavedAreas(client, "user-1");
  const select = calls.find((call) => call.method === "select")!.args[0] as string;
  assert.doesNotMatch(select, /latitude|longitude/);
  assert.deepEqual(calls.find((call) => call.method === "eq")!.args, ["owner_id", "user-1"]);
});

test("saving an area sends only the owner and the area", async () => {
  const { client, calls } = fakeClient({ data: { id: "l1", area_id: "area-1", created_at: "x" }, error: null });
  await saveCheckInArea(client, "user-1", "area-1");
  assert.deepEqual(calls.find((call) => call.method === "insert")!.args[0], { owner_id: "user-1", area_id: "area-1" });
});

test("joining calls the check-in function for the area and returns the caller's row", async () => {
  const { client, calls } = fakeClient({ data: [checkIn()], error: null });
  const row = await joinCurrentCheckIn(client, "area-1");
  assert.deepEqual(calls[0], { method: "rpc", args: ["pulsecheck_join_current_checkin", { p_area_id: "area-1" }] });
  assert.equal(row.assignment_id, "as-1");
});

test("joining fails loudly instead of inventing a check-in", async () => {
  await assert.rejects(joinCurrentCheckIn(fakeClient({ data: [], error: null }).client, "area-1"));
  const missing = { code: "PGRST202", message: "Could not find the function" };
  await assert.rejects(joinCurrentCheckIn(fakeClient({ data: null, error: missing }).client, "area-1"), (error) => error === missing);
});

test("an answer is inserted once with the payload, and a refusal is passed through", async () => {
  const saved = { assignment_id: "as-1", response_value: "unsure", observed_at: NOW.toISOString(), submitted_at: NOW.toISOString() };
  const ok = fakeClient({ data: saved, error: null });
  assert.deepEqual(await submitPulseResponse(ok.client, "user-1", "as-1", "unsure", NOW), saved);
  assert.equal(ok.calls.filter((call) => call.method === "insert").length, 1);
  const refused = { code: "23505", message: "duplicate key" };
  await assert.rejects(submitPulseResponse(fakeClient({ data: null, error: refused }).client, "user-1", "as-1", "unsure", NOW), (error) => error === refused);
  await assert.rejects(submitPulseResponse(ok.client, "user-1", "as-1", "maybe" as never, NOW), /Unknown answer/);
});
