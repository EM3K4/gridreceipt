import assert from "node:assert/strict";
import test from "node:test";
import { OutageNotRestorableError, areaLabel, createOutageReport, fetchDashboardData, outageInsertPayload, outageRestorationPayload, reportableAreas, restoreOutage } from "./data.ts";
import type { Area, ElectricityEvent } from "./data.ts";
import { describeOutageError, formatDuration, isOutageOngoing, parseDateTimeLocal, toDateTimeLocalValue, validateOutageReport, validateRestoration } from "./outageReport.ts";
import { RequestTimeoutError } from "./fetchTimeout.ts";
import { resolveReportAreaId } from "./reportForm.ts";

// Representative fixture: the Lagos parent plus its 20 LGAs. These are labels for testing, not the deployed rows.
const LGAS = ["Agege", "Ajeromi-Ifelodun", "Alimosho", "Amuwo-Odofin", "Apapa", "Badagry", "Epe", "Eti-Osa", "Ibeju-Lekki", "Ifako-Ijaiye", "Ikeja", "Ikorodu", "Kosofe", "Lagos Island", "Lagos Mainland", "Mushin", "Ojo", "Oshodi-Isolo", "Shomolu", "Surulere"];
// Index 0 is the Lagos parent; the 20 LGAs reference it through parent_area_id.
const areaFixture = (): Area[] => ["Lagos", ...LGAS].map((locality, index) => ({
  id: `area-${index}`, country_code: "NG", country_name: "Nigeria", administrative_region: "Lagos", locality,
  neighborhood_name: null, centroid_latitude: null, centroid_longitude: null, parent_area_id: index === 0 ? null : "area-0",
}));

const NOW = new Date("2026-12-16T12:00:00.000Z");
const local = (date: Date) => toDateTimeLocalValue(date);
const ago = (minutes: number) => new Date(NOW.getTime() - minutes * 60000);
const ahead = (minutes: number) => new Date(NOW.getTime() + minutes * 60000);

const ongoing = (): ElectricityEvent => ({ id: "e1", owner_id: "user-1", area_id: "area-3", started_at: ago(180).toISOString(), restored_at: null, reported_at: ago(170).toISOString(), source_type: "manual", description: null, created_at: "", updated_at: "" });

interface Call { table: string; op: string; payload?: unknown; filters: Array<[string, string, unknown]>; selected?: string }
function fakeClient(result: { data: unknown; error: unknown }, calls: Call[], dataFor?: (table: string) => unknown) {
  return {
    from(table: string) {
      const call: Call = { table, op: "select", filters: [] };
      calls.push(call);
      const query = {
        select: (columns: string) => { call.selected = columns; return query; },
        insert: (payload: unknown) => { call.op = "insert"; call.payload = payload; return query; },
        update: (payload: unknown) => { call.op = "update"; call.payload = payload; return query; },
        eq: (column: string, value: unknown) => { call.filters.push(["eq", column, value]); return query; },
        is: (column: string, value: unknown) => { call.filters.push(["is", column, value]); return query; },
        order: () => query,
        single: () => Promise.resolve(result),
        maybeSingle: () => Promise.resolve(result),
        then: (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) =>
          Promise.resolve(dataFor ? { data: dataFor(table), error: null } : result).then(resolve, reject),
      };
      return query;
    },
  } as never;
}

// --- area loading ---

test("all 21 areas are returned unfiltered, while events are scoped to the owner", async () => {
  const calls: Call[] = [];
  const areas = areaFixture();
  const client = fakeClient({ data: [], error: null }, calls, (table) => (table === "areas" ? areas : []));
  const data = await fetchDashboardData(client, "user-1", "household");
  assert.equal(data.areas.length, 21);
  const areasCall = calls.find((call) => call.table === "areas")!;
  assert.deepEqual(areasCall.filters, []);
  const eventsCall = calls.find((call) => call.table === "electricity_events")!;
  assert.deepEqual(eventsCall.filters, [["eq", "owner_id", "user-1"]]);
});

test("area labels are distinct so the right area can be chosen", () => {
  const labels = areaFixture().map(areaLabel);
  assert.equal(new Set(labels).size, 21);
});

test("with 21 areas the person must choose; a chosen area is kept", () => {
  const areas = areaFixture();
  assert.equal(resolveReportAreaId("", areas), "");
  assert.equal(resolveReportAreaId("area-7", areas), "area-7");
});

// --- report validation ---

test("a valid report resolves the chosen area and the exact start time", () => {
  const areas = areaFixture();
  const result = validateOutageReport({ areaId: "area-5", startedAt: local(ago(90)), description: "  Transformer fault  " }, areas, NOW);
  assert.ok(result.ok);
  assert.equal(result.value.areaId, "area-5");
  assert.equal(result.value.description, "Transformer fault");
  const expected = parseDateTimeLocal(local(ago(90)))!.toISOString();
  assert.equal(result.value.startedAt, expected);
});

test("a report requires an area from the loaded list", () => {
  const areas = areaFixture();
  assert.equal(validateOutageReport({ areaId: "", startedAt: local(ago(5)), description: "" }, areas, NOW).ok, false);
  assert.equal(validateOutageReport({ areaId: "gone", startedAt: local(ago(5)), description: "" }, areas, NOW).ok, false);
  assert.equal(validateOutageReport({ areaId: "area-1", startedAt: local(ago(5)), description: "" }, [], NOW).ok, false);
});

test("a report rejects empty, future and implausible start times", () => {
  const areas = areaFixture();
  assert.equal(validateOutageReport({ areaId: "area-1", startedAt: "", description: "" }, areas, NOW).ok, false);
  assert.equal(validateOutageReport({ areaId: "area-1", startedAt: local(ahead(30)), description: "" }, areas, NOW).ok, false);
  const typo = validateOutageReport({ areaId: "area-1", startedAt: "0026-12-16T10:00", description: "" }, areas, NOW);
  assert.equal(typo.ok, false);
});

test("a report rejects an over-long description", () => {
  const areas = areaFixture();
  assert.equal(validateOutageReport({ areaId: "area-1", startedAt: local(ago(5)), description: "x".repeat(1001) }, areas, NOW).ok, false);
  assert.equal(validateOutageReport({ areaId: "area-1", startedAt: local(ago(5)), description: "x".repeat(1000) }, areas, NOW).ok, true);
});

// --- report creation ---

test("creating a report inserts one row owned by the user with only client-controlled columns", async () => {
  const calls: Call[] = [];
  const saved = { ...ongoing() };
  const client = fakeClient({ data: saved, error: null }, calls);
  const result = await createOutageReport(client, "user-1", { areaId: "area-3", startedAt: "2026-12-16T09:00:00.000Z", description: "  " });
  assert.equal(result, saved);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].table, "electricity_events");
  assert.equal(calls[0].op, "insert");
  assert.deepEqual(calls[0].payload, { owner_id: "user-1", area_id: "area-3", started_at: "2026-12-16T09:00:00.000Z", description: null });
  for (const column of ["reported_at", "restored_at", "source_type", "id"]) assert.equal(column in (calls[0].payload as object), false);
});

test("a failed insert is rethrown", async () => {
  const error = { code: "42501", message: "new row violates row-level security policy" };
  await assert.rejects(createOutageReport(fakeClient({ data: null, error }, []), "user-1", { areaId: "a", startedAt: "2026-12-16T09:00:00.000Z", description: "" }), (thrown) => thrown === error);
  assert.deepEqual(outageInsertPayload("u", { areaId: "a", startedAt: "s", description: " note " }).description, "note");
});

// --- restoration validation ---

test("restoring an ongoing outage accepts a time between its start and now", () => {
  const event = ongoing();
  const result = validateRestoration(event, local(ago(30)), NOW);
  assert.ok(result.ok);
  assert.equal(result.value.restoredAt, parseDateTimeLocal(local(ago(30)))!.toISOString());
});

test("restoration cannot be before the start, in the future, empty, or repeated", () => {
  const event = ongoing();
  assert.equal(validateRestoration(event, local(ago(240)), NOW).ok, false);
  assert.equal(validateRestoration(event, local(ahead(10)), NOW).ok, false);
  assert.equal(validateRestoration(event, "", NOW).ok, false);
  assert.equal(validateRestoration({ ...event, restored_at: ago(10).toISOString() }, local(ago(5)), NOW).ok, false);
});

test("restoration at exactly the start time is allowed", () => {
  const event = { ...ongoing(), started_at: parseDateTimeLocal(local(ago(60)))!.toISOString() };
  assert.equal(validateRestoration(event, local(ago(60)), NOW).ok, true);
});

test("an outage is ongoing only while restored_at is empty", () => {
  assert.equal(isOutageOngoing({ restored_at: null }), true);
  assert.equal(isOutageOngoing({ restored_at: "2026-12-16T10:00:00.000Z" }), false);
});

// --- restoration request ---

test("restoring updates only restored_at on the same owned, ongoing row and never inserts", async () => {
  const calls: Call[] = [];
  const restored = { ...ongoing(), restored_at: "2026-12-16T11:00:00.000Z" };
  const result = await restoreOutage(fakeClient({ data: restored, error: null }, calls), "user-1", "e1", "2026-12-16T11:00:00.000Z");
  assert.equal(result, restored);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].op, "update");
  assert.deepEqual(calls[0].payload, { restored_at: "2026-12-16T11:00:00.000Z" });
  assert.deepEqual(calls[0].filters, [["eq", "id", "e1"], ["eq", "owner_id", "user-1"], ["is", "restored_at", null]]);
  assert.deepEqual(outageRestorationPayload("x"), { restored_at: "x" });
});

test("restoring a row that is missing, not owned or already restored changes nothing", async () => {
  const calls: Call[] = [];
  await assert.rejects(restoreOutage(fakeClient({ data: null, error: null }, calls), "user-1", "e1", "2026-12-16T11:00:00.000Z"), OutageNotRestorableError);
  assert.equal(calls.every((call) => call.op === "update"), true);
});

test("a database error during restoration is rethrown", async () => {
  const error = { code: "23514", message: 'violates check constraint "electricity_events_interval_check"' };
  await assert.rejects(restoreOutage(fakeClient({ data: null, error }, []), "user-1", "e1", "2026-12-16T11:00:00.000Z"), (thrown) => thrown === error);
});

// --- messages and formatting ---

test("errors map to actionable messages", () => {
  assert.match(describeOutageError(new OutageNotRestorableError(), "restore"), /already marked restored/);
  assert.match(describeOutageError({ message: 'violates check constraint "electricity_events_reported_after_start_check"' }, "report"), /device's date and time/);
  assert.match(describeOutageError({ message: 'violates check constraint "electricity_events_interval_check"' }, "restore"), /earlier than when the outage started/);
  assert.match(describeOutageError({ code: "23503", message: "fk" }, "report"), /no longer available/);
  assert.match(describeOutageError({ code: "42501", message: "x" }, "report"), /isn't permitted/);
  assert.match(describeOutageError(new TypeError("Failed to fetch"), "report"), /reach GridReceipt/);
  assert.equal(describeOutageError({}, "report"), "We couldn't save this report. Please try again.");
  assert.equal(describeOutageError(null, "restore"), "We couldn't record the restoration. Please try again.");
});

test("durations come from the person's own timestamps", () => {
  const base = "2026-12-16T10:00:00.000Z";
  const plus = (minutes: number) => new Date(Date.parse(base) + minutes * 60000).toISOString();
  assert.equal(formatDuration(base, plus(0)), "under a minute");
  assert.equal(formatDuration(base, plus(45)), "45 min");
  assert.equal(formatDuration(base, plus(60)), "1 h");
  assert.equal(formatDuration(base, plus(135)), "2 h 15 min");
  assert.equal(formatDuration(base, plus(26 * 60)), "1 d 2 h");
  assert.equal(formatDuration(base, plus(48 * 60)), "2 d");
  assert.equal(formatDuration(base, plus(-5)), "");
});

test("datetime-local values round-trip in local time", () => {
  const date = new Date(2026, 11, 16, 9, 5);
  assert.equal(toDateTimeLocalValue(date), "2026-12-16T09:05");
  assert.equal(parseDateTimeLocal("2026-12-16T09:05")!.getTime(), date.getTime());
  assert.equal(parseDateTimeLocal("not a date"), null);
});

// --- reportable areas (parent excluded) ---

test("the Lagos parent is excluded from the report picker and all 20 LGAs remain", () => {
  const areas = areaFixture();
  const reportable = reportableAreas(areas);
  assert.equal(areas.length, 21);
  assert.equal(reportable.length, 20);
  assert.equal(reportable.some((area) => area.id === "area-0"), false);
  assert.deepEqual(reportable.map((area) => area.locality).sort(), [...LGAS].sort());
});

test("the full area directory still holds the parent and its children", () => {
  const areas = areaFixture();
  reportableAreas(areas);
  assert.equal(areas.length, 21);
  assert.equal(areas.filter((area) => area.parent_area_id === "area-0").length, 20);
  assert.equal(areas.find((area) => area.id === "area-0")!.parent_area_id, null);
});

test("areas without children stay reportable, even with no hierarchy", () => {
  const flat = areaFixture().map((area) => ({ ...area, parent_area_id: null }));
  assert.equal(reportableAreas(flat).length, 21);
  assert.deepEqual(reportableAreas([]), []);
});

test("a report against the parent is rejected while any LGA is accepted", () => {
  const reportable = reportableAreas(areaFixture());
  assert.equal(validateOutageReport({ areaId: "area-0", startedAt: local(ago(5)), description: "" }, reportable, NOW).ok, false);
  for (const area of reportable) assert.equal(validateOutageReport({ areaId: area.id, startedAt: local(ago(5)), description: "" }, reportable, NOW).ok, true);
});

test("the single-area shortcut does not select the parent", () => {
  assert.equal(resolveReportAreaId("", reportableAreas(areaFixture())), "");
});

test("a timed-out request warns that the save may have happened", () => {
  assert.match(describeOutageError(new RequestTimeoutError(), "report"), /Check your Activity page before trying again/);
  assert.match(describeOutageError(new RequestTimeoutError(), "restore"), /Refresh your records/);
});

test("a timeout returned by postgrest-js as a plain error object gets the same warning", () => {
  // The shape @supabase/postgrest-js returns when the wrapped fetch rejects with RequestTimeoutError.
  const failure = new RequestTimeoutError();
  const postgrestError = { message: `${failure.name}: ${failure.message}`, details: "RequestTimeoutError: The request timed out.\n    at ...", hint: "", code: "" };
  assert.match(describeOutageError(postgrestError, "report"), /Check your Activity page before trying again/);
  assert.match(describeOutageError(postgrestError, "restore"), /Refresh your records/);
});

test("a description that merely mentions a timeout is not treated as one", () => {
  const other = { message: "new row violates check constraint", details: "Failing row contains RequestTimeoutError: text", hint: "", code: "23514" };
  assert.match(describeOutageError(other, "report"), /We couldn't save this report/);
});
