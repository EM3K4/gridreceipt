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
