import { describe, expect, it } from "vitest";
import { initDeepLinks, parseDeepLink } from "./deep-links";
import { initPush, takePendingPushOpen, unregisterPush } from "./push";
import { setSecureScreen } from "./secure-screen";

describe("parseDeepLink", () => {
  it.each([
    ["creative.lantid.nella://chat?do=send", "send"],
    ["creative.lantid.nella://chat?do=bill", "bill"],
    ["creative.lantid.nella://chat?do=snap", "snap"],
    ["creative.lantid.nella://chat?do=ask", "ask"],
    ["creative.lantid.nella://chat?do=SEND", "send"],
    ["creative.lantid.nella://chat/?do=bill", "bill"],
    ["creative.lantid.nella://chat", "ask"],
  ])("%s → %s", (url, action) => {
    expect(parseDeepLink(url)).toBe(action);
  });

  it.each([
    "creative.lantid.nella://chat?do=transfer",
    "creative.lantid.nella://settings?do=send",
    "https://usenella.com/chat?do=send",
    "other.app://chat?do=send",
    "not a url",
    "",
  ])("ignores %s", (url) => {
    expect(parseDeepLink(url)).toBeNull();
  });
});

describe("native-only modules in the browser", () => {
  it("are no-ops", async () => {
    const stop = initDeepLinks(() => {
      throw new Error("should not fire");
    });
    stop();
    await expect(initPush()).resolves.toBeUndefined();
    await expect(unregisterPush()).resolves.toBeUndefined();
    await expect(setSecureScreen(false)).resolves.toBeUndefined();
    expect(takePendingPushOpen()).toBeNull();
  });
});
