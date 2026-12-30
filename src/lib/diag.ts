// Hang detector (Dec 2026): a few cheap signals about where the app drags,
// sent in small batches to POST /api/mobile/v1/diag.
//
//  - slow_request / timeout: an API call over 2 s, or one that ran out of time
//  - stall: the main thread did not run a 250 ms tick for over 1 s
//  - startup: app start to first screen, and to chat ready
//  - stuck: a spinner left on screen for over 10 s
//  - push: how far push set-up got ("registered", "denied", "no_calm_moment"…)
//
// Never personal data: paths lose their query string and ids, and the only
// labels are fixed names chosen in code ("pin_submitted", "chat"). Sending is
// best effort: at most every 30 s and when the app goes to the background,
// never retried, never blocking, and dropped if it fails.
import { Capacitor } from "@capacitor/core";
import { APP_VERSION } from "./store-links";

/** "push": where push set-up got to on this phone (push.ts), e.g. "registered", "denied". */
export type DiagKind = "slow_request" | "timeout" | "stall" | "startup" | "stuck" | "push";

export type DiagEvent = {
  kind: DiagKind;
  path?: string;
  method?: string;
  ms: number;
  status?: number;
  screen?: string;
  action?: string;
  at: string;
  net?: string;
};

const MAX_QUEUE = 50;
const FLUSH_MS = 30_000;
const TICK_MS = 250;
const STALL_MS = 1_000;
export const SLOW_REQUEST_MS = 2_000;
export const STUCK_MS = 10_000;

let queue: DiagEvent[] = [];
let lastAction = "";
let lastScreen = "";
let target: { base: string; headers: () => Record<string, string> } | null = null;
let started = false;
let build = "";

/** Ids, numbers, references and tokens in a path become ":id". */
export function cleanPath(path: string): string {
  const bare = path.split(/[?#]/)[0] ?? "";
  return bare
    .split("/")
    .map((part) =>
      /^\d+$/.test(part) ||
      /^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(part) ||
      (part.length >= 6 && /\d/.test(part) && /^[\w.-]+$/.test(part))
        ? ":id"
        : part,
    )
    .join("/");
}

const net = (): string | undefined => {
  const connection = (navigator as Navigator & { connection?: { effectiveType?: unknown } })
    .connection;
  return typeof connection?.effectiveType === "string" ? connection.effectiveType : undefined;
};

const foreground = () => typeof document === "undefined" || document.visibilityState === "visible";

function screen(): string {
  if (lastScreen) return lastScreen;
  return typeof location === "undefined" ? "" : cleanPath(location.pathname);
}

/** Record one event (dropped when the queue is full). Never throws. */
export function recordDiag(event: Omit<DiagEvent, "at" | "net" | "screen"> & { screen?: string }) {
  try {
    if (typeof window === "undefined" || queue.length >= MAX_QUEUE) return;
    const n = net();
    queue.push({
      ...event,
      ms: Math.round(event.ms),
      screen: event.screen ?? screen(),
      ...(lastAction && !event.action ? { action: lastAction } : {}),
      at: new Date().toISOString(),
      ...(n ? { net: n } : {}),
    });
  } catch {
    /* diagnostics never break the app */
  }
}

/** The last thing the customer did, e.g. "pin_submitted" (a fixed name, never their data). */
export function markAction(action: string): void {
  lastAction = action;
}

/** The sheet or panel on top, e.g. "approval" (null: back to the route). */
export function markScreen(name: string | null): void {
  lastScreen = name ?? "";
}

/** An API call finished (or ran out of time): kept only when slow. */
export function recordRequest(
  path: string,
  method: string,
  ms: number,
  status: number | "timeout",
): void {
  if (status !== "timeout" && ms < SLOW_REQUEST_MS) return;
  // "pin_submitted|background": what they last did, and that the app was not on screen.
  const action = [lastAction, foreground() ? "" : "background"].filter(Boolean).join("|");
  recordDiag({
    kind: status === "timeout" ? "timeout" : "slow_request",
    path: cleanPath(path),
    method: method.toUpperCase(),
    ms,
    ...(typeof status === "number" ? { status } : {}),
    ...(action ? { action } : {}),
  });
}

const startupSeen = new Set<string>();
/**
 * The sign-in screen was shown in this launch, and when the PIN (or code) was
 * accepted (audit2 security-api-14): a launch through /auth counts the typing
 * too, so its chat_ready says nothing about cold start. It is reported as
 * `signin_to_chat` (sign-in accepted to chat usable) instead.
 */
let authShown = false;
let signedInAt: number | null = null;
export function markAuthShown(): void {
  authShown = true;
}
export function markSignedIn(): void {
  if (typeof performance !== "undefined") signedInAt = performance.now();
}

/** Time since the app started, once per stage ("first_screen", "chat_ready"). */
export function markStartup(stage: string): void {
  if (startupSeen.has(stage) || typeof performance === "undefined") return;
  startupSeen.add(stage);
  if (stage === "chat_ready" && authShown) {
    // Only a launch that opened on a saved session is a cold-start figure.
    if (signedInAt !== null)
      recordDiag({
        kind: "startup",
        ms: Math.max(0, performance.now() - signedInAt),
        action: "signin_to_chat",
      });
    return;
  }
  recordDiag({ kind: "startup", ms: performance.now(), action: stage });
}

/**
 * Watch a spinner: returns a stop function. Still spinning after 10 s → one
 * "stuck" event with the time it finally took (or 10 s if it never stopped).
 */
export function watchStuck(name: string): () => void {
  if (typeof window === "undefined") return () => {};
  const began = performance.now();
  let reported = false;
  const timer = window.setTimeout(() => {
    reported = true;
    recordDiag({ kind: "stuck", ms: STUCK_MS, screen: name });
  }, STUCK_MS);
  return () => {
    window.clearTimeout(timer);
    if (reported) recordDiag({ kind: "stuck", ms: performance.now() - began, screen: name });
  };
}

function platform(): "ios" | "android" | "web" {
  const p = Capacitor.getPlatform();
  return p === "ios" || p === "android" ? p : "web";
}

/** Send what is queued. Fire and forget: a failure drops the batch. */
export function flushDiag(): void {
  if (!target || !queue.length || typeof fetch === "undefined") return;
  const events = queue.slice(0, MAX_QUEUE);
  queue = [];
  try {
    void fetch(`${target.base}/api/mobile/v1/diag`, {
      method: "POST",
      keepalive: true,
      credentials: "omit",
      headers: { "content-type": "application/json", ...target.headers() },
      body: JSON.stringify({
        events,
        app: { version: APP_VERSION, build, platform: platform() },
      }),
    }).catch(() => undefined);
  } catch {
    /* dropped */
  }
}

/** Start the watchdog and the batch timer once (browser only). */
export function startDiag(base: string, headers: () => Record<string, string>): void {
  target = { base, headers };
  if (started || typeof window === "undefined" || import.meta.env.MODE === "test") return;
  started = true;
  if (Capacitor.isNativePlatform())
    void import("@capacitor/app")
      .then(({ App }) => App.getInfo())
      .then((info) => {
        build = info.build;
      })
      .catch(() => undefined);

  // Main-thread stall watchdog. Timers sleep in the background, so a gap is
  // only a stall when the app was visible the whole time.
  let last = performance.now();
  let visibleSince = last;
  window.setInterval(() => {
    const now = performance.now();
    const gap = now - last;
    last = now;
    if (gap - TICK_MS > STALL_MS && foreground() && now - gap >= visibleSince)
      recordDiag({ kind: "stall", ms: gap - TICK_MS });
  }, TICK_MS);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") flushDiag();
    else visibleSince = performance.now();
  });
  window.addEventListener("pagehide", flushDiag);
  window.setInterval(flushDiag, FLUSH_MS);
}

/** Tests only. */
export function __diagQueue(): DiagEvent[] {
  return queue;
}
export function __resetDiag(): void {
  queue = [];
  lastAction = "";
  lastScreen = "";
  startupSeen.clear();
}
