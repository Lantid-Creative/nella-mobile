import { useEffect, useState } from "react";
import { watchStuck } from "@/lib/diag";

/** After this long a wait gets a second, calmer line so it never looks frozen. */
export const SLOW_HINT_MS = 2_500;

/**
 * While `busy`: true once the wait passes `slowMs` (show "Still working…"),
 * and a spinner left for over 10 s is reported to the hang detector as
 * `stuck` under `name` (a fixed screen name, never customer data).
 */
export function useBusyFeedback(busy: boolean, name: string, slowMs = SLOW_HINT_MS): boolean {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!busy) return;
    const stop = watchStuck(name);
    const timer = window.setTimeout(() => setSlow(true), slowMs);
    return () => {
      window.clearTimeout(timer);
      stop();
      setSlow(false);
    };
  }, [busy, name, slowMs]);
  return busy && slow;
}
