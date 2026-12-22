import { useEffect, useRef } from "react";
import { pushBackHandler } from "@/lib/back-stack";

/**
 * While `active`, the Android back button runs `handler` instead of leaving
 * the screen (see src/lib/back-stack.ts). Return `false` from the handler to
 * let the press fall through to the layer underneath.
 */
export function useBackHandler(active: boolean, handler: () => boolean | void) {
  const latest = useRef(handler);
  latest.current = handler;
  useEffect(() => {
    if (!active) return;
    return pushBackHandler(() => latest.current());
  }, [active]);
}
