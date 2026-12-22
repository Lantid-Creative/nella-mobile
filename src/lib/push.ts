// Push notifications (Dec 2026, app v2).
//
// Every proactive message the server writes to the inbox (credit alerts,
// payout results, card spends, reminders, support replies) is also pushed
// through FCM when this device has registered a token. This module owns that
// device side:
//
//  - ask for permission once, after a friendly pre-prompt (Android 13+ shows
//    the POST_NOTIFICATIONS dialog only when we request it);
//  - register, and POST the token to /devices/push — again whenever the OS
//    hands us a new token, and on every sign-in (the server upserts);
//  - a tap on a notification goes to /chat and fires PUSH_OPEN_EVENT so the
//    chat re-polls the inbox; a push that lands while Nella is open fires
//    PUSH_RECEIVED_EVENT for an in-app toast instead of a system banner;
//  - unregisterPush() tells the server to forget the token on sign-out.
//
// Push bodies never carry amounts unless the customer opted in
// (notification prefs `showAmounts`), and never PINs or account numbers.
//
// The browser build has no push: everything here is a no-op off the native
// shell. On Android the plugin crashes the app if Firebase was not configured
// at build time (no google-services.json), so the native NellaShell plugin is
// asked first. On iOS the token is Apple's own (APNs) device token: the
// server sends iPhone pushes straight to Apple (nella src/lib/apns.ts), so the
// app needs no Firebase SDK there.
import { apiRequest } from "./api";
import { isNativeShell } from "./native";
import { askPushPrePrompt } from "./push-prompt";

/** Fired on window when the customer taps a Nella notification. detail = data. */
export const PUSH_OPEN_EVENT = "nella-push-open";
/** Fired on window when a push arrives while Nella is in the foreground. */
export const PUSH_RECEIVED_EVENT = "nella-push-received";

export interface PushOpenDetail {
  inboxId?: string;
  route?: string;
  [key: string]: unknown;
}

export interface PushReceivedDetail {
  title: string;
  body: string;
  data: PushOpenDetail;
}

/** Android channels. The server picks one per message (docs/push-setup.md). */
export const PUSH_CHANNELS = {
  money: "nella_money",
  updates: "nella_updates",
} as const;

/** iPhone push: the app has the aps-environment entitlement and the server speaks APNs. */
const IOS_PUSH_READY = true;

const ASKED_KEY = "nella.push.asked.v1";
const TOKEN_KEY = "nella.push.token.v1";

type Platform = "android" | "ios";

let listenersReady: Promise<void> | null = null;
let currentToken: string | null = null;
let pendingOpen: PushOpenDetail | null = null;
let navigateTo: (to: string) => void = defaultNavigate;

function defaultNavigate(to: string) {
  if (typeof window === "undefined") return;
  if (window.location.pathname.replace(/\/+$/, "") === to) return;
  window.location.assign(to);
}

function platform(): Platform | null {
  const cap = (window as unknown as { Capacitor?: { getPlatform?: () => string } }).Capacitor;
  const p = cap?.getPlatform?.();
  return p === "android" || p === "ios" ? p : null;
}

function readFlag(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeFlag(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    /* storage full or blocked: worst case we ask again next launch */
  }
}

/** Whether the native project can push at all (Firebase configured, iOS ready). */
async function pushAvailable(p: Platform): Promise<boolean> {
  if (p === "ios") return IOS_PUSH_READY;
  try {
    const { registerPlugin } = await import("@capacitor/core");
    const shell = registerPlugin<{ pushStatus(): Promise<{ configured: boolean }> }>("NellaShell");
    const { configured } = await shell.pushStatus();
    return configured === true;
  } catch {
    return false;
  }
}

function toDetail(data: unknown): PushOpenDetail {
  if (!data || typeof data !== "object") return {};
  const out: PushOpenDetail = {};
  for (const [k, v] of Object.entries(data as Record<string, unknown>)) {
    if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") out[k] = v;
  }
  return out;
}

async function sendToken(token: string, p: Platform): Promise<void> {
  currentToken = token;
  writeFlag(TOKEN_KEY, token);
  try {
    await apiRequest("/api/mobile/v1/devices/push", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ token, platform: p }),
      timeoutMs: 10_000,
    });
  } catch {
    // Signed out, offline or the server is busy: the next launch or sign-in
    // posts it again.
  }
}

async function ensureListeners(p: Platform): Promise<void> {
  if (listenersReady) return listenersReady;
  listenersReady = (async () => {
    const { PushNotifications } = await import("@capacitor/push-notifications");
    await PushNotifications.addListener("registration", ({ value }) => {
      if (value) void sendToken(value, p);
    });
    await PushNotifications.addListener("registrationError", () => {
      /* no token this time; the next launch tries again */
    });
    await PushNotifications.addListener("pushNotificationReceived", (n) => {
      const detail: PushReceivedDetail = {
        title: n.title ?? "Nella",
        body: n.body ?? "",
        data: toDetail(n.data),
      };
      window.dispatchEvent(new CustomEvent(PUSH_RECEIVED_EVENT, { detail }));
    });
    await PushNotifications.addListener("pushNotificationActionPerformed", ({ notification }) => {
      const detail = toDetail(notification.data);
      // Held until the chat takes it, in case the tap cold-started the app
      // and nothing is listening yet.
      pendingOpen = detail;
      navigateTo("/chat");
      window.dispatchEvent(new CustomEvent(PUSH_OPEN_EVENT, { detail }));
    });
    if (p === "android") {
      await PushNotifications.createChannel({
        id: PUSH_CHANNELS.money,
        name: "Money alerts",
        description: "Money in, money out, card spends and payment results",
        importance: 4,
        visibility: 0,
        vibration: true,
      });
      await PushNotifications.createChannel({
        id: PUSH_CHANNELS.updates,
        name: "Updates and reminders",
        description: "Bill reminders, insights and replies from support",
        importance: 3,
        visibility: 0,
      });
    }
  })().catch((err) => {
    listenersReady = null;
    throw err;
  });
  return listenersReady;
}

export interface InitPushOptions {
  /** How to open /chat on a tap (the router's navigate). Defaults to a page load. */
  navigate?: (to: string) => void;
}

/**
 * Set up push for the signed-in customer. Safe to call on every launch and
 * after every sign-in: the pre-prompt shows at most once per install, and a
 * refusal is respected (the customer can turn notifications on in the
 * phone's settings later). Never throws.
 */
export async function initPush(options: InitPushOptions = {}): Promise<void> {
  if (!isNativeShell()) return;
  if (options.navigate) navigateTo = options.navigate;
  const p = platform();
  if (!p) return;
  try {
    if (!(await pushAvailable(p))) return;
    await ensureListeners(p);
    const { PushNotifications } = await import("@capacitor/push-notifications");
    let status = (await PushNotifications.checkPermissions()).receive;
    if (status === "prompt" || status === "prompt-with-rationale") {
      if (readFlag(ASKED_KEY)) return;
      writeFlag(ASKED_KEY, new Date().toISOString());
      if (!(await askPushPrePrompt())) return;
      status = (await PushNotifications.requestPermissions()).receive;
    }
    if (status !== "granted") return;
    // The 'registration' listener posts the token (also when it rotates).
    await PushNotifications.register();
  } catch {
    /* push is a nicety: never block the app on it */
  }
}

/**
 * The last notification tap, if the chat has not taken it yet. The chat calls
 * this on mount so a tap that cold-started the app still re-polls the inbox.
 */
export function takePendingPushOpen(): PushOpenDetail | null {
  const value = pendingOpen;
  pendingOpen = null;
  return value;
}

/**
 * Sign-out: ask the server to stop pushing to this device, and clear any
 * Nella notifications still on screen. Must run while the session is still
 * valid (before signOut()). Never throws.
 */
export async function unregisterPush(): Promise<void> {
  if (!isNativeShell()) return;
  const token = currentToken ?? readFlag(TOKEN_KEY);
  currentToken = null;
  writeFlag(TOKEN_KEY, null);
  if (token) {
    try {
      await apiRequest("/api/mobile/v1/devices/push/remove", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ token }),
        timeoutMs: 6_000,
      });
    } catch {
      /* offline or already signed out: the server drops dead tokens itself */
    }
  }
  const p = platform();
  if (!p || !(await pushAvailable(p))) return;
  try {
    const { PushNotifications } = await import("@capacitor/push-notifications");
    await PushNotifications.removeAllDeliveredNotifications();
  } catch {
    /* nothing to clear */
  }
}

/** Test hook. */
export function __resetPushForTests(): void {
  listenersReady = null;
  currentToken = null;
  pendingOpen = null;
  navigateTo = defaultNavigate;
}
