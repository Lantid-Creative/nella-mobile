// Tappable answers the app builds itself (chat review, 29 Dec 2026).
//
// The server sends `actions` and `failure` cards (docs/app-v2-contract.md).
// The app needs the same two cards when the server is not the one answering:
// offline, a failed request, or a payment that the app's own state machine
// was running. Everything here is pure — it only builds card data and says
// where a button goes; routes/chat.tsx does the going.
import type { ActionsCard, AppScreen, FailureCard } from "./cards";
import type { AppPanel } from "./app-provisions";
import type { PaymentOutcome } from "./payment-reconcile";

/** The card shown instead of a bare "I didn't catch that" when the app answers on its own. */
export function fallbackActions(
  reason: "not_understood" | "unavailable" = "not_understood",
): ActionsCard {
  return {
    kind: "actions",
    title:
      reason === "unavailable"
        ? "I couldn’t answer that just now. These still work:"
        : "I didn’t catch that. What would you like to do?",
    reason,
    items: [
      { label: "Balance", say: "Balance", icon: "wallet" },
      { label: "Send money", say: "Send money", icon: "send" },
      { label: "Buy airtime", say: "Buy airtime", icon: "phone" },
      { label: "Buy data", say: "Buy data", icon: "wifi" },
      { label: "Pay a bill", say: "Pay a bill", icon: "bill" },
      { label: "My card", say: "My card", open: "card", icon: "card" },
      { label: "Support", say: "Talk to a person", open: "support", icon: "support" },
    ],
  };
}

/** Where an `open` target lives in this build. */
export type ScreenTarget =
  | { type: "panel"; panel: AppPanel }
  | { type: "settings"; section: "security" | "notifications" | "language" | "email" }
  | { type: "upgrade" }
  /** The screen is a chat card: ask for it. */
  | { type: "say"; text: string };

export function screenTarget(screen: AppScreen): ScreenTarget {
  switch (screen) {
    case "savings":
      return { type: "say", text: "My savings" };
    case "card":
      return { type: "say", text: "My card" };
    case "limits":
      return { type: "say", text: "My limits" };
    case "email":
      return { type: "settings", section: "email" };
    case "alerts":
      return { type: "settings", section: "notifications" };
    case "language":
      return { type: "settings", section: "language" };
    case "upgrade":
      return { type: "upgrade" };
    case "app_lock":
    case "security":
      return { type: "panel", panel: "security" };
    case "support":
      return { type: "panel", panel: "support" };
    case "account":
      return { type: "panel", panel: "account" };
    case "activity":
      return { type: "panel", panel: "activity" };
  }
}

const BARE_SUPPORT =
  /^(?:please\s+|pls\s+|abeg\s+)?(?:(?:i\s+(?:want|need|wan)\s+(?:to\s+)?|can\s+i\s+|let\s+me\s+)?(?:talk|speak|chat)\s+(?:to|with)\s+(?:a\s+|an\s+|your\s+|the\s+)?(?:real\s+)?(?:person|human|someone|somebody|agent|support|customer\s+(?:care|service|support)|staff)|(?:nella\s+)?support|help\s*(?:&|and)\s*support|customer\s+(?:care|support|service)|contact\s+(?:support|us)|get\s+help|(?:i\s+have\s+a\s+)?complaints?|(?:an?\s+)?agent|(?:a\s+)?human|report\s+a\s+problem)(?:\s+please|\s+pls|\s+abeg)?[.!?]*$/i;

/**
 * "Talk to a person", "Support", "customer care" and nothing else: open the
 * support thread, where the customer writes what happened. A message that
 * already describes a problem goes to Nella, who opens the case with it.
 */
export function isSupportAsk(raw: string): boolean {
  const text = raw.replace(/\s+/g, " ").trim();
  return !!text && text.length <= 60 && BARE_SUPPORT.test(text);
}

/** "Retry", "try again": pick up the payment that just failed, with its details. */
export const isRetryAsk = (raw: string): boolean =>
  /^(?:please\s+)?(?:retry|re-?try|try\s+(?:it\s+|that\s+)?again|again|quote\s+again|send\s+(?:it\s+)?again)[.!]*$/i.test(
    raw.trim(),
  );

/** What the retry button says (and sends) while the payment's details are still on screen. */
export const RETRY_SAY = "Approve payment";
export const QUOTE_AGAIN = "Quote again";

/**
 * A payment the server would not price: what it said, that nothing moved, and
 * the one thing that helps — change the amount when the balance is short,
 * otherwise try again with the same details.
 */
export function quoteFailure(
  reason: string,
  opts: { short?: boolean; title?: string } = {},
): FailureCard {
  return {
    kind: "failure",
    title: opts.title ?? "This payment was not sent",
    what: reason.trim() || "Nella couldn’t prepare that payment.",
    money: "not_moved",
    action: opts.short
      ? { kind: "retry", label: "Change amount", say: "Change amount" }
      : { kind: "retry", label: "Try again", say: RETRY_SAY },
  };
}

/** Did the server say the quote ran out (rather than refuse the payment)? */
export const isExpiredCode = (code: string | undefined): boolean =>
  code === "expired" || code === "no_pending" || code === "quote_expired";

/**
 * The end of a payment as a card. `canRetry` = the details are still in the
 * chat (the review is on screen), so one tap prices them again. A payment
 * that is still being confirmed never offers a retry.
 */
export function outcomeFailure(
  outcome: Exclude<PaymentOutcome, { state: "done" }>,
  reference: string,
  canRetry: boolean,
): FailureCard {
  if (outcome.state === "failed") {
    const expired = isExpiredCode(outcome.code);
    // A locked PIN refuses every new try: the one thing that helps is the reset.
    if (outcome.code === "locked") {
      return {
        kind: "failure",
        title: "This payment did not go through",
        what:
          outcome.message.replace(/\s*No money (?:has )?left your account\.?/gi, "").trim() ||
          outcome.message,
        money: "not_moved",
        action: { kind: "open", label: "Reset PIN", open: "security", say: "Reset my PIN" },
        ...(reference ? { reference } : {}),
      };
    }
    return {
      kind: "failure",
      title: expired ? "That quote ran out" : "This payment did not go through",
      // The card says "No money left your account." itself: not twice.
      what:
        outcome.message.replace(/\s*No money (?:has )?left your account\.?/gi, "").trim() ||
        outcome.message,
      money: "not_moved",
      action: canRetry
        ? { kind: "retry", label: expired ? QUOTE_AGAIN : "Try again", say: RETRY_SAY }
        : { kind: "open", label: "Get help", open: "support", say: "Talk to a person" },
      ...(reference ? { reference } : {}),
    };
  }
  // The biller said no after the money left: it is on its way back, not lost and not "failed".
  const returning = outcome.state === "processing" && outcome.code === "refund_pending";
  return {
    kind: "failure",
    title: returning ? "Your money is being returned" : "We’re confirming this payment",
    what: outcome.message,
    money: returning ? "returning" : "checking",
    action: { kind: "open", label: "See Activity & receipts", open: "activity", say: "Activity" },
    ...(reference ? { reference } : {}),
  };
}
