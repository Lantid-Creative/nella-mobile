import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { __diagQueue, __resetDiag, cleanPath, markAction, recordRequest, watchStuck } from "./diag";
import { __resetForTests, apiPublic, DEFAULT_TIMEOUT_MS, initSession } from "./api";

beforeEach(() => {
  __resetDiag();
  __resetForTests();
  localStorage.clear();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("hang detector", () => {
  it("keeps no ids, references or query strings in paths", () => {
    expect(cleanPath("/api/mobile/v1/receipt/image?reference=NLTX7Q2A")).toBe(
      "/api/mobile/v1/receipt/image",
    );
    expect(cleanPath("/api/mobile/v1/receipt/NLTX7Q2A")).toBe("/api/mobile/v1/receipt/:id");
    expect(cleanPath("/api/mobile/v1/scheduled/41")).toBe("/api/mobile/v1/scheduled/:id");
    expect(cleanPath("/api/mobile/v1/transfer/execute")).toBe("/api/mobile/v1/transfer/execute");
  });

  it("records only slow requests and timeouts, with the last action", () => {
    markAction("pin_submitted");
    recordRequest("/api/mobile/v1/balance", "get", 300, 200);
    recordRequest("/api/mobile/v1/transfer/execute?x=1", "post", 4200, 200);
    recordRequest("/api/mobile/v1/me", "get", 15000, "timeout");
    const q = __diagQueue();
    expect(q).toHaveLength(2);
    expect(q[0]).toMatchObject({
      kind: "slow_request",
      path: "/api/mobile/v1/transfer/execute",
      method: "POST",
      ms: 4200,
      status: 200,
      action: "pin_submitted",
    });
    expect(q[1]).toMatchObject({ kind: "timeout", path: "/api/mobile/v1/me" });
    expect(JSON.stringify(q)).not.toMatch(/x=1/);
  });

  it("reports a spinner still showing after 10 s", () => {
    vi.useFakeTimers();
    const stop = watchStuck("approval");
    vi.advanceTimersByTime(10_500);
    stop();
    expect(__diagQueue().filter((e) => e.kind === "stuck")).toHaveLength(2);
    expect(__diagQueue()[0]).toMatchObject({ kind: "stuck", screen: "approval" });
  });
});

describe("request time limits", () => {
  it("a request that never answers ends with a timeout, not a spinner forever", async () => {
    await initSession();
    vi.useFakeTimers();
    vi.stubGlobal(
      "fetch",
      vi.fn(
        (_url: unknown, init: RequestInit = {}) =>
          new Promise<Response>((_resolve, reject) => {
            init.signal?.addEventListener("abort", () =>
              reject(new DOMException("aborted", "AbortError")),
            );
          }),
      ),
    );
    const pending = apiPublic("/api/mobile/v1/banks").catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(DEFAULT_TIMEOUT_MS + 10);
    await expect(pending).resolves.toMatchObject({ status: 0, code: "timeout" });
    expect(__diagQueue().some((e) => e.kind === "timeout")).toBe(true);
  });
});
