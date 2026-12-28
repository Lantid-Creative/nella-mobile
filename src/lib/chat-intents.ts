// What the chat does with messages that are not a new payment (UX audit, Dec 2026).
//
// A worried "I sent 5000 but she never got it" used to be read as a new
// transfer ("Who should I send to?"). Problems with a payment now go to
// support, and every reply that is not a question offers tappable next steps.
import type { Bank } from "./api";
import { FOLLOW_UP, type FollowUpName, type Lang } from "./phrases";

/** A message about a payment that went wrong, not a request for a new one. */
export function isPaymentProblem(text: string): boolean {
  const t = text.toLowerCase();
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
