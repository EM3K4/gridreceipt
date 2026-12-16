import assert from "node:assert/strict";
import test from "node:test";
import { initialAuthSessionState, reduceAuthSession } from "./authState.ts";
import { profileInsertPayload } from "./profiles.ts";
import { fetchDashboardData, formatCurrencyAmount, shouldFetchBusinessImpact } from "./data.ts";
import { protectedPageForPath, protectedPagePaths } from "./routes.ts";

const session = { access_token: "test-token", user: { id: "user-1" } } as never;

test("restores a persisted session before rendering a protected workspace", () => {
  const state = reduceAuthSession(initialAuthSessionState, "INITIAL_SESSION", session);
  assert.equal(state.initialized, true);
  assert.equal(state.session, session);
  assert.equal(state.sessionEnded, false);
});

test("keeps a valid session when Supabase refreshes its token", () => {
  const signedIn = reduceAuthSession(initialAuthSessionState, "SIGNED_IN", session);
  const refreshed = reduceAuthSession(signedIn, "TOKEN_REFRESHED", session);
  assert.equal(refreshed.session, session);
  assert.equal(refreshed.sessionEnded, false);
});

test("clears a signed-out session and reports when a previous session ended", () => {
  const signedIn = reduceAuthSession(initialAuthSessionState, "SIGNED_IN", session);
  const signedOut = reduceAuthSession(signedIn, "SIGNED_OUT", null);
  assert.equal(signedOut.session, null);
  assert.equal(signedOut.sessionEnded, true);
  assert.equal(reduceAuthSession(signedOut, "CLEAR_SESSION_NOTICE", null).sessionEnded, false);
});

test("client-created profile payload cannot assign an account type", () => {
  const payload = profileInsertPayload("user-1", "  Amina  ");
  assert.deepEqual(payload, { id: "user-1", display_name: "Amina" });
  assert.equal("account_type" in payload, false);
});

test("business impact is queried only for a server-assigned business profile", () => {
  assert.equal(shouldFetchBusinessImpact("household"), false);
  assert.equal(shouldFetchBusinessImpact("business"), true);
});

test("dashboard requests scope private records to the signed-in user and skip household business impact", async () => {
  const calls: Array<{ table: string; filters: Array<[string, string]> }> = [];
  const client = {
    from(table: string) {
      const call = { table, filters: [] as Array<[string, string]> };
      calls.push(call);
      const query = {
        select: () => query,
        eq: (column: string, value: string) => { call.filters.push([column, value]); return query; },
        order: () => query,
        then: (resolve: (value: { data: unknown[]; error: null }) => unknown, reject: (reason: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(resolve, reject),
      };
      return query;
    },
  } as never;

  await fetchDashboardData(client, "user-1", "household");
  assert.deepEqual(calls.map((call) => call.table).sort(), ["areas", "electricity_events", "expenses"]);
  for (const table of ["electricity_events", "expenses"]) {
    assert.deepEqual(calls.find((call) => call.table === table)?.filters, [["owner_id", "user-1"]]);
  }
});

test("business profiles read only their own business impact rows", async () => {
  const calls: Array<{ table: string; filters: Array<[string, string]> }> = [];
  const client = {
    from(table: string) {
      const call = { table, filters: [] as Array<[string, string]> };
      calls.push(call);
      const query = {
        select: () => query,
        eq: (column: string, value: string) => { call.filters.push([column, value]); return query; },
        order: () => query,
        then: (resolve: (value: { data: unknown[]; error: null }) => unknown, reject: (reason: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(resolve, reject),
      };
      return query;
    },
  } as never;

  await fetchDashboardData(client, "business-user", "business");
  assert.deepEqual(calls.find((call) => call.table === "business_impact")?.filters, [["owner_id", "business-user"]]);
});

test("formats schema-valid but unsupported currency codes without crashing", () => {
  assert.match(formatCurrencyAmount(1250, "XYZ"), /XYZ/);
});

test("maps application paths under the authenticated workspace gate", () => {
  assert.deepEqual(Object.values(protectedPagePaths).sort(), ["/app", "/app/activity", "/app/map", "/app/profile"]);
  assert.equal(protectedPageForPath("/app/profile"), "profile");
  assert.equal(protectedPageForPath("/private/unknown"), "home");
});
