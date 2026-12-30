// Crypto buy, sell and send (28 Dec 2026; server: nella/src/lib/app-data/crypto-trade.ts).
//
// The server owns every number: the rate, the fee, the minimum, the balance
// and the network fee. A buy is parked as an ordinary transfer quote and is
// approved through /transfer/execute; sells and sends have their own execute
// endpoints and take the PIN only. Nothing here prices or authorises anything.

import { ApiError, apiRequest, currentUser, type ExecuteResult } from "./api";
import type { Approval } from "./cards";

const V1 = "/api/mobile/v1";
const EXECUTE_TIMEOUT_MS = 45_000;

export interface CryptoRefusal {
  ok: false;
  code?: string;
  message: string;
}

export interface CryptoActivity {
  kind: "buy" | "sell" | "deposit" | "send";
  reference: string;
  at: string;
  token: string;
  amount: string | null;
  nairaKobo: number | null;
  status: "pending" | "success" | "failed" | "review";
  link?: string;
  address?: string;
}

export interface CryptoHolding {
  token: string;
  network: string;
  label: string;
  amount: number;
  nairaKobo: number | null;
}

export interface CryptoTrade {
  token: string;
  network: string;
  networkLabel: string;
  buyRate: number | null;
  buyRateSource: "recent" | "estimate" | null;
  sellRate: number | null;
  buyMinTokens: number;
  buyMinKobo: number | null;
  sellMinTokens: number;
}

export interface CryptoHome {
  ok: true;
  buyOpen: boolean;
  sendOpen: boolean;
  depositOpen: boolean;
  needsVerify: boolean;
  verifyMessage?: string;
  pairs: { pair: string; token: string; network: string; label: string }[];
  trade: CryptoTrade | null;
  holdings: CryptoHolding[];
  holdingsError?: string;
  recent: CryptoActivity[];
  risk: string;
}

export interface CryptoQuoteLine {
  label: string;
  value: string;
}

/** A priced buy, sell or send, waiting for its approval. */
export interface CryptoQuote {
  ok: true;
  reference: string;
  token: string;
  summary: CryptoQuoteLine[];
  /** Seconds the offer is good for. */
  expiresIn: number;
  totalKobo?: number;
  amountKobo?: number;
  feeKobo?: number;
  estTokens?: number;
  tokens?: number;
  feeTokens?: number;
  rate?: number;
  note?: string;
  risk?: string;
  warning?: string;
  testSuggestion?: string;
  firstTime?: boolean;
  duplicateWarn?: string;
  address?: string;
}

export type CryptoQuoteResult = CryptoQuote | CryptoRefusal;

const isObj = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);
const s = (v: unknown) => (typeof v === "string" ? v : "");
const n = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** Tolerant reading of a refusal: the server's words, or a fallback. */
function refusal(v: unknown, fallback: string): CryptoRefusal {
  const o = isObj(v) ? v : {};
  return {
    ok: false,
    ...(s(o["code"]) ? { code: s(o["code"]) } : {}),
    message: s(o["message"]) || fallback,
  };
}

const ACTIVITY_KINDS = new Set(["buy", "sell", "deposit", "send"]);
const ACTIVITY_STATUS = new Set(["pending", "success", "failed", "review"]);

export function readCryptoHome(v: unknown): CryptoHome | CryptoRefusal {
  if (!isObj(v) || v["ok"] !== true) return refusal(v, "Crypto isn’t available right now.");
  const list = <T>(x: unknown, read: (o: Record<string, unknown>) => T | null): T[] =>
    Array.isArray(x) ? (x.flatMap((i) => (isObj(i) ? (read(i) ?? []) : [])) as T[]) : [];
  const t = isObj(v["trade"]) ? v["trade"] : null;
  return {
    ok: true,
    buyOpen: v["buyOpen"] === true,
    sendOpen: v["sendOpen"] === true,
    depositOpen: v["depositOpen"] === true,
    needsVerify: v["needsVerify"] === true,
    ...(s(v["verifyMessage"]) ? { verifyMessage: s(v["verifyMessage"]) } : {}),
    pairs: list(v["pairs"], (p) =>
      s(p["pair"])
        ? {
            pair: s(p["pair"]),
            token: s(p["token"]),
            network: s(p["network"]),
            label: s(p["label"]) || s(p["pair"]),
          }
        : null,
    ),
    trade: t
      ? {
          token: s(t["token"]) || "USDT",
          network: s(t["network"]) || "BEP20",
          networkLabel: s(t["networkLabel"]) || "BNB Smart Chain (BEP20)",
          buyRate: n(t["buyRate"]),
          buyRateSource:
            t["buyRateSource"] === "recent" || t["buyRateSource"] === "estimate"
              ? t["buyRateSource"]
              : null,
          sellRate: n(t["sellRate"]),
          buyMinTokens: n(t["buyMinTokens"]) ?? 0,
          buyMinKobo: n(t["buyMinKobo"]),
          sellMinTokens: n(t["sellMinTokens"]) ?? 0,
        }
      : null,
    holdings: list(v["holdings"], (h) =>
      s(h["token"]) && n(h["amount"]) !== null
        ? {
            token: s(h["token"]),
            network: s(h["network"]),
            label: s(h["label"]) || s(h["token"]),
            amount: n(h["amount"]) ?? 0,
            nairaKobo: n(h["nairaKobo"]),
          }
        : null,
    ),
    ...(s(v["holdingsError"]) ? { holdingsError: s(v["holdingsError"]) } : {}),
    recent: list(v["recent"], (a) =>
      ACTIVITY_KINDS.has(s(a["kind"])) && s(a["reference"])
        ? {
            kind: s(a["kind"]) as CryptoActivity["kind"],
            reference: s(a["reference"]),
            at: s(a["at"]),
            token: s(a["token"]) || "USDT",
            amount: s(a["amount"]) || null,
            nairaKobo: n(a["nairaKobo"]),
            status: (ACTIVITY_STATUS.has(s(a["status"]))
              ? s(a["status"])
              : "pending") as CryptoActivity["status"],
            ...(s(a["link"]).startsWith("https://bscscan.com/") ? { link: s(a["link"]) } : {}),
            ...(s(a["address"]) ? { address: s(a["address"]) } : {}),
          }
        : null,
    ),
    risk:
      s(v["risk"]) ||
      "Crypto is not a bank deposit and is not covered by deposit insurance. Its value goes up and down.",
  };
}

export function readCryptoQuote(v: unknown, fallback: string): CryptoQuoteResult {
  if (!isObj(v) || v["ok"] !== true || !s(v["reference"])) return refusal(v, fallback);
  const summary = Array.isArray(v["summary"])
    ? v["summary"].flatMap((l) =>
        isObj(l) && s(l["label"]) ? [{ label: s(l["label"]), value: s(l["value"]) }] : [],
      )
    : [];
  const out: CryptoQuote = {
    ok: true,
    reference: s(v["reference"]),
    token: s(v["token"]) || "USDT",
    summary,
    expiresIn: n(v["expiresIn"]) ?? 180,
  };
  for (const k of [
    "totalKobo",
    "amountKobo",
    "feeKobo",
    "estTokens",
    "tokens",
    "feeTokens",
    "rate",
  ] as const) {
    const x = n(v[k]);
    if (x !== null) out[k] = x;
  }
  for (const k of [
    "note",
    "risk",
    "warning",
    "testSuggestion",
    "duplicateWarn",
    "address",
  ] as const) {
    if (s(v[k])) out[k] = s(v[k]);
  }
  if (v["firstTime"] === true) out.firstTime = true;
  return out;
}

/** Whether crypto is open to this customer, once known (for the services chips). */
let offered: boolean | null = null;
/** Whose answer `offered` is: an account switch never reuses another account's. */
let offeredFor: string | null = null;
const me = () => currentUser()?.phone ?? null;
const forgetIfSwitched = () => {
  if (offered !== null && offeredFor !== me()) offered = null;
};
let offering: Promise<void> | null = null;

export async function cryptoHome(): Promise<CryptoHome | CryptoRefusal> {
  const res = readCryptoHome(await apiRequest<unknown>(`${V1}/crypto/home`));
  offered = res.ok ? res.buyOpen || res.depositOpen : false;
  offeredFor = me();
  return res;
}

export const CRYPTO_CHIP = "Crypto";

/**
 * The "Crypto" chip for the money-services choices, only once the server has
 * said crypto is open to this customer. The first call asks in the background.
 */
export function cryptoChoice(): string[] {
  forgetIfSwitched();
  if (offered === null && !offering) {
    offering = cryptoHome()
      .then(() => undefined)
      .catch(() => undefined)
      .finally(() => {
        offering = null;
      });
  }
  return offered ? [CRYPTO_CHIP] : [];
}

/** What is known right now: true, false, or null (not asked yet). */
export const knownCryptoOffer = (): boolean | null => {
  forgetIfSwitched();
  return offered;
};

/** Ask the server (once per reset) whether crypto is open to this customer. */
export async function cryptoOfferedNow(): Promise<boolean> {
  forgetIfSwitched();
  if (offered !== null) return offered;
  try {
    await (offering ?? cryptoHome());
  } catch {
    return false;
  }
  return offered === true;
}

/** The one-time crypto NIN check, in the app. Never stored on the phone. */
export async function cryptoVerifyNin(
  nin: string,
): Promise<{ ok: true; message: string } | CryptoRefusal> {
  const res = await post("/crypto/verify", { nin });
  if (isObj(res) && res["ok"] === true)
    return { ok: true, message: s(res["message"]) || "You are verified for crypto." };
  return refusal(res, "That NIN couldn’t be checked. Please try again.");
}

/** Forget what was known (sign-out, account switch, tests). */
export function resetCryptoOffer(): void {
  offered = null;
  offering = null;
}

const post = (path: string, body: unknown, timeoutMs?: number) =>
  apiRequest<unknown>(`${V1}${path}`, {
    method: "POST",
    body: JSON.stringify(body),
    ...(timeoutMs ? { timeoutMs } : {}),
  });

export async function cryptoBuyQuote(
  ask: { amountKobo: number } | { tokens: number },
): Promise<CryptoQuoteResult> {
  return readCryptoQuote(
    await post("/crypto/buy/quote", ask),
    "That purchase couldn’t be priced. Please try again.",
  );
}

/** A buy is an ordinary transfer quote on the server: the same execute, limits and receipt. */
export function cryptoBuyExecute(reference: string, approval: Approval): Promise<ExecuteResult> {
  return post(
    "/transfer/execute",
    { reference, approval },
    EXECUTE_TIMEOUT_MS,
  ) as Promise<ExecuteResult>;
}

export async function cryptoSellQuote(
  ask: { tokens: number } | { all: true },
): Promise<CryptoQuoteResult> {
  return readCryptoQuote(
    await post("/crypto/sell/quote", ask),
    "That sale couldn’t be priced. Please try again.",
  );
}

export function cryptoSellExecute(reference: string, approval: Approval): Promise<ExecuteResult> {
  return post(
    "/crypto/sell/execute",
    { reference, approval },
    EXECUTE_TIMEOUT_MS,
  ) as Promise<ExecuteResult>;
}

export async function cryptoSendQuote(
  ask: {
    address: string;
    network: string;
  } & ({ tokens: number } | { all: true }),
): Promise<CryptoQuoteResult> {
  return readCryptoQuote(
    await post("/crypto/send/quote", ask),
    "That send couldn’t be prepared. Please try again.",
  );
}

export function cryptoSendExecute(
  reference: string,
  approval: Approval,
): Promise<ExecuteResult & { link?: string }> {
  return post("/crypto/send/execute", { reference, approval }, EXECUTE_TIMEOUT_MS) as Promise<
    ExecuteResult & { link?: string }
  >;
}

/** Re-asked every 5 seconds, for up to 2 minutes. */
export const SEND_CHECK_POLL_MS = 5_000;
export const SEND_CHECK_MS = 2 * 60_000;

export const SEND_STILL_UNKNOWN =
  "We still couldn’t confirm this send, so please don’t send it again yet. Check Recent crypto activity, and open Help & support in your menu if it doesn’t show there.";

export type SendSettled = { state: "done" | "failed" | "unknown"; message: string; link?: string };

/** Codes that only ever mean this send did not go (wrong PIN, expired, refused). */
const SEND_NOT_SENT = new Set([
  "expired",
  "wrong_pin",
  "invalid_approval",
  "pin_required",
  "locked",
  "refused",
  "failed",
]);

/**
 * A crypto send whose answer was lost (audit 2, app-card-savings-R1). Coins
 * sent cannot come back, so the SAME reference is asked again — the server
 * answers a send it already has from its row ("already_processed") and never
 * sends it twice — until it says SENT or FAILED, or the 2 minutes run out.
 * A send still unclear on the server ("unknown", or "no_pending" while it is
 * in flight) is asked again; the approval stays in memory only.
 */
export async function settleCryptoSend(
  reference: string,
  approval: Approval,
  opts: {
    execute?: typeof cryptoSendExecute;
    sleep?: (ms: number) => Promise<void>;
    now?: () => number;
    stopped?: () => boolean;
  } = {},
): Promise<SendSettled> {
  const execute = opts.execute ?? cryptoSendExecute;
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const now = opts.now ?? (() => Date.now());
  const startedAt = now();
  let last = "";
  while (now() - startedAt < SEND_CHECK_MS) {
    await sleep(SEND_CHECK_POLL_MS);
    if (opts.stopped?.()) break;
    let res: ExecuteResult & { link?: string };
    try {
      res = await execute(reference, approval);
    } catch (e: unknown) {
      // No answer again: keep asking. A plain refusal (signed out): stop, still unknown.
      if (e instanceof ApiError && e.status > 0 && e.status < 500) break;
      continue;
    }
    const status = (res.status || "").toUpperCase();
    const link = res.link ? { link: res.link } : {};
    if (status === "SENT" || (res.ok && res.code !== "already_processed"))
      return {
        state: "done",
        message: appCryptoWords(res.message || "Your send went through."),
        ...link,
      };
    if (status === "FAILED")
      return {
        state: "failed",
        message: appCryptoWords(res.message || "That send didn’t go through."),
      };
    if (!res.ok && res.code && SEND_NOT_SENT.has(res.code))
      return {
        state: "failed",
        message: appCryptoWords(res.message || "That send didn’t go through, so nothing was sent."),
      };
    if (res.message && res.code !== "no_pending") last = appCryptoWords(res.message);
  }
  return { state: "unknown", message: last || SEND_STILL_UNKNOWN };
}

// ---------------------------------------------------------------------------
// Local checks (presentation only: the server checks again)

/** What a pasted address looks like when it is not BEP20, for an early warning. */
export function addressNetworkHint(address: string): string | null {
  const a = address.trim();
  if (/^0x[0-9a-fA-F]{40}$/.test(a)) return null;
  if (/^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(a)) return "TRON (TRC20)";
  if (/^(?:bc1|[13])[a-zA-HJ-NP-Z0-9]{25,62}$/.test(a)) return "Bitcoin";
  if (/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(a)) return "Solana";
  return null;
}

/** Shape only: 0x and 40 hex characters. The checksum is the server's check. */
export const looksLikeBep20 = (address: string) => /^0x[0-9a-fA-F]{40}$/.test(address.trim());

/** "12.5" → 12.5; up to 6 decimals, positive, else null. */
export function parseTokens(input: string): number | null {
  const t = input.replace(/,/g, "").trim();
  if (!/^\d+(?:\.\d{1,6})?$/.test(t)) return null;
  const v = Number(t);
  return Number.isFinite(v) && v > 0 ? v : null;
}

/** Whole seconds left on an offer quoted at `quotedAt` (ms) for `expiresIn` seconds. */
export function secondsLeft(quotedAt: number, expiresIn: number, now = Date.now()): number {
  return Math.max(0, Math.ceil((quotedAt + expiresIn * 1000 - now) / 1000));
}

/**
 * A coin amount for display, rounded DOWN to 6 decimals: a holding of
 * 12.34567891 is shown as 12.345678, never as more than is held.
 */
export const tokenText = (v: number, token: string) => {
  const down = Number.isFinite(v) ? Math.floor(v * 1e6 + 1e-6) / 1e6 : 0;
  return `${down.toLocaleString("en-NG", { maximumFractionDigits: 6 })} ${token}`;
};

/** "0x1234…cdef" for a list row; the full address is shown where it is approved. */
export const shortAddress = (address: string) => {
  const a = address.trim();
  return a.length > 14 ? `${a.slice(0, 6)}…${a.slice(-4)}` : a;
};

/**
 * Crypto refusals are written once on the server, some of them for WhatsApp
 * ('Say e.g. "buy 2 usdt".', 'Reply "support" if you need help.'). In the app
 * the forms and the menu do that, so those instructions are taken out.
 */
export function appCryptoWords(message: string): string {
  return (
    message
      .replace(/\s*\bSay (?:e\.g\.\s*)?["“”'*]?[A-Za-z0-9 ]+["“”'*]?\./g, "")
      // The menu item is "Help & support" (audit 2, app-card-savings-R5).
      .replace(/\breply\s+["“”']support["“”']/gi, (m) =>
        m.startsWith("R") ? "Open Help & support in your menu" : "open Help & support in your menu",
      )
      .trim()
  );
}

/** "1 USDT" stays "1 USDT"; a bare "1" gets its coin. Never "1 USDT USDT". */
export function withToken(amount: string, token: string): string {
  const a = amount.trim();
  if (!a || !token) return a;
  return a.toUpperCase().includes(token.toUpperCase()) ? a : `${a} ${token}`;
}
