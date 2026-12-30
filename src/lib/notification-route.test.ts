// Push behaviour on the phone (Dec 2026 push audit): where a tap leads, the
// Android channels, when the friendly pre-prompt may show, the app lock
// coming first, and what happens to a push that arrives while Nella is open.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  MAX_PRE_PROMPTS,
  PROMPT_AGAIN_AFTER_MS,
  PUSH_CHANNELS,
  afterUnlock,
  busyScreen,
  calmMoment,
  parsePromptRecord,
  pushOpenTarget,
  shouldPrePrompt,
} from "./notification-route";

const plugin = vi.hoisted(() => ({
  listeners: {} as Record<string, (arg: unknown) => void>,
  createChannel: vi.fn(async (_c: unknown) => undefined),
  register: vi.fn(async () => undefined),
  checkPermissions: vi.fn(async () => ({ receive: "granted" as string })),
  requestPermissions: vi.fn(async () => ({ receive: "granted" as string })),
  removeAllDeliveredNotifications: vi.fn(async () => undefined),
  order: [] as string[],
}));

const fakePlugin = {
  addListener: vi.fn(async (name: string, fn: (arg: unknown) => void) => {
    plugin.listeners[name] = fn;
    return { remove: async () => undefined };
  }),
  createChannel: (c: { id: string }) => {
    plugin.order.push(`channel:${c.id}`);
    return plugin.createChannel(c);
  },
  register: () => {
    plugin.order.push("register");
    return plugin.register();
  },
  checkPermissions: () => plugin.checkPermissions(),
  requestPermissions: () => plugin.requestPermissions(),
  removeAllDeliveredNotifications: () => plugin.removeAllDeliveredNotifications(),
};
vi.mock("@capacitor/core", () => ({
  registerPlugin: () => ({
    pushStatus: async () => ({ configured: true }),
    openNotificationSettings: async () => undefined,
  }),
}));
vi.mock("@capacitor/haptics", () => ({
  Haptics: { notification: vi.fn(async () => undefined) },
  NotificationType: { Success: "SUCCESS" },
}));
vi.mock("@capacitor/app", () => ({
  App: { addListener: vi.fn(async () => ({ remove: async () => undefined })) },
}));

describe("what a tap opens", () => {
  it("security alerts open Settings → Security; everything else the chat", () => {
    expect(pushOpenTarget({ open: "security" })).toBe("security");
    expect(pushOpenTarget({ kind: "security" })).toBe("security");
    expect(pushOpenTarget({ open: "chat", kind: "credits" })).toBe("chat");
    expect(pushOpenTarget({ open: "somewhere-else" })).toBe("chat");
    expect(pushOpenTarget(null)).toBe("chat");
  });
});

describe("Android channels", () => {
  it("match the server's ids, loud for money and security, quiet for insights", () => {
    const byId = Object.fromEntries(PUSH_CHANNELS.map((c) => [c.id, c]));
    expect(Object.keys(byId)).toEqual([
      "nella_money_in",
      "nella_money",
      "nella_security",
      "nella_updates",
      "nella_insights",
    ]);
    expect(byId["nella_money"]!.importance).toBe(4);
    expect(byId["nella_security"]!.importance).toBe(4);
    expect(byId["nella_updates"]!.importance).toBe(3);
    expect(byId["nella_insights"]!.importance).toBe(2);
    for (const c of PUSH_CHANNELS) expect(c.visibility).toBe(0); // PRIVATE
  });
});

describe("the friendly pre-prompt", () => {
  it("shows the first time, once more a week after 'Not now', then never", () => {
    const now = Date.UTC(2026, 11, 22);
    expect(shouldPrePrompt(parsePromptRecord(null), now)).toBe(true);
    const once = { count: 1, at: now - 1000 };
    expect(shouldPrePrompt(once, now)).toBe(false);
    expect(shouldPrePrompt({ ...once, at: now - PROMPT_AGAIN_AFTER_MS }, now)).toBe(true);
    expect(shouldPrePrompt({ count: MAX_PRE_PROMPTS, at: 0 }, now)).toBe(false);
  });

  it("reads the old bare-date flag as one prompt already shown", () => {
    const r = parsePromptRecord("2026-12-01T10:00:00.000Z");
    expect(r.count).toBe(1);
    expect(r.at).toBe(Date.parse("2026-12-01T10:00:00.000Z"));
    expect(parsePromptRecord(JSON.stringify({ count: 2, at: 5 }))).toEqual({ count: 2, at: 5 });
  });

  it("waits for a calm moment: not over a sheet, the lock or a half-typed message", async () => {
    vi.useFakeTimers();
    try {
      const dialog = document.createElement("div");
      dialog.setAttribute("aria-modal", "true");
      document.body.append(dialog);
      expect(busyScreen()).toBe(true);
      const calm = calmMoment(2_000, 30_000);
      await vi.advanceTimersByTimeAsync(10_000);
      dialog.remove();
      const input = document.createElement("input");
      input.value = "send 5k to";
      document.body.append(input);
      input.focus();
      expect(busyScreen()).toBe(true);
      await vi.advanceTimersByTimeAsync(5_000);
      input.blur();
      input.remove();
      await vi.advanceTimersByTimeAsync(1_500);
      await expect(calm).resolves.toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("app lock first", () => {
  it("runs at once when unlocked, and only after the lock goes when locked", async () => {
    vi.useFakeTimers();
    try {
      const now = vi.fn();
      afterUnlock(now);
      expect(now).toHaveBeenCalledTimes(1);

      const lock = document.createElement("div");
      lock.setAttribute("data-app-lock", "");
      document.body.append(lock);
      const later = vi.fn();
      afterUnlock(later);
      await vi.advanceTimersByTimeAsync(2_000);
      expect(later).not.toHaveBeenCalled();
      lock.remove();
      await vi.advanceTimersByTimeAsync(500);
      expect(later).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("push.ts on an Android phone", () => {
  beforeEach(async () => {
    (window as unknown as { Capacitor: unknown }).Capacitor = {
      isNativePlatform: () => true,
      getPlatform: () => "android",
    };
    plugin.listeners = {};
    plugin.order = [];
    plugin.register.mockClear();
    plugin.removeAllDeliveredNotifications.mockClear();
    const { __resetPushForTests, __setPushPluginForTests } = await import("./push");
    __resetPushForTests();
    __setPushPluginForTests(fakePlugin);
  });
  afterEach(() => {
    delete (window as unknown as { Capacitor?: unknown }).Capacitor;
    document.getElementById("nella-push-banner")?.remove();
  });

  it("creates every channel before registering, and clears the tray on open", async () => {
    const { initPush } = await import("./push");
    await initPush();
    expect(plugin.order).toEqual([
      "channel:nella_money_in",
      "channel:nella_money",
      "channel:nella_security",
      "channel:nella_updates",
      "channel:nella_insights",
      "register",
    ]);
    expect(plugin.removeAllDeliveredNotifications).toHaveBeenCalled();
  });

  it("a push while open: the chat's toast if it takes it, else a banner — never nothing", async () => {
    const { initPush, PUSH_RECEIVED_EVENT } = await import("./push");
    await initPush();
    const received = plugin.listeners["pushNotificationReceived"]!;

    received({ title: "Money received", body: "You received money.", data: { open: "chat" } });
    const banner = document.getElementById("nella-push-banner");
    expect(banner?.textContent).toContain("Money received");

    banner?.remove();
    const take = (e: Event) => e.preventDefault();
    window.addEventListener(PUSH_RECEIVED_EVENT, take);
    received({ title: "Money received", body: "You received money.", data: {} });
    window.removeEventListener(PUSH_RECEIVED_EVENT, take);
    expect(document.getElementById("nella-push-banner")).toBeNull();
  });

  it("a tap opens the chat and is held for a cold start", async () => {
    const navigate = vi.fn();
    const { initPush, takePendingPushOpen, PUSH_OPEN_EVENT } = await import("./push");
    await initPush({ navigate });
    const opened = vi.fn();
    window.addEventListener(PUSH_OPEN_EVENT, opened);
    plugin.listeners["pushNotificationActionPerformed"]!({
      actionId: "tap",
      notification: { data: { open: "security", kind: "security", inboxId: "9" } },
    });
    window.removeEventListener(PUSH_OPEN_EVENT, opened);
    expect(navigate).toHaveBeenCalledWith("/chat");
    expect(opened).toHaveBeenCalled();
    expect(takePendingPushOpen()).toMatchObject({ open: "security", inboxId: "9" });
    expect(takePendingPushOpen()).toBeNull();
  });

  it("does not ask the system cold: no permission dialog without the pre-prompt", async () => {
    plugin.checkPermissions.mockResolvedValueOnce({ receive: "prompt" });
    plugin.requestPermissions.mockClear();
    vi.useFakeTimers();
    try {
      const { initPush } = await import("./push");
      const run = initPush();
      await vi.advanceTimersByTimeAsync(3_000);
      // Still waiting for the calm moment: nothing asked yet.
      expect(plugin.requestPermissions).not.toHaveBeenCalled();
      expect(document.querySelector('[aria-labelledby="nella-push-title"]')).toBeNull();
      await vi.advanceTimersByTimeAsync(5_000);
      const notNow = [...document.querySelectorAll("button")].find(
        (b) => b.textContent === "Not now",
      );
      expect(notNow).toBeTruthy();
      notNow!.click();
      await run;
      expect(plugin.requestPermissions).not.toHaveBeenCalled();
      expect(plugin.register).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });
});
