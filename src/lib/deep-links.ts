// Deep links (Dec 2026, app v2).
//
// The Android home-screen widget "Nella quick actions" opens the app with
//   creative.lantid.nella://chat?do=<action>
// where <action> is one of DEEP_LINK_ACTIONS:
//   'send' — Send money      'bill' — Pay a bill
//   'snap' — Snap to pay     'ask'  — Ask Nella (focus the composer)
// The chat decides what each one does; this module only parses and filters
// the URL. Anything else (unknown host, unknown action, extra junk) is
// ignored, so a link from another app can never start a payment by itself —
// every action still goes through the normal chat, quote and approval.

import { isNativeShell } from "./native";

export const DEEP_LINK_ACTIONS = ["send", "bill", "snap", "ask"] as const;
export type DeepLinkAction = (typeof DEEP_LINK_ACTIONS)[number];

const SCHEME = "creative.lantid.nella:";

/** The action in a Nella deep link, or null when it is not one we know. */
export function parseDeepLink(url: string): DeepLinkAction | null {
  if (typeof url !== "string" || !url.toLowerCase().startsWith(SCHEME)) return null;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  // creative.lantid.nella://chat?do=send → host "chat" (or pathname "//chat"
  // on engines that treat custom schemes as opaque).
  const target = (parsed.host || parsed.pathname.replace(/^\/+/, "")).replace(/\/+$/, "");
  if (target.toLowerCase() !== "chat") return null;
  const action = parsed.searchParams.get("do")?.toLowerCase() ?? "ask";
  return (DEEP_LINK_ACTIONS as readonly string[]).includes(action)
    ? (action as DeepLinkAction)
    : null;
}

/**
 * Listen for Nella deep links: the URL that cold-started the app (once) and
 * every link that arrives while it runs. Returns an unsubscribe function.
 * No-op in the browser.
 */
export function initDeepLinks(onAction: (action: DeepLinkAction) => void): () => void {
  if (!isNativeShell()) return () => {};
  let removed = false;
  let remove: (() => void) | null = null;
  void import("@capacitor/app")
    .then(async ({ App }) => {
      const handle = await App.addListener("appUrlOpen", ({ url }) => {
        const action = parseDeepLink(url);
        if (action && !removed && fresh(url)) onAction(action);
      });
      if (removed) {
        void handle.remove();
        return;
      }
      remove = () => void handle.remove();
      const launch = await App.getLaunchUrl();
      const action = launch?.url ? parseDeepLink(launch.url) : null;
      if (action && launch && !takenLaunchUrl(launch.url) && fresh(launch.url) && !removed) {
        onAction(action);
      }
    })
    .catch(() => {
      /* no App plugin: nothing to listen to */
    });
  return () => {
    removed = true;
    remove?.();
  };
}

// The launch URL stays the same for the whole process; act on it once even
// if the chat remounts and subscribes again.
let launchHandled: string | null = null;
function takenLaunchUrl(url: string): boolean {
  if (launchHandled === url) return true;
  launchHandled = url;
  return false;
}

// A cold start can report the same URL twice (launch URL and a retained
// appUrlOpen); one tap must run one action.
let lastSeen: { url: string; at: number } | null = null;
function fresh(url: string): boolean {
  const now = Date.now();
  if (lastSeen && lastSeen.url === url && now - lastSeen.at < 1500) return false;
  lastSeen = { url, at: now };
  return true;
}

/** Test hook. */
export function __resetDeepLinksForTests(): void {
  launchHandled = null;
  lastSeen = null;
  businessSeen = null;
}

// ------------------------------------------------------------- business --
//
// The page that connects a business's WhatsApp number (usenella.com/connect,
// Meta's own login) sends the owner back with
//   creative.lantid.nella://business?whatsapp=done
// That only opens the business side and asks the server how the connection
// ended; it never does anything by itself.

/** Fired on window when the connect page sent the owner back to the app. */
export const BUSINESS_RETURN_EVENT = "nella-business-return";

export function parseBusinessDeepLink(url: string): { whatsapp: "done" } | null {
  if (typeof url !== "string" || !url.toLowerCase().startsWith(SCHEME)) return null;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  const target = (parsed.host || parsed.pathname.replace(/^\/+/, "")).replace(/\/+$/, "");
  if (target.toLowerCase() !== "business") return null;
  return parsed.searchParams.get("whatsapp")?.toLowerCase() === "done"
    ? { whatsapp: "done" }
    : null;
}

let businessSeen: { url: string; at: number } | null = null;

/** Listen for the business return link (native only). Returns an unsubscribe function. */
export function initBusinessDeepLinks(onReturn: () => void): () => void {
  if (!isNativeShell()) return () => {};
  let removed = false;
  let remove: (() => void) | null = null;
  const take = (url: string | undefined) => {
    // This listener is the one that is up on every screen (the sign-in screen
    // too): a request link that arrives before the chat exists is kept for it.
    if (url && !removed) holdRequestLink(url);
    if (!url || !parseBusinessDeepLink(url) || removed) return;
    const now = Date.now();
    if (businessSeen && businessSeen.url === url && now - businessSeen.at < 1500) return;
    businessSeen = { url, at: now };
    onReturn();
  };
  void import("@capacitor/app")
    .then(async ({ App }) => {
      const handle = await App.addListener("appUrlOpen", ({ url }) => take(url));
      if (removed) {
        void handle.remove();
        return;
      }
      remove = () => void handle.remove();
    })
    .catch(() => {
      /* no App plugin: nothing to listen to */
    });
  return () => {
    removed = true;
    remove?.();
  };
}

// -------------------------------------------------------------- requests --
//
// A payment request link — https://usenella.com/r/CODE (universal link /
// App Link, so a tap or a scanned QR code opens the app), or
// creative.lantid.nella://r/CODE — opens the pay flow for that request. It
// only shows the request: paying still takes the approval sheet.

let requestLaunchHandled: string | null = null;
let requestSeen: { url: string; at: number } | null = null;

// A request link tapped while the app is open on the sign-in screen: the chat
// (which owns the pay flow) is not mounted, so nothing was listening and the
// link was dropped. It is held here, URL only, and handed to the chat when it
// mounts, if that is soon. Opening a request only ever SHOWS it: paying still
// takes the approval sheet.
/** How long a held request link is still worth opening after sign-in. */
export const HELD_REQUEST_MS = 10 * 60_000;
let requestListeners = 0;
let heldRequest: { url: string; at: number } | null = null;

/** Keep a request link that arrived while no chat was listening. */
export function holdRequestLink(url: string): void {
  if (requestListeners > 0) return;
  if (!/^(?:https:\/\/|creative\.lantid\.nella:)/i.test(url) || !/\/r\/|[/?]pay\b/i.test(url))
    return;
  heldRequest = { url, at: Date.now() };
}

/** Listen for request links (native only): the cold-start URL once, then every link. */
export function initRequestLinks(onCode: (code: string) => void): () => void {
  if (!isNativeShell()) return () => {};
  let removed = false;
  let remove: (() => void) | null = null;
  requestListeners += 1;
  const take = async (url: string | undefined) => {
    if (!url || removed) return;
    const { parseRequestCode } = await import("./money-requests");
    // A bare code is not a link: only URLs open the pay flow from outside.
    if (!/^[a-z][a-z0-9+.-]*:/i.test(url)) return;
    const code = parseRequestCode(url);
    if (!code) return;
    const now = Date.now();
    if (requestSeen && requestSeen.url === url && now - requestSeen.at < 1500) return;
    requestSeen = { url, at: now };
    onCode(code);
  };
  void import("@capacitor/app")
    .then(async ({ App }) => {
      const handle = await App.addListener("appUrlOpen", ({ url }) => void take(url));
      if (removed) {
        void handle.remove();
        return;
      }
      remove = () => void handle.remove();
      const launch = await App.getLaunchUrl();
      if (launch?.url && requestLaunchHandled !== launch.url) {
        requestLaunchHandled = launch.url;
        await take(launch.url);
      }
      // The link tapped on the sign-in screen, now that there is a chat.
      const held = heldRequest;
      heldRequest = null;
      if (held && Date.now() - held.at < HELD_REQUEST_MS) await take(held.url);
    })
    .catch(() => {
      /* no App plugin: nothing to listen to */
    });
  return () => {
    removed = true;
    requestListeners = Math.max(0, requestListeners - 1);
    remove?.();
  };
}

/** Test hook. */
export function __resetRequestLinksForTests(): void {
  requestLaunchHandled = null;
  requestSeen = null;
  heldRequest = null;
  requestListeners = 0;
}
