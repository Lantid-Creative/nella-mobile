// Secure screen (Dec 2026, app v2).
//
// On Android the whole app starts with FLAG_SECURE (MainActivity), so
// balances and account numbers never show up in screenshots, screen
// recordings or the recent-apps thumbnail. iOS gets the same through the
// privacy-screen plugin: a cover in the app switcher once enabled (the
// native shell enables it at start, use-native-shell.ts). iOS offers no way
// to block screenshots or recordings themselves.
//
// setSecureScreen(true) turns that protection on (or keeps it on);
// setSecureScreen(false) lifts it — only while the screen shows nothing
// private and the customer has a reason to capture it (e.g. a receipt they
// chose to screenshot) — and the caller turns it back on straight after.
// Sensitive screens (card reveal, statements) call setSecureScreen(true) on
// mount to be sure it is on. Browser: no-op.
import { isNativeShell } from "./native";

// MASTER SWITCH (owner, 28 Dec 2026): screenshots are allowed for now so the
// team can capture screens. Set this back to true to block them again, and
// set SCREENSHOTS_BLOCKED in android MainActivity.java to true as well.
export const SCREENSHOTS_BLOCKED = false;

let last: boolean | null = null;

export async function setSecureScreen(on: boolean): Promise<void> {
  if (!isNativeShell()) return;
  if (!SCREENSHOTS_BLOCKED) on = false;
  if (last === on) return;
  try {
    const { PrivacyScreen } = await import("@capacitor/privacy-screen");
    if (on) {
      await PrivacyScreen.enable({
        android: { dimBackground: true, privacyModeOnActivityHidden: "none" },
        ios: { blurEffect: "dark" },
      });
    } else {
      await PrivacyScreen.disable();
    }
    last = on;
  } catch {
    // Plugin missing on an old build: Android keeps FLAG_SECURE from
    // MainActivity, which is the safe side.
    last = null;
  }
}

/** Test hook. */
export function __resetSecureScreenForTests(): void {
  last = null;
}
