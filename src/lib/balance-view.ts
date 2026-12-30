// "Hide balance" is ONE setting: the eye in the chat header and the eye on the
// balance card read and write the same choice, remembered on this phone. With
// the balance hidden, a balance card asked for in chat is masked too.
//
// One icon rule for both eyes (use `balanceEye`): the icon shows the state,
// an open eye while the figure is visible and a crossed eye while it is
// hidden; the label names what a tap does.
import { useSyncExternalStore } from "react";

const KEY = "nella.balance.hidden";
const CHANGED = "nella-balance-hidden-changed";

// When the phone refuses the write the choice still lasts this session.
let memory: boolean | null = null;

export function isBalanceHidden(): boolean {
  if (memory !== null) return memory;
  try {
    return localStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
}

export function setBalanceHidden(hidden: boolean): void {
  memory = hidden;
  try {
    localStorage.setItem(KEY, hidden ? "1" : "0");
  } catch {
    /* the choice lasts this session */
  }
  if (typeof window !== "undefined") window.dispatchEvent(new Event(CHANGED));
}

function subscribe(listener: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  window.addEventListener(CHANGED, listener);
  // Another tab of the browser build.
  const onStorage = (e: StorageEvent) => {
    if (e.key === KEY) {
      memory = null;
      listener();
    }
  };
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(CHANGED, listener);
    window.removeEventListener("storage", onStorage);
  };
}

/** The shared setting and its setter; every eye on screen follows it. */
export function useBalanceHidden(): [boolean, (hidden: boolean) => void] {
  const hidden = useSyncExternalStore(subscribe, isBalanceHidden, () => false);
  return [hidden, setBalanceHidden];
}

/** What an eye button shows and says for the current state. */
export function balanceEye(hidden: boolean): { icon: "eye" | "eye-off"; label: string } {
  return hidden
    ? { icon: "eye-off", label: "Show balance" }
    : { icon: "eye", label: "Hide balance" };
}

/** For tests. */
export function resetBalanceViewForTests(): void {
  memory = null;
}
