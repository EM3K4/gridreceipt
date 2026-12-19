// Runs the real public/push-sw.js in an isolated context with fake service-worker globals, and checks
// what a notification tap does to existing GridReceipt tabs.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const ORIGIN = "https://gridreceipt.example";
const source = readFileSync(new URL("../../public/push-sw.js", import.meta.url), "utf8");

interface FakeClient {
  url: string;
  focused?: boolean;
  visibilityState?: string;
  log: string[];
  navigate(href: string): Promise<FakeClient | null>;
  focus(): Promise<FakeClient>;
  postMessage(message: unknown): void;
}

function tab(url: string, log: string[], options: { focused?: boolean; visible?: boolean; navigate?: "ok" | "reject" | "null" } = {}): FakeClient {
  const client: FakeClient = {
    url, focused: options.focused ?? false, visibilityState: options.visible === false ? "hidden" : "visible", log,
    async navigate(href) {
      log.push(`navigate ${url} -> ${href}`);
      if (options.navigate === "reject") throw new TypeError("not controlled");
      if (options.navigate === "null") return null;
      return tab(href, log, { focused: client.focused });
    },
    async focus() { log.push(`focus ${client.url}`); return client; },
    postMessage(message) { log.push(`message ${client.url} ${JSON.stringify(message)}`); },
  };
  return client;
}

function loadWorker(windows: FakeClient[], log: string[]) {
  const listeners: Record<string, (event: unknown) => void> = {};
  const shown: { title: string; options: { data: { url: string } } }[] = [];
  const self = {
    location: { origin: ORIGIN },
    addEventListener: (type: string, listener: (event: unknown) => void) => { listeners[type] = listener; },
    registration: { showNotification: async (title: string, options: { data: { url: string } }) => { shown.push({ title, options }); } },
    clients: {
      matchAll: async (query: unknown) => { log.push(`matchAll ${JSON.stringify(query)}`); return windows; },
      openWindow: async (href: string) => { log.push(`openWindow ${href}`); return null; },
    },
  };
  vm.runInNewContext(source, { self, URL });
  const click = async (url: unknown) => {
    let pending: Promise<unknown> = Promise.resolve();
    let closed = false;
    listeners.notificationclick({ notification: { data: { url }, close: () => { closed = true; } }, waitUntil: (promise: Promise<unknown>) => { pending = promise; } });
    await pending;
    assert.equal(closed, true, "the notification is closed");
  };
  const push = async (data: unknown) => {
    let pending: Promise<unknown> = Promise.resolve();
    listeners.push({ data: { json: () => data }, waitUntil: (promise: Promise<unknown>) => { pending = promise; } });
    await pending;
    return shown[shown.length - 1];
  };
  return { click, push };
}

test("an existing tab on another route is navigated to /app, then focused", async () => {
  const log: string[] = [];
  const { click } = loadWorker([tab(`${ORIGIN}/app/map`, log)], log);
  await click("/app");
  assert.deepEqual(log, [
    'matchAll {"type":"window","includeUncontrolled":true}',
    `navigate ${ORIGIN}/app/map -> ${ORIGIN}/app`,
    `focus ${ORIGIN}/app`,
  ]);
});

test("a tab the worker can't navigate is asked to route itself to /app, then focused", async () => {
  const log: string[] = [];
  const { click } = loadWorker([tab(`${ORIGIN}/app/profile`, log, { navigate: "reject" })], log);
  await click("/app");
  assert.deepEqual(log.slice(1), [
    `navigate ${ORIGIN}/app/profile -> ${ORIGIN}/app`,
    `message ${ORIGIN}/app/profile {"type":"pulsecheck-open","path":"/app"}`,
    `focus ${ORIGIN}/app/profile`,
  ]);
});

test("if navigation leaves no visible client, the original tab is still focused", async () => {
  const log: string[] = [];
  const { click } = loadWorker([tab(`${ORIGIN}/app/activity`, log, { navigate: "null" })], log);
  await click("/app");
  assert.deepEqual(log.slice(1), [`navigate ${ORIGIN}/app/activity -> ${ORIGIN}/app`, `focus ${ORIGIN}/app/activity`]);
});

test("a tab already on /app reloads its check-in in place and is focused", async () => {
  const log: string[] = [];
  const { click } = loadWorker([tab(`${ORIGIN}/app`, log)], log);
  await click("/app");
  assert.deepEqual(log.slice(1), [`message ${ORIGIN}/app {"type":"pulsecheck-open","path":"/app"}`, `focus ${ORIGIN}/app`]);
});

test("with no GridReceipt tab, /app opens in a new window; other sites' tabs are left alone", async () => {
  const log: string[] = [];
  const { click } = loadWorker([tab("https://news.example/today", log)], log);
  await click("/app");
  assert.deepEqual(log.slice(1), [`openWindow ${ORIGIN}/app`]);
});

test("the focused GridReceipt tab is preferred over others", async () => {
  const log: string[] = [];
  const { click } = loadWorker([tab(`${ORIGIN}/app/map`, log), tab(`${ORIGIN}/app/activity`, log, { focused: true })], log);
  await click("/app");
  assert.deepEqual(log.slice(1), [`navigate ${ORIGIN}/app/activity -> ${ORIGIN}/app`, `focus ${ORIGIN}/app`]);
});

test("a notification can only lead to a GridReceipt page", async () => {
  for (const unsafe of ["https://attacker.example/", "//attacker.example/app", "/\\attacker.example", "javascript:alert(1)", 42, undefined]) {
    const log: string[] = [];
    const { click } = loadWorker([], log);
    await click(unsafe);
    assert.deepEqual(log.slice(1), [`openWindow ${ORIGIN}/app`], String(unsafe));
  }
});

test("a push shows the notification with a safe in-app link", async () => {
  const log: string[] = [];
  const { push } = loadWorker([], log);
  const shown = await push({ title: "PulseCheck", body: "Is the electricity on?", url: "//attacker.example/x", tag: "pulsecheck-2026-12-19T05" });
  assert.equal(shown.title, "PulseCheck");
  assert.equal(shown.options.data.url, "/app");
  assert.equal((await push({ url: "/app" })).options.data.url, "/app");
});
