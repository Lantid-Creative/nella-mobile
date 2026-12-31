// Push notifications (Dec 2026, app v2; push audit 22 Dec 2026).
//
// Every proactive message the server writes to the inbox (credit alerts,
// payout results, card spends, requests, reminders, insights, support
// replies, security alerts) is also pushed when this device has registered a
// token. This module owns that device side:
//
//  - ask for permission after a friendly pre-prompt, at a calm moment (no
//    sheet, dialog or app lock open, nobody typing, a few seconds into the
//    chat) — never cold at launch; Android 13+ shows the POST_NOTIFICATIONS
//    dialog only when we request it. "Not now" is asked once more a week
//    later (notification-route.ts); Settings → Notifications can always turn
//    it on, or open the phone's settings once the system said no;
//  - create the Android channels (money, security, requests/reminders,
//    insights) before anything arrives, so each push gets the right sound;
//  - register, and POST the token to /devices/push — on every launch and
//    sign-in, and whenever the OS hands us a new token (the server upserts);
//  - a tap opens the chat, which re-polls the inbox so that push's receipt,
//    request or card is the newest message; a security alert opens Settings →
//    Security once the app lock (if on) has been passed;
//  - a push that lands while Nella is open is a toast in the chat (or a
//    banner on any other screen) with a light haptic, never a duplicate
//    system notification;
//  - opening Nella clears its notifications from the tray: the chat already
//    shows every one of them. No icon badge is used;
//  - unregisterPush() tells the server to forget the token on sign-out (the
//    server also drops it when the session is revoked, if this call is lost).
//
// Push text never carries amounts or names unless the customer opted in
// (notification prefs `showAmounts`), and never PINs or account numbers.
//
// The browser build has no push: everything here is a no-op off the native
// shell. On Android the plugin crashes the app if Firebase was not configured
// at build time (no google-services.json), so the native NellaShell plugin is
// asked first. On iOS the token is Apple's own (APNs) device token: the
// server sends iPhone pushes straight to Apple (nella src/lib/apns.ts), so the
// app needs no Firebase SDK there.
import { apiRequest, currentUser } from "./api";
import { isNativeShell, onAppStateChange } from "./native";
import { askPushPrePrompt } from "./push-prompt";
import { showNotificationBanner } from "./notification-banner";
import { recordDiag } from "./diag";
import {
  BUSINESS_TAB_KEY,
  PUSH_CHANNELS as CHANNEL_LIST,
  businessPushTab,
  calmMoment,
  pushOpenTarget,
  parsePromptRecord,
  shouldPrePrompt,
} from "./notification-route";

/** Fired on window when the customer taps a Nella notification. detail = data. */
export const PUSH_OPEN_EVENT = "nella-push-open";
/**
 * Fired on window when a push arrives while Nella is in the foreground.
 * Cancelable: a screen that shows it itself (the chat's toast) calls
 * preventDefault(), otherwise a banner is shown.
 */
export const PUSH_RECEIVED_EVENT = "nella-push-received";

export interface PushOpenDetail {
  inboxId?: string;
  route?: string;
  kind?: string;
  open?: string;
  [key: string]: unknown;
}

export interface PushReceivedDetail {
  title: string;
  body: string;
  data: PushOpenDetail;
}

/** Android channel ids. The server picks one per message (nella src/lib/push-style.ts). */
export const PUSH_CHANNELS = {
  moneyIn: "nella_money_in",
  money: "nella_money",
  security: "nella_security",
  updates: "nella_updates",
  insights: "nella_insights",
} as const;

/** iPhone push: the app has the aps-environment entitlement and the server speaks APNs. */
const IOS_PUSH_READY = true;

const ASKED_KEY = "nella.push.asked.v1";
const TOKEN_KEY = "nella.push.token.v1";

type Platform = "android" | "ios";

/** What the phone allows, for the Notifications settings row. */
export type PushPermission = "granted" | "denied" | "prompt" | "unavailable";

let listenersReady: Promise<void> | null = null;
let currentToken: string | null = null;
let pendingOpen: PushOpenDetail | null = null;
let navigateTo: (to: string) => void = defaultNavigate;
let prePromptRunning = false;
/** initPush ran for a signed-in customer (cleared on sign-out). */
let signedIn = false;
/** The token the server last accepted from this launch; null = not yet. */
let tokenSent: string | null = null;
const diagSeen = new Set<string>();

/**
 * Where push set-up got to, once per launch per step, in the app's
 * diagnostics (POST /diag, kind "push"): a fixed word, never the token. Lets
 * ops see why a phone has no token (31 Dec 2026: 2 of 8 app phones had one).
 */
function pushDiag(action: string): void {
  if (diagSeen.has(action)) return;
  diagSeen.add(action);
  recordDiag({ kind: "push", ms: 0, action });
}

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

type PushPlugin = (typeof import("@capacitor/push-notifications"))["PushNotifications"];
let pushPlugin: () => Promise<PushPlugin> = () =>
  import("@capacitor/push-notifications").then((m) => m.PushNotifications);

function shellPlugin() {
  return import("@capacitor/core").then(({ registerPlugin }) =>
    registerPlugin<{
      pushStatus(): Promise<{ configured: boolean }>;
      openNotificationSettings(): Promise<void>;
    }>("NellaShell"),
  );
}

/** Whether the native project can push at all (Firebase configured, iOS ready). */
async function pushAvailable(p: Platform): Promise<boolean> {
  if (p === "ios") return IOS_PUSH_READY;
  try {
    const { configured } = await (await shellPlugin()).pushStatus();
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
    tokenSent = token;
    pushDiag("registered");
  } catch {
    // Signed out, offline or the server is busy: the next return to the app,
    // launch or sign-in posts it again.
    tokenSent = null;
    pushDiag("post_failed");
  }
}

/** Nella's notifications still in the tray / Notification Centre go: the chat shows them all. */
async function clearDelivered(): Promise<void> {
  try {
    const PushNotifications = await pushPlugin();
    await PushNotifications.removeAllDeliveredNotifications();
  } catch {
    /* nothing to clear */
  }
}

function openFromNotification(detail: PushOpenDetail) {
  // A business push opens the business side on its tab (the business route
  // still asks for the app lock and the business sign-in as usual).
  if (pushOpenTarget(detail) === "business") {
    try {
      sessionStorage.setItem(BUSINESS_TAB_KEY, businessPushTab(detail));
    } catch {
      /* no storage: the business side opens on Today */
    }
    navigateTo("/business");
    return;
  }
  // Held until the chat takes it, in case the tap cold-started the app and
  // nothing is listening yet. The chat opens Settings → Security for a
  // security alert, after the app lock.
  pendingOpen = detail;
  navigateTo("/chat");
  window.dispatchEvent(new CustomEvent(PUSH_OPEN_EVENT, { detail }));
}

async function foregroundHaptic(): Promise<void> {
  try {
    const { Haptics, NotificationType } = await import("@capacitor/haptics");
    await Haptics.notification({ type: NotificationType.Success });
  } catch {
    /* no haptics on this phone */
  }
}

async function ensureListeners(p: Platform): Promise<void> {
  if (listenersReady) return listenersReady;
  listenersReady = (async () => {
    const PushNotifications = await pushPlugin();
    // Channels first: a push that arrives before they exist would land on
    // FCM's fallback channel with the wrong sound.
    if (p === "android") {
      for (const channel of CHANNEL_LIST) {
        await PushNotifications.createChannel({ ...channel }).catch(() => {});
      }
    }
    await PushNotifications.addListener("registration", ({ value }) => {
      if (value) void sendToken(value, p);
    });
    await PushNotifications.addListener("registrationError", () => {
      // No token this time (on iPhone: usually a build without the push
      // entitlement); the next return to the app tries again.
      pushDiag("registration_error");
    });
    await PushNotifications.addListener("pushNotificationReceived", (n) => {
      const detail: PushReceivedDetail = {
        title: n.title ?? "Nella",
        body: n.body ?? "",
        data: toDetail(n.data),
      };
      if (!detail.title && !detail.body) return;
      if (detail.data.kind !== "insights") void foregroundHaptic();
      const event = new CustomEvent(PUSH_RECEIVED_EVENT, { detail, cancelable: true });
      const unhandled = window.dispatchEvent(event);
      if (unhandled) {
        showNotificationBanner(detail.title, detail.body, () => openFromNotification(detail.data));
      }
    });
    await PushNotifications.addListener("pushNotificationActionPerformed", ({ notification }) => {
      openFromNotification(toDetail(notification.data));
    });
    // Back in the app: whatever Nella put in the tray meanwhile is in the chat.
    // And if this launch has not got a token to the server yet (no calm
    // moment for the pre-prompt, offline, permission turned on in the phone's
    // settings meanwhile), try again now instead of waiting for a cold start.
    onAppStateChange((active) => {
      if (!active) return;
      void clearDelivered();
      // Only with a live session: one that expired (sent to /auth without a
      // sign-out) must not get the pre-prompt over the sign-in screen or post
      // the token unauthenticated.
      if (signedIn && tokenSent === null && currentUser()) void initPush();
    });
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
 * after every sign-in: the pre-prompt waits for a calm moment and shows at
 * most twice per install, a week apart; a refusal of the system dialog is
 * respected (Settings → Notifications explains how to turn it on). Never throws.
 */
export async function initPush(options: InitPushOptions = {}): Promise<void> {
  if (!isNativeShell()) return;
  if (options.navigate) navigateTo = options.navigate;
  const p = platform();
  if (!p) return;
  signedIn = true;
  try {
    if (!(await pushAvailable(p))) {
      pushDiag("unavailable");
      return;
    }
    await ensureListeners(p);
    void clearDelivered();
    const PushNotifications = await pushPlugin();
    let status = (await PushNotifications.checkPermissions()).receive;
    if (status === "prompt" || status === "prompt-with-rationale") {
      if (prePromptRunning) return;
      const record = parsePromptRecord(readFlag(ASKED_KEY));
      if (!shouldPrePrompt(record)) {
        pushDiag("prompt_used_up");
        return;
      }
      prePromptRunning = true;
      try {
        // Not over the app lock, a sheet or a half-typed message.
        if (!(await calmMoment())) {
          pushDiag("no_calm_moment");
          return;
        }
        writeFlag(ASKED_KEY, JSON.stringify({ count: record.count + 1, at: Date.now() }));
        if (!(await askPushPrePrompt())) {
          pushDiag("prompt_not_now");
          return;
        }
        status = (await PushNotifications.requestPermissions()).receive;
      } finally {
        prePromptRunning = false;
      }
    }
    if (status !== "granted") {
      pushDiag(status === "denied" ? "denied" : "not_granted");
      return;
    }
    // The 'registration' listener posts the token (also when it rotates).
    await PushNotifications.register();
  } catch {
    /* push is a nicety: never block the app on it */
    pushDiag("init_failed");
  }
}

/** What the phone currently allows Nella to do, for the settings row. */
export async function pushPermission(): Promise<PushPermission> {
  if (!isNativeShell()) return "unavailable";
  const p = platform();
  if (!p) return "unavailable";
  try {
    if (!(await pushAvailable(p))) return "unavailable";
    const PushNotifications = await pushPlugin();
    const status = (await PushNotifications.checkPermissions()).receive;
    if (status === "granted") return "granted";
    if (status === "denied") return "denied";
    return "prompt";
  } catch {
    return "unavailable";
  }
}

/** The phone's own notification settings for Nella (after the system dialog said no). */
export async function openPhoneNotificationSettings(): Promise<void> {
  const p = isNativeShell() ? platform() : null;
  try {
    if (p === "android") {
      await (await shellPlugin()).openNotificationSettings();
    } else if (p === "ios") {
      // Capacitor hands a non-web URL to iOS, which opens Settings → Nella.
      window.location.href = "app-settings:";
    }
  } catch {
    /* an older build without the native method: nothing to open */
  }
}

/**
 * The settings row's "Turn on": the customer asked, so the system dialog is
 * shown straight away (no pre-prompt); once the system has said no, the
 * phone's settings are opened instead. Resolves with the new state.
 */
export async function enablePushFromSettings(): Promise<PushPermission> {
  const now = await pushPermission();
  if (now === "unavailable") return now;
  if (now === "denied") {
    await openPhoneNotificationSettings();
    return now;
  }
  const p = platform();
  if (!p) return "unavailable";
  try {
    await ensureListeners(p);
    const PushNotifications = await pushPlugin();
    const status =
      now === "granted" ? "granted" : (await PushNotifications.requestPermissions()).receive;
    if (status !== "granted") return status === "denied" ? "denied" : "prompt";
    await PushNotifications.register();
    return "granted";
  } catch {
    return now;
  }
}

/**
 * The last notification tap, if the chat has not taken it yet. The chat calls
 * this on mount so a tap that cold-started the app still re-polls the inbox
 * (and opens Settings → Security for a security alert).
 */
export function takePendingPushOpen(): PushOpenDetail | null {
  const value = pendingOpen;
  pendingOpen = null;
  return value;
}

/**
 * Sign-out: ask the server to stop pushing to this device, and clear any
 * Nella notifications still on screen. Must run while the session is still
 * valid (before signOut()). The chat history stays on the phone; only the
 * pushes stop. Never throws.
 */
/**
 * Sign-out, phone half: forget this phone’s push token and clear what is
 * showing. The server drops the token itself when the session is logged out.
 */
export function forgetPushLocally(): void {
  signedIn = false;
  tokenSent = null;
  currentToken = null;
  writeFlag(TOKEN_KEY, null);
  const p = platform();
  if (!p) return;
  void pushAvailable(p)
    .then((ok) => (ok ? clearDelivered() : undefined))
    .catch(() => undefined);
}

export async function unregisterPush(): Promise<void> {
  if (!isNativeShell()) return;
  signedIn = false;
  tokenSent = null;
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
      /* offline or already signed out: the server drops it with the session */
    }
  }
  const p = platform();
  if (!p || !(await pushAvailable(p))) return;
  await clearDelivered();
}

/** Test hook: stand in for the native plugin. */
export function __setPushPluginForTests(plugin: unknown): void {
  pushPlugin = async () => plugin as PushPlugin;
}

/** Test hook. */
export function __resetPushForTests(): void {
  listenersReady = null;
  currentToken = null;
  pendingOpen = null;
  prePromptRunning = false;
  signedIn = false;
  tokenSent = null;
  diagSeen.clear();
  navigateTo = defaultNavigate;
}
