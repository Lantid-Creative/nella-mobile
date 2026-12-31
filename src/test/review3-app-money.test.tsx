// Review 3, 31 Dec 2026 — money paths changed in round 2 (card-balance locks).
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  MOVE_POLL_MS,
  __resetLostMovesForTests,
  useLostAnswerCheck,
} from "@/components/cards/parts";

vi.mock("@/lib/api", async (original) => ({
  ...(await original<typeof import("@/lib/api")>()),
  currentUser: () => ({ phone: "8011110001" }),
}));

describe("a card locked by another card's check reads its figures again when the lock lifts (r3-money)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    __resetLostMovesForTests();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("the second card does not keep the balance from before the move", async () => {
    let balance = 100;
    const firstRead = vi.fn(async () => balance);
    const first = renderHook(() =>
      useLostAnswerCheck<number>({
        lockKey: "card",
        read: firstRead,
        settled: (b) => b !== 100,
        onEnd: () => undefined,
      }),
    );
    act(() => first.result.current.start());
    const secondRead = vi.fn(async () => balance);
    const second = renderHook(() =>
      useLostAnswerCheck<number>({
        lockKey: "card",
        read: secondRead,
        settled: () => false,
        onEnd: () => undefined,
      }),
    );
    expect(second.result.current.checking).toBe(true);
    expect(secondRead).not.toHaveBeenCalled();
    balance = 600;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(MOVE_POLL_MS);
    });
    expect(second.result.current.checking).toBe(false);
    expect(secondRead).toHaveBeenCalledTimes(1);
    // The card that ran the check is not read again on top of its own read.
    expect(firstRead).toHaveBeenCalledTimes(1);
  });

  it("a card never locked reads nothing extra", async () => {
    const read = vi.fn(async () => 1);
    renderHook(() =>
      useLostAnswerCheck<number>({
        lockKey: "card",
        read,
        settled: () => false,
        onEnd: () => undefined,
      }),
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(MOVE_POLL_MS * 3);
    });
    expect(read).not.toHaveBeenCalled();
  });
});
