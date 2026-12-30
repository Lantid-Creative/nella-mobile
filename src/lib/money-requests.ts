// Payment requests in the app (28 Dec 2026): paying someone's request from a
// link (https://usenella.com/r/CODE, its QR code, or "Pay" in My requests),
// and the requester's own list.
//
// Paying: the server says who is asking, how much and why
// (GET /requests?code=), then the usual approval sheet (PIN or biometrics,
// purpose "request_pay", reference = the code) approves it and
// POST /requests/pay moves the money — a free Nella-to-Nella send. The server
// refuses your own request, one already paid, cancelled or expired, and
// never pays one twice; the amount is always the request's.

import { ApiError, apiRequest, type ExecuteResult } from "./api";
import { payRequest } from "./api-v2";
import type { Card, CardContext } from "./cards";

const V1 = "/api/mobile/v1";

/** Fired on window with the code as `detail`: open the pay flow for it. */
export const PAY_REQUEST_EVENT = "nella-pay-request";
/** Fired on window when a request changed (paid, cancelled): lists reload. */
export const REQUESTS_CHANGED_EVENT = "nella-requests-changed";

const CODE_ALPHABET = /^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{8}$/;
const HOSTS = new Set(["usenella.com", "www.usenella.com"]);

/**
 * The request code in a Nella pay link, app link or a typed code, or null:
 *   https://usenella.com/r/CODE, creative.lantid.nella://r/CODE,
 *   creative.lantid.nella://pay?code=CODE, or "CODE" itself.
 * Anything else (another site, another path) is not a request.
 */
export function parseRequestCode(raw: string): string | null {
  if (typeof raw !== "string") return null;
  const text = raw.trim();
  const bare = text.toUpperCase().replace(/[\s-]/g, "");
  if (CODE_ALPHABET.test(bare)) return bare;
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return null;
  }
  let code = "";
  if (url.protocol === "https:" && HOSTS.has(url.hostname.toLowerCase())) {
    const m = /^\/r\/([^/]+)\/?$/i.exec(url.pathname);
    code = m?.[1] ?? "";
  } else if (url.protocol === "creative.lantid.nella:") {
    // Custom schemes parse as host + path on some engines, opaque on others.
    const target = (url.host || "") + url.pathname;
    const parts = target.replace(/^\/+/, "").split("/");
    if (parts[0]?.toLowerCase() === "r") code = parts[1] ?? "";
    else if (parts[0]?.toLowerCase() === "pay") code = url.searchParams.get("code") ?? "";
  }
  const clean = decodeURIComponent(code).toUpperCase();
  return CODE_ALPHABET.test(clean) ? clean : null;
}

/** Ask the chat to open the pay flow for a code (from a panel or a link). */
export function openPayRequest(code: string): void {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(PAY_REQUEST_EVENT, { detail: code }));
  }
}

// ---------------------------------------------------------------------------
// API

export interface RequestPreview {
  code: string;
  amountKobo: number;
  note: string;
  requesterName: string;
  status: "open" | "paid" | "cancelled" | "expired";
  expiresAt: string;
  addressedToMe: boolean;
}

export type PreviewResult =
  | { ok: true; payable: true; request: RequestPreview }
  | { ok: true; payable: false; code: string; message: string; request?: RequestPreview }
  | { ok: false; code: string; message: string };

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);
const s = (v: unknown) => (typeof v === "string" ? v : "");
const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
const STATUSES = ["open", "paid", "cancelled", "expired"] as const;
const status = (v: unknown) =>
  (STATUSES as readonly string[]).includes(s(v)) ? (s(v) as (typeof STATUSES)[number]) : "open";

function readPreview(v: unknown): RequestPreview | undefined {
  if (!isObj(v) || !s(v["code"])) return undefined;
  return {
    code: s(v["code"]),
    amountKobo: n(v["amountKobo"]),
    note: s(v["note"]),
    requesterName: s(v["requesterName"]) || "A Nella user",
    status: status(v["status"]),
    expiresAt: s(v["expiresAt"]),
    addressedToMe: v["addressedToMe"] === true,
  };
}

export async function previewRequest(code: string): Promise<PreviewResult> {
  const res = await apiRequest<unknown>(`${V1}/requests?code=${encodeURIComponent(code)}`);
  if (!isObj(res)) return { ok: false, code: "unknown", message: "I couldn’t open that request." };
  const message = s(res["message"]) || "I couldn’t open that request.";
  if (res["ok"] !== true) return { ok: false, code: s(res["code"]) || "unknown", message };
  const request = readPreview(res["request"]);
  if (res["payable"] === true && request) return { ok: true, payable: true, request };
  return {
    ok: true,
    payable: false,
    code: s(res["code"]) || "not_payable",
    message,
    ...(request ? { request } : {}),
  };
}

/** One of my requests, or one sent to me. */
export interface MyRequest {
  id: string;
  code: string;
  amountKobo: number;
  note: string;
  link: string;
  status: "open" | "paid" | "cancelled" | "expired";
  createdAt: string;
  expiresAt?: string;
  paidAt?: string;
  /** Mine: the person it was sent to. Incoming: the requester. */
  payerName?: string;
  payerPhone?: string;
  /** Mine: who paid it. */
  paidByName?: string;
  splitId?: string;
  /** Mine: the person asked turned it down (status "cancelled"). */
  declined?: boolean;
}

function readMine(v: unknown): MyRequest | null {
  if (!isObj(v) || !s(v["code"])) return null;
  const opt = (k: string) => (s(v[k]) ? { [k]: s(v[k]) } : {});
  return {
    id: s(v["id"]),
    code: s(v["code"]),
    amountKobo: n(v["amountKobo"]),
    note: s(v["note"]),
    link: s(v["link"]),
    status: status(v["status"]),
    createdAt: s(v["createdAt"]),
    ...opt("expiresAt"),
    ...opt("paidAt"),
    ...opt("payerName"),
    ...opt("payerPhone"),
    ...opt("paidByName"),
    ...opt("splitId"),
    ...(v["declined"] === true ? { declined: true } : {}),
  } as MyRequest;
}

export async function myRequests(): Promise<{ mine: MyRequest[]; incoming: MyRequest[] }> {
  const res = await apiRequest<unknown>(`${V1}/requests`);
  const read = (v: unknown) =>
    Array.isArray(v) ? v.map(readMine).filter((r): r is MyRequest => r !== null) : [];
  return isObj(res)
    ? { mine: read(res["requests"]), incoming: read(res["incoming"]) }
    : { mine: [], incoming: [] };
}

/**
 * My requests grouped the way people think of them: a split is one entry
 * (open, part-paid, paid), a single request another.
 */
export interface RequestGroup {
  key: string;
  note: string;
  createdAt: string;
  totalKobo: number;
  paidKobo: number;
  state: "open" | "part_paid" | "paid" | "cancelled" | "expired";
  items: MyRequest[];
}

export function groupRequests(list: MyRequest[]): RequestGroup[] {
  const groups = new Map<string, MyRequest[]>();
  for (const r of list) {
    const key = r.splitId ? `split:${r.splitId}` : `one:${r.id || r.code}`;
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  return [...groups.entries()].map(([key, items]) => {
    const live = items.filter((r) => r.status !== "cancelled" && r.status !== "expired");
    const paid = items.filter((r) => r.status === "paid");
    const paidKobo = paid.reduce((t, r) => t + r.amountKobo, 0);
    const state: RequestGroup["state"] = paid.length
      ? paid.length === live.length
        ? "paid"
        : "part_paid"
      : items.some((r) => r.status === "open")
        ? "open"
        : items.every((r) => r.status === "expired")
          ? "expired"
          : "cancelled";
    return {
      key,
      note: items[0]?.note ?? "",
      createdAt: items[0]?.createdAt ?? "",
      totalKobo: items.reduce((t, r) => t + r.amountKobo, 0),
      paidKobo,
      state,
      items,
    };
  });
}

// ---------------------------------------------------------------------------
// The pay flow

const naira = (kobo: number) =>
  `₦${(kobo / 100).toLocaleString("en-NG", {
    minimumFractionDigits: kobo % 100 ? 2 : 0,
    maximumFractionDigits: 2,
  })}`;

const words = (e: unknown, fallback: string) =>
  e instanceof ApiError && e.status !== 0 && e.message ? e.message : fallback;

/** Money left (or may have left) the wallet: the header balance is read again. */
export const BALANCE_STALE_EVENT = "nella-balance-stale";

/** Tell the chat the wallet balance on screen is out of date. */
export function balanceChanged(): void {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(BALANCE_STALE_EVENT));
}

/** No answer about a payment: never "failed", and never an invitation to resend blind. */
export const REQUEST_UNCONFIRMED =
  "I didn’t get an answer about this payment. Check Activity before you try again — a request is never paid twice.";

type PayCtx = Pick<CardContext, "post" | "approve"> & Partial<Pick<CardContext, "moneyMoved">>;
type PayResult = ExecuteResult & { reference?: string };

/**
 * Open a request and pay it: who is asking, how much and why on the approval
 * sheet, then the payment, then the receipt in the chat. Cancelling the sheet
 * pays nothing. A wrong PIN asks again in the same sheet (up to three times).
 *
 * Nothing here is a dead wait: `progress` is told what is happening from the
 * tap through the lookup ("Opening the request…"), and the approval sheet
 * itself stays up saying "Paying …" until the server has answered.
 */
export async function startPayRequest(
  raw: string,
  ctx: PayCtx,
  progress?: (text: string | null) => void,
): Promise<void> {
  const code = parseRequestCode(raw);
  if (!code) {
    ctx.post("That isn’t a Nella payment request. Check the link or the 8-character code.");
    return;
  }
  let preview: PreviewResult;
  progress?.("Opening the request…");
  try {
    preview = await previewRequest(code);
  } catch (e) {
    progress?.(null);
    ctx.post(words(e, "I couldn’t open that request. Check your connection and try again."));
    return;
  }
  if (!preview.ok) {
    progress?.(null);
    ctx.post(preview.message);
    return;
  }
  if (!preview.payable) {
    progress?.(null);
    const r = preview.request;
    ctx.post(
      r
        ? `${preview.message}\n${naira(r.amountKobo)} for ${r.requesterName}${r.note ? ` · “${r.note}”` : ""}`
        : preview.message,
    );
    return;
  }
  const r = preview.request;
  const moved = () => {
    ctx.moneyMoved?.();
    balanceChanged();
  };
  const paid = (res: PayResult) => {
    const reference = typeof res.reference === "string" ? res.reference : "";
    const cards: Card[] = reference
      ? [
          {
            kind: "receipt",
            receipt: {
              reference,
              at: new Date().toISOString(),
              direction: "out",
              amountKobo: r.amountKobo,
              feeKobo: 0,
              counterparty: r.requesterName,
              bankName: "Nella",
              narration: r.note || `Request ${code}`,
              status: "success",
              kind: "nella",
            },
          },
        ]
      : [];
    ctx.post(
      res.code === "already_processed"
        ? res.message || "You already paid this request — it was not paid twice."
        : `Paid ${naira(r.amountKobo)} to ${r.requesterName}. ${res.message || ""}`.trim(),
      cards,
    );
    moved();
    if (typeof window !== "undefined") window.dispatchEvent(new Event(REQUESTS_CHANGED_EVENT));
  };
  const lost = (e: unknown) => {
    ctx.post(words(e, REQUEST_UNCONFIRMED));
    // The money may have left: show the true balance rather than a stale one.
    if (!(e instanceof ApiError) || e.status === 0 || e.status >= 500) moved();
  };

  // What the sheet's own send came back with (`run`): the sheet stays open
  // saying "Paying…" until then. A chat that only hands the approval back
  // (an older sheet, the tests) is sent from the loop below instead.
  const box: {
    ran: boolean;
    tries: number;
    res: PayResult | null;
    threw: boolean;
    error: unknown;
  } = { ran: false, tries: 0, res: null, threw: false, error: null };
  let warning = "";
  let first = true;
  for (let attempt = 0; attempt < 3; attempt++) {
    const asking = ctx.approve({
      purpose: "request_pay",
      reference: code,
      amountKobo: r.amountKobo,
      title: `Pay ${naira(r.amountKobo)} to ${r.requesterName}`,
      lines: [
        { label: "To", value: r.requesterName },
        { label: "Amount", value: naira(r.amountKobo) },
        ...(r.note ? [{ label: "For", value: r.note }] : []),
        { label: "Fee", value: "Free (Nella to Nella)" },
        // Only an older sheet reaches here with words to show: say what they are.
        ...(warning ? [{ label: "Try again", value: warning }] : []),
      ],
      working: `Paying ${naira(r.amountKobo)} to ${r.requesterName}…`,
      // It takes over from the "Opening the request…" sheet, in place.
      ...(progress && first ? { instant: true } : {}),
      run: async (approval) => {
        box.ran = true;
        box.tries += 1;
        let res: PayResult;
        try {
          res = await payRequest(code, approval);
        } catch (e) {
          box.threw = true;
          box.error = e;
          return undefined;
        }
        // A wrong PIN (or another "try again"): asked again in the same sheet.
        if (!res.ok && res.retryable && box.tries < 3)
          return { again: res.message || "That didn’t go through. Try again." };
        box.res = res;
        return undefined;
      },
    });
    if (first) progress?.(null);
    first = false;
    const approval = await asking;
    if (box.threw) {
      lost(box.error);
      return;
    }
    let res = box.res;
    if (!res) {
      if (!approval) return;
      // Sent by the sheet but no answer recorded: unconfirmed, never sent again.
      if (box.ran) {
        lost(null);
        return;
      }
      try {
        res = await payRequest(code, approval);
      } catch (e) {
        lost(e);
        return;
      }
    }
    if (res.ok) {
      paid(res);
      return;
    }
    if (res.retryable && !box.ran) {
      warning = res.message || "Try again.";
      continue;
    }
    ctx.post(res.message || "That request couldn’t be paid.");
    return;
  }
  ctx.post(warning || "That request wasn’t paid.");
}

// ---------------------------------------------------------------------------
// Chat words that open these screens (they never reach the server).

/** "My requests", "Recurring top-ups", "top up my MTN 1000 every Monday" → the screen. */
export function paymentsPanelFor(text: string): "requests" | "topups" | null {
  const t = text.trim().toLowerCase();
  if (/^(?:show\s+|see\s+|open\s+)?(?:my\s+)?(?:payment\s+|money\s+)?requests$/.test(t))
    return "requests";
  if (
    /^(?:show\s+|see\s+|open\s+)?(?:my\s+)?(?:recurring|auto(?:matic)?|repeat(?:ing)?)[\s-]*top[\s-]*ups?$/.test(
      t,
    )
  )
    return "topups";
  // "5GB weekly" and "1.5GB monthly" are plan names, not a schedule: a bare
  // weekly/monthly next to a data plan is a one-off purchase. It only means
  // "repeat it" with every/each/recurring/auto/renew, or on airtime.
  const says =
    /\b(?:every|each)\s+(?:week|month|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b|\b(?:recurring|repeating|automatic(?:ally)?|auto[\s-]*(?:renew|top[\s-]*up|recharge|buy))\b/.test(
      t,
    );
  const period = /\b(?:weekly|monthly)\b/.test(t);
  const planWords = /\b(?:data|bundle|plan|\d+(?:\.\d+)?\s*(?:gb|mb))\b/.test(t);
  const recurring = says || (period && (!planWords || /\brenew\b/.test(t)));
  const topup = /\b(?:airtime|data|recharge|top[\s-]*up|bundle|\d+(?:\.\d+)?\s*gb)\b/.test(t);
  const other = /\b(?:send|transfer|dstv|gotv|electricity|meter|cable|sav(?:e|ings)|wallet)\b/.test(
    t,
  );
  return recurring && topup && !other ? "topups" : null;
}
