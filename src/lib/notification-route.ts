// Where a Nella notification leads, and the Android channels it can land on
// (Dec 2026 push audit). Pure helpers, kept apart from push.ts so they can be
// unit-tested without the Capacitor plugin.
//
// The server (nella src/lib/notify.ts) puts `open` in every push's data:
//   "chat"     — credits, payouts, card, requests, reminders, insights,
//                support: the chat, which re-polls the inbox so the receipt,
//                request or card for that push is the newest message;
//   "security" — new sign-in / PIN changed: Settings → Security, where the
//                signed-in devices list can sign a stranger out.
//   "business" — Nella for Business (nella src/lib/business-push.ts): a new
//                order, money in, a booking, a customer waiting, a payment
//                waiting for the owner's PIN. Opens /business on `tab`.
// Anything else (an old server, a junk payload) falls back to the chat.

/** What a tap on a notification opens. */
export type PushOpenTarget = "chat" | "security" | "business";

export function pushOpenTarget(
  data: { open?: unknown; kind?: unknown } | null | undefined,
): PushOpenTarget {
  if (!data) return "chat";
  if (data.open === "security" || data.kind === "security") return "security";
  if (data.open === "business") return "business";
  return "chat";
}

/** The business tabs a push may ask for; anything else opens Today. */
const BUSINESS_TABS = ["today", "orders", "sell", "money", "bookings", "chats"] as const;
export type BusinessPushTab = (typeof BUSINESS_TABS)[number];

export function businessPushTab(data: Record<string, unknown> | null | undefined): BusinessPushTab {
  const t = data?.["tab"];
  return (BUSINESS_TABS as readonly unknown[]).includes(t) ? (t as BusinessPushTab) : "today";
}

/** Where a business push asks the business side to open (read once by the workspace). */
export const BUSINESS_TAB_KEY = "nella.business.tab";

/**
 * Android notification channels. Ids must match the server
 * (nella src/lib/push-style.ts) and must never change once shipped: Android
 * fixes a channel's sound and importance when it is first created, and only
 * the customer can change them after that (Settings → Apps → Nella →
 * Notifications). Visibility 0 = PRIVATE: on a phone set to hide sensitive
 * lock-screen content Android shows "Contents hidden" — the server already
 * keeps amounts and names out unless the customer chose to show them.
 * Importance: 4 high (sound + heads-up), 3 default (sound), 2 low (silent).
 *
 * "nella_money_in" (31 Dec 2026) plays Nella's own chime
 * (res/raw/nella_alert.wav, made by scripts/make-alert-sound.mjs) when money
 * lands. It is a new channel because the sound of "nella_money" was fixed when
 * that channel was first made. An older build without it shows a money-in
 * push on the default channel (AndroidManifest: nella_updates).
 */
export const NELLA_ALERT_SOUND = "nella_alert.wav";

export const PUSH_CHANNELS = [
  {
    id: "nella_money_in",
    name: "Money in",
    description: "When money lands in your Nella account, with Nella's own chime",
    importance: 4,
    visibility: 0,
    vibration: true,
    sound: NELLA_ALERT_SOUND,
  },
  {
    id: "nella_money",
    name: "Money alerts",
    description: "Money out, card spends and payment results",
    importance: 4,
    visibility: 0,
    vibration: true,
  },
  {
    id: "nella_security",
    name: "Security alerts",
    description: "New sign-ins and PIN changes on your account",
    importance: 4,
    visibility: 0,
    vibration: true,
  },
  {
    id: "nella_updates",
    name: "Requests and reminders",
    description: "Payment requests, bills due soon and replies from support",
    importance: 3,
    visibility: 0,
    vibration: false,
  },
  {
    id: "nella_insights",
    name: "Daily insight",
    description: "One quiet morning summary when there's something worth knowing",
    importance: 2,
    visibility: 0,
    vibration: false,
  },
] as const;

export type PushChannelId = (typeof PUSH_CHANNELS)[number]["id"];

// ---------------------------------------------------------------------------
// The friendly pre-prompt: when to show it.
//
// Android 13+ and iOS show their own permission dialog only once, so Nella
// explains first (push-prompt.ts). "Not now" on Nella's sheet does not burn
// the system dialog, so it is offered once more a week later, then never
// again — the Notifications settings row stays as the way back.

export interface PromptRecord {
  count: number;
  at: number;
}

export const PROMPT_AGAIN_AFTER_MS = 7 * 24 * 60 * 60_000;
export const MAX_PRE_PROMPTS = 2;

/** Read what was stored (also the older single ISO timestamp). */
export function parsePromptRecord(raw: string | null): PromptRecord {
  if (!raw) return { count: 0, at: 0 };
  try {
    const v = JSON.parse(raw) as Partial<PromptRecord>;
    if (typeof v.count === "number" && typeof v.at === "number")
      return { count: v.count, at: v.at };
  } catch {
    /* the v1 value was a bare ISO date */
  }
  const at = Date.parse(raw);
  return { count: 1, at: Number.isFinite(at) ? at : 0 };
}

export function shouldPrePrompt(record: PromptRecord, now = Date.now()): boolean {
  if (record.count <= 0) return true;
  if (record.count >= MAX_PRE_PROMPTS) return false;
  return now - record.at >= PROMPT_AGAIN_AFTER_MS;
}

// ---------------------------------------------------------------------------
// The app lock (components/app-lock.tsx) covers everything until the owner
// unlocks. A notification tap must not open a sheet behind it: a modal sheet
// would take the pointer and the lock's buttons could not be pressed.

export const APP_LOCK_SELECTOR = "[data-app-lock]";

export function appLocked(): boolean {
  if (typeof document === "undefined") return false;
  return document.querySelector(APP_LOCK_SELECTOR) !== null;
}

/**
 * A modal (sheet, dialog, the lock) is open, or the customer is typing.
 *
 * "Typing" means a field with something in it (31 Dec 2026 push fix). The
 * chat keeps its empty composer focused, and treating that as busy meant the
 * pre-prompt never found a calm moment, so most phones never asked for
 * permission and never registered for push.
 *
 * Our sheets are Radix dialogs: role="dialog" with no aria-modal. They count
 * too, or the pre-prompt could open over the approval sheet while its PIN
 * field is focused but still empty.
 */
export function busyScreen(): boolean {
  if (typeof document === "undefined") return true;
  if (document.hidden) return true;
  if (document.querySelector('[aria-modal="true"], [role="dialog"], [role="alertdialog"]'))
    return true;
  const active = document.activeElement as (HTMLElement & { value?: unknown }) | null;
  if (!active || !/^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName)) return false;
  if (active.tagName === "SELECT") return true;
  return typeof active.value === "string" ? active.value.trim().length > 0 : true;
}

/**
 * Run `fn` once the app is unlocked (at once when it is not locked). Gives up
 * after `timeoutMs`: a customer who never unlocks is not taken anywhere.
 * Returns a cancel function.
 */
export function afterUnlock(fn: () => void, timeoutMs = 5 * 60_000): () => void {
  if (!appLocked()) {
    fn();
    return () => {};
  }
  const started = Date.now();
  const timer = window.setInterval(() => {
    if (Date.now() - started > timeoutMs) {
      window.clearInterval(timer);
      return;
    }
    if (appLocked()) return;
    window.clearInterval(timer);
    fn();
  }, 400);
  return () => window.clearInterval(timer);
}

/**
 * Resolves true at the first calm moment — no sheet, dialog or lock open, the
 * app on screen and nobody typing — after at least `minDelayMs`. Resolves
 * false if none comes within `timeoutMs` (try again next launch).
 */
export function calmMoment(minDelayMs = 6_000, timeoutMs = 90_000): Promise<boolean> {
  if (typeof window === "undefined") return Promise.resolve(false);
  return new Promise((resolve) => {
    const started = Date.now();
    const timer = window.setInterval(() => {
      const waited = Date.now() - started;
      if (waited > timeoutMs) {
        window.clearInterval(timer);
        resolve(false);
        return;
      }
      if (waited < minDelayMs || busyScreen()) return;
      window.clearInterval(timer);
      resolve(true);
    }, 1_000);
  });
}
