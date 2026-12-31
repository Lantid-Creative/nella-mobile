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
import {
  cardFromBody,
  isObj,
  list,
  normalizeCard,
  num,
  readCardTxn,
  readCryptoDeposit,
  readPaymentRequest,
  readReceiptLine,
  readScheduledItem,
  readSupportThread,
  str,
} from "./card-normalize";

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

// Every card body goes through card-normalize: the server wraps some cards
// as {ok, card:{...}} and sends others at the top level, and a missing list or
// null number must never reach a component that draws it.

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

export async function createPayee(input: {
  name: string;
  accountNumber: string;
  bankCode: string;
}): Promise<SimpleResult & { payee?: Payee }> {
  // The server sends the saved payee's fields flat: {ok, id, name, accountNumberMasked, bankName}.
  const res = await post<SimpleResult & Record<string, unknown>>("/beneficiaries", input);
  const out: SimpleResult & { payee?: Payee } = { ok: res.ok === true };
  if (typeof res.message === "string") out.message = res.message;
  if (typeof res.code === "string") out.code = res.code;
  const source = isObj(res["payee"]) ? res["payee"] : res;
  if (out.ok && str(source["id"])) {
    out.payee = {
      id: str(source["id"]),
      name: str(source["name"]) || "Saved recipient",
      accountNumberMasked: str(source["accountNumberMasked"]),
      bankName: str(source["bankName"]),
    };
  }
  return out;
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
  // The server answers {transactions, ..., card: {kind:"receipts", title, items, totalKobo?}}.
  const res = await get<unknown>(`/history${qs({ q, cursor })}`);
  const body = isObj(res) ? res : {};
  const source = isObj(body["card"]) ? body["card"] : body;
  const page: HistoryPage = { items: list(source["items"], readReceiptLine) };
  const title = str(source["title"]);
  if (title) page.title = title;
  if (typeof source["totalKobo"] === "number") page.totalKobo = num(source["totalKobo"]);
  if (typeof body["nextCursor"] === "string") page.nextCursor = body["nextCursor"];
  return page;
}

/**
 * The payments behind one Spending category (GET /history?category=&period=),
 * from the same server loader as the Spending card, so they add up to it.
 */
export async function categoryPayments(
  category: string,
  period: "week" | "month" | "last_month",
): Promise<HistoryPage> {
  const res = await get<unknown>(`/history${qs({ category, period })}`);
  const body = isObj(res) ? res : {};
  // A server without the category filter answers the plain list: never read
  // that as "no payments in this category".
  if (!isObj(body["card"])) throw new Error("Those payments couldn’t load.");
  const source = body["card"];
  const page: HistoryPage = { items: list(source["items"], readReceiptLine) };
  const title = str(source["title"]);
  if (title) page.title = title;
  return page;
}

export async function statement(from: string, to: string): Promise<StatementCard> {
  return cardFromBody(await get<unknown>(`/statement${qs({ from, to })}`), "statement");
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
  return cardFromBody(await get<unknown>(`/spending${qs({ period })}`), "spending");
}

export function categorise(reference: string, category: string): Promise<SimpleResult> {
  return post("/spending/categorise", { reference, category });
}

export async function budgets(): Promise<BudgetsCard> {
  return cardFromBody(await get<unknown>("/budgets"), "budgets");
}

export function setBudget(category: string, limitNaira: number): Promise<SimpleResult> {
  return post("/budgets", { category, limitNaira });
}

export function deleteBudget(category: string): Promise<SimpleResult> {
  return post("/budgets/delete", { category });
}

export async function insightToday(): Promise<InsightCard | null> {
  const res = await get<unknown>("/insights/today");
  if (!isObj(res)) return null;
  const card = "card" in res ? res["card"] : "title" in res ? res : null;
  return (normalizeCard(card, "insight") as InsightCard | null) ?? null;
}

export async function limits(): Promise<LimitsCard> {
  return cardFromBody(await get<unknown>("/limits"), "limits");
}

// ---------------------------------------------------------------------------
// Referrals

export async function referrals(): Promise<ReferralCard> {
  return cardFromBody(await get<unknown>("/referrals"), "referral");
}

export function withdrawReferral(): Promise<SimpleResult> {
  return post("/referrals/withdraw", {}, EXECUTE_TIMEOUT_MS);
}

// ---------------------------------------------------------------------------
// Support

export async function supportThread(): Promise<SupportThread | null> {
  const res = await get<unknown>("/support/thread");
  return isObj(res) ? readSupportThread(res["thread"]) : null;
}

export async function sendSupportMessage(input: {
  text: string;
  reference?: string;
  category?: string;
}): Promise<SupportThread | null> {
  const res = await post<unknown>("/support/messages", input);
  return isObj(res) ? readSupportThread(res["thread"]) : null;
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
  return cardFromBody(await get<unknown>("/card"), "virtual_card");
}

export function cardIssueQuote(): Promise<QuoteResult> {
  return post("/card/issue/quote");
}

export function cardIssueExecute(reference: string, approval: Approval): Promise<ExecuteResult> {
  return post("/card/issue/execute", { reference, approval }, EXECUTE_TIMEOUT_MS);
}

/** The full card details. Keep them in component state only; never log or post them. */
export async function revealCard(approval: Approval): Promise<CardSecrets | Refusal> {
  const res = await post<unknown>("/card/reveal", { approval });
  if (isRefusal(res))
    return { ...res, message: str(res.message) || "Card details couldn’t be shown." };
  const v = isObj(res) ? res : {};
  const pan = str(v["pan"]);
  if (!pan) return { ok: false, message: "Card details couldn’t be shown. Please try again." };
  const secrets: CardSecrets = {
    pan,
    cvv: str(v["cvv"]),
    expiry: str(v["expiry"]),
    holder: str(v["holder"]),
    hideAfterSec: num(v["hideAfterSec"], 60),
  };
  const pin = str(v["pin"]);
  if (pin) secrets.pin = pin;
  return secrets;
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

export async function freezeCard(
  frozen: boolean,
  reason?: string,
  /** Unfreezing needs the 4-digit PIN (owner decision, 31 Dec 2026). Freezing never does. */
  pin?: string,
): Promise<SimpleResult & { status?: "active" | "frozen" }> {
  // The server answers {ok, changed, message, card: VirtualCardCard}; the status lives on card.card.
  const res = await post<SimpleResult & { card?: unknown; status?: unknown }>("/card/freeze", {
    frozen,
    ...(reason ? { reason } : {}),
    ...(!frozen && pin ? { pin } : {}),
  });
  const inner =
    isObj(res.card) && isObj(res.card["card"]) ? res.card["card"]["status"] : res.status;
  const { card: _card, status: _status, ...rest } = res;
  return inner === "active" || inner === "frozen" ? { ...rest, status: inner } : rest;
}

export async function cardDesigns(): Promise<CardDesign[]> {
  // Server: {styles:[{id, name, variants:[{id, name}]}], current}. Each variant is one
  // design ("style:variant"). An older shape ({designs:[{style, name, colors}]}) still reads.
  const res = await get<unknown>("/card/designs");
  const body: Record<string, unknown> = isObj(res) ? res : {};
  if (Array.isArray(res) || Array.isArray(body["designs"])) {
    return list(Array.isArray(res) ? res : body["designs"], (d) => {
      const style = str(d["style"]);
      if (!style) return null;
      const colors = Array.isArray(d["colors"])
        ? d["colors"].filter((c): c is string => typeof c === "string")
        : [];
      return { style, name: str(d["name"]) || style, ...(colors.length ? { colors } : {}) };
    });
  }
  return list(body["styles"], (s) => {
    const id = str(s["id"]);
    if (!id) return null;
    const variants = list(s["variants"], (v) => (str(v["id"]) ? v : null));
    return variants.length
      ? variants.map((v) => ({
          style: `${id}:${str(v["id"])}`,
          name: str(v["name"]) || str(v["id"]),
        }))
      : [{ style: id, name: str(s["name"]) || id }];
  }).flat();
}

export function setCardDesign(style: string): Promise<SimpleResult> {
  return post("/card/design", { style });
}

export async function cardTransactions(q?: string): Promise<CardTxn[]> {
  const res = await get<unknown>(`/card/transactions${qs({ q })}`);
  return isObj(res) ? list(res["items"], readCardTxn) : [];
}

/** Close the card for good. PIN only: biometric is refused for this. */
export async function terminateCard(
  approval: Approval,
): Promise<SimpleResult & { refundedKobo?: number }> {
  // The server reports the money swept back to the wallet as `sweptKobo`.
  const res = await post<SimpleResult & { sweptKobo?: unknown; refundedKobo?: unknown }>(
    "/card/terminate",
    { confirm: true, approval },
    EXECUTE_TIMEOUT_MS,
  );
  const refunded = num(res.refundedKobo ?? res.sweptKobo, Number.NaN);
  const out: SimpleResult & { refundedKobo?: number } = { ok: res.ok === true };
  if (typeof res.message === "string") out.message = res.message;
  if (typeof res.code === "string") out.code = res.code;
  if (Number.isFinite(refunded)) out.refundedKobo = refunded;
  return out;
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
  return cardFromBody(await get<unknown>("/savings"), "savings");
}

export async function savingsProducts(): Promise<SavingsProduct[]> {
  // Server: {products:[{id, name, category:"flexible"|"locked", minimumKobo, durationDays?,
  // rates?:[{upToKobo, ratePct}]}]}. Older shape: {kind, ratePct, days, minNaira}.
  const res = await get<unknown>("/savings/products");
  const raw = Array.isArray(res) ? res : isObj(res) ? res["products"] : [];
  return list(raw, (p): SavingsProduct | null => {
    const id = str(p["id"]);
    if (!id) return null;
    const kindRaw = p["kind"] ?? p["category"];
    const kind: SavingsProduct["kind"] =
      kindRaw === "locked" ? "locked" : kindRaw === "goal" ? "goal" : "anytime";
    const product: SavingsProduct = { id, name: str(p["name"]) || id, kind };
    const firstRate =
      Array.isArray(p["rates"]) && isObj(p["rates"][0]) ? p["rates"][0]["ratePct"] : undefined;
    const rate = num(p["ratePct"] ?? firstRate, Number.NaN);
    if (Number.isFinite(rate)) product.ratePct = rate;
    const days = num(p["days"] ?? p["durationDays"], Number.NaN);
    if (Number.isFinite(days) && days > 0) product.days = days;
    const min =
      p["minNaira"] !== undefined
        ? num(p["minNaira"], Number.NaN)
        : num(p["minimumKobo"], Number.NaN) / 100;
    if (Number.isFinite(min)) product.minNaira = min;
    return product;
  });
}

export function savingsQuote(input: {
  action: "deposit" | "withdraw" | "lock";
  amountNaira: number;
  /** The product CODE ("NS001"), never a plan's card id. */
  product?: string;
  days?: number;
  /** A goal's id: money goes to or comes from that goal. */
  goalId?: string;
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
  const res = await get<unknown>("/crypto/pairs");
  const card = normalizeCard(isObj(res) ? res : {}, "crypto") as CryptoCard;
  return { pairs: card.pairs ?? [], ...(card.needsNin ? { needsNin: true } : {}) };
}

export async function cryptoDeposit(pair: string): Promise<CryptoDeposit | Refusal> {
  const res = await post<unknown>("/crypto/deposit", { pair });
  if (isRefusal(res))
    return { ...res, message: str(res.message) || "That address couldn’t be created." };
  return (
    readCryptoDeposit(res) ?? {
      ok: false,
      message: "That address couldn’t be created. Please try again.",
    }
  );
}

// ---------------------------------------------------------------------------
// Payment requests, pay links and splits

export async function createRequest(input: {
  amountNaira: number;
  note: string;
  payers?: string[];
}): Promise<PaymentRequest[]> {
  const res = await post<unknown>("/requests", input);
  return isObj(res) ? list(res["requests"], readPaymentRequest) : [];
}

export async function listRequests(): Promise<PaymentRequest[]> {
  const res = await get<unknown>("/requests");
  return isObj(res) ? list(res["requests"], readPaymentRequest) : [];
}

export function cancelRequest(id: string): Promise<SimpleResult> {
  return post("/requests/cancel", { id });
}

/** Turn down a request sent to me (only while open; nothing is paid). */
export function declineRequest(id: string): Promise<SimpleResult> {
  return post("/requests/decline", { id });
}

export function payRequest(code: string, approval: Approval): Promise<ExecuteResult> {
  return post("/requests/pay", { code, approval }, EXECUTE_TIMEOUT_MS);
}

// ---------------------------------------------------------------------------
// Scheduled and recurring transfers

export async function listScheduled(): Promise<ScheduledItem[]> {
  const res = await get<unknown>("/scheduled");
  return isObj(res) ? list(res["items"], readScheduledItem) : [];
}

export function cancelScheduled(id: string): Promise<SimpleResult> {
  return post("/scheduled/cancel", { id });
}

// ---------------------------------------------------------------------------
// Bills: the wider category list (api.ts keeps the original four).

export type BillCategoryV2 = BillCategory | "betting" | "internet" | "education";

export async function billBillersV2(category: BillCategoryV2): Promise<MobileBiller[]> {
  const res = await get<unknown>(`/bills/billers${qs({ category })}`);
  return isObj(res)
    ? list(res["billers"], (b) =>
        str(b["id"])
          ? {
              id: str(b["id"]),
              name: str(b["name"]) || str(b["id"]),
              division: str(b["division"]),
              product: str(b["product"]),
            }
          : null,
      )
    : [];
}

const BILL_CATEGORIES_V2: readonly BillCategoryV2[] = [
  "airtime",
  "data",
  "electricity",
  "cable",
  "betting",
  "internet",
  "education",
];

/**
 * The categories the server offers right now. Betting, internet and exam
 * PINs appear only when the provider lists them, Nella sells them and the
 * category is switched on — the app never assumes.
 */
export async function billCategoriesV2(): Promise<BillCategoryV2[]> {
  const res = await get<unknown>("/bills/billers");
  const raw = isObj(res) && Array.isArray(res["categories"]) ? res["categories"] : [];
  return raw.filter((c): c is BillCategoryV2 => BILL_CATEGORIES_V2.includes(c as BillCategoryV2));
}

export type BillCheck = { ok: true; name: string } | { ok: false; message: string };

/** Whose betting, internet or JAMB account this is, before any quote. Free and read-only. */
export async function validateBillV2(input: {
  billerId: string;
  paymentItem: string;
  customerId: string;
}): Promise<BillCheck> {
  const res = await post<unknown>("/bills/validate", input);
  if (isObj(res) && res["ok"] === true) return { ok: true, name: str(res["name"]) };
  return {
    ok: false,
    message:
      (isObj(res) && str(res["message"])) ||
      "That ID could not be checked with the provider. Check it and try again.",
  };
}

// ---------------------------------------------------------------------------
// Profile

export async function profileEmail(): Promise<string | null> {
  const res = await get<unknown>("/profile/email");
  return isObj(res) && typeof res["email"] === "string" && res["email"] ? res["email"] : null;
}

export function setProfileEmail(email: string | null): Promise<SimpleResult> {
  return put("/profile/email", { email });
}
