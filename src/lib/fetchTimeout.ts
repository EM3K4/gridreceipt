/**
 * Wraps `fetch` so a request that never completes fails after `timeoutMs` instead of leaving a
 * form stuck on "Saving…" on a poor mobile connection. A caller's own AbortSignal still works.
 */
export class RequestTimeoutError extends Error {
  constructor() {
    super("The request timed out.");
    this.name = "RequestTimeoutError";
  }
}

/**
 * True when a request timed out, so it may or may not have reached the database. postgrest-js
 * returns a plain object with no `name` whose message names the failure instead; accept both shapes.
 */
export function isRequestTimeout(error: unknown) {
  if (typeof error !== "object" || error === null) return false;
  const { name, message } = error as { name?: unknown; message?: unknown };
  return name === "RequestTimeoutError" || (typeof message === "string" && message.startsWith("RequestTimeoutError:"));
}

export function withTimeout(base: typeof fetch, timeoutMs: number): typeof fetch {
  return (input, init) => {
    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; controller.abort(); }, timeoutMs);
    const outer = init?.signal;
    const forwardAbort = () => controller.abort();
    if (outer) {
      if (outer.aborted) controller.abort();
      else outer.addEventListener("abort", forwardAbort, { once: true });
    }
    return base(input, { ...init, signal: controller.signal })
      .catch((failure: unknown) => {
        if (timedOut) throw new RequestTimeoutError();
        throw failure;
      })
      .finally(() => {
        clearTimeout(timer);
        outer?.removeEventListener("abort", forwardAbort);
      });
  };
}
