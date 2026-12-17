import assert from "node:assert/strict";
import test from "node:test";
import { resolveSupabaseConfig } from "./supabaseConfig.ts";

const jwt = (role: string) => `h.${Buffer.from(JSON.stringify({ role })).toString("base64url")}.s`;
const URL_OK = "https://abcd.supabase.co";

test("a valid project URL and publishable key are accepted and trimmed", () => {
  const result = resolveSupabaseConfig({ url: `  ${URL_OK}/ `, key: " sb_publishable_abc123 " });
  assert.deepEqual(result, { ok: true, url: URL_OK, key: "sb_publishable_abc123" });
});

test("a legacy anon key is accepted", () => {
  assert.equal(resolveSupabaseConfig({ url: URL_OK, key: jwt("anon") }).ok, true);
});

test("missing values are reported instead of crashing", () => {
  assert.equal(resolveSupabaseConfig({}).ok, false);
  assert.equal(resolveSupabaseConfig({ url: URL_OK }).ok, false);
  assert.equal(resolveSupabaseConfig({ key: "k" }).ok, false);
});

test("the .env.example placeholder key is rejected", () => {
  const result = resolveSupabaseConfig({ url: URL_OK, key: "your-public-publishable-key" });
  assert.equal(result.ok, false);
  assert.match((result as { reason: string }).reason, /placeholder/);
});

test("a malformed or insecure URL is rejected without throwing", () => {
  assert.equal(resolveSupabaseConfig({ url: "not a url", key: "sb_publishable_x" }).ok, false);
  assert.equal(resolveSupabaseConfig({ url: "http://abcd.supabase.co", key: "sb_publishable_x" }).ok, false);
  assert.equal(resolveSupabaseConfig({ url: "http://127.0.0.1:54321", key: "sb_publishable_x" }).ok, true);
});

test("secret and service-role keys are never used in the browser", () => {
  assert.equal(resolveSupabaseConfig({ url: URL_OK, key: "sb_secret_abc" }).ok, false);
  const result = resolveSupabaseConfig({ url: URL_OK, key: jwt("service_role") });
  assert.equal(result.ok, false);
  assert.match((result as { reason: string }).reason, /secret/);
});
