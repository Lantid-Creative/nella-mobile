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

const KEY = "nella.applock.v1";

/** Coming back after this long away asks for the device unlock again. */
export const RELOCK_AFTER_MS = 5 * 60_000;

type LockSetting = { phone: string; enabled: boolean };

function read(): LockSetting | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const v = JSON.parse(raw) as Partial<LockSetting>;
    return typeof v.phone === "string" && typeof v.enabled === "boolean"
      ? { phone: v.phone, enabled: v.enabled }
      : null;
  } catch {
    return null;
  }
}

/** True when this customer turned the app lock on, on this device. */
export function lockEnabled(phone: string | null | undefined): boolean {
  if (!phone) return false;
  const setting = read();
  return !!setting && setting.enabled && setting.phone === phone;
}

export function setLockEnabled(phone: string, enabled: boolean): boolean {
  try {
    if (enabled) localStorage.setItem(KEY, JSON.stringify({ phone, enabled }));
    else localStorage.removeItem(KEY);
    return true;
  } catch {
    return false;
  }
}

export function clearLockSetting(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* nothing more to do */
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
