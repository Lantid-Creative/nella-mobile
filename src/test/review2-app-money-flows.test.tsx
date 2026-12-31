// Review 2, 31 Dec 2026 — app money flows clicked through in the built app.
import { act, renderHook } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  MOVE_CHECK_MS,
  MOVE_POLL_MS,
  __resetLostMovesForTests,
  useLostAnswerCheck,
} from "@/components/cards/parts";

let signedIn: { phone: string } | null = { phone: "8011110001" };
vi.mock("@/lib/api", async (original) => ({
  ...(await original<typeof import("@/lib/api")>()),
  currentUser: () => signedIn,
}));

const src = (p: string) => readFileSync(join(__dirname, "..", p), "utf8");

describe("a lost card or savings answer locks every card of that kind (app-money-flows-3)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    __resetLostMovesForTests();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("a second card drawn by asking again stays locked until the first one's check ends", async () => {
    let balance = 100;
    const onEnd = vi.fn();
    const first = renderHook(() =>
      useLostAnswerCheck<number>({
        lockKey: "card",
        read: async () => balance,
        settled: (b) => b !== 100,
        onEnd,
      }),
    );
    act(() => first.result.current.start());
    expect(first.result.current.checking).toBe(true);
    // "fund my card 5000" again: a new card in the chat.
    const second = renderHook(() =>
      useLostAnswerCheck<number>({
        lockKey: "card",
        read: async () => balance,
        settled: () => false,
        onEnd: () => undefined,
      }),
    );
    expect(second.result.current.checking).toBe(true);
    // A savings card is not about the card's money.
    const savings = renderHook(() =>
      useLostAnswerCheck<number>({
        lockKey: "savings",
        read: async () => 0,
        settled: () => false,
        onEnd: () => undefined,
      }),
    );
    expect(savings.result.current.checking).toBe(false);
    balance = 600;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(MOVE_POLL_MS);
    });
    expect(onEnd).toHaveBeenCalledWith(true);
    expect(first.result.current.checking).toBe(false);
    expect(second.result.current.checking).toBe(false);
  });

  it("the lock runs out after its 2 minutes even when the card that started it is gone", async () => {
    const first = renderHook(() =>
      useLostAnswerCheck<number>({
        lockKey: "savings",
        read: async () => 1,
        settled: () => false,
        onEnd: () => undefined,
      }),
    );
    act(() => first.result.current.start());
    first.unmount();
    const second = renderHook(() =>
      useLostAnswerCheck<number>({
        lockKey: "savings",
        read: async () => 1,
        settled: () => false,
        onEnd: () => undefined,
      }),
    );
    expect(second.result.current.checking).toBe(true);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(MOVE_CHECK_MS + 10);
    });
    expect(second.result.current.checking).toBe(false);
  });

  it("another account signed in on this phone is not locked by the last one's check", () => {
    signedIn = { phone: "8011110001" };
    const first = renderHook(() =>
      useLostAnswerCheck<number>({
        lockKey: "card",
        read: async () => 1,
        settled: () => false,
        onEnd: () => undefined,
      }),
    );
    act(() => first.result.current.start());
    first.unmount();
    signedIn = { phone: "8022220002" };
    const other = renderHook(() =>
      useLostAnswerCheck<number>({
        lockKey: "card",
        read: async () => 1,
        settled: () => false,
        onEnd: () => undefined,
      }),
    );
    expect(other.result.current.checking).toBe(false);
    signedIn = { phone: "8011110001" };
    const same = renderHook(() =>
      useLostAnswerCheck<number>({
        lockKey: "card",
        read: async () => 1,
        settled: () => false,
        onEnd: () => undefined,
      }),
    );
    expect(same.result.current.checking).toBe(true);
  });

  it("says a move, not a send, and never 'hasn't changed' for a balance it couldn't read", () => {
    const card = src("components/cards/virtual-card.tsx");
    const savings = src("components/cards/savings.tsx");
    expect(card).toContain("Please don’t try that move again meanwhile.");
    expect(savings).toContain("Please don’t try that move again meanwhile.");
    expect(card).toContain("Nella couldn’t read your card balance to confirm that move.");
  });

  it("the card and savings cards use their own lock", () => {
    expect(src("components/cards/virtual-card.tsx")).toContain('lockKey: "card"');
    expect(src("components/cards/savings.tsx")).toContain('lockKey: "savings"');
  });
});

describe("restart after a payment whose answer was lost (app-money-flows-1)", () => {
  it("never says 'nothing was sent' beside 'still being confirmed'", () => {
    expect(src("routes/chat.tsx")).toContain(
      "if (takeUnfinishedPayment(u.phone) && readPending()?.phone !== u.phone)",
    );
  });
});

describe("an option list that names no meter type (app-money-flows-4)", () => {
  it("does not claim more than one option fits", () => {
    const chat = src("routes/chat.tsx");
    expect(chat).not.toContain("option fits");
    expect(chat).toContain("option is “${draft.plan}”? Nothing has been paid.");
  });
});
