import assert from "node:assert/strict";
import test from "node:test";
import { emptyDashboardData, initialDashboardLoadState, reduceDashboardLoad, selectDashboardStatus } from "./dashboardState.ts";

const event = (restored: string | null) => ({ id: "e1", owner_id: "u1", area_id: "a1", started_at: "2026-12-01T10:00:00.000Z", restored_at: restored, reported_at: "2026-12-01T11:00:00.000Z", source_type: "manual", description: null, created_at: "", updated_at: "" });
const loadedWith = (restored: string | null) => ({ ...emptyDashboardData, events: [event(restored)] }) as never;

test("the first load is reported as loading, not as empty", () => {
  const status = selectDashboardStatus(initialDashboardLoadState);
  assert.deepEqual(status, { loading: true, error: null, refreshError: null, refreshing: false });
});

test("a successful load shows data and stops loading", () => {
  const state = reduceDashboardLoad(initialDashboardLoadState, { type: "FETCH_SUCCEEDED", data: loadedWith(null) });
  assert.deepEqual(selectDashboardStatus(state), { loading: false, error: null, refreshError: null, refreshing: false });
  assert.equal(state.data.events.length, 1);
});

test("a refresh keeps existing records visible instead of returning to loading", () => {
  const loaded = reduceDashboardLoad(initialDashboardLoadState, { type: "FETCH_SUCCEEDED", data: loadedWith(null) });
  const refreshing = reduceDashboardLoad(loaded, { type: "FETCH_STARTED" });
  assert.deepEqual(selectDashboardStatus(refreshing), { loading: false, error: null, refreshError: null, refreshing: true });
  assert.equal(refreshing.data.events.length, 1);
});

test("a failed refresh is non-blocking and keeps the earlier records", () => {
  const loaded = reduceDashboardLoad(initialDashboardLoadState, { type: "FETCH_SUCCEEDED", data: loadedWith(null) });
  const failed = reduceDashboardLoad(reduceDashboardLoad(loaded, { type: "FETCH_STARTED" }), { type: "FETCH_FAILED", message: "offline" });
  const status = selectDashboardStatus(failed);
  assert.equal(status.error, null);
  assert.equal(status.refreshError, "offline");
  assert.equal(failed.data.events.length, 1);
});

test("a failed first load blocks, and retrying clears the error", () => {
  const failed = reduceDashboardLoad(initialDashboardLoadState, { type: "FETCH_FAILED", message: "offline" });
  assert.deepEqual(selectDashboardStatus(failed), { loading: false, error: "offline", refreshError: null, refreshing: false });
  const retrying = reduceDashboardLoad(failed, { type: "FETCH_STARTED" });
  assert.equal(selectDashboardStatus(retrying).error, null);
  assert.equal(selectDashboardStatus(retrying).loading, true);
});

test("after restoring, the refreshed data replaces the ongoing event", () => {
  let state = reduceDashboardLoad(initialDashboardLoadState, { type: "FETCH_SUCCEEDED", data: loadedWith(null) });
  state = reduceDashboardLoad(state, { type: "FETCH_STARTED" });
  state = reduceDashboardLoad(state, { type: "FETCH_SUCCEEDED", data: loadedWith("2026-12-01T12:00:00.000Z") });
  assert.equal(state.data.events.length, 1);
  assert.equal(state.data.events[0].restored_at, "2026-12-01T12:00:00.000Z");
});
