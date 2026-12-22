import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isChunkLoadError, reloadOnceForChunkError } from "./chunk-reload";

describe("chunk load errors", () => {
  const reload = vi.fn();
  beforeEach(() => {
    sessionStorage.clear();
    reload.mockReset();
    Object.defineProperty(window, "location", {
      configurable: true,
      value: { ...window.location, reload },
    });
  });
  afterEach(() => sessionStorage.clear());

  it("recognises the browsers' messages", () => {
    expect(
      isChunkLoadError(
        new TypeError("Failed to fetch dynamically imported module: /assets/chat-1.js"),
      ),
    ).toBe(true);
    expect(isChunkLoadError(new TypeError("Importing a module script failed."))).toBe(true);
    expect(isChunkLoadError({ message: "Loading chunk 12 failed." })).toBe(true);
    expect(
      isChunkLoadError(new TypeError("Cannot read properties of undefined (reading 'map')")),
    ).toBe(false);
    expect(isChunkLoadError(null)).toBe(false);
  });

  it("reloads once, then lets the error screen show", () => {
    const error = new TypeError("Failed to fetch dynamically imported module");
    expect(reloadOnceForChunkError(error, 1_000_000)).toBe(true);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(reloadOnceForChunkError(error, 1_010_000)).toBe(false);
    expect(reload).toHaveBeenCalledTimes(1);
    // Much later it may try again.
    expect(reloadOnceForChunkError(error, 2_000_000)).toBe(true);
  });

  it("never reloads for an ordinary render error", () => {
    expect(reloadOnceForChunkError(new Error("boom"))).toBe(false);
    expect(reload).not.toHaveBeenCalled();
  });
});
