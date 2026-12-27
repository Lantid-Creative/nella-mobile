import { useEffect, useRef, useState } from "react";
import type { AppPanel } from "@/lib/app-provisions";

/** UI history only; never use the stored sheet value as account authorization. */
export function useServiceNavigation() {
  const [panel, setPanel] = useState<AppPanel | null>(null);
  const [menu, setMenuState] = useState(false);
  const stack = useRef<(AppPanel | "profile")[]>([]);
  const [depth, setDepth] = useState(0);
  const change = (next: AppPanel | "profile" | null) => {
    if (next === null) {
      const count = stack.current.length;
      stack.current = [];
      setDepth(0);
      setPanel(null);
      setMenuState(false);
      if (count > 0) window.history.go(-count);
      return;
    }
    if (stack.current.at(-1) === next) return;
    stack.current.push(next);
    window.history.pushState(
      { ...window.history.state, nellaSheetDepth: stack.current.length },
      "",
    );
    setDepth(stack.current.length);
    setPanel(next === "profile" ? null : next);
    setMenuState(next === "profile");
  };
  const back = () => {
    if (stack.current.length > 0) window.history.back();
  };
  useEffect(() => {
    const onPop = (event: PopStateEvent) => {
      const target =
        typeof event.state?.nellaSheetDepth === "number" ? event.state.nellaSheetDepth : 0;
      stack.current = stack.current.slice(0, target);
      const next = stack.current.at(-1);
      setDepth(stack.current.length);
      setPanel(next && next !== "profile" ? next : null);
      setMenuState(next === "profile");
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
  const setMenu = (open: boolean) => change(open ? "profile" : null);
  /**
   * Close every sheet, then run `then` once the browser history has stepped
   * back. Going to another screen straight away lost the race: the sheets'
   * history.go(-n) landed after the navigation and undid it, so "Nella for
   * Business" in the profile menu did nothing (owner, 27 Dec 2026).
   */
  const leave = (then: () => void) => {
    const count = stack.current.length;
    if (count === 0) {
      change(null);
      then();
      return;
    }
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      window.removeEventListener("popstate", finish);
      then();
    };
    window.addEventListener("popstate", finish);
    // A WebView that never reports the step still moves on.
    setTimeout(finish, 500);
    change(null);
  };
  return { panel, change, back, depth, menu, setMenu, leave };
}
