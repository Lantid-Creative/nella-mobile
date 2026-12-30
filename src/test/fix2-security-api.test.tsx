// Audit 2, security-api (30 Dec 2026): app-side fixes.
//  - security-api-5: a failed balance read is retried (2 s, 5 s, 15 s), then
//    shown as not loaded, and read again when Nella next answers.
//  - security-api-14: chat_ready is a cold-start figure only when the launch
//    opened on a saved session; a launch through sign-in reports signin_to_chat.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BALANCE_RETRY_DELAYS_MS, createBalanceLoader } from "@/lib/balance-retry";

describe("security-api-5: the header balance after a failed load", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const setup = (answers: Array<number | Error>) => {
    const calls: number[] = [];
    const values: number[] = [];
    const failed: boolean[] = [];
    const loader = createBalanceLoader({
      fetch: () => {
        calls.push(Date.now());
        const next = answers.shift() ?? new Error("502");
        return next instanceof Error ? Promise.reject(next) : Promise.resolve(next);
      },
      onValue: (v) => values.push(v),
      onFailed: (f) => failed.push(f),
    });
    return { loader, calls, values, failed };
  };

  it("retries after 2 s, 5 s and 15 s, then says it failed (not 'loading' for ever)", async () => {
    const { loader, calls, values, failed } = setup([]);
    loader.load();
    await vi.advanceTimersByTimeAsync(0);
    expect(calls).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(BALANCE_RETRY_DELAYS_MS[0]);
    expect(calls).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(BALANCE_RETRY_DELAYS_MS[1]);
    expect(calls).toHaveLength(3);
    expect(failed).toEqual([]);
    await vi.advanceTimersByTimeAsync(BALANCE_RETRY_DELAYS_MS[2]);
    expect(calls).toHaveLength(4);
    expect(failed).toEqual([true]);
    // No endless polling afterwards.
    await vi.advanceTimersByTimeAsync(120_000);
    expect(calls).toHaveLength(4);
    expect(values).toEqual([]);
  });

  it("a deploy blip: the second try loads the balance", async () => {
    const { loader, calls, values, failed } = setup([new Error("502"), 1_250_000]);
    loader.load();
    await vi.advanceTimersByTimeAsync(2_000);
    expect(calls).toHaveLength(2);
    expect(values).toEqual([1_250_000]);
    expect(failed).toEqual([]);
  });

  it("after the failed state, any later successful call reads it again", async () => {
    const { loader, calls, values, failed } = setup([
      new Error("502"),
      new Error("502"),
      new Error("502"),
      new Error("502"),
      500_000,
    ]);
    loader.load();
    await vi.advanceTimersByTimeAsync(25_000);
    expect(failed).toEqual([true]);
    loader.nudge();
    await vi.advanceTimersByTimeAsync(0);
    expect(calls).toHaveLength(5);
    expect(values).toEqual([500_000]);
    expect(failed).toEqual([true, false]);
    // Not failed any more: a nudge does nothing.
    loader.nudge();
    await vi.advanceTimersByTimeAsync(0);
    expect(calls).toHaveLength(5);
  });

  it("dispose stops pending retries", async () => {
    const { loader, calls } = setup([]);
    loader.load();
    await vi.advanceTimersByTimeAsync(0);
    loader.dispose();
    await vi.advanceTimersByTimeAsync(30_000);
    expect(calls).toHaveLength(1);
  });

  it("the api client tells listeners when an authenticated call succeeds", async () => {
    const api = await import("@/lib/api");
    expect(typeof api.onAuthedSuccess).toBe("function");
    const off = api.onAuthedSuccess(() => {});
    expect(typeof off).toBe("function");
    off();
  });
});

describe("security-api-14: chat_ready only for launches that opened on a saved session", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  /** A fresh diag module (one "launch"), and the startup events it sends. */
  const launch = async () => {
    vi.resetModules();
    const bodies: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: RequestInit) => {
        bodies.push(String(init?.body ?? ""));
        return new Response("{}");
      }),
    );
    const diag = await import("@/lib/diag");
    diag.startDiag("https://api.example.test", () => ({}));
    const sent = () => {
      diag.flushDiag();
      return bodies.flatMap(
        (b) => (JSON.parse(b) as { events: Array<{ kind: string; action?: string }> }).events,
      );
    };
    return { diag, sent };
  };

  it("a launch that opened on a saved session reports chat_ready", async () => {
    const { diag, sent } = await launch();
    diag.markStartup("chat_ready");
    expect(sent().map((e) => e.action)).toEqual(["chat_ready"]);
  });

  it("a launch through sign-in reports signin_to_chat instead, once", async () => {
    const { diag, sent } = await launch();
    diag.markAuthShown();
    diag.markSignedIn();
    diag.markStartup("chat_ready");
    diag.markStartup("chat_ready");
    expect(sent().map((e) => e.action)).toEqual(["signin_to_chat"]);
  });

  it("the sign-in screen shown but no sign-in recorded: nothing misleading is sent", async () => {
    const { diag, sent } = await launch();
    diag.markAuthShown();
    diag.markStartup("chat_ready");
    expect(sent()).toEqual([]);
  });
});
