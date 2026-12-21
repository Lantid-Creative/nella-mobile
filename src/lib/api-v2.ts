// App v2 clients (Dec 2026) for the endpoints in docs/app-v2-contract.md.
//
// Everything goes through `apiRequest` in api.ts, so the session refresh,
// device header and error envelope (ApiError) are the same as every other
// call. Money moves only through a quote's `reference` plus an `approval`
// from the approval sheet; nothing here prices or authorises anything.
//
// Card data endpoints may answer with or without the `kind` field; the
// helpers below always hand back a drawable Card.

import * as api from "./api";
import { apiRequest, type BillCategory, type ExecuteResult, type MobileBiller } from "./api";
import type {
  Approval,
  BudgetsCard,
  CardTxn,
  CryptoCard,
  InsightCard,
  LimitsCard,
  PaymentRequest,
  ReceiptLine,
  ReferralCard,
  SavingsCard,
  ScheduledItem,
  SpendingCard,
  StatementCard,
  SupportThread,
  VirtualCardCard,
} from "./cards";

const V1 = "/api/mobile/v1";
/** How long to wait for an execute before treating the answer as lost. */
const EXECUTE_TIMEOUT_MS = 45_000;

function get<T>(path: string): Promise<T> {
  return apiRequest<T>(`${V1}${path}`);
}

function post<T>(path: string, body: unknown = {}, timeoutMs?: number): Promise<T> {
  return apiRequest<T>(`${V1}${path}`, {
    method: "POST",
    body: JSON.stringify(body),
    ...(timeoutMs ? { timeoutMs } : {}),
  });
}

function put<T>(path: string, body: unknown): Promise<T> {
  return apiRequest<T>(`${V1}${path}`, { method: "PUT", body: JSON.stringify(body) });
}

const qs = (params: Record<string, string | undefined | null>) => {
  const parts = Object.entries(params)
    .filter((entry): entry is [string, string] => typeof entry[1] === "string" && !!entry[1])
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`);
  return parts.length ? `?${parts.join("&")}` : "";
};

type Kinded<C extends { kind: string }> = Omit<C, "kind"> & { kind?: C["kind"] };

function withKind<C extends { kind: string }>(kind: C["kind"], value: Kinded<C>): C {
  return { ...value, kind } as unknown as C;
}

// ---------------------------------------------------------------------------
// Shared result shapes

/** A business refusal that is not a transport error (HTTP 200). */
export interface Refusal {
  ok: false;
  code?: string;
  message: string;
}

export interface Quote {
  ok?: true;
  reference: string;
  /** Plain words, or rows, describing what will happen. */
  summary: string | { label: string; value: string }[];
  totalKobo?: number;
  amountKobo?: number;
  feeKobo?: number;
  interestKobo?: number;
  maturesAt?: string;
  expiresIn?: number;
}

export type QuoteResult = Quote | Refusal;

export interface SimpleResult {
  ok: boolean;
  message?: string;
  code?: string;
}

export type { ExecuteResult };

export function isRefusal(value: unknown): value is Refusal {
  return !!value && typeof value === "object" && (value as { ok?: unknown }).ok === false;
}

// ---------------------------------------------------------------------------
// Payees

export interface Payee {
  id: string;
  name: string;
  accountNumberMasked: string;
  bankName: string;
}

export function createPayee(input: {
  name: string;
  accountNumber: string;
  bankCode: string;
}): Promise<SimpleResult & { payee?: Payee }> {
  return post("/beneficiaries", input);
}

export function renamePayee(id: string, name: string): Promise<SimpleResult> {
  return post("/beneficiaries/rename", { id, name });
}

export function deletePayee(id: string): Promise<SimpleResult> {
  return post("/beneficiaries/delete", { id });
}

// ---------------------------------------------------------------------------
// History, statements, spending, budgets

export interface HistoryPage {
  items: ReceiptLine[];
  nextCursor?: string | null;
  title?: string;
  totalKobo?: number;
}

/** Search payments in plain words ("transfers to Ada last week"). */
export async function searchHistory(q: string, cursor?: string | null): Promise<HistoryPage> {
  const res = await get<Partial<HistoryPage>>(`/history${qs({ q, cursor })}`);
  return { ...res, items: Array.isArray(res.items) ? res.items : [] };
}

export async function statement(from: string, to: string): Promise<StatementCard> {
  return withKind("statement", await get<Kinded<StatementCard>>(`/statement${qs({ from, to })}`));
}

export const statementPdfPath = (from: string, to: string) =>
  `${V1}/statement.pdf${qs({ from, to })}`;

type BlobFetcher = (path: string, init?: RequestInit) => Promise<Blob>;

/**
 * The statement as a PDF. Needs a binary-capable authenticated fetch from
 * api.ts (`apiBlob`); without one the caller falls back to sharing text.
 */
export async function statementPdf(from: string, to: string): Promise<Blob> {
  const fetcher: BlobFetcher | undefined = api.apiBlob;
  if (typeof fetcher !== "function") {
    throw new api.ApiError(0, "pdf_unavailable", "PDF download isn’t available in this version.");
  }
  return fetcher(statementPdfPath(from, to));
}

export async function spending(period: SpendingCard["period"]): Promise<SpendingCard> {
  return withKind("spending", await get<Kinded<SpendingCard>>(`/spending${qs({ period })}`));
}

export function categorise(reference: string, category: string): Promise<SimpleResult> {
  return post("/spending/categorise", { reference, category });
}

export async function budgets(): Promise<BudgetsCard> {
  const res = await get<Kinded<BudgetsCard>>("/budgets");
  return withKind<BudgetsCard>("budgets", {
    ...res,
    items: Array.isArray(res.items) ? res.items : [],
  });
}

export function setBudget(category: string, limitNaira: number): Promise<SimpleResult> {
  return post("/budgets", { category, limitNaira });
}

export function deleteBudget(category: string): Promise<SimpleResult> {
  return post("/budgets/delete", { category });
}

export async function insightToday(): Promise<InsightCard | null> {
  const res = await get<Kinded<InsightCard> | { card?: Kinded<InsightCard> | null } | null>(
    "/insights/today",
  );
  if (!res) return null;
  const card = "card" in res ? res.card : "title" in res ? res : null;
  return card ? withKind<InsightCard>("insight", card) : null;
}

export async function limits(): Promise<LimitsCard> {
  return withKind<LimitsCard>("limits", await get<Kinded<LimitsCard>>("/limits"));
}

// ---------------------------------------------------------------------------
// Referrals

export async function referrals(): Promise<ReferralCard> {
  return withKind<ReferralCard>("referral", await get<Kinded<ReferralCard>>("/referrals"));
}

export function withdrawReferral(): Promise<SimpleResult> {
  return post("/referrals/withdraw", {}, EXECUTE_TIMEOUT_MS);
}

// ---------------------------------------------------------------------------
// Support

export async function supportThread(): Promise<SupportThread | null> {
  const res = await get<{ thread?: SupportThread | null }>("/support/thread");
  return res.thread ?? null;
}

export async function sendSupportMessage(input: {
  text: string;
  reference?: string;
  category?: string;
}): Promise<SupportThread | null> {
  const res = await post<{ thread?: SupportThread | null }>("/support/messages", input);
  return res.thread ?? null;
}

// ---------------------------------------------------------------------------
// Virtual card

export interface CardSecrets {
  pan: string;
  cvv: string;
  expiry: string;
  pin?: string;
  holder: string;
  hideAfterSec: number;
}

export interface CardDesign {
  style: string;
  name: string;
  /** Optional gradient stops from the server; the app has its own for known styles. */
  colors?: string[];
}

export async function getCard(): Promise<VirtualCardCard> {
  const res = await get<Kinded<VirtualCardCard>>("/card");
  return withKind<VirtualCardCard>("virtual_card", { ...res, card: res.card ?? null });
}

export function cardIssueQuote(): Promise<QuoteResult> {
  return post("/card/issue/quote");
}

export function cardIssueExecute(reference: string, approval: Approval): Promise<ExecuteResult> {
  return post("/card/issue/execute", { reference, approval }, EXECUTE_TIMEOUT_MS);
}

/** The full card details. Keep them in component state only; never log or post them. */
export function revealCard(approval: Approval): Promise<CardSecrets | Refusal> {
  return post("/card/reveal", { approval });
}

export function cardFundQuote(amountNaira: number): Promise<QuoteResult> {
  return post("/card/fund/quote", { amountNaira });
}

export function cardFundExecute(reference: string, approval: Approval): Promise<ExecuteResult> {
  return post("/card/fund/execute", { reference, approval }, EXECUTE_TIMEOUT_MS);
}

export function cardWithdrawQuote(amountNaira: number): Promise<QuoteResult> {
  return post("/card/withdraw/quote", { amountNaira });
}

export function cardWithdrawExecute(reference: string, approval: Approval): Promise<ExecuteResult> {
  return post("/card/withdraw/execute", { reference, approval }, EXECUTE_TIMEOUT_MS);
}

export function freezeCard(
  frozen: boolean,
  reason?: string,
): Promise<SimpleResult & { status?: "active" | "frozen" }> {
  return post("/card/freeze", reason ? { frozen, reason } : { frozen });
}

export async function cardDesigns(): Promise<CardDesign[]> {
  const res = await get<{ designs?: CardDesign[] } | CardDesign[]>("/card/designs");
  const list = Array.isArray(res) ? res : res.designs;
  return Array.isArray(list) ? list : [];
}

export function setCardDesign(style: string): Promise<SimpleResult> {
  return post("/card/design", { style });
}

export async function cardTransactions(q?: string): Promise<CardTxn[]> {
  const res = await get<{ items?: CardTxn[] }>(`/card/transactions${qs({ q })}`);
  return Array.isArray(res.items) ? res.items : [];
}

/** Close the card for good. PIN only: biometric is refused for this. */
export function terminateCard(
  approval: Approval,
): Promise<SimpleResult & { refundedKobo?: number }> {
  return post("/card/terminate", { confirm: true, approval }, EXECUTE_TIMEOUT_MS);
}

// ---------------------------------------------------------------------------
// Savings

export interface SavingsProduct {
  id: string;
  name: string;
  kind: "anytime" | "locked" | "goal";
  ratePct?: number;
  days?: number;
  minNaira?: number;
}

export async function getSavings(): Promise<SavingsCard> {
  const res = await get<Kinded<SavingsCard>>("/savings");
  return withKind<SavingsCard>("savings", {
    ...res,
    plans: Array.isArray(res.plans) ? res.plans : [],
  });
}

export async function savingsProducts(): Promise<SavingsProduct[]> {
  const res = await get<{ products?: SavingsProduct[] } | SavingsProduct[]>("/savings/products");
  const list = Array.isArray(res) ? res : res.products;
  return Array.isArray(list) ? list : [];
}

export function savingsQuote(input: {
  action: "deposit" | "withdraw" | "lock";
  amountNaira: number;
  product?: string;
  days?: number;
}): Promise<QuoteResult> {
  return post("/savings/quote", input);
}

export function savingsExecute(reference: string, approval: Approval): Promise<ExecuteResult> {
  return post("/savings/execute", { reference, approval }, EXECUTE_TIMEOUT_MS);
}

export function createGoal(name: string, targetNaira: number): Promise<SimpleResult> {
  return post("/savings/goals", { name, targetNaira });
}

export function deleteGoal(id: string): Promise<SimpleResult> {
  return post("/savings/goals/delete", { id });
}

export function setAutosave(input: {
  amountNaira: number;
  frequency: "daily" | "weekly" | "monthly";
  active: boolean;
}): Promise<SimpleResult> {
  return post("/savings/autosave", input);
}

// ---------------------------------------------------------------------------
// Crypto

export type CryptoPair = NonNullable<CryptoCard["pairs"]>[number];
export type CryptoDeposit = NonNullable<CryptoCard["deposit"]>;

export async function cryptoPairs(): Promise<{ pairs: CryptoPair[]; needsNin?: boolean }> {
  const res = await get<{ pairs?: CryptoPair[]; needsNin?: boolean }>("/crypto/pairs");
  return { ...res, pairs: Array.isArray(res.pairs) ? res.pairs : [] };
}

export function cryptoDeposit(pair: string): Promise<CryptoDeposit | Refusal> {
  return post("/crypto/deposit", { pair });
}

// ---------------------------------------------------------------------------
// Payment requests, pay links and splits

export async function createRequest(input: {
  amountNaira: number;
  note: string;
  payers?: string[];
}): Promise<PaymentRequest[]> {
  const res = await post<{ requests?: PaymentRequest[] }>("/requests", input);
  return Array.isArray(res.requests) ? res.requests : [];
}

export async function listRequests(): Promise<PaymentRequest[]> {
  const res = await get<{ requests?: PaymentRequest[] }>("/requests");
  return Array.isArray(res.requests) ? res.requests : [];
}

export function cancelRequest(id: string): Promise<SimpleResult> {
  return post("/requests/cancel", { id });
}

export function payRequest(code: string, approval: Approval): Promise<ExecuteResult> {
  return post("/requests/pay", { code, approval }, EXECUTE_TIMEOUT_MS);
}

// ---------------------------------------------------------------------------
// Scheduled and recurring transfers

export async function listScheduled(): Promise<ScheduledItem[]> {
  const res = await get<{ items?: ScheduledItem[] }>("/scheduled");
  return Array.isArray(res.items) ? res.items : [];
}

export function cancelScheduled(id: string): Promise<SimpleResult> {
  return post("/scheduled/cancel", { id });
}

// ---------------------------------------------------------------------------
// Bills: the wider category list (api.ts keeps the original four).

export type BillCategoryV2 = BillCategory | "betting" | "internet" | "education";

export async function billBillersV2(category: BillCategoryV2): Promise<MobileBiller[]> {
  const res = await get<{ billers?: MobileBiller[] }>(`/bills/billers${qs({ category })}`);
  return Array.isArray(res.billers) ? res.billers : [];
}

// ---------------------------------------------------------------------------
// Profile

export async function profileEmail(): Promise<string | null> {
  const res = await get<{ email?: string | null }>("/profile/email");
  return res.email ?? null;
}

export function setProfileEmail(email: string | null): Promise<SimpleResult> {
  return put("/profile/email", { email });
}
