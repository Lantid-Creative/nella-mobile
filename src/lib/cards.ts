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
  /** Unfreezing a card: PIN only, sent as `pin` to /card/freeze (31 Dec 2026). */
  | "card_unfreeze"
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
  /** False when the bank could not give the balance just now: show "unavailable", never ₦0. */
  balanceKnown?: boolean;
  design: string;
  currency: "NGN";
}

/** Where a card creation stands when it is neither done nor plainly refused (server: GET /card `issue`). */
export interface CardIssueState {
  /**
   * creating: being made right now, re-read the card. confirming: the bank
   * gave no clear answer, the team is checking. with_team: refused more than
   * once, a case is open. finishing: made at the bank, setup unfinished (the
   * card is there with status "pending"). None of them offers "Get my card".
   */
  state: "creating" | "confirming" | "with_team" | "finishing";
  message?: string;
  caseRef?: string;
}

export interface VirtualCardCard {
  kind: "virtual_card";
  card: VirtualCardInfo | null;
  price?: { feeKobo: number; bankFeeKobo: number; totalKobo: number };
  eligible: boolean;
  reason?: string; // why not eligible, in plain words
  /** What a new card needs and where the customer stands, shown before the approval step. */
  checks?: CardCheck[];
  /** A creation that is still being confirmed, finished or looked at by the team. */
  issue?: CardIssueState;
  /** What the customer asked for in words ("fund my card 5000"): set by the chat, never by the server. */
  ask?: AccountAsk;
}

/** An amount the customer already said, so the card's sheet opens with it filled in. */
export interface AccountAsk {
  action: "fund" | "withdraw" | "deposit" | "lock";
  amountNaira: number;
}

export interface CardCheck {
  key: "identity" | "balance" | "one_card";
  label: string;
  ok: boolean;
  /** What to do about it when it is not met. */
  hint?: string;
  /** A screen that fixes it. */
  open?: AppScreen;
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
  /** What the customer asked for in words ("save 5k"): set by the chat, never by the server. */
  ask?: AccountAsk;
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
  /** `key` is the server's category key ("home"); `category` its label. */
  items: { key?: string; category: string; limitKobo: number; spentKobo: number }[];
  /** Every category a budget can be set for, from the server (the picker). */
  categories?: { key: string; label: string }[];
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
  /** Cancelled because the person asked turned it down. */
  declined?: boolean;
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

/** When the support team answers, as the server has it. */
export interface SupportHoursInfo {
  /** "Mon–Sat, 8am–8pm" (Nigerian time). */
  window: string;
  replyHours: number;
  /** The team is at work right now. */
  staffed: boolean;
  /** "We reply within 2 hours (Mon–Sat, 8am–8pm)." */
  promise: string;
}

export interface SupportThread {
  id: string;
  status: "open" | "pending" | "resolved";
  category?: string;
  reference?: string;
  /** The support case number the customer can quote ("NS-10042"). */
  caseRef?: string;
  /** Where that case stands. */
  caseStatus?: "open" | "waiting_on_you" | "resolved";
  hours?: SupportHoursInfo;
  /** "team" = the customer's last message is received and waits for a person; "you" = the team answered last. */
  awaiting?: "team" | "you";
  /** By when the team should have answered (ISO), and the same in words ("10am tomorrow"). */
  replyBy?: string;
  replyByLabel?: string;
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

/** A screen of the app a card or a chip can open (docs/app-v2-contract.md). */
export type AppScreen =
  | "savings"
  | "card"
  | "email"
  | "limits"
  | "upgrade"
  | "app_lock"
  | "security"
  | "alerts"
  | "language"
  | "support"
  | "account"
  | "activity";

/** One tappable action: `say` is sent as if typed; `open` goes straight to a screen. */
export interface ActionItem {
  label: string;
  say: string;
  open?: AppScreen;
  hint?: string;
  icon?: string;
}

/**
 * Tappable next steps instead of a bare text reply: Nella did not understand,
 * the assistant is down, or the answer to "how do I …" is a screen.
 */
export interface ActionsCard {
  kind: "actions";
  title: string;
  reason: "not_understood" | "unavailable" | "guide";
  items: ActionItem[];
}

export type FailureAction =
  | { kind: "retry"; label: string; say: string }
  | { kind: "fixing"; label: string }
  | { kind: "open"; label: string; open: AppScreen; say: string }
  | { kind: "none" };

/** What went wrong, whether money moved, and one thing to do. */
export interface FailureCard {
  kind: "failure";
  title: string;
  what: string;
  /** returning: the biller said no after the money left, and it is on its way back. */
  money: "not_moved" | "moved" | "checking" | "returning" | "refunded";
  action: FailureAction;
  /** The support case opened for it ("NS-10042"), when there is one. */
  caseRef?: string;
  reference?: string;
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
  | LimitsCard
  | ActionsCard
  | FailureCard;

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

/** How a message was entered: sent to /converse so a tap is never read as a rephrase. */
export type SendVia = "typed" | "chip" | "card" | "voice";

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
  /** Send text as if the customer typed it. A card's button passes "card" so it is known as a tap. */
  say: (text: string, via?: SendVia) => void;
  /** Post a Nella message (with optional cards) into the thread. */
  post: (text: string, cards?: Card[]) => void;
  /**
   * Go straight to a screen (Savings, Email settings, Support…). False when
   * this chat cannot open it — the caller then sends the action's text instead.
   */
  open?: (screen: AppScreen) => boolean;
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
    /**
     * Send the approval while the sheet stays open ("Funding your card…"). A
     * wrong PIN comes back as `again`: the sheet shows the words and asks
     * again for the same reference. Anything else closes the sheet.
     */
    run?: (approval: Approval) => Promise<{ again: string; pinOnly?: boolean } | undefined>;
    /** What the sheet says while `run` works. */
    working?: string;
    /** The sheet takes over from one that is already up: no second slide-in. */
    instant?: boolean;
  }) => Promise<Approval | null>;
  /**
   * Money moved (or may have): read the wallet balance in the header again.
   * Optional: `balanceChanged()` (money-requests.ts) does the same by event.
   */
  moneyMoved?: () => void;
}
