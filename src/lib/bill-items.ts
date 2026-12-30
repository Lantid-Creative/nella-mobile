// Choosing the server's bill item for a draft (Dec 2026).
//
// A typed plan ("1GB weekly") is matched by whole tokens, so "1gb" never picks
// "11GB" or "21GB". When more than one item fits, or none does, the app shows
// the server's own items as choices instead of guessing.
import type { MobileBillItem } from "./api";
import type { PaymentDraft } from "./app-provisions";

export type BillPick =
  | { kind: "item"; item: MobileBillItem }
  | { kind: "choose"; items: MobileBillItem[] }
  | { kind: "none" };

const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

const PERIODS: Record<string, string> = {
  day: "daily",
  days: "daily",
  daily: "daily",
  "1day": "daily",
  week: "weekly",
  weeks: "weekly",
  weekly: "weekly",
  "7days": "weekly",
  month: "monthly",
  months: "monthly",
  monthly: "monthly",
  "30days": "monthly",
};

/** "MTN 1.5 GB Weekly (7 days)" → ["mtn", "1.5gb", "weekly", "weekly"]. */
export function planTokens(text: string): string[] {
  const joined = text
    .toLowerCase()
    .replace(/₦\s*[\d,.]+/g, " ")
    .replace(/(\d+(?:\.\d+)?)\s*(gb|mb|tb)\b/g, "$1$2")
    .replace(/(\d+)\s*(days?)\b/g, "$1$2");
  return joined
    .split(/[^a-z0-9.]+/)
    .map((token) => token.replace(/^\.+|\.+$/g, ""))
    .filter(Boolean)
    .map((token) => PERIODS[token] ?? token);
}

/** The words that pick a plan: sizes, periods and names, without filler. */
const FILLER = new Set(["plan", "bundle", "data", "for", "the", "a", "of", "package", "naira"]);

export function pickBillItem(items: MobileBillItem[], draft: PaymentDraft): BillPick {
  if (!items.length) return { kind: "none" };
  const open = items.find((i) => !i.fixed || i.amountMinor <= 0);
  if (draft.service === "airtime") {
    const item = open ?? items[0];
    return item ? { kind: "item", item } : { kind: "none" };
  }
  if (draft.service === "electricity") {
    // An option tapped from the provider's own list ("Eko Token Purchase") is
    // that option: picked by its exact name or code before the meter-type
    // words, or a provider whose names never say prepaid/postpaid loops on
    // "Which option?" forever (audit 2, app-bills-1).
    const tapped = squash(draft.plan);
    if (tapped) {
      const exact = items.filter((i) => squash(i.name) === tapped || squash(i.code) === tapped);
      if (exact.length === 1) return { kind: "item", item: exact[0]! };
    }
    const want = /post/i.test(draft.plan) ? "postpaid" : "prepaid";
    const matches = items.filter(
      (i) => i.name.toLowerCase().includes(want) || i.code.toLowerCase().includes(want),
    );
    if (matches.length === 1) return { kind: "item", item: matches[0]! };
    if (items.length === 1) return { kind: "item", item: items[0]! };
    return { kind: "choose", items: matches.length ? matches : items };
  }
  // Data and cable: a named plan or package.
  const plan = squash(draft.plan);
  const fixed = items.filter((i) => i.fixed && i.amountMinor > 0);
  const offer = fixed.length ? fixed : items;
  if (!plan)
    return open && !fixed.length ? { kind: "item", item: open } : { kind: "choose", items: offer };
  const exact = items.filter((i) => squash(i.name) === plan);
  if (exact.length === 1) return { kind: "item", item: exact[0]! };
  const wanted = planTokens(draft.plan).filter((t) => !FILLER.has(t));
  if (!wanted.length) return { kind: "choose", items: offer };
  const matches = items.filter((i) => {
    const have = new Set(planTokens(i.name));
    return wanted.every((token) => have.has(token));
  });
  if (matches.length === 1) return { kind: "item", item: matches[0]! };
  return { kind: "choose", items: matches.length ? matches : offer };
}

/**
 * The plan a recurring top-up form may pre-select for "1GB every month": one
 * fixed-price plan whose name has that whole size AND the repeat's period.
 * Anything less certain is left for the customer to choose (null).
 */
export function defaultTopupPlan(
  items: readonly MobileBillItem[],
  size: string,
  repeat: "weekly" | "monthly",
): MobileBillItem | null {
  const wanted = planTokens(size).filter((t) => /^\d+(?:\.\d+)?(?:gb|mb|tb)$/.test(t));
  if (wanted.length !== 1) return null;
  const fits = items.filter((i) => {
    if (!i.fixed || i.amountMinor <= 0) return false;
    const have = new Set(planTokens(i.name));
    return have.has(wanted[0]!) && have.has(repeat);
  });
  return fits.length === 1 ? fits[0]! : null;
}

/** How a server item is offered in chat: its name and, for fixed plans, its price. */
export function planChoiceLabel(item: MobileBillItem): string {
  if (!item.fixed || item.amountMinor <= 0) return item.name;
  const price = (item.amountMinor / 100).toLocaleString("en-NG", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  });
  return `${item.name} · ₦${price}`;
}

// ---------------------------------------------------------------------------
// Finding the provider the customer means on the server's live list.

/** Words every provider of a kind shares: they never tell two billers apart. */
const GENERIC_BILLER_WORDS = new Set([
  "electric",
  "electricity",
  "disco",
  "distribution",
  "company",
  "plc",
  "prepaid",
  "postpaid",
  "subscription",
  "payment",
  "payments",
  "bill",
  "bills",
  "tv",
  "cable",
  "data",
  "airtime",
  "vtu",
  "nigeria",
]);

const billerWords = (name: string) =>
  name
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((word) => word && !GENERIC_BILLER_WORDS.has(word));

/** The short names Nigerians use for the electricity companies. */
const BILLER_ALIASES: Record<string, string> = {
  ikedc: "ikeja",
  ekedc: "eko",
  ekedp: "eko",
  aedc: "abuja",
  ibedc: "ibadan",
  phed: "port harcourt",
  phedc: "port harcourt",
  eedc: "enugu",
  kedco: "kano",
  jed: "jos",
  jedc: "jos",
  kaedco: "kaduna",
  kaedc: "kaduna",
  bedc: "benin",
  yedc: "yola",
};

/** "Pay IKEDC prepaid" → "Pay ikeja prepaid"; "IKEDC_POST" → "ikeja post". */
export function expandBillerAliases(label: string): string {
  return label
    .replace(/_/g, " ")
    .replace(/\b[a-z]+\b/gi, (word) => BILLER_ALIASES[word.toLowerCase()] ?? word);
}

/**
 * The biller a typed or tapped name means, or null. "Ikeja Electric" finds
 * "Ikeja Prepaid" / "Ikeja Postpaid" (the live names), and `hint` (the meter
 * type) picks between them. Null when nothing fits: the caller then shows the
 * live list instead of guessing.
 */
export function findBiller<T extends { name: string }>(
  billers: readonly T[],
  rawLabel: string,
  hint = "",
): T | null {
  // "IKEDC" is Ikeja, "AEDC" Abuja: Nella's own example prompt uses the short
  // names, and the live list never does (audit 2, app-bills-R2).
  const typed = squash(rawLabel);
  const exactTyped = typed ? billers.find((b) => squash(b.name) === typed) : undefined;
  if (exactTyped) return exactTyped;
  const label = expandBillerAliases(rawLabel);
  const want = squash(label);
  if (!want) return null;
  const exact = billers.find((b) => squash(b.name) === want);
  if (exact) return exact;
  const kind = /post/i.test(hint) ? "postpaid" : /pre/i.test(hint) ? "prepaid" : "";
  const best = (matches: T[]): T | null =>
    (kind ? matches.find((b) => b.name.toLowerCase().includes(kind)) : undefined) ??
    matches[0] ??
    null;
  // "electricity" alone names no one: it is in every provider's name.
  const wanted = billerWords(label);
  if (!wanted.length) return null;
  const contained = billers.filter((b) => {
    const name = squash(b.name);
    return name.includes(want) || want.includes(name);
  });
  if (contained.length) return best(contained);
  return best(
    billers.filter((b) => {
      const have = new Set(billerWords(b.name));
      return have.size > 0 && wanted.every((word) => have.has(word));
    }),
  );
}

/** "Ikeja Prepaid" already says the meter type: no need to ask for it again. */
export function meterTypeIn(billerName: string): "Prepaid" | "Postpaid" | "" {
  return /post\s*paid/i.test(billerName)
    ? "Postpaid"
    : /pre\s*paid/i.test(billerName)
      ? "Prepaid"
      : "";
}

// ---------------------------------------------------------------------------
// The code on a receipt the customer has to type somewhere else.

/**
 * "12345678901234567890" → "1234 5678 9012 3456 7890": a token is keyed into
 * the meter four digits at a time. Only for display; Copy copies the raw value.
 */
export function groupToken(value: string): string {
  const raw = value.trim();
  return /^\d{8,}$/.test(raw) ? raw.replace(/(\d{4})(?=\d)/g, "$1 ") : raw;
}

/**
 * A prepaid meter token (or an exam PIN) among a receipt's rows. The server
 * labels the row "Token" (30 Dec 2026); before that an electricity token came
 * as "Session ID", which on a transfer is the bank's session and never a token.
 */
export function receiptToken(
  rows: readonly (readonly [string, string])[],
): { label: string; value: string } | null {
  const named = rows.find(([key, value]) => /token/i.test(key) && value.trim());
  if (named) return { label: "Meter token", value: named[1] };
  const pin = rows.find(([key, value]) => /^pin$/i.test(key.trim()) && value.trim());
  if (pin) return { label: "PIN", value: pin[1] };
  const service = rows.find(([key]) => key === "Service")?.[1] ?? "";
  if (/electric/i.test(service)) {
    const legacy = rows.find(([key, value]) => key === "Session ID" && value.trim());
    if (legacy) return { label: "Meter token", value: legacy[1] };
  }
  return null;
}
