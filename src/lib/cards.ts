// Chat cards (app v2, Dec 2026).
//
// Nella answers with cards, not paragraphs. The server sends a card's data;
// the app decides how to draw it (src/components/cards). This file is the
// shared shape: the server keeps a copy in nella/src/lib/app-cards.ts and the
// endpoints are listed in nella/docs/app-v2-contract.md.
//
// Amounts are kobo (integers) unless the field name says Naira.
// Cards never carry a full card number, CVV, PIN or someone else's full
// account number, so a card may be saved in the transcript; the virtual
// card's secret details are fetched on demand and never stored.

import { normalizeCard } from "./card-normalize";

export type Approval =
  { pin: string } | { biometric: { keyId: string; challenge: string; proof: string } };

export type ApprovalPurpose =
  | "transfer"
  | "bill"
  | "card_issue"
  | "card_fund"
  | "card_withdraw"
  | "card_reveal"
  | "card_terminate"
  | "savings"
  | "request_pay";

export interface BalanceCard {
  kind: "balance";
  balanceKobo: number;
  savingsKobo?: number;
  accountNumber: string;
  bankName: string;
  accountName: string;
}

export interface ReceiptLine {
  reference: string;
  at: string; // ISO
  direction: "in" | "out";
  amountKobo: number;
  feeKobo?: number;
  counterparty: string;
  bankName?: string;
  narration?: string;
  status: "success" | "pending" | "failed" | "reversed";
  kind?: "transfer" | "bill" | "card" | "savings" | "nella";
}

export interface ReceiptCard {
  kind: "receipt";
  receipt: ReceiptLine & { token?: string; units?: string };
}

export interface ReceiptsCard {
  kind: "receipts";
  title: string;
  query?: string;
  items: ReceiptLine[];
  totalKobo?: number;
}

export interface VirtualCardInfo {
  id: string;
  last4: string;
  expiry: string; // MM/YY
  brand: string; // e.g. "Mastercard"
  holder: string;
  status: "active" | "frozen" | "terminated" | "pending";
  balanceKobo: number;
  design: string;
  currency: "NGN";
}

export interface VirtualCardCard {
  kind: "virtual_card";
  card: VirtualCardInfo | null;
  price?: { feeKobo: number; bankFeeKobo: number; totalKobo: number };
  eligible: boolean;
  reason?: string; // why not eligible, in plain words
}

export interface CardTxn {
  id: string;
  at: string;
  merchant: string;
  amountKobo: number;
  direction: "debit" | "credit";
  status: string;
}

export interface CardTransactionsCard {
  kind: "card_transactions";
  query?: string;
  items: CardTxn[];
}

export interface SavingsPlan {
  id: string;
  product: string; // "Anytime", "Locked 180 days", goal name…
  kind: "anytime" | "locked" | "goal";
  balanceKobo: number;
  interestKobo: number;
  ratePct?: number;
  maturesAt?: string;
  targetKobo?: number;
}

export interface SavingsCard {
  kind: "savings";
  totalKobo: number;
  plans: SavingsPlan[];
  autosave?: { amountKobo: number; frequency: "daily" | "weekly" | "monthly"; active: boolean };
  /** The server says interest is switched on. Until then no rate or "earn more" copy is shown. */
  interestLive?: boolean;
}

export interface SpendingCategory {
  name: string;
  amountKobo: number;
  count: number;
}

export interface SpendingCard {
  kind: "spending";
  period: "week" | "month" | "last_month";
  label: string; // "December so far"
  totalOutKobo: number;
  totalInKobo: number;
  categories: SpendingCategory[];
  topRecipients: { name: string; amountKobo: number }[];
}

export interface BudgetsCard {
  kind: "budgets";
  items: { category: string; limitKobo: number; spentKobo: number }[];
}

export interface ScheduledItem {
  id: string;
  at: string;
  amountKobo: number;
  recipient: string;
  bankName?: string;
  repeat?: "weekly" | "monthly";
  status: "scheduled" | "sent" | "failed" | "cancelled";
}

export interface ScheduledCard {
  kind: "scheduled";
  items: ScheduledItem[];
}

export interface StatementCard {
  kind: "statement";
  from: string;
  to: string;
  openingKobo: number;
  closingKobo: number;
  totalInKobo: number;
  totalOutKobo: number;
  count: number;
}

export interface PayeesCard {
  kind: "payees";
  items: { id: string; name: string; accountNumberMasked: string; bankName: string }[];
}

export interface PaymentRequest {
  id: string;
  code: string;
  amountKobo: number;
  note: string;
  link: string;
  payerPhone?: string;
  payerName?: string;
  status: "open" | "paid" | "cancelled" | "expired";
  createdAt: string;
  paidAt?: string;
}

export interface RequestCard {
  kind: "payment_request";
  requests: PaymentRequest[];
  split?: { totalKobo: number; people: number };
}

export interface ReferralCard {
  kind: "referral";
  code: string;
  shareLink: string;
  invited: number;
  qualified: number;
  balanceKobo: number;
  minWithdrawKobo: number;
  rewardKobo: number;
}

export interface SupportMessage {
  id: string;
  at: string;
  from: "customer" | "staff" | "nella";
  text: string;
}

export interface SupportThread {
  id: string;
  status: "open" | "pending" | "resolved";
  category?: string;
  reference?: string;
  messages: SupportMessage[];
}

export interface SupportCard {
  kind: "support";
  thread: SupportThread | null;
}

/** What the crypto home opens on, from the customer's words ("buy usdt 20k"). */
export interface CryptoHomeAsk {
  action?: "buy" | "sell" | "send" | "receive";
  nairaKobo?: number;
  tokens?: number;
  all?: boolean;
  address?: string;
}

export interface CryptoCard {
  kind: "crypto";
  /** Buying/selling is open: draw the crypto home (GET /crypto/home). Absent = deposits only. */
  home?: CryptoHomeAsk;
  pairs?: { pair: string; token: string; network: string }[];
  deposit?: {
    address: string;
    network: string;
    token: string;
    memo?: string;
    minimum: string;
    rate?: string;
  };
  needsNin?: boolean;
}

export interface InsightCard {
  kind: "insight";
  title: string;
  lines: string[];
  chips?: string[];
}

export interface LimitsCard {
  kind: "limits";
  tier: string;
  perTransferKobo: number | null; // null = no cap
  upgradeHint?: string;
  /** The next tier: what it allows and needs (server tier-upgrade.ts). */
  next?: { tier: string; perTransferKobo: number | null; needs: string[] };
  /** Documents are with the team for review. */
  upgradePending?: boolean;
}

export type Card =
  | BalanceCard
  | ReceiptCard
  | ReceiptsCard
  | VirtualCardCard
  | CardTransactionsCard
  | SavingsCard
  | SpendingCard
  | BudgetsCard
  | ScheduledCard
  | StatementCard
  | PayeesCard
  | RequestCard
  | ReferralCard
  | SupportCard
  | CryptoCard
  | InsightCard
  | LimitsCard;

export type CardKind = Card["kind"];

export type IntentName =
  | "transfer"
  | "nella_transfer"
  | "airtime"
  | "data"
  | "bill"
  | "schedule"
  | "request_money"
  | "split"
  | "card_issue"
  | "card_fund"
  | "card_withdraw"
  | "card_reveal"
  | "savings_deposit"
  | "savings_withdraw"
  | "savings_lock"
  | "support"
  | "none";

export interface ConverseIntent {
  name: IntentName;
  slots: Record<string, string | number | null>;
  missing: string[];
  confidence: number;
}

export interface ConverseResult {
  reply: string;
  cards: Card[];
  chips: string[];
  intent?: ConverseIntent;
}

export interface InboxItem {
  id: string;
  at: string;
  text: string;
  cards?: Card[];
  chips?: string[];
}

/**
 * Drop anything the server sent that this app version can't draw, and read
 * the rest tolerantly (missing lists, null numbers, unknown statuses; see
 * card-normalize.ts) so a card with odd data still draws instead of crashing
 * the chat.
 */
export function knownCards(value: unknown): Card[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((c) => {
    const card = normalizeCard(c);
    return card ? [card] : [];
  });
}

/** What a card can ask of the chat it sits in (implemented in routes/chat.tsx). */
export interface CardContext {
  /** Send text as if the customer typed it. */
  say: (text: string) => void;
  /** Post a Nella message (with optional cards) into the thread. */
  post: (text: string, cards?: Card[]) => void;
  /**
   * Ask for approval in the approval sheet: biometric when allowed and
   * enrolled, else the 4-digit PIN. Resolves null if the customer cancels.
   */
  approve: (req: {
    purpose: ApprovalPurpose;
    reference: string;
    amountKobo?: number;
    title: string;
    lines: { label: string; value: string }[];
    pinOnly?: boolean;
  }) => Promise<Approval | null>;
}
