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

/** How a server item is offered in chat: its name and, for fixed plans, its price. */
export function planChoiceLabel(item: MobileBillItem): string {
  if (!item.fixed || item.amountMinor <= 0) return item.name;
  const price = (item.amountMinor / 100).toLocaleString("en-NG", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  });
  return `${item.name} · ₦${price}`;
}
