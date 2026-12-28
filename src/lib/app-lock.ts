// App lock (Dec 2026).
//
// On the phone apps, Nella can ask for the device's own unlock — fingerprint,
// face, iris, or the phone's PIN/pattern — when it opens and when it comes
// back after five minutes away. It goes through the operating system's
// biometric prompt (@aparajita/capacitor-biometric-auth), not WebAuthn, which
// the Android WebView does not reliably offer.
//
// It only guards this device's open session. It never approves a payment and
// never replaces the 4-digit Nella PIN: the fallback is always to sign out and
// sign in again with phone number and PIN. The browser build has no app lock.
import { isNativeShell } from "./native";
import { secureGet, secureRemove, secureSet } from "./secure-store";

// The on/off setting lives in the protected store (Keychain / Keystore) with
// the session, so editing the WebView's files cannot switch the lock off.
// secureGet moves an older localStorage copy across on the first read. Reads
// are async: until loadLockSetting() has finished the state is "unknown", and
// the lock screen treats unknown as locked.
const KEY = "nella.applock.v1";

/** Coming back after this long away asks for the device unlock again. */
export const RELOCK_AFTER_MS = 5 * 60_000;

type LockSetting = { phone: string; enabled: boolean };

/** undefined: not read from the device yet. */
let setting: LockSetting | null | undefined;
let loading: Promise<void> | null = null;

function parse(raw: string | null): LockSetting | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Partial<LockSetting>;
    return typeof v.phone === "string" && typeof v.enabled === "boolean"
      ? { phone: v.phone, enabled: v.enabled }
      : null;
  } catch {
    return null;
  }
}

/** Read the setting once per launch (moving an old localStorage copy into the protected store). */
export function loadLockSetting(): Promise<void> {
  loading ??= secureGet(KEY)
    .then(parse, () => null)
    .then((stored) => {
      // A change made while we were reading wins.
      if (setting === undefined) setting = stored;
    });
  return loading;
}

export type LockState = "on" | "off" | "unknown";

/** "unknown" until loadLockSetting() has finished. */
export function lockState(phone: string | null | undefined): LockState {
  if (!phone) return "off";
  if (setting === undefined) return "unknown";
  return setting && setting.enabled && setting.phone === phone ? "on" : "off";
}

/** True when this customer turned the app lock on, on this device. */
export function lockEnabled(phone: string | null | undefined): boolean {
  return lockState(phone) === "on";
}

/** Save the setting. Resolves false when the phone could not store it. */
export async function setLockEnabled(phone: string, enabled: boolean): Promise<boolean> {
  try {
    if (enabled) await secureSet(KEY, JSON.stringify({ phone, enabled }));
    else await secureRemove(KEY);
    setting = enabled ? { phone, enabled } : null;
    return true;
  } catch {
    return false;
  }
}

export function clearLockSetting(): void {
  setting = null;
  void secureRemove(KEY).catch(() => undefined);
}

/** Tests only: forget what was read, as a fresh launch would. */
export function __resetLockSettingForTests(): void {
  setting = undefined;
  loading = null;
  offeredThisLaunch = false;
}

// ---------------------------------------------------------------------------
// The one-time offer (28 Dec 2026). App lock used to be found only by people
// who went looking for it. After the first sign-in on a phone that can do a
// device unlock, Nella offers it ONCE (components/app-lock.tsx AppLockOffer);
// "Not now" is final — it is never offered again on this phone, and stays in
// Settings → Security. The marker is not a secret and authorises nothing, so
// it lives in localStorage; it survives sign-out on purpose.

const OFFER_KEY = "nella.applock.offered.v1";
let offeredThisLaunch = false;

/** Fired on this window right after a customer signs in (log in, sign-up, PIN reset). */
export const SIGNED_IN_EVENT = "nella-signed-in";

/** Tell the app a customer has just signed in on this phone. */
export function announceSignIn(): void {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(SIGNED_IN_EVENT));
}

/** Has the app-lock offer already been shown on this phone? */
export function lockOfferSeen(): boolean {
  if (offeredThisLaunch) return true;
  try {
    return localStorage.getItem(OFFER_KEY) === "1";
  } catch {
    // No storage to remember it in: do not risk offering on every launch.
    return true;
  }
}

/** Remember the offer was shown — set when it appears, so it can never nag. */
export function markLockOfferSeen(): void {
  offeredThisLaunch = true;
  try {
    localStorage.setItem(OFFER_KEY, "1");
  } catch {
    /* remembered for this launch only */
  }
}

/** Whether to ask again after the app was away since `awayAt`. */
export function shouldRelock(awayAt: number | null, now = Date.now()): boolean {
  return awayAt !== null && now - awayAt >= RELOCK_AFTER_MS;
}

export type LockSupport = { available: boolean; reason: string };

/** Can this device verify its owner (biometrics or the phone's own screen lock)? */
export async function lockSupport(): Promise<LockSupport> {
  if (!isNativeShell())
    return { available: false, reason: "App lock is available in the Nella phone app." };
  try {
    const { BiometricAuth } = await import("@aparajita/capacitor-biometric-auth");
    const result = await BiometricAuth.checkBiometry();
    if (result.isAvailable || result.deviceIsSecure) return { available: true, reason: "" };
    return {
      available: false,
      reason: "Set up a screen lock or biometrics on this phone first.",
    };
  } catch {
    return { available: false, reason: "This phone doesn’t offer a device unlock to Nella." };
  }
}

/** Ask the operating system to verify the owner. Resolves true only on success. */
export async function verifyDeviceOwner(reason: string): Promise<boolean> {
  if (!isNativeShell()) return false;
  try {
    const { BiometricAuth } = await import("@aparajita/capacitor-biometric-auth");
    await BiometricAuth.authenticate({
      reason,
      cancelTitle: "Cancel",
      allowDeviceCredential: true,
      iosFallbackTitle: "Use passcode",
      androidTitle: "Unlock Nella",
      androidSubtitle: reason,
      androidConfirmationRequired: false,
    });
    return true;
  } catch {
    return false;
  }
}
