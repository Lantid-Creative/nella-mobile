import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SECRET_CLIPBOARD_MS, clearSecretFromClipboardLater } from "./parts";

describe("clearSecretFromClipboardLater", () => {
  const writeText = vi.fn(async (_value: string) => undefined);

  beforeEach(() => {
    vi.useFakeTimers();
    writeText.mockClear();
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
  });
  afterEach(() => vi.useRealTimers());

  it("wipes the clipboard a minute after a card secret was copied", () => {
    clearSecretFromClipboardLater();
    vi.advanceTimersByTime(SECRET_CLIPBOARD_MS - 1);
    expect(writeText).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(writeText).toHaveBeenCalledWith("");
  });

  it("a second copy restarts the minute and clears once", () => {
    clearSecretFromClipboardLater();
    vi.advanceTimersByTime(30_000);
    clearSecretFromClipboardLater();
    vi.advanceTimersByTime(SECRET_CLIPBOARD_MS - 1);
    expect(writeText).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(writeText).toHaveBeenCalledTimes(1);
  });
});
