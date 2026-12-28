import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  LOCAL_REPLY_MS,
  isNearConversationBottom,
  shouldSendOnEnter,
  usePendingReply,
} from "./use-chat-behavior";

afterEach(() => vi.useRealTimers());
describe("mobile conversation behavior", () => {
  it("cancels a pending reply when the conversation is cleared", () => {
    vi.useFakeTimers();
    const reply = vi.fn();
    const { result } = renderHook(() => usePendingReply());
    act(() => {
      result.current.schedule(reply, 800);
    });
    act(() => result.current.cancel());
    act(() => vi.advanceTimersByTime(1000));
    expect(reply).not.toHaveBeenCalled();
    expect(result.current.pending).toBe(false);
  });
  it("cancels every queued reply on unmount", () => {
    vi.useFakeTimers();
    const reply = vi.fn();
    const { result, unmount } = renderHook(() => usePendingReply());
    act(() => {
      result.current.schedule(reply, 800);
      result.current.schedule(reply, 800);
    });
    unmount();
    act(() => vi.advanceTimersByTime(3000));
    expect(reply).not.toHaveBeenCalled();
  });
  it("queues a reply that arrives while another is pending, in order", () => {
    vi.useFakeTimers();
    const said: string[] = [];
    const { result } = renderHook(() => usePendingReply());
    act(() => {
      result.current.schedule(() => said.push("question"), 800);
      // A bank name check answering while the question is on its way.
      result.current.schedule(() => said.push("name check"), 800);
    });
    expect(result.current.busy.current).toBe(true);
    act(() => vi.advanceTimersByTime(800));
    expect(said).toEqual(["question"]);
    expect(result.current.busy.current).toBe(true);
    act(() => vi.advanceTimersByTime(400));
    expect(said).toEqual(["question", "name check"]);
    expect(result.current.busy.current).toBe(false);
    expect(result.current.pending).toBe(false);
  });
  it("shows a reply with no delay at once, with no typing pause", () => {
    const said: string[] = [];
    const { result } = renderHook(() => usePendingReply());
    act(() => {
      result.current.schedule(() => said.push("answer"), 0);
    });
    expect(said).toEqual(["answer"]);
    expect(result.current.busy.current).toBe(false);
    expect(result.current.pending).toBe(false);
  });
  it("a new send flushes waiting replies in order instead of being dropped", () => {
    vi.useFakeTimers();
    const said: string[] = [];
    const { result } = renderHook(() => usePendingReply());
    act(() => {
      result.current.schedule(() => said.push("question"), 120);
      result.current.schedule(() => said.push("name check"), 120);
    });
    expect(said).toEqual([]);
    // The customer sends again before the pause is over.
    act(() => {
      result.current.flush();
      result.current.schedule(() => said.push("next answer"), 0);
    });
    expect(said).toEqual(["question", "name check", "next answer"]);
    expect(result.current.busy.current).toBe(false);
    // Nothing is shown twice once the old timer would have fired.
    act(() => vi.advanceTimersByTime(1000));
    expect(said).toEqual(["question", "name check", "next answer"]);
  });
  it("never pretends to type for longer than 120 ms", () => {
    expect(LOCAL_REPLY_MS).toBeLessThanOrEqual(120);
  });
  it("drops queued replies when the conversation is cleared", () => {
    vi.useFakeTimers();
    const reply = vi.fn();
    const { result } = renderHook(() => usePendingReply());
    act(() => {
      result.current.schedule(reply, 800);
      result.current.schedule(reply, 800);
    });
    act(() => result.current.cancel());
    act(() => vi.advanceTimersByTime(3000));
    expect(reply).not.toHaveBeenCalled();
  });
  it("does not follow the bottom while the customer reads history", () => {
    expect(
      isNearConversationBottom({ scrollHeight: 2000, scrollTop: 200, clientHeight: 600 }),
    ).toBe(false);
    expect(
      isNearConversationBottom({ scrollHeight: 2000, scrollTop: 1400, clientHeight: 600 }),
    ).toBe(true);
  });
  it("keeps IME confirmation and touch Enter from sending a message", () => {
    const enter = { key: "Enter", shiftKey: false, isComposing: false };
    expect(shouldSendOnEnter({ ...enter, isComposing: true }, false)).toBe(false);
    expect(shouldSendOnEnter(enter, true)).toBe(false);
    expect(shouldSendOnEnter(enter, false)).toBe(true);
  });
});
