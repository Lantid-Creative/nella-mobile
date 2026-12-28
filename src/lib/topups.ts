// Recurring airtime and data top-ups (28 Dec 2026): "top up my MTN ₦1,000
// every Monday", "renew my 2GB data monthly". The server
// (/api/mobile/v1/bills/schedules, nella/src/lib/bill-schedules.ts) prices
// it, the PIN saves it, and its job buys each one when it is due — with the
// same checks as a purchase made by hand, never above the approved price.
// A failure is retried once; three in a row pause it. Pause and cancel need
// no PIN; resuming asks for it again.

import { apiRequest } from "./api";

const PATH = "/api/mobile/v1/bills/schedules";

export type TopupCategory = "airtime" | "data";
export type Repeat = "weekly" | "monthly";

export interface Topup {
  id: string;
  category: TopupCategory;
  billerName: string;
  itemName: string;
  customerId: string;
  amountKobo: number;
  repeat: Repeat;
  every: string;
  nextRunAt: string;
  status: "active" | "paused" | "cancelled";
  retrying: boolean;
  consecutiveFailures: number;
  lastOutcome?: "bought" | "failed" | "skipped" | "processing";
  lastRunAt?: string;
  lastResult?: string;
  pausedReason?: string;
}

export interface TopupResult {
  ok: boolean;
  message: string;
  code?: string;
  retryable?: boolean;
  item?: Topup;
}

export interface TopupQuote {
  ok: boolean;
  message?: string;
  reference?: string;
  summary?: string;
  label?: string;
  every?: string;
  firstRunAt?: string;
  amountKobo?: number;
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);
const s = (v: unknown) => (typeof v === "string" ? v : "");
const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);

export function readTopup(v: unknown): Topup | null {
  if (!isObj(v) || !s(v["id"])) return null;
  const status = ["active", "paused", "cancelled"].includes(s(v["status"]))
    ? (s(v["status"]) as Topup["status"])
    : "active";
  const outcome = ["bought", "failed", "skipped", "processing"].includes(s(v["lastOutcome"]))
    ? (s(v["lastOutcome"]) as NonNullable<Topup["lastOutcome"]>)
    : undefined;
  return {
    id: s(v["id"]),
    category: s(v["category"]) === "data" ? "data" : "airtime",
    billerName: s(v["billerName"]),
    itemName: s(v["itemName"]),
    customerId: s(v["customerId"]),
    amountKobo: n(v["amountKobo"]),
    repeat: s(v["repeat"]) === "monthly" ? "monthly" : "weekly",
    every: s(v["every"]),
    nextRunAt: s(v["nextRunAt"]),
    status,
    retrying: v["retrying"] === true,
    consecutiveFailures: n(v["consecutiveFailures"]),
    ...(outcome ? { lastOutcome: outcome } : {}),
    ...(s(v["lastRunAt"]) ? { lastRunAt: s(v["lastRunAt"]) } : {}),
    ...(s(v["lastResult"]) ? { lastResult: s(v["lastResult"]) } : {}),
    ...(s(v["pausedReason"]) ? { pausedReason: s(v["pausedReason"]) } : {}),
  };
}

function readResult(v: unknown, fallback: string): TopupResult {
  if (!isObj(v)) return { ok: false, message: fallback };
  const item = readTopup(v["item"]);
  return {
    ok: v["ok"] === true,
    message: s(v["message"]) || fallback,
    ...(s(v["code"]) ? { code: s(v["code"]) } : {}),
    ...(v["retryable"] === true ? { retryable: true } : {}),
    ...(item ? { item } : {}),
  };
}

const post = (body: unknown) =>
  apiRequest<unknown>(PATH, { method: "POST", body: JSON.stringify(body) });

export async function listTopups(): Promise<Topup[]> {
  const res = await apiRequest<unknown>(PATH);
  const items = isObj(res) && Array.isArray(res["items"]) ? res["items"] : [];
  return items.map(readTopup).filter((t): t is Topup => t !== null);
}

export async function quoteTopup(input: {
  category: TopupCategory;
  billerId: string;
  paymentItem?: string;
  itemName?: string;
  customerId: string;
  amountNaira?: number;
  repeat: Repeat;
  startAt?: string;
}): Promise<TopupQuote> {
  const res = await post({ action: "quote", ...input });
  if (!isObj(res)) return { ok: false, message: "That top-up couldn’t be priced right now." };
  if (res["ok"] !== true)
    return { ok: false, message: s(res["message"]) || "That top-up couldn’t be priced right now." };
  return {
    ok: true,
    reference: s(res["reference"]),
    summary: s(res["summary"]),
    label: s(res["label"]),
    every: s(res["every"]),
    firstRunAt: s(res["firstRunAt"]),
    amountKobo: n(res["amountKobo"]),
  };
}

export async function confirmTopup(reference: string, pin: string): Promise<TopupResult> {
  return readResult(
    await post({ action: "confirm", reference, approval: { pin } }),
    "That top-up couldn’t be saved.",
  );
}

export async function stopTopup(id: string, how: "pause" | "cancel"): Promise<TopupResult> {
  return readResult(await post({ action: how, id }), "That didn’t work. Please try again.");
}

export async function resumeTopupQuote(id: string): Promise<TopupQuote> {
  const res = await post({ action: "resume", id });
  if (!isObj(res) || res["ok"] !== true)
    return {
      ok: false,
      message: (isObj(res) && s(res["message"])) || "That top-up couldn’t be resumed.",
    };
  return { ok: true, reference: s(res["reference"]), summary: s(res["summary"]) };
}

// ---------------------------------------------------------------------------
// A prefill from the chat ("top up my MTN 1000 every Monday" opens the form
// with what it said). Taken once by the form.

export interface TopupPrefill {
  category?: TopupCategory;
  network?: string;
  amountNaira?: number;
  repeat?: Repeat;
  /** 0 = Sunday. */
  weekday?: number;
  size?: string;
  phone?: string;
}

let prefill: TopupPrefill | null = null;
export const setTopupPrefill = (p: TopupPrefill | null) => {
  prefill = p;
};
export const takeTopupPrefill = (): TopupPrefill | null => {
  const p = prefill;
  prefill = null;
  return p;
};

const DAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

export function readTopupAsk(text: string): TopupPrefill {
  const t = text.toLowerCase();
  const out: TopupPrefill = {};
  const size = /\b(\d+(?:\.\d+)?)\s*(gb|mb)\b/.exec(t);
  if (/\b(?:data|bundle)\b/.test(t) || size) out.category = "data";
  else if (/\b(?:airtime|recharge|top[\s-]*up)\b/.test(t)) out.category = "airtime";
  if (size) out.size = `${Number(size[1])}${size[2]!.toUpperCase()}`;
  const net = /\b(mtn|glo|airtel|9mobile|etisalat)\b/.exec(t)?.[1];
  if (net) out.network = net === "etisalat" ? "9mobile" : net;
  const phone = /(?:\+?234|\b0)[789][01]\d[\s-]?\d{3}[\s-]?\d{4}\b/.exec(t)?.[0];
  if (phone) out.phone = phone.replace(/\D/g, "").replace(/^234/, "0");
  const rest = (phone ? t.replace(phone, " ") : t).replace(size?.[0] ?? "\u0000", " ");
  const amount = /(?:₦|\bn(?=\d))?\s*(\d{1,3}(?:,\d{3})+|\d{1,7})(k\b)?/.exec(rest);
  if (amount && out.category !== "data") {
    const v = Number(amount[1]!.replace(/,/g, "")) * (amount[2] ? 1000 : 1);
    if (v >= 50) out.amountNaira = v;
  }
  out.repeat = /\b(?:monthly|every\s+month|each\s+month)\b/.test(t) ? "monthly" : "weekly";
  const wd = /\b(?:every|each|on)\s+(sun|mon|tue|wed|thu|fri|sat)[a-z]*\b/.exec(t);
  if (wd && out.repeat === "weekly") out.weekday = DAYS.indexOf(wd[1]!);
  return out;
}

/** The next `weekday` (or tomorrow) at 9:00 AM Lagos, as an ISO string. */
export function defaultStart(now = Date.now(), weekday?: number): string {
  const WAT = 3_600_000;
  const wall = new Date(now + WAT);
  let at = Date.UTC(wall.getUTCFullYear(), wall.getUTCMonth(), wall.getUTCDate(), 9) - WAT;
  for (let i = 0; i < 8; i++) {
    const dow = new Date(at + WAT).getUTCDay();
    if (at - now > 5 * 60_000 && (weekday === undefined || dow === weekday)) break;
    at += 86_400_000;
  }
  return new Date(at).toISOString();
}

/** "2026-12-29" (Lagos date) for a date input. */
export function lagosDate(iso: string): string {
  const d = new Date(Date.parse(iso) + 3_600_000);
  return d.toISOString().slice(0, 10);
}

/** A date input's "2026-12-29" → 9:00 AM Lagos that day, ISO. */
export function startFromDate(day: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!m) return null;
  return new Date(
    Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 9) - 3_600_000,
  ).toISOString();
}
