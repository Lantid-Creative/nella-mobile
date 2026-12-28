// Who the customer pays most, for the "Send money" chips (28 Dec 2026).
//
// The saved beneficiaries come from the server (alphabetical). This phone
// remembers only the ORDER it last paid them in — the last four digits and the
// bank of each, never a full account number or a name — so the chips can show
// the most recent people first. Clearing it loses nothing but that order.

import type { Beneficiary } from "./api";
import { NELLA_PROVIDER, type PaymentDraft } from "./app-provisions";

const KEY = (phone: string) => `nella.recents.v1.${phone}`;
const MAX = 12;

const tag = (account: string, bank: string) =>
  `${account.replace(/\D/g, "").slice(-4)}|${bank.trim().toLowerCase()}`;

function read(phone: string): string[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(KEY(phone)) ?? "[]");
    return Array.isArray(parsed)
      ? parsed.filter((v): v is string => typeof v === "string" && /^\d{4}\|.{1,80}$/.test(v))
      : [];
  } catch {
    return [];
  }
}

/** Remember that this recipient was just paid (order only; see the note above). */
export function noteRecipient(phone: string, account: string, bank: string): void {
  if (!phone || !/^\d{10}$/.test(account) || !bank.trim()) return;
  const mine = tag(account, bank);
  try {
    const next = [mine, ...read(phone).filter((t) => t !== mine)].slice(0, MAX);
    localStorage.setItem(KEY(phone), JSON.stringify(next));
  } catch {
    /* storage unavailable: the chips fall back to the server's order */
  }
}

/** The beneficiaries paid most recently from this phone first, then the rest. */
export function recentFirst(phone: string, list: readonly Beneficiary[]): Beneficiary[] {
  const order = read(phone);
  const rank = (b: Beneficiary) => {
    const at = order.indexOf(tag(b.account, b.bank));
    return at < 0 ? order.length : at;
  };
  return list
    .map((b, index) => ({ b, index }))
    .sort((x, y) => rank(x.b) - rank(y.b) || x.index - y.index)
    .map((x) => x.b);
}

/** "Ada Obi · GTBank ••6789": enough to tell two people apart, never the full number. */
export const payeeLabel = (b: Beneficiary) =>
  `${b.name} · ${b.bank} ••${b.account.replace(/\D/g, "").slice(-4)}`;

/** A transfer draft with this saved recipient's account and bank filled in. */
export function draftForPayee(b: Beneficiary, bankName?: string): PaymentDraft {
  const account = b.account.replace(/\D/g, "");
  const nella = /^nella$/i.test(b.bank.trim());
  return {
    service: "transfer",
    provider: nella ? NELLA_PROVIDER : (bankName ?? b.bank),
    destination: account,
    amount: "",
    narration: "",
    plan: "",
  };
}

/** Up to `count` chips for "Send money": label → the recipient behind it. */
export function recentPayeeChips(
  phone: string,
  list: readonly Beneficiary[],
  count = 5,
): Map<string, Beneficiary> {
  const chips = new Map<string, Beneficiary>();
  for (const b of recentFirst(phone, list)) {
    if (chips.size >= count) break;
    if (!/^\d{10}$/.test(b.account.replace(/\D/g, "")) || !b.bank.trim()) continue;
    const label = payeeLabel(b);
    if (!chips.has(label)) chips.set(label, b);
  }
  return chips;
}

/**
 * Bank choices with the customer's own most-used banks first (counted from
 * their saved recipients), then the rest in their usual order.
 */
export function banksMostUsedFirst(
  choices: readonly string[],
  list: readonly Beneficiary[],
  canonical: (bank: string) => string = (bank) => bank,
): string[] {
  const counts = new Map<string, number>();
  for (const b of list) {
    const name = canonical(b.bank).trim().toLowerCase();
    if (name) counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  if (!counts.size) return [...choices];
  const used = choices
    .filter((c) => counts.has(c.toLowerCase()))
    .sort((a, b) => (counts.get(b.toLowerCase()) ?? 0) - (counts.get(a.toLowerCase()) ?? 0));
  return [...used, ...choices.filter((c) => !counts.has(c.toLowerCase()))];
}
