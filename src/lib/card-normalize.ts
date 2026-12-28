// Tolerant readers for card data from the server (Dec 2026).
//
// Cards arrive from /converse, the inbox (stored server-side as JSONB, so an
// item written by an older server keeps its old shape forever) and the card
// data endpoints. A card that is missing a list, has `null` where a number
// was expected or carries an unknown status must never crash the chat: each
// reader below returns a value that matches the type in cards.ts exactly,
// filling safe defaults ("" / 0 / []) and dropping list items that are not
// objects. A card that cannot be drawn at all returns null and is skipped.

import type {
  BalanceCard,
  BudgetsCard,
  Card,
  CardKind,
  CardTransactionsCard,
  CardTxn,
  CryptoCard,
  InsightCard,
  LimitsCard,
  PayeesCard,
  PaymentRequest,
  ReceiptCard,
  ReceiptLine,
  ReceiptsCard,
  ReferralCard,
  RequestCard,
  SavingsCard,
  SavingsPlan,
  ScheduledCard,
  ScheduledItem,
  SpendingCard,
  StatementCard,
  SupportCard,
  SupportMessage,
  SupportThread,
  VirtualCardCard,
  VirtualCardInfo,
} from "./cards";

type Obj = Record<string, unknown>;

export const isObj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);

/** A string, or the fallback. Numbers are turned into text (ids, codes). */
export function str(v: unknown, fallback = ""): string {
  if (typeof v === "string") return v;
  if (typeof v === "number" && Number.isFinite(v)) return String(v);
  return fallback;
}

/** A finite number (numeric strings accepted), or the fallback. */
export function num(v: unknown, fallback = 0): number {
  const n = typeof v === "string" && v.trim() !== "" ? Number(v) : v;
  return typeof n === "number" && Number.isFinite(n) ? n : fallback;
}

const optNum = (v: unknown): number | undefined => {
  const n = num(v, Number.NaN);
  return Number.isNaN(n) ? undefined : n;
};

const optStr = (v: unknown): string | undefined => {
  const s = str(v);
  return s ? s : undefined;
};

function oneOf<T extends string>(v: unknown, list: readonly T[], fallback: T): T {
  return list.includes(v as T) ? (v as T) : fallback;
}

/** Objects of a list only, each read with `read`; anything else is dropped. */
export function list<T>(v: unknown, read: (item: Obj) => T | null): T[] {
  if (!Array.isArray(v)) return [];
  const out: T[] = [];
  for (const item of v) {
    if (!isObj(item)) continue;
    const value = read(item);
    if (value !== null) out.push(value);
  }
  return out;
}

const strings = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((s): s is string => typeof s === "string" && s.trim() !== "") : [];

/** Spread helper for optional fields under exactOptionalPropertyTypes. */
function opt<K extends string, V>(key: K, value: V | undefined): { [P in K]?: V } {
  return (value === undefined ? {} : { [key]: value }) as { [P in K]?: V };
}

// ---------------------------------------------------------------------------
// Shared parts

const RECEIPT_STATUS = ["success", "pending", "failed", "reversed"] as const;
const RECEIPT_KIND = ["transfer", "bill", "card", "savings", "nella"] as const;

export function readReceiptLine(v: Obj): ReceiptLine {
  const kind = RECEIPT_KIND.includes(v["kind"] as (typeof RECEIPT_KIND)[number])
    ? (v["kind"] as ReceiptLine["kind"])
    : undefined;
  return {
    reference: str(v["reference"]),
    at: str(v["at"]),
    direction: oneOf(v["direction"], ["in", "out"] as const, "out"),
    amountKobo: num(v["amountKobo"]),
    ...opt("feeKobo", optNum(v["feeKobo"])),
    counterparty: str(v["counterparty"]) || "Payment",
    ...opt("bankName", optStr(v["bankName"])),
    ...opt("narration", optStr(v["narration"])),
    status: oneOf(v["status"], RECEIPT_STATUS, "pending"),
    ...opt("kind", kind),
  };
}

export function readCardTxn(v: Obj): CardTxn {
  return {
    id: str(v["id"]),
    at: str(v["at"]),
    merchant: str(v["merchant"]) || "Card transaction",
    amountKobo: num(v["amountKobo"]),
    direction: oneOf(v["direction"], ["debit", "credit"] as const, "debit"),
    status: str(v["status"]) || "success",
  };
}

export function readVirtualCardInfo(v: unknown): VirtualCardInfo | null {
  if (!isObj(v)) return null;
  return {
    id: str(v["id"]),
    last4: str(v["last4"]),
    expiry: str(v["expiry"]),
    brand: str(v["brand"]) || "Card",
    holder: str(v["holder"]),
    status: oneOf(v["status"], ["active", "frozen", "terminated", "pending"] as const, "pending"),
    balanceKobo: num(v["balanceKobo"]),
    design: str(v["design"]) || "nella",
    currency: "NGN",
  };
}

export function readSavingsPlan(v: Obj): SavingsPlan {
  return {
    id: str(v["id"]),
    product: str(v["product"]) || "Savings",
    kind: oneOf(v["kind"], ["anytime", "locked", "goal"] as const, "anytime"),
    balanceKobo: num(v["balanceKobo"]),
    interestKobo: num(v["interestKobo"]),
    ...opt("ratePct", optNum(v["ratePct"])),
    ...opt("maturesAt", optStr(v["maturesAt"])),
    ...opt("targetKobo", optNum(v["targetKobo"])),
  };
}

export function readScheduledItem(v: Obj): ScheduledItem {
  const repeat: ScheduledItem["repeat"] =
    v["repeat"] === "weekly" || v["repeat"] === "monthly" ? v["repeat"] : undefined;
  return {
    id: str(v["id"]),
    at: str(v["at"]),
    amountKobo: num(v["amountKobo"]),
    recipient: str(v["recipient"]) || "Recipient",
    ...opt("bankName", optStr(v["bankName"])),
    ...opt("repeat", repeat),
    status: oneOf(v["status"], ["scheduled", "sent", "failed", "cancelled"] as const, "scheduled"),
  };
}

export function readPaymentRequest(v: Obj): PaymentRequest {
  return {
    id: str(v["id"]),
    code: str(v["code"]),
    amountKobo: num(v["amountKobo"]),
    note: str(v["note"]),
    link: str(v["link"]),
    ...opt("payerPhone", optStr(v["payerPhone"])),
    ...opt("payerName", optStr(v["payerName"])),
    status: oneOf(v["status"], ["open", "paid", "cancelled", "expired"] as const, "open"),
    createdAt: str(v["createdAt"]),
    ...opt("paidAt", optStr(v["paidAt"])),
  };
}

function readSupportMessage(v: Obj): SupportMessage | null {
  const text = str(v["text"]);
  if (!text) return null;
  return {
    id: str(v["id"]),
    at: str(v["at"]),
    from: oneOf(v["from"], ["customer", "staff", "nella"] as const, "nella"),
    text,
  };
}

export function readSupportThread(v: unknown): SupportThread | null {
  if (!isObj(v)) return null;
  return {
    id: str(v["id"]),
    status: oneOf(v["status"], ["open", "pending", "resolved"] as const, "open"),
    ...opt("category", optStr(v["category"])),
    ...opt("reference", optStr(v["reference"])),
    messages: list(v["messages"], readSupportMessage),
  };
}

/** The crypto home's opening ask; only known actions and positive amounts survive. */
export function readCryptoHomeAsk(v: unknown): NonNullable<CryptoCard["home"]> | undefined {
  if (!isObj(v)) return undefined;
  const action = str(v["action"]);
  const pos = (x: unknown) =>
    typeof x === "number" && Number.isFinite(x) && x > 0 ? x : undefined;
  const address = str(v["address"]);
  return {
    ...opt(
      "action",
      ["buy", "sell", "send", "receive"].includes(action) ? (action as "buy") : undefined,
    ),
    ...opt("nairaKobo", pos(v["nairaKobo"])),
    ...opt("tokens", pos(v["tokens"])),
    ...opt("all", v["all"] === true ? true : undefined),
    ...opt("address", /^0x[0-9a-fA-F]{40}$/.test(address) ? address : undefined),
  };
}

export function readCryptoDeposit(v: unknown): NonNullable<CryptoCard["deposit"]> | null {
  if (!isObj(v)) return null;
  const address = str(v["address"]);
  if (!address) return null;
  return {
    address,
    network: str(v["network"]),
    token: str(v["token"]),
    ...opt("memo", optStr(v["memo"])),
    minimum: str(v["minimum"]),
    ...opt("rate", optStr(v["rate"])),
  };
}

// ---------------------------------------------------------------------------
// Cards

type Reader<K extends CardKind> = (v: Obj) => Extract<Card, { kind: K }> | null;

const READERS: { [K in CardKind]: Reader<K> } = {
  balance: (v): BalanceCard => ({
    kind: "balance",
    balanceKobo: num(v["balanceKobo"]),
    ...opt("savingsKobo", optNum(v["savingsKobo"])),
    accountNumber: str(v["accountNumber"]),
    bankName: str(v["bankName"]),
    accountName: str(v["accountName"]),
  }),
  receipt: (v): ReceiptCard | null => {
    if (!isObj(v["receipt"])) return null;
    const r = v["receipt"];
    return {
      kind: "receipt",
      receipt: {
        ...readReceiptLine(r),
        ...opt("token", optStr(r["token"])),
        ...opt("units", optStr(r["units"])),
      },
    };
  },
  receipts: (v): ReceiptsCard => ({
    kind: "receipts",
    title: str(v["title"]) || "Transactions",
    ...opt("query", optStr(v["query"])),
    items: list(v["items"], readReceiptLine),
    ...opt("totalKobo", optNum(v["totalKobo"])),
  }),
  virtual_card: (v): VirtualCardCard => {
    const price = isObj(v["price"])
      ? {
          feeKobo: num(v["price"]["feeKobo"]),
          bankFeeKobo: num(v["price"]["bankFeeKobo"]),
          totalKobo: num(v["price"]["totalKobo"]),
        }
      : undefined;
    return {
      kind: "virtual_card",
      card: readVirtualCardInfo(v["card"]),
      ...opt("price", price),
      eligible: v["eligible"] === true,
      ...opt("reason", optStr(v["reason"])),
    };
  },
  card_transactions: (v): CardTransactionsCard => ({
    kind: "card_transactions",
    ...opt("query", optStr(v["query"])),
    items: list(v["items"], readCardTxn),
  }),
  savings: (v): SavingsCard => {
    const a = v["autosave"];
    const autosave = isObj(a)
      ? {
          amountKobo: num(a["amountKobo"]),
          frequency: oneOf(a["frequency"], ["daily", "weekly", "monthly"] as const, "monthly"),
          active: a["active"] === true,
        }
      : undefined;
    return {
      kind: "savings",
      totalKobo: num(v["totalKobo"]),
      plans: list(v["plans"], readSavingsPlan),
      ...opt("autosave", autosave),
      ...(v["interestLive"] === true ? { interestLive: true } : {}),
    };
  },
  spending: (v): SpendingCard => ({
    kind: "spending",
    period: oneOf(v["period"], ["week", "month", "last_month"] as const, "month"),
    label: str(v["label"]),
    totalOutKobo: num(v["totalOutKobo"]),
    totalInKobo: num(v["totalInKobo"]),
    categories: list(v["categories"], (c) => ({
      name: str(c["name"]) || "Other",
      amountKobo: num(c["amountKobo"]),
      count: num(c["count"]),
    })),
    topRecipients: list(v["topRecipients"], (r) => ({
      name: str(r["name"]) || "Someone",
      amountKobo: num(r["amountKobo"]),
    })),
  }),
  budgets: (v): BudgetsCard => ({
    kind: "budgets",
    items: list(v["items"], (b) => {
      const category = str(b["category"]);
      return category
        ? { category, limitKobo: num(b["limitKobo"]), spentKobo: num(b["spentKobo"]) }
        : null;
    }),
  }),
  scheduled: (v): ScheduledCard => ({
    kind: "scheduled",
    items: list(v["items"], readScheduledItem),
  }),
  statement: (v): StatementCard => ({
    kind: "statement",
    from: str(v["from"]),
    to: str(v["to"]),
    openingKobo: num(v["openingKobo"]),
    closingKobo: num(v["closingKobo"]),
    totalInKobo: num(v["totalInKobo"]),
    totalOutKobo: num(v["totalOutKobo"]),
    count: num(v["count"]),
  }),
  payees: (v): PayeesCard => ({
    kind: "payees",
    items: list(v["items"], (p) => ({
      id: str(p["id"]),
      name: str(p["name"]) || "Saved recipient",
      accountNumberMasked: str(p["accountNumberMasked"]),
      bankName: str(p["bankName"]),
    })),
  }),
  payment_request: (v): RequestCard => {
    const s = v["split"];
    const split = isObj(s)
      ? { totalKobo: num(s["totalKobo"]), people: Math.max(1, num(s["people"], 1)) }
      : undefined;
    return {
      kind: "payment_request",
      requests: list(v["requests"], readPaymentRequest),
      ...opt("split", split),
    };
  },
  referral: (v): ReferralCard => ({
    kind: "referral",
    code: str(v["code"]),
    shareLink: str(v["shareLink"]),
    invited: num(v["invited"]),
    qualified: num(v["qualified"]),
    balanceKobo: num(v["balanceKobo"]),
    minWithdrawKobo: num(v["minWithdrawKobo"]),
    rewardKobo: num(v["rewardKobo"]),
  }),
  support: (v): SupportCard => ({ kind: "support", thread: readSupportThread(v["thread"]) }),
  crypto: (v): CryptoCard => {
    const pairs = Array.isArray(v["pairs"])
      ? list(v["pairs"], (p) => {
          const pair = str(p["pair"]);
          return pair ? { pair, token: str(p["token"]), network: str(p["network"]) } : null;
        })
      : undefined;
    const deposit = readCryptoDeposit(v["deposit"]) ?? undefined;
    return {
      kind: "crypto",
      ...opt("home", readCryptoHomeAsk(v["home"])),
      ...opt("pairs", pairs),
      ...opt("deposit", deposit),
      ...opt("needsNin", v["needsNin"] === true ? true : undefined),
    };
  },
  insight: (v): InsightCard | null => {
    const lines = strings(v["lines"]);
    const title = str(v["title"]);
    if (!lines.length && !title) return null;
    const chips = Array.isArray(v["chips"]) ? strings(v["chips"]) : undefined;
    return {
      kind: "insight",
      title: title || "Your day at a glance",
      lines,
      ...opt("chips", chips),
    };
  },
  limits: (v): LimitsCard => {
    const tier = v["tier"];
    const perTransfer = v["perTransferKobo"];
    return {
      kind: "limits",
      tier: typeof tier === "number" ? `Tier ${tier}` : str(tier) || "Your account",
      // null is the server's "no cap"; a missing figure shows as ₦— (never "No cap").
      perTransferKobo: perTransfer === null ? null : num(perTransfer, Number.NaN),
      ...opt("upgradeHint", optStr(v["upgradeHint"])),
      ...(isObj(v["next"])
        ? {
            next: {
              tier: str(v["next"]["tier"]) || "Next tier",
              perTransferKobo:
                v["next"]["perTransferKobo"] === null
                  ? null
                  : num(v["next"]["perTransferKobo"], Number.NaN),
              needs: Array.isArray(v["next"]["needs"])
                ? v["next"]["needs"].filter((x): x is string => typeof x === "string").slice(0, 6)
                : [],
            },
          }
        : {}),
      ...(v["upgradePending"] === true ? { upgradePending: true } : {}),
    };
  },
};

export const CARD_KINDS = Object.keys(READERS) as CardKind[];

/**
 * One card from the server, or null when this app version can't draw it
 * (unknown kind, or not an object). Never throws.
 */
export function normalizeCard(value: unknown, kind?: CardKind): Card | null {
  if (!isObj(value)) return null;
  const k = (kind ?? value["kind"]) as CardKind;
  const read = READERS[k] as Reader<CardKind> | undefined;
  if (!read) return null;
  try {
    return read(value);
  } catch {
    return null;
  }
}

/**
 * A card data endpoint's body: the card may come at the top level
 * (`{ok, kind, ...}`) or wrapped (`{ok, card: {...}}`). Either way the
 * result is a drawable card of the requested kind.
 */
export function cardFromBody<K extends CardKind>(
  body: unknown,
  kind: K,
): Extract<Card, { kind: K }> {
  const source =
    isObj(body) && isObj(body["card"]) && kind !== "virtual_card" ? body["card"] : body;
  const card = normalizeCard(isObj(source) ? source : {}, kind);
  return (card ?? normalizeCard({}, kind)) as Extract<Card, { kind: K }>;
}
