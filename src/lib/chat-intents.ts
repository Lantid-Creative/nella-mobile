// What the chat does with messages that are not a new payment (UX audit, Dec 2026).
//
// A worried "I sent 5000 but she never got it" used to be read as a new
// transfer ("Who should I send to?"). Problems with a payment now go to
// support, and every reply that is not a question offers tappable next steps.
import type { Bank } from "./api";
import { FOLLOW_UP, type FollowUpName, type Lang } from "./phrases";

/**
 * "I no get airtime, buy 500 airtime for me", "send 5k to mum": the line asks
 * for a new payment in so many words (a verb followed by an amount or by what
 * to buy), whatever else it says. Never a complaint.
 */
export function asksNewPayment(text: string): boolean {
  return /\b(?:buy|recharge|top\s?up|send|transfer|pay)\s+(?:me\s+|am\s+|us\s+)?(?:(?:₦|ngn\s?)?\d|(?:some\s+)?(?:airtime|data|credit|light|token)\b)/i.test(
    text,
  );
}

/** "for wrong number", "to the wrong account": money that went to the wrong place. */
const WRONG_TARGET = /\bwrong\s+(?:account|person|number|transfer|meter|phone|line)\b/;

/**
 * "Wait, that's the wrong number", "not that number", "change the number":
 * typed while a review is on screen. Nothing has been paid yet, so the chat
 * reads it as "Change number" (audit 2, app-bills-5); it is never a complaint.
 */
export function isWrongNumberAtReview(text: string): boolean {
  const t = text.trim().toLowerCase();
  if (/\d/.test(t)) return false;
  // "My airtime went to the wrong number yesterday" is about a payment already
  // made, even with a new review open: that stays a complaint (/converse).
  if (
    /\b(?:sent|went|gone|paid|bought|transferred|credited|recharged|yesterday|earlier|last|previous|before|refund|reverse|reversal|money|complain(?:t)?|don)\b/.test(
      t,
    )
  )
    return false;
  return /\b(?:wrong\s+(?:number|phone(?:\s+number)?|meter(?:\s+number)?|smartcard(?:\s+number)?|account(?:\s+number)?)|not\s+(?:that|the\s+right|the\s+correct|my)\s+(?:number|meter|phone|account)|change\s+(?:the\s+)?number)\b/.test(
    t,
  );
}

/**
 * A message about a payment that went wrong, not a request for a new one.
 * The chat only answers this by itself when Nella cannot be reached; online,
 * the message goes to the server like any other (app-chat-core #1) and this
 * only stops a complaint from being turned into a new payment.
 */
export function isPaymentProblem(text: string): boolean {
  const t = text.toLowerCase();
  // "I buy airtime 500 for wrong number abeg" names a purchase, but it is a
  // complaint about one: checked before the new-payment test (audit 2,
  // app-bills-12).
  if (WRONG_TARGET.test(t)) return true;
  if (asksNewPayment(t)) return false;
  return (
    /\b(?:never|not|didn'?t|did not|hasn'?t|has not|haven'?t|have not|no)\s+(?:yet\s+)?(?:get|got|gotten|receive|received|arrive|arrived|reach|reached|credit|credited|come|came|deliver|delivered|see|seen)\b/.test(
      t,
    ) ||
    /\b(?:failed|reversed|reversal|missing|stuck|debited|deducted|refund|dispute|complain|complaint|scam|fraud|wrong (?:account|person|number|transfer))\b/.test(
      t,
    ) ||
    /\b(?:where is|where's) my (?:money|transfer|airtime|data|token)\b/.test(t) ||
    /\b(?:no|didn'?t get|never got) (?:token|value|airtime|data)\b/.test(t)
  );
}

/** What Nella says to a payment problem. Nothing new is ever sent from here. */
export const PROBLEM_REPLY =
  "I’m sorry about that — let’s get it checked. Tap Report a problem, pick the payment, and our team will trace it with the bank. Nothing new will be sent.";

/** The next steps offered after any reply that is not a question. */
export const NEXT_STEPS = [
  "Check my balance",
  "Send money",
  "Buy airtime",
  "Pay a bill",
  "Help & support",
];

export const PROBLEM_STEPS = ["Report a problem", "Activity & receipts"];

/**
 * Popular banks first, by the names customers use, then every other bank on
 * VFD's list. A VFD entry already covered by a popular name is dropped so
 * "GTBank" does not also appear as "Guaranty Trust Bank".
 */
const POPULAR_ALIASES: Record<string, string[]> = {
  GTBank: ["gtbank", "guaranty trust", "gt bank"],
  "Access Bank": ["access bank"],
  "Zenith Bank": ["zenith"],
  UBA: ["united bank for africa", "uba"],
  "First Bank": ["first bank", "firstbank"],
  OPay: ["opay", "paycom"],
  Moniepoint: ["moniepoint"],
  PalmPay: ["palmpay", "palm pay"],
  Kuda: ["kuda"],
  "Wema Bank": ["wema"],
  VFD: ["vfd"],
  Fidelity: ["fidelity"],
  Sterling: ["sterling"],
  Union: ["union bank"],
  Stanbic: ["stanbic"],
  FCMB: ["first city monument", "fcmb"],
};

export function mergeBankChoices(popular: string[], all: Bank[]): string[] {
  const aliases = popular.flatMap((name) => POPULAR_ALIASES[name] ?? [name.toLowerCase()]);
  const seen = new Set(popular.map((name) => name.toLowerCase()));
  const rest: string[] = [];
  for (const bank of all) {
    const name = bank.name.trim();
    const key = name.toLowerCase();
    if (!name || seen.has(key) || aliases.some((alias) => key.includes(alias))) continue;
    seen.add(key);
    rest.push(name);
  }
  rest.sort((a, b) => a.localeCompare(b));
  return [...popular, ...rest];
}

/**
 * A question asked in the middle of preparing a payment that is not an
 * answer to it ("what's my balance?"): Nella answers it and the payment
 * waits where it was. Anything with digits stays an answer.
 */
export function isSideQuestion(text: string): boolean {
  const t = text.trim().toLowerCase();
  if (/\d/.test(t)) return false;
  return /\b(?:balance|how much (?:do i|i) have|my card|virtual card|savings?|spending|spent|statement|history|limits?)\b/.test(
    t,
  );
}

/** Words that confirm or decline a pending question from Nella. */
export const isYes = (text: string) =>
  /^(?:yes|yeah|yep|ok(?:ay)?|sure|confirm|go ahead|create(?: request)?|do it|abeg do am)\b/i.test(
    text.trim(),
  );
export const isNo = (text: string) =>
  /^(?:no|nope|cancel|stop|never ?mind|not now|leave am)\b/i.test(text.trim());

/**
 * Card and savings intents ("fund my card", "save 5k", "show my card
 * details") come back from /converse with only "Okay, let us…" and no card,
 * which left the customer with nothing to tap. The chat fetches the card (or
 * savings) and says which button continues — the card's own amount sheet,
 * server quote and approval do the rest.
 */
export function accountFollowUp(
  name: string,
  amountNaira: number | null,
  lang: Lang = "en",
): { show: "card" | "savings"; hint: string } | null {
  const amount =
    amountNaira && amountNaira > 0
      ? `₦${String(Math.round(amountNaira)).replace(/\B(?=(\d{3})+(?!\d))/g, ",")}`
      : "";
  if (!Object.prototype.hasOwnProperty.call(FOLLOW_UP_SHOWS, name)) return null;
  const show = FOLLOW_UP_SHOWS[name as FollowUpName];
  const table = FOLLOW_UP[lang] ?? FOLLOW_UP.en;
  return { show, hint: table[name as FollowUpName](amount) };
}

/** Which account card each follow-up opens. Hints per language: phrases.ts. */
const FOLLOW_UP_SHOWS: Record<FollowUpName, "card" | "savings"> = {
  card_fund: "card",
  card_withdraw: "card",
  card_reveal: "card",
  card_issue: "card",
  savings_deposit: "savings",
  savings_withdraw: "savings",
  savings_lock: "savings",
};

// ---------------------------------------------------------------------------
// At the review of a payment (app-transfers #5, app-chat-core #6)

/**
 * "send", "send now", "transfer it", "yes", "go ahead" typed while the review
 * is on screen: the customer means Approve. It only ever opens the approval
 * sheet, where the server's quote and the PIN (or biometrics) still decide.
 */
export const isApproveAsk = (raw: string): boolean =>
  /^(?:please\s+|pls\s+|abeg\s+)?(?:(?:yes[,\s]+)?(?:approve|confirm)(?:\s+(?:payment|it|am))?|pay(?:\s+(?:now|it|am))?|(?:send|transfer)(?:\s+(?:it|am))?(?:\s+now)?|yes|yeah|yep|ok(?:ay)?|sure|go\s+ahead|proceed|continue|do\s+it)(?:\s+(?:please|pls|abeg))?[.!]*$/i.test(
    raw.trim(),
  );

/** A question, not an answer: "what is the fee?", "how long will it take". */
export const isQuestion = (raw: string): boolean => {
  const t = raw.trim();
  return (
    /\?\s*$/.test(t) ||
    /^(?:what|why|how|when|where|who|which|is|are|does|do|did|can|could|will|would|should)\b/i.test(
      t,
    )
  );
};

/** WhatsApp marks (*bold*, _italic_) out of words the app shows as plain text. */
export const plainWords = (text: string): string =>
  text.replace(/\*([^*\n]+)\*/g, "$1").replace(/(^|[\s(])_([^_\n]+)_(?=$|[\s).,!?:;])/g, "$1$2");

// ---------------------------------------------------------------------------
// Menu lines answered at once (app-speed #3)

/** What the chat already knows to ask for a fixed menu line. */
export type InstantPrompt = "transfer" | "services";

/**
 * "Send money", "Pay a bill" and "All money services" always start with the
 * same question, so it is shown at the tap. The line still goes to /converse
 * and the server's answer wins when it says something else (`sameAsInstant`).
 */
export function instantPrompt(raw: string): InstantPrompt | null {
  const t = raw.trim().toLowerCase();
  if (t === "send money") return "transfer";
  if (t === "pay a bill" || t === "all money services") return "services";
  return null;
}

/** What the server's answer came to, as far as `sameAsInstant` needs to know. */
export type AnswerShape =
  | { kind: "payment"; service: string; filled: boolean }
  | { kind: "services" }
  | { kind: "request" }
  | null;

/**
 * Did the server answer the menu line with the question already on screen?
 * `plan` is what its money intent became; `cardKinds` the cards it sent.
 */
export function sameAsInstant(
  shown: InstantPrompt,
  plan: AnswerShape,
  cardKinds: readonly string[],
): boolean {
  if (shown === "transfer")
    return plan?.kind === "payment" && plan.service === "transfer" && !plan.filled;
  if (plan) return plan.kind === "services";
  // No money intent: a menu or plain words say nothing the list does not.
  return cardKinds.every((kind) => kind === "actions");
}

/**
 * "mama" typed at "Who are you sending to?": the one saved payee by that name
 * (full name or first name). More than one match, or none, is no answer.
 */
export function payeeNamed<T extends { name: string; account: string }>(
  payees: readonly T[],
  raw: string,
): T | undefined {
  const q = raw.trim().toLowerCase().replace(/\s+/g, " ");
  if (q.length < 3 || /\d/.test(q)) return undefined;
  const hits = payees.filter((p) => {
    const name = p.name.trim().toLowerCase().replace(/\s+/g, " ");
    return /^\d{10}$/.test(p.account) && (name === q || name.split(" ")[0] === q);
  });
  return hits.length === 1 ? hits[0] : undefined;
}
