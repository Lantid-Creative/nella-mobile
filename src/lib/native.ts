/**
 * Native shell wiring for the Capacitor apps (ios/ and android/).
 *
 * Everything in here is a no-op in the browser, so the web build never pulls
 * the Capacitor runtime into the bundle: the plugins are imported dynamically
 * and only after `isNativeShell()` confirms we are inside the native WebView.
 */

/** True when the app is running inside the Capacitor native shell. */
export function isNativeShell(): boolean {
  if (typeof window === "undefined") return false;
  const bridge = (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } })
    .Capacitor;
  try {
    return bridge?.isNativePlatform?.() === true;
  } catch {
    return false;
  }
}

/**
 * The Android hardware back button.
 *
 * Left to itself Capacitor consumes the press even when the WebView has no
 * history left, so the app would trap the customer on the first screen. Own
 * it instead: close whatever is on top (sheet, dialog, camera, photo review,
 * sign-up step — see src/lib/back-stack.ts), else walk the router history
 * back, and leave the app only when there is nothing left.
 */
export async function initBackButton(): Promise<void> {
  if (!isNativeShell()) return;
  const [{ App }, { handleBack }] = await Promise.all([
    import("@capacitor/app"),
    import("./back-stack"),
  ]);
  await App.addListener("backButton", ({ canGoBack }) => {
    handleBack(canGoBack, () => void App.exitApp());
  });
}

/**
 * Match the system bars to the app theme.
 *
 * `SystemBarsStyle.Dark` means light bar content on a dark background, which
 * is what the dark theme needs; the light theme is the other way round.
 */
export async function syncSystemBars(dark: boolean): Promise<void> {
  if (!isNativeShell()) return;
  const { SystemBars, SystemBarsStyle } = await import("@capacitor/core");
  await SystemBars.setStyle({ style: dark ? SystemBarsStyle.Dark : SystemBarsStyle.Light });
}

/**
 * Native haptics. The browser build only has `navigator.vibrate`, which iOS
 * does not implement — the plugin covers both platforms.
 */
export async function nativeHaptic(ms = 8): Promise<void> {
  if (!isNativeShell()) {
    try {
      navigator.vibrate?.(ms);
    } catch {
      /* unsupported */
    }
    return;
  }
  try {
    const { Haptics, ImpactStyle } = await import("@capacitor/haptics");
    await Haptics.impact({ style: ImpactStyle.Light });
  } catch {
    try {
      navigator.vibrate?.(ms);
    } catch {
      /* unsupported */
    }
  }
}

/**
 * App lifecycle: `onChange(true)` when Nella comes back to the foreground,
 * `onChange(false)` when it leaves. Native uses the App plugin's
 * appStateChange (reliable on both platforms); the browser falls back to
 * visibilitychange. Returns an unsubscribe function.
 */
export function onAppStateChange(onChange: (active: boolean) => void): () => void {
  if (typeof window === "undefined") return () => {};
  if (!isNativeShell()) {
    const visibility = () => onChange(!document.hidden);
    document.addEventListener("visibilitychange", visibility);
    return () => document.removeEventListener("visibilitychange", visibility);
  }
  let removed = false;
  let remove: (() => void) | null = null;
  void import("@capacitor/app").then(async ({ App }) => {
    const handle = await App.addListener("appStateChange", ({ isActive }) => onChange(isActive));
    if (removed) void handle.remove();
    else remove = () => void handle.remove();
  });
  return () => {
    removed = true;
    remove?.();
  };
}

/** Fired on window by the root when the app returns to the foreground. */
export const APP_RESUME_EVENT = "nella-resume";
