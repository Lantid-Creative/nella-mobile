// Betting, internet and exam PINs in the app (28 Dec 2026).
//
// The server decides everything that matters: which billers are offered (in
// the provider's live list, sold by Nella, switched on), the adult and KYC
// check for betting, the daily betting limit, the price and the fee. This file
// only words the screens, reads a typed request ("fund my SportyBet 5k") so the
// right screen opens, and turns a quote into the standard approval sheet.
import type { BillQuote, ReceiptPreview } from "./api";
import { billCategoriesV2, type BillCategoryV2 } from "./api-v2";
import { naira } from "./chat-store";

export type ExtraBillCategory = "betting" | "internet" | "education";
export const EXTRA_BILL_CATEGORIES: readonly ExtraBillCategory[] = [
  "betting",
  "internet",
  "education",
];
export const isExtraBillCategory = (v: unknown): v is ExtraBillCategory =>
  EXTRA_BILL_CATEGORIES.includes(v as ExtraBillCategory);

/** Plain, neutral names — never promotional. */
export const EXTRA_BILL_TITLES: Record<ExtraBillCategory, string> = {
  betting: "Betting wallet",
  internet: "Internet",
  education: "Exam PINs",
};
/** The receipt and approval title. */
export const EXTRA_BILL_RECEIPT_TITLES: Record<ExtraBillCategory, string> = {
  betting: "Betting wallet funding",
  internet: "Internet subscription",
  education: "Exam PIN purchase",
};
export const EXTRA_BILL_NOTES: Record<ExtraBillCategory, string> = {
  betting:
    "For verified adults (18+) only. A daily funding limit applies. The name on the betting account is checked before you pay.",
  internet: "The account is checked with the provider before you pay.",
  education:
    "Your PIN appears in the chat once the provider issues it. Keep it private — anyone who has it can use it.",
};

/** The chip shown with the money services. */
export const MORE_BILLS_CHIP = "Betting, internet & exam PINs";
/** Opens Recurring top-ups (topups-panel.tsx) from the bills choices. */
export const TOPUPS_CHIP = "Recurring top-ups";

const PROFILE_CODE = /\b(?:jamb|utme|direct\s*entry|profile)\b|\bde\b/i;
export const needsProfileCode = (billerName: string, itemName = "") =>
  PROFILE_CODE.test(`${billerName} ${itemName}`);

/** What to ask for, in plain words (the server's wording too). */
export function customerIdLabel(
  category: ExtraBillCategory,
  billerName: string,
  itemName = "",
): string {
  const name = billerName.trim();
  if (category === "betting") return `${name} user ID`;
  if (category === "internet")
    return /smile/i.test(name) ? "Smile account number" : `${name} customer ID`;
  return needsProfileCode(name, itemName) ? "JAMB profile code" : "Phone number to link the PIN to";
}

export function customerIdHelp(
  category: ExtraBillCategory,
  billerName: string,
  itemName = "",
): string {
  if (category === "betting") return "The account ID you sign in to the betting site with.";
  if (category === "internet") return "It is on your bill or in the provider’s app.";
  return needsProfileCode(billerName, itemName)
    ? "The 10-character code JAMB sent to your phone."
    : "Your own number is used for the PIN.";
}

/** True when the provider must confirm the ID (and show the name) before a quote. */
export const mustCheckId = (category: ExtraBillCategory, billerName: string, itemName = "") =>
  category !== "education" || needsProfileCode(billerName, itemName);

/** The ID as the provider wants it: no spaces; letters kept for betting and exam codes. */
export function cleanBillId(category: ExtraBillCategory, raw: string): string {
  const compact = raw.replace(/\s+/g, "");
  if (category === "education" && /^(?:\+?234|0)\d{10}$/.test(compact.replace(/[^\d+]/g, ""))) {
    const digits = compact.replace(/\D/g, "");
    return digits.startsWith("234") ? `0${digits.slice(3)}` : digits;
  }
  return compact.replace(/[^A-Za-z0-9@._-]/g, "").slice(0, 40);
}

/** "2348031234567" → "08031234567": the customer's own number for a WAEC/NECO PIN. */
export const localPhone = (phone: string) => {
  const digits = phone.replace(/\D/g, "");
  return digits.startsWith("234") && digits.length === 13 ? `0${digits.slice(3)}` : digits;
};

// ------------------------------------------------------------ typed asks ----

const NAMES: Record<ExtraBillCategory, RegExp> = {
  betting:
    /\b(sporty\s?bet|bet\s?9ja|bet\s?king|1x\s?bet|naira\s?bet|merry\s?bet|bet\s?way|m\s?sport|bang\s?bet|bet\s?land|bet\s?lion|bet\s?naija|cloud\s?bet|betting(?:\s+(?:wallet|account))?)\b/i,
  education: /\b(waec|neco|jamb|nabteb|utme|exam\s+pins?|result\s+checker)\b/i,
  internet:
    /\b(smile|spectranet|ipnx|swift(?:\s+networks?)?|internet(?:\s+(?:subscription|plan|bill|data))?|wi-?fi\s+subscription)\b/i,
};
const GENERIC =
  /^(betting(?:\s+(?:wallet|account))?|internet(?:\s+\w+)?|smile|swift|exam\s+pins?|wi-?fi\s+subscription)$/i;
const VERB = /\b(buy|pay|renew|fund|load|top\s*up|recharge|subscribe|purchase|get|deposit)\b/i;
const NEGATION = /\b(don'?t|do not|never|stop|cancel|not)\b/i;

export type ExtraBillAsk = {
  category: ExtraBillCategory;
  /** The provider named, as typed ("SportyBet"), when it is not a generic word. */
  name: string;
  amountMinor: number | null;
  /** Asked for in so many words — strong enough to leave a payment being prepared. */
  explicit: boolean;
};

function amountIn(text: string): number | null {
  const m = /\b(\d{1,3}(?:,\d{3})+|\d{1,7})(?:\.(\d{1,2}))?\s?(k|m)?\b/i.exec(text);
  if (!m) return null;
  const whole = Number(m[1]!.replace(/,/g, ""));
  const unit = (m[3] || "").toLowerCase();
  // A lone small number ("buy 2 waec pins") is a count, not an amount.
  if (!unit && whole < 50) return null;
  const naira =
    whole * (unit === "k" ? 1_000 : unit === "m" ? 1_000_000 : 1) + Number(`0.${m[2] || 0}`);
  return Math.round(naira * 100);
}

/**
 * "Fund my SportyBet 5k", "buy WAEC pin", "Smile" → the screen to open.
 * Null for anything else. A bare generic word ("internet") needs a verb, so
 * small talk is not taken for a purchase; a transfer is never one.
 */
export function extraBillAsk(raw: string): ExtraBillAsk | null {
  const text = raw.trim();
  if (!text || text.length > 160) return null;
  if (text === MORE_BILLS_CHIP) return null;
  if (/^(?:please\s+)?(?:send|transfer)\b/i.test(text) || NEGATION.test(text)) return null;
  // "How do I get internet banking": a question for Nella, not a purchase —
  // and internet banking is not an internet subscription (app-chat-core #5).
  if (
    /^(?:how|what|why|where|when|who|which|is|are|does)\b/i.test(text) ||
    /\b(?:internet|online|mobile)\s+banking\b/i.test(text)
  )
    return null;
  const chip = (Object.keys(EXTRA_BILL_TITLES) as ExtraBillCategory[]).find(
    (c) => EXTRA_BILL_TITLES[c].toLowerCase() === text.toLowerCase(),
  );
  if (chip) return { category: chip, name: "", amountMinor: null, explicit: true };
  for (const category of EXTRA_BILL_CATEGORIES) {
    const m = NAMES[category].exec(text);
    if (!m) continue;
    const word = m[1]!.trim();
    const generic = GENERIC.test(word);
    const verb = VERB.test(text);
    const words = text.split(/\s+/).length;
    if (!verb && (generic || words > 3)) continue;
    return {
      category,
      name: generic ? "" : word,
      amountMinor: amountIn(text),
      explicit: verb || !generic,
    };
  }
  return null;
}

// ------------------------------------------------- hand-over to the sheet ----

let prefill: ExtraBillAsk | null = null;
/** Opening the screen from a typed ask: what was asked, kept until the screen reads it. */
export function setBillPrefill(ask: ExtraBillAsk | null) {
  prefill = ask;
}
export function takeBillPrefill(): ExtraBillAsk | null {
  const p = prefill;
  prefill = null;
  return p;
}

let offered: { at: number; list: ExtraBillCategory[] } | null = null;
let loading: Promise<ExtraBillCategory[]> | null = null;
/** The extra categories offered now (cached for two minutes). */
export function offeredExtraCategories(): Promise<ExtraBillCategory[]> {
  if (offered && Date.now() - offered.at < 2 * 60_000) return Promise.resolve(offered.list);
  loading ??= billCategoriesV2()
    .then((all: BillCategoryV2[]) => {
      const list = all.filter(isExtraBillCategory);
      offered = { at: Date.now(), list };
      return list;
    })
    .finally(() => {
      loading = null;
    });
  return loading;
}
export function __resetBillsExtraForTests() {
  offered = null;
  loading = null;
  prefill = null;
}

/**
 * The chips shown with "what would you like to pay for?": the usual services,
 * plus one for betting, internet and exam PINs unless the server is known to
 * offer none of them right now.
 */
export function serviceChoices(base: string[]): string[] {
  void offeredExtraCategories().catch(() => []);
  return offered && offered.list.length === 0
    ? [...base, TOPUPS_CHIP]
    : [...base, MORE_BILLS_CHIP, TOPUPS_CHIP];
}

// ------------------------------------------------------------- approval ----

export type ExtraBillApproval = {
  receipt: ReceiptPreview;
  reference: string;
  kind: "bill";
  expiresAt: number | null;
  totalMinor: number;
};

type OkQuote = Extract<BillQuote, { ok: true }>;

/** The standard approval sheet for a quoted betting, internet or exam PIN purchase. */
export function extraBillApproval(
  q: OkQuote,
  category: ExtraBillCategory,
  idLabel: string,
  now = Date.now(),
): ExtraBillApproval {
  const rows: [string, string][] = [
    ["Status", "Awaiting your approval"],
    ["Provider", q.billerName],
    ...(q.itemName && category !== "betting" ? [["Item", q.itemName] as [string, string]] : []),
    [idLabel, q.customerId],
    ...(q.customerName ? [["Account name", q.customerName] as [string, string]] : []),
    ["Amount", naira(q.amountMinor / 100)],
    ...(q.convenienceMinor ? [["Fee", naira(q.convenienceMinor / 100)] as [string, string]] : []),
    ["Total", naira(q.totalMinor / 100)],
    ["Reference", q.reference],
  ];
  return {
    receipt: {
      title: EXTRA_BILL_RECEIPT_TITLES[category],
      amount: q.amountMinor / 100,
      amountMinor: q.amountMinor,
      rows,
    },
    reference: q.reference,
    kind: "bill",
    expiresAt: q.expiresIn > 0 ? now + q.expiresIn * 1000 : null,
    totalMinor: q.totalMinor,
  };
}
