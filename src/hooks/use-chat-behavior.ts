import { useEffect, useRef, useState } from "react";

/**
 * Nella’s replies arrive after a short "typing" pause. A reply scheduled
 * while another is still waiting is queued behind it, never dropped: a bank
 * name check or a receipt can land while the next question is on its way,
 * and losing it would leave the customer answering the wrong question.
 * `busy` stays true until the queue is empty, so new sends wait.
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
    const next = queue.current.shift();
    if (!next) {
      busy.current = false;
      setPending(false);
      return;
    }
    timer.current = setTimeout(() => {
      timer.current = null;
      try {
        next.callback();
      } finally {
        runNext();
      }
    }, next.delay);
  };
  const schedule = (callback: () => void, delay: number) => {
    // A queued reply follows the one before it after a shorter pause.
    queue.current.push({ callback, delay: busy.current ? Math.min(delay, 400) : delay });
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
  return { pending, busy, schedule, cancel };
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
