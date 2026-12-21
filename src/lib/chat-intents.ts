// What the chat does with messages that are not a new payment (UX audit, Dec 2026).
//
// A worried "I sent 5000 but she never got it" used to be read as a new
// transfer ("Who should I send to?"). Problems with a payment now go to
// support, and every reply that is not a question offers tappable next steps.
import type { Bank } from "./api";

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
