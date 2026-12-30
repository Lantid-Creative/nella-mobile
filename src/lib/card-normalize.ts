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
  AccountAsk,
  ActionItem,
  ActionsCard,
  AppScreen,
  BalanceCard,
  BudgetsCard,
  Card,
  CardCheck,
  CardKind,
  FailureAction,
  FailureCard,
  CardIssueState,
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
    // The bank could not give the balance: said as null (or balanceKnown false), never as 0.
    ...(v["balanceKobo"] === null || v["balanceKnown"] === false ? { balanceKnown: false } : {}),
    design: str(v["design"]) || "nella",
    currency: "NGN",
  };
}

const ISSUE_STATES = ["creating", "confirming", "with_team", "finishing"] as const;

/**
 * A creation still running, being confirmed, with the team or being finished
 * (server: GET /card `issue`). A state this build does not know is read as
 * "confirming": the safe reading, because it never offers another approval.
 */
export function readCardIssueState(v: unknown): CardIssueState | undefined {
  if (!isObj(v)) return undefined;
  const raw = str(v["state"]);
  if (!raw) return undefined;
  const state = oneOf(raw === "in_progress" ? "creating" : raw, ISSUE_STATES, "confirming");
  return {
    state,
    ...opt("message", optStr(v["message"])?.slice(0, 400)),
    ...opt("caseRef", optStr(v["caseRef"])?.slice(0, 24)),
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
    ...(v["declined"] === true ? { declined: true } : {}),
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
    ...opt("caseRef", /^NS-\d{1,12}$/.test(str(v["caseRef"])) ? str(v["caseRef"]) : undefined),
    ...opt(
      "caseStatus",
      CASE_STATUS.find((s) => s === v["caseStatus"]),
    ),
    ...opt("hours", readSupportHours(v["hours"])),
    ...opt(
      "awaiting",
      (["team", "you"] as const).find((s) => s === v["awaiting"]),
    ),
    ...opt("replyBy", Number.isNaN(Date.parse(str(v["replyBy"]))) ? undefined : str(v["replyBy"])),
    ...opt("replyByLabel", optStr(v["replyByLabel"])?.slice(0, 40)),
    messages: list(v["messages"], readSupportMessage),
  };
}

const CASE_STATUS = ["open", "waiting_on_you", "resolved"] as const;

function readSupportHours(v: unknown): SupportThread["hours"] {
  if (!isObj(v)) return undefined;
  const window = str(v["window"]).slice(0, 60);
  const promise = str(v["promise"]).slice(0, 200);
  if (!window && !promise) return undefined;
  return { window, replyHours: num(v["replyHours"]), staffed: v["staffed"] === true, promise };
}

// ---------------------------------------------------------------------------
// Tappable actions and failures (docs/app-v2-contract.md, 29 Dec 2026)

const SCREENS: readonly AppScreen[] = [
  "savings",
  "card",
  "email",
  "limits",
  "upgrade",
  "app_lock",
  "security",
  "alerts",
  "language",
  "support",
  "account",
  "activity",
];

/** A screen this build knows, or undefined (the action then falls back to its text). */
export function readScreen(v: unknown): AppScreen | undefined {
  return SCREENS.includes(v as AppScreen) ? (v as AppScreen) : undefined;
}

function readActionItem(v: Obj): ActionItem | null {
  const label = str(v["label"]).trim().slice(0, 40);
  const say = str(v["say"]).trim().slice(0, 120);
  // Nothing to tap, or nothing it would do: dropped.
  if (!label || !say) return null;
  return {
    label,
    say,
    ...opt("open", readScreen(v["open"])),
    ...opt("hint", optStr(v["hint"])?.slice(0, 80)),
    ...opt("icon", optStr(v["icon"])?.slice(0, 20)),
  };
}

function readFailureAction(v: unknown): FailureAction {
  if (!isObj(v)) return { kind: "none" };
  const label = str(v["label"]).trim().slice(0, 60);
  const say = str(v["say"]).trim().slice(0, 120);
  const open = readScreen(v["open"]);
  if (v["kind"] === "retry" && label && say) return { kind: "retry", label, say };
  if (v["kind"] === "fixing" && label) return { kind: "fixing", label };
  if (v["kind"] === "open" && label && say)
    // A screen this build does not know: the same button sends the text instead.
    return open ? { kind: "open", label, open, say } : { kind: "retry", label, say };
  return { kind: "none" };
}

function readCardCheck(v: Obj): CardCheck | null {
  const label = str(v["label"]).trim().slice(0, 80);
  if (!label) return null;
  return {
    key: oneOf(v["key"], ["identity", "balance", "one_card"] as const, "identity"),
    label,
    ok: v["ok"] === true,
    ...opt("hint", optStr(v["hint"])?.slice(0, 240)),
    ...opt("open", readScreen(v["open"])),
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
      ...(Array.isArray(v["checks"]) && v["checks"].length
        ? { checks: list(v["checks"], readCardCheck) }
        : {}),
      ...opt("issue", readCardIssueState(v["issue"])),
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
  budgets: (v): BudgetsCard => {
    const categories = list(v["categories"], (c) => {
      const key = str(c["key"]);
      const label = str(c["label"]);
      return key && label ? { key, label } : null;
    });
    return {
      kind: "budgets",
      items: list(v["items"], (b) => {
        const category = str(b["category"]);
        const key = str(b["key"]);
        return category
          ? {
              ...(key ? { key } : {}),
              category,
              limitKobo: num(b["limitKobo"]),
              spentKobo: num(b["spentKobo"]),
            }
          : null;
      }),
      ...(categories.length ? { categories } : {}),
    };
  },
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
  actions: (v): ActionsCard | null => {
    const items = list(v["items"], readActionItem).slice(0, 8);
    if (!items.length) return null;
    return {
      kind: "actions",
      title: str(v["title"]).slice(0, 120),
      reason: oneOf(v["reason"], ["not_understood", "unavailable", "guide"] as const, "guide"),
      items,
    };
  },
  failure: (v): FailureCard | null => {
    const what = str(v["what"]).trim().slice(0, 600);
    if (!what) return null;
    const caseRef = str(v["caseRef"]);
    return {
      kind: "failure",
      title: str(v["title"]).trim().slice(0, 80) || "That did not go through",
      what,
      // Unknown wording from a newer server: never claim money did or did not move.
      money: oneOf(v["money"], ["not_moved", "moved", "checking", "refunded"] as const, "checking"),
      action: readFailureAction(v["action"]),
      ...opt("caseRef", /^NS-\d{1,12}$/.test(caseRef) ? caseRef : undefined),
      ...opt("reference", optStr(v["reference"])?.slice(0, 60)),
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

const ASK_ACTION: Record<string, AccountAsk["action"]> = {
  card_fund: "fund",
  card_withdraw: "withdraw",
  savings_deposit: "deposit",
  savings_withdraw: "withdraw",
  savings_lock: "lock",
};

/**
 * The card or savings shown after "fund my card 5000" / "save 5k": it carries
 * the amount the customer said, so the card's own amount sheet opens with it
 * filled in. `hint` replaces the usual "tap this button" line when that line
 * would be wrong: asking for a card they already have, or to fund, empty or
 * show a card they do not have. Pure; nothing here prices or approves.
 */
export function withAccountAsk<T extends VirtualCardCard | SavingsCard>(
  card: T,
  intent: string,
  amountNaira: number | null,
): { card: T; hint?: string } {
  const action = ASK_ACTION[intent];
  const amount = amountNaira && Number.isFinite(amountNaira) && amountNaira > 0 ? amountNaira : 0;
  if (card.kind === "virtual_card") {
    const has = !!card.card && card.card.status !== "terminated";
    if (intent === "card_issue" && has)
      return { card, hint: "You already have a Nella card. Here it is." };
    if (intent !== "card_issue" && !has)
      return { card, hint: "You don’t have a Nella card yet. You can get one below." };
  }
  return action && amount ? { card: { ...card, ask: { action, amountNaira: amount } } } : { card };
}
