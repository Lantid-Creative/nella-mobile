// Push fix (31 Dec 2026): money-in notifications did not reach most phones.
// Only 2 of 8 app phones had ever sent a push token: the permission
// pre-prompt waited for a "calm moment" that the chat's focused (empty)
// composer never gave, never tried again until the next cold start, and a
// business-only sign-in never set push up at all. Also: Nella's own chime for
// money in, on its own Android channel and in the iPhone bundle.
import { act, render } from "@testing-library/react";
import { readFileSync } from "node:fs";
import type { ComponentType } from "react";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  listeners: {} as Record<string, (arg: unknown) => void>,
  appState: [] as Array<(s: { isActive: boolean }) => void>,
  register: vi.fn(async () => undefined),
  checkPermissions: vi.fn(async () => ({ receive: "granted" as string })),
  requestPermissions: vi.fn(async () => ({ receive: "granted" as string })),
  createChannel: vi.fn(async (_c: unknown) => undefined),
  apiRequest: vi.fn(async (_path: string, _init?: unknown) => ({ ok: true })),
  recordDiag: vi.fn((_e: unknown) => undefined),
  navigate: vi.fn(),
  user: { phone: "2348011112222" } as { phone: string } | null,
}));

vi.mock("@capacitor/core", () => ({
  Capacitor: { getPlatform: () => "android", isNativePlatform: () => true },
  registerPlugin: () => ({
    pushStatus: async () => ({ configured: true }),
    openNotificationSettings: async () => undefined,
  }),
}));
vi.mock("@capacitor/app", () => ({
  App: {
    addListener: vi.fn(async (_name: string, fn: (s: { isActive: boolean }) => void) => {
      h.appState.push(fn);
      return { remove: async () => undefined };
    }),
  },
}));
vi.mock("@capacitor/haptics", () => ({
  Haptics: { notification: vi.fn(async () => undefined) },
  NotificationType: { Success: "SUCCESS" },
}));
vi.mock("@/lib/api", () => ({
  apiRequest: (path: string, init?: unknown) => h.apiRequest(path, init),
  currentUser: () => h.user,
  initSession: async () => undefined,
  me: async () => ({ phone: "2348011112222" }),
}));
vi.mock("@/lib/diag", () => ({ recordDiag: (e: unknown) => h.recordDiag(e) }));
vi.mock("@/lib/account-side", () => ({ rememberSide: () => undefined }));
vi.mock("@/components/business/business-gate", () => ({
  BusinessGate: () => <div>business</div>,
}));
vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (opts: Record<string, unknown>) => opts,
  useNavigate: () => h.navigate,
}));

import { NELLA_ALERT_SOUND, PUSH_CHANNELS, busyScreen } from "@/lib/notification-route";
import { PUSH_CHANNELS as CHANNEL_IDS } from "@/lib/push";

const fakePlugin = {
  addListener: vi.fn(async (name: string, fn: (arg: unknown) => void) => {
    h.listeners[name] = fn;
    return { remove: async () => undefined };
  }),
  createChannel: (c: unknown) => h.createChannel(c),
  register: () => h.register(),
  checkPermissions: () => h.checkPermissions(),
  requestPermissions: () => h.requestPermissions(),
  removeAllDeliveredNotifications: async () => undefined,
};

const ROOT = resolve(__dirname, "../..");
const diagWords = () =>
  h.recordDiag.mock.calls.map((c) => (c[0] as { kind: string; action: string }).action);
const flush = async () => {
  for (let i = 0; i < 10; i++) await Promise.resolve();
};
/** Long enough for a resume-triggered initPush (dynamic imports included) to finish. */
const settle = () => new Promise((r) => setTimeout(r, 300));

beforeEach(async () => {
  (window as unknown as { Capacitor: unknown }).Capacitor = {
    isNativePlatform: () => true,
    getPlatform: () => "android",
  };
  h.listeners = {};
  h.appState = [];
  for (const f of [
    h.register,
    h.checkPermissions,
    h.requestPermissions,
    h.createChannel,
    h.apiRequest,
    h.recordDiag,
    h.navigate,
  ])
    f.mockClear();
  h.checkPermissions.mockImplementation(async () => ({ receive: "granted" }));
  h.apiRequest.mockImplementation(async () => ({ ok: true }));
  h.user = { phone: "2348011112222" };
  localStorage.clear();
  const push = await import("@/lib/push");
  push.__resetPushForTests();
  push.__setPushPluginForTests(fakePlugin);
});
afterEach(() => {
  delete (window as unknown as { Capacitor?: unknown }).Capacitor;
  document.body.innerHTML = "";
  vi.useRealTimers();
});

describe("Nella's own chime", () => {
  it("money in has its own loud channel that plays it; ids match the server", () => {
    const moneyIn = PUSH_CHANNELS.find((c) => c.id === "nella_money_in");
    expect(moneyIn).toMatchObject({
      importance: 4,
      visibility: 0,
      vibration: true,
      sound: "nella_alert.wav",
    });
    expect(NELLA_ALERT_SOUND).toBe("nella_alert.wav");
    expect(CHANNEL_IDS.moneyIn).toBe("nella_money_in");
    // The other channels keep the phone's default sound.
    for (const c of PUSH_CHANNELS.filter((x) => x.id !== "nella_money_in"))
      expect("sound" in c).toBe(false);
  });

  it("is a short, soft WAV in both native projects, the same bytes the generator makes", async () => {
    const android = readFileSync(resolve(ROOT, "android/app/src/main/res/raw/nella_alert.wav"));
    const ios = readFileSync(resolve(ROOT, "ios/App/App/nella_alert.wav"));
    expect(android.equals(ios)).toBe(true);
    expect(android.toString("ascii", 0, 4)).toBe("RIFF");
    expect(android.toString("ascii", 8, 12)).toBe("WAVE");
    expect(android.readUInt16LE(20)).toBe(1); // linear PCM: iOS and Android both play it
    const rate = android.readUInt32LE(24);
    const bytesPerSecond = android.readUInt32LE(28);
    const seconds = android.readUInt32LE(40) / bytesPerSecond;
    expect(rate).toBe(44_100);
    expect(seconds).toBeGreaterThan(0.6);
    expect(seconds).toBeLessThan(1.5);
    // Never clipped: the loudest sample stays under full scale.
    let peak = 0;
    for (let i = 44; i < android.length; i += 2)
      peak = Math.max(peak, Math.abs(android.readInt16LE(i)));
    expect(peak).toBeGreaterThan(10_000);
    expect(peak).toBeLessThan(32_000);
    // @ts-expect-error a plain .mjs script, no types
    const gen = (await import("../../scripts/make-alert-sound.mjs")) as {
      renderChime: () => Int16Array;
      wavBytes: (p: Int16Array) => Buffer;
    };
    expect(gen.wavBytes(gen.renderChime()).equals(android)).toBe(true);
  });

  it("is in the iPhone app's bundle resources", () => {
    const pbx = readFileSync(resolve(ROOT, "ios/App/App.xcodeproj/project.pbxproj"), "utf8");
    expect(pbx).toContain("/* nella_alert.wav in Resources */ = {isa = PBXBuildFile;");
    expect(pbx).toMatch(
      /isa = PBXFileReference; lastKnownFileType = audio\.wav; path = nella_alert\.wav;/,
    );
    const resources = pbx.slice(pbx.indexOf("/* Begin PBXResourcesBuildPhase section */"));
    expect(
      resources.slice(0, resources.indexOf("/* End PBXResourcesBuildPhase section */")),
    ).toContain("nella_alert.wav in Resources");
  });
});

describe("a calm moment for the permission pre-prompt", () => {
  it("an empty focused composer is calm; a half-typed one is not", () => {
    const box = document.createElement("textarea");
    document.body.append(box);
    box.focus();
    expect(busyScreen()).toBe(false);
    box.value = "send 5k to";
    expect(busyScreen()).toBe(true);
  });

  it("shows the pre-prompt while the chat's empty composer has focus", async () => {
    vi.useFakeTimers();
    h.checkPermissions.mockImplementation(async () => ({ receive: "prompt" }));
    const box = document.createElement("textarea");
    document.body.append(box);
    box.focus();
    const { initPush } = await import("@/lib/push");
    const run = initPush();
    await vi.advanceTimersByTimeAsync(8_000);
    const yes = [...document.querySelectorAll("button")].find(
      (b) => b.textContent === "Yes, keep me posted",
    );
    expect(yes).toBeTruthy();
    yes!.click();
    await run;
    expect(h.requestPermissions).toHaveBeenCalled();
    expect(h.register).toHaveBeenCalled();
  });

  it("no calm moment this time: says so, and tries again when the customer comes back", async () => {
    vi.useFakeTimers();
    h.checkPermissions.mockImplementation(async () => ({ receive: "prompt" }));
    const box = document.createElement("textarea");
    box.value = "airtime 500";
    document.body.append(box);
    box.focus();
    const { initPush } = await import("@/lib/push");
    const run = initPush();
    await vi.advanceTimersByTimeAsync(95_000);
    await run;
    expect(diagWords()).toContain("no_calm_moment");
    expect(document.querySelector('[aria-labelledby="nella-push-title"]')).toBeNull();

    box.value = "";
    box.blur();
    await flush();
    expect(h.appState.length).toBeGreaterThan(0);
    for (const fn of h.appState) fn({ isActive: true });
    await vi.advanceTimersByTimeAsync(8_000);
    expect(document.querySelector('[aria-labelledby="nella-push-title"]')).not.toBeNull();
  });
});

describe("the token reaches the server", () => {
  it("granted: registers, posts the token with the platform, and reports 'registered'", async () => {
    const { initPush } = await import("@/lib/push");
    await initPush();
    expect(h.register).toHaveBeenCalledTimes(1);
    h.listeners["registration"]!({ value: "fcm-token-abcdefghijklmnopqrstuvwxyz" });
    await flush();
    const [path, init] = h.apiRequest.mock.calls[0]!;
    expect(path).toBe("/api/mobile/v1/devices/push");
    expect(JSON.parse(String((init as { body: string }).body))).toEqual({
      token: "fcm-token-abcdefghijklmnopqrstuvwxyz",
      platform: "android",
    });
    expect(diagWords()).toContain("registered");
    // The diagnostics never carry the token.
    expect(JSON.stringify(h.recordDiag.mock.calls)).not.toContain("fcm-token");

    // Back in the app with the token already accepted: no second registration.
    await flush();
    for (const fn of h.appState) fn({ isActive: true });
    await settle();
    expect(h.register).toHaveBeenCalledTimes(1);
  });

  it("a lost post is tried again on the next return to the app", async () => {
    h.apiRequest.mockImplementationOnce(async () => {
      throw new Error("offline");
    });
    const { initPush } = await import("@/lib/push");
    await initPush();
    h.listeners["registration"]!({ value: "fcm-token-abcdefghijklmnopqrstuvwxyz" });
    await flush();
    expect(diagWords()).toContain("post_failed");
    for (const fn of h.appState) fn({ isActive: true });
    await vi.waitFor(() => expect(h.register).toHaveBeenCalledTimes(2));
  });

  it("a registration error and a refusal are reported as fixed words", async () => {
    const { initPush } = await import("@/lib/push");
    await initPush();
    h.listeners["registrationError"]!({ error: "no entitlement" });
    expect(diagWords()).toContain("registration_error");

    const push = await import("@/lib/push");
    push.__resetPushForTests();
    push.__setPushPluginForTests(fakePlugin);
    h.checkPermissions.mockImplementation(async () => ({ receive: "denied" }));
    await push.initPush();
    expect(diagWords()).toContain("denied");
  });

  it("after sign-out a return to the app does not register again", async () => {
    h.apiRequest.mockImplementationOnce(async () => {
      throw new Error("offline");
    });
    const { initPush, forgetPushLocally } = await import("@/lib/push");
    await initPush();
    h.listeners["registration"]!({ value: "fcm-token-abcdefghijklmnopqrstuvwxyz" });
    await flush();
    forgetPushLocally();
    for (const fn of h.appState) fn({ isActive: true });
    await settle();
    expect(h.register).toHaveBeenCalledTimes(1);
  });

  it("a session that expired (no sign-out) is not retried on return to the app", async () => {
    h.apiRequest.mockImplementationOnce(async () => {
      throw new Error("offline");
    });
    const { initPush } = await import("@/lib/push");
    await initPush();
    h.listeners["registration"]!({ value: "fcm-token-abcdefghijklmnopqrstuvwxyz" });
    await flush();
    // The session ran out: the app is on /auth, currentUser() is null.
    h.user = null;
    for (const fn of h.appState) fn({ isActive: true });
    await settle();
    expect(h.register).toHaveBeenCalledTimes(1);
    expect(h.apiRequest).toHaveBeenCalledTimes(1);
  });
});

describe("Nella for Business sets push up too", () => {
  it("a business-only sign-in (no chat) still asks the phone for push", async () => {
    const { Route } = await import("@/routes/business");
    const Page = (Route as unknown as { component: ComponentType }).component;
    await act(async () => {
      render(<Page />);
    });
    await act(flush);
    expect(h.checkPermissions).toHaveBeenCalled();
    expect(h.register).toHaveBeenCalled();
  });
});
