// A code-split screen that fails to load (Dec 2026).
//
// Route screens are separate JS chunks. After an update the WebView (or a
// browser tab) can still hold the old index that points at chunk names that
// no longer exist, and the import fails: "Failed to fetch dynamically imported
// module", "Importing a module script failed", "Loading chunk 12 failed".
// That is not a bug in the screen, so instead of an error page the app
// reloads once to pick up the current files. The flag stops a reload loop
// when the files really are missing (then the error screen shows).

const FLAG = "nella.chunk-reload.v1";
/** A reload more than this long ago doesn't count as "just tried". */
const WINDOW_MS = 60_000;

const PATTERNS = [
  /failed to fetch dynamically imported module/i,
  /error loading dynamically imported module/i,
  /importing a module script failed/i,
  /loading (css )?chunk [\w-]+ failed/i,
  /unable to preload css/i,
  /chunkloaderror/i,
];

export function isChunkLoadError(error: unknown): boolean {
  if (!error) return false;
  const name = error instanceof Error ? error.name : "";
  const message =
    error instanceof Error
      ? error.message
      : typeof error === "string"
        ? error
        : typeof (error as { message?: unknown }).message === "string"
          ? (error as { message: string }).message
          : "";
  return PATTERNS.some((p) => p.test(name) || p.test(message));
}

function recentlyReloaded(now: number): boolean {
  try {
    const at = Number(sessionStorage.getItem(FLAG));
    return Number.isFinite(at) && at > 0 && now - at < WINDOW_MS;
  } catch {
    return false;
  }
}

/**
 * Reload the page once for a chunk that failed to load. Returns true when a
 * reload was started (the caller should render nothing / a spinner).
 */
export function reloadOnceForChunkError(error: unknown, now = Date.now()): boolean {
  if (typeof window === "undefined" || !isChunkLoadError(error)) return false;
  if (recentlyReloaded(now)) return false;
  try {
    sessionStorage.setItem(FLAG, String(now));
  } catch {
    // Without the flag we can't guard against a loop: don't reload.
    return false;
  }
  window.location.reload();
  return true;
}

let installed = false;

/** Vite reports a failed chunk preload as `vite:preloadError` on window. */
export function installChunkErrorRecovery(): void {
  if (installed || typeof window === "undefined") return;
  installed = true;
  window.addEventListener("vite:preloadError", (event) => {
    // Every preloadError is a missing chunk, whatever its message says.
    const payload = (event as Event & { payload?: unknown }).payload;
    const error = isChunkLoadError(payload)
      ? payload
      : new Error("Failed to fetch dynamically imported module");
    if (reloadOnceForChunkError(error)) {
      event.preventDefault();
    }
  });
  window.addEventListener("unhandledrejection", (event) => {
    if (reloadOnceForChunkError(event.reason)) event.preventDefault();
  });
}
