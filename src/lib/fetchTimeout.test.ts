import assert from "node:assert/strict";
import test from "node:test";
import { RequestTimeoutError, withTimeout } from "./fetchTimeout.ts";

const hangingFetch = ((_input: unknown, init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
  init?.signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")));
})) as typeof fetch;

test("a request that never completes fails with a timeout error", async () => {
  await assert.rejects(withTimeout(hangingFetch, 20)("https://example.test"), RequestTimeoutError);
});

test("a quick response passes through untouched", async () => {
  const ok = new Response("ok");
  const result = await withTimeout((async () => ok) as typeof fetch, 1000)("https://example.test");
  assert.equal(result, ok);
});

test("an abort from the caller is not reported as a timeout", async () => {
  const controller = new AbortController();
  const pending = withTimeout(hangingFetch, 5000)("https://example.test", { signal: controller.signal });
  controller.abort();
  await assert.rejects(pending, (error: unknown) => (error as Error).name === "AbortError");
});

test("ordinary network failures are rethrown unchanged", async () => {
  const failure = new TypeError("Failed to fetch");
  await assert.rejects(withTimeout((async () => { throw failure; }) as typeof fetch, 1000)("https://example.test"), (error) => error === failure);
});
