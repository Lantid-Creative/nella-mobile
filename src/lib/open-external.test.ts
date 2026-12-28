import { afterEach, describe, expect, it, vi } from "vitest";
import { openExternal } from "./open-external";

describe("openExternal", () => {
  afterEach(() => vi.restoreAllMocks());

  it("opens web pages", async () => {
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    await openExternal("https://usenella.com/privacy");
    expect(open).toHaveBeenCalledWith(
      "https://usenella.com/privacy",
      "_blank",
      "noopener,noreferrer",
    );
  });

  it("never opens script, data or unknown schemes", async () => {
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    for (const url of [
      "javascript:alert(1)",
      " JavaScript:alert(1)",
      "data:text/html,<script>alert(1)</script>",
      "intent://x#Intent;end",
      "file:///etc/hosts",
    ]) {
      await openExternal(url);
    }
    expect(open).not.toHaveBeenCalled();
  });
});
