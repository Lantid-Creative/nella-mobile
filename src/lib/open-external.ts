import { isNativeShell } from "./native";

/**
 * Open a link that lives outside the app.
 *
 * In the installed app a web page (the policies on usenella.com) opens in the
 * in-app browser — Safari View Controller on iOS, a Custom Tab on Android —
 * so the customer stays in Nella and comes back with one tap. WhatsApp,
 * e-mail and phone links go to their own apps. The browser build opens a new
 * tab.
 */
export async function openExternal(url: string): Promise<void> {
  // Web pages, WhatsApp, e-mail and phone only: never javascript:, data: or
  // an unknown app scheme.
  if (!/^(?:https?:\/\/|mailto:|tel:|whatsapp:)/i.test(url)) return;
  const page =
    /^https?:\/\//i.test(url) && !/^https?:\/\/(?:wa\.me|api\.whatsapp\.com)\//i.test(url);
  if (isNativeShell() && page) {
    try {
      const { Browser } = await import("@capacitor/browser");
      await Browser.open({ url, presentationStyle: "popover" });
      return;
    } catch {
      /* plugin missing from this build: fall through to the system */
    }
  }
  if (!page && isNativeShell()) {
    // wa.me / mailto: / tel: — the native shell hands these to the right app.
    window.location.href = url;
    return;
  }
  window.open(url, "_blank", "noopener,noreferrer");
}

/** onClick for an `<a href>` to an outside page: same link, opened the app's way. */
export function externalClick(event: {
  preventDefault: () => void;
  currentTarget: { href: string };
}) {
  event.preventDefault();
  void openExternal(event.currentTarget.href);
}
