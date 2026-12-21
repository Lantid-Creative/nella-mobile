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
}
