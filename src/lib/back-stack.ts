/**
 * The Android back button (and back gesture), like a native app.
 *
 * Anything that sits on top of the screen — a sheet, a dialog, the camera,
 * the photo review, a step in sign-up — registers a handler while it is
 * showing. Back runs the newest handler only, so it closes the top layer
 * first; when nothing is registered it walks the router history, and only on
 * the first screen does it leave the app.
 *
 * A handler returns `false` when it has nothing to undo, which passes the
 * press on to the next one. Any other return value consumes it, including
 * when the layer refuses to close (a payment in flight).
 */
type Handler = () => boolean | void;

const stack: { id: number; run: () => boolean | void }[] = [];
let seq = 0;

export function pushBackHandler(run: Handler): () => void {
  const id = ++seq;
  stack.push({ id, run });
  return () => {
    const at = stack.findIndex((entry) => entry.id === id);
    if (at >= 0) stack.splice(at, 1);
  };
}

/** True when a registered layer took the press. */
export function runBackHandlers(): boolean {
  for (let i = stack.length - 1; i >= 0; i -= 1) {
    if (stack[i]!.run() !== false) return true;
  }
  return false;
}

/**
 * One back press. `canGoBack` is what the native WebView reports; `exit`
 * leaves the app. Fired by the native listener (src/lib/native.ts) and by the
 * `nella-back` window event, which the UI tests use.
 */
export function handleBack(canGoBack: boolean, exit: () => void): void {
  if (runBackHandlers()) return;
  if (canGoBack) {
    window.history.back();
    return;
  }
  exit();
}

/** Window event that performs one back press (used by tests and dev tools). */
export const BACK_EVENT = "nella-back";
