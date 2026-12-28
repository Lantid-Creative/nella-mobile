import { useEffect, useRef, useState } from "react";

/**
 * The longest Nella ever "types" before an answer that needed no network
 * (the next payment question). Anything that already waited on the server is
 * shown the moment it arrives: the app never adds a wait to a wait.
 */
export const LOCAL_REPLY_MS = 120;

/**
 * Nella’s replies. An answer with no delay is shown at once; one with a short
 * pause (a purely local answer) is queued, and a reply scheduled while
 * another is still waiting goes behind it, never dropped: a bank name check
 * or a receipt can land while the next question is on its way, and losing it
 * would leave the customer answering the wrong question. `flush` shows
 * everything still waiting right now — a new message from the customer never
 * waits for (or is lost to) a reply that is only pretending to type.
 */
export function usePendingReply() {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const queue = useRef<{ callback: () => void; delay: number }[]>([]);
  const [pending, setPending] = useState(false);
  const busy = useRef(false);
  const cancel = () => {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
    queue.current = [];
    busy.current = false;
    setPending(false);
  };
  const runNext = () => {
    const next = queue.current[0];
    if (!next) {
      busy.current = false;
      setPending(false);
      return;
    }
    timer.current = setTimeout(() => {
      timer.current = null;
      queue.current.shift();
      try {
        next.callback();
      } finally {
        runNext();
      }
    }, next.delay);
  };
  /** Show every waiting reply now, in order. */
  const flush = () => {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
    const waiting = queue.current;
    queue.current = [];
    busy.current = false;
    setPending(false);
    for (const item of waiting) {
      try {
        item.callback();
      } catch {
        /* one broken reply must not hold back the rest */
      }
    }
  };
  const schedule = (callback: () => void, delay: number) => {
    const wait = Math.max(0, delay);
    // Nothing is waiting and no pause was asked for: say it now.
    if (!busy.current && wait === 0) {
      callback();
      return true;
    }
    // A queued reply follows the one before it after a shorter pause.
    queue.current.push({ callback, delay: busy.current ? Math.min(wait, 60) : wait });
    if (busy.current) return true;
    busy.current = true;
    setPending(true);
    runNext();
    return true;
  };
  useEffect(
    () => () => {
      if (timer.current !== null) clearTimeout(timer.current);
      queue.current = [];
      busy.current = false;
    },
    [],
  );
  return { pending, busy, schedule, cancel, flush };
}

export function isNearConversationBottom(
  element: Pick<HTMLElement, "scrollHeight" | "scrollTop" | "clientHeight">,
) {
  return element.scrollHeight - element.scrollTop - element.clientHeight < 96;
}

export function shouldSendOnEnter(
  event: { key: string; shiftKey: boolean; isComposing: boolean },
  touchInput: boolean,
) {
  return event.key === "Enter" && !event.shiftKey && !event.isComposing && !touchInput;
}
