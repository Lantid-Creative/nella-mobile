// Reading a receipt for the activity screen (28 Dec 2026): who it was with,
// how it ended, and — for a bank transfer the customer sent — the details to
// send it again. A repeat is only ever a new draft: it goes through the usual
// review, a fresh live quote and the PIN, and reuses no reference or approval.

import type { ReceiptPreview } from "./api";
import type { PaymentDraft } from "./app-provisions";
import { findBank } from "./payment-request";

const row = (receipt: Pick<ReceiptPreview, "rows">, key: string) =>
  receipt.rows.find(([k]) => k === key)?.[1]?.trim() ?? "";

/** "ADA OBI (0123456789)" → name and the number in the brackets. */
function party(value: string): { name: string; account: string } {
  const m = /^(.*?)\s*\(([^)]*)\)\s*$/.exec(value);
  return m
    ? { name: (m[1] ?? "").trim(), account: (m[2] ?? "").trim() }
    : { name: value, account: "" };
}

export interface ReceiptFacts {
  /** The other side: who was paid, or who paid in. */
  counterparty: string;
  counterpartyAccount: string;
  bank: string;
  reference: string;
  status: string;
  date: string;
  service: string;
}

export function receiptFacts(
  receipt: Pick<ReceiptPreview, "rows">,
  direction: "credit" | "debit" = "debit",
): ReceiptFacts {
  const side = party(row(receipt, direction === "credit" ? "From" : "To"));
  return {
    counterparty: side.name,
    counterpartyAccount: side.account,
    bank: row(receipt, "Bank"),
    reference: row(receipt, "Reference"),
    status: row(receipt, "Status"),
    date: row(receipt, "Date"),
    service: row(receipt, "Service"),
  };
}

/** How a status word is drawn: the chip tone and the word customers read. */
export function statusChip(status: string | undefined): { tone: string; label: string } | null {
  const s = (status ?? "").trim().toLowerCase();
  if (!s) return null;
  if (/revers|refund/.test(s)) return { tone: "reversed", label: "Reversed" };
  if (/fail|declin|reject/.test(s)) return { tone: "failed", label: "Failed" };
  if (/pend|process|unknown|progress/.test(s)) return { tone: "pending", label: "Pending" };
  return null;
}

/**
 * The draft for "Repeat this payment": a bank transfer the customer sent,
 * with the account, bank and amount filled in. Null when the receipt is money
 * received, a bill, or does not carry a full account number — the caller then
 * offers to ask Nella in the chat instead.
 */
export function repeatDraft(receipt: ReceiptPreview): PaymentDraft | null {
  if (row(receipt, "Service")) return null;
  const facts = receiptFacts(receipt, "debit");
  const account = facts.counterpartyAccount.replace(/\s/g, "");
  if (!/^\d{10}$/.test(account) || !facts.bank || /^nella$/i.test(facts.bank)) return null;
  if (!Number.isFinite(receipt.amount) || receipt.amount <= 0) return null;
  return {
    service: "transfer",
    provider: findBank(facts.bank)?.name ?? facts.bank,
    destination: account,
    amount: String(receipt.amount),
    narration: row(receipt, "Purpose").slice(0, 100),
    plan: "",
  };
}
