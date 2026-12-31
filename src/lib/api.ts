// The Nella mobile API client (19 Nov 2026).
//
// One place that knows the base URL, the tokens, the device id and the shape
// of a refusal. Components never call fetch directly: the session is rotated
// here (one shared refresh at a time, early when the token is about to run
// out; a 401 gets one refresh, then the customer is signed out and
// UNAUTHORIZED_EVENT fires), and every money call goes through the v1
// surface the server actually implements.

import { recordRequest, startDiag } from "./diag";

const DEFAULT_BASE = "https://usenella.com";

/** Store builds talk to production; dev builds can point at dev.usenella.com. */
const API_BASE = (() => {
  const configured = (import.meta.env["VITE_API_BASE"] as string | undefined)?.trim();
  return (configured || DEFAULT_BASE).replace(/\/+$/, "");
})();

export interface PublicUser {
  phone: string;
  fullName: string | null;
  tier: number;
  status: string;
  accountNumber: string | null;
  bankName: string;
  onboardingComplete: boolean;
  kycStep: number;
  /**
   * A personal Nella account (27 Dec 2026). False for a business-only sign-in
   * ("I have a business on Nella"): no chat, balance or personal money, only
   * the business side. An older server never sends it: true.
   */
  hasPersonal: boolean;
  /** Businesses this login can open (own number and linked numbers); null when the server did not say. */
  businesses: number | null;
  /**
   * The customer's email on file and whether a 6-digit code confirmed it
   * (28 Dec 2026; /me and the sign-in user carry both). An older server
   * sends neither: no email, not verified.
   */
  email: string | null;
  emailVerified: boolean;
}

/** A personal account the chat and the money screens can use. */
export function hasPersonalAccount(user: PublicUser | null | undefined): boolean {
  return !!user && user.hasPersonal !== false;
}

export interface Transaction {
  id: string;
  reference: string;
  type: "credit" | "debit";
  amountMinor: number;
  currency: string;
  description: string;
  createdAt: string;
  /** "pending" | "failed" | "reversed" … only when the server says (it may not). */
  status?: string;
}

export interface Beneficiary {
  name: string;
  account: string;
  bank: string;
}

export type TransferQuote =
  | {
      ok: true;
      reference: string;
      toName: string;
      toAccount: string;
      toBank: string;
      amountMinor: number;
      feeMinor: number;
      totalMinor: number;
      nellaFree: boolean;
      duplicateWarn: string | null;
      expiresIn: number;
    }
  | {
      ok: false;
      reason: string;
      shortByMinor: number | null;
      maxSendableMinor: number | null;
    };

export type ExecuteResult = {
  ok: boolean;
  message: string;
  /** e.g. "already_processed", "no_pending", "expired". */
  code?: string;
  /** With code "already_processed": SENT/SUCCESS, UNKNOWN/PROCESSING or FAILED. */
  status?: string;
  retryable?: boolean;
  /** A scheduled or repeating transfer was saved for later: no money moved, no receipt. */
  scheduled?: boolean;
};

export interface MobileBiller {
  id: string;
  name: string;
  division: string;
  product: string;
}

export interface MobileBillItem {
  code: string;
  name: string;
  amountMinor: number;
  fixed: boolean;
}

export type BillQuote =
  | {
      ok: true;
      reference: string;
      billerName: string;
      itemName: string;
      customerId: string;
      customerName?: string;
      customerAddress?: string;
      amountMinor: number;
      convenienceMinor: number;
      totalMinor: number;
      expiresIn: number;
    }
  | { ok: false; message: string };

export interface ReceiptPreview {
  title: string;
  amount: number;
  amountMinor: number;
  rows: [string, string][];
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
  }
}

// ---------------------------------------------------------------------------
// Storage. Tokens and the device id live in the platform's protected store
// (Keychain / Android Keystore) through secure-store; the browser build keeps
// them in localStorage. Reads are async, so the app awaits `initSession()`
// before deciding where to go.

const SESSION_KEY = "nella.auth.v1";
const DEVICE_KEY = "nella.device.v1";

/** Fired on window when the session is gone and the customer must sign in again. */
export const UNAUTHORIZED_EVENT = "nella-unauthorized";

/**
 * Fired on window when a personal-banking call was refused because this is a
 * business-only sign-in (403 no_personal_account): the app goes to the
 * business side and offers to open or link a personal account instead of
 * showing an error.
 */
export const NO_PERSONAL_EVENT = "nella-no-personal";

interface StoredSession {
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
  user: PublicUser;
}

let session: StoredSession | null = null;
let device: string | null = null;
let ready: Promise<void> | null = null;
let writes: Promise<unknown> = Promise.resolve();

const text = (v: unknown, fallback = ""): string => (typeof v === "string" ? v : fallback);
const finite = (v: unknown, fallback = 0): number => {
  const n = typeof v === "string" && v.trim() !== "" ? Number(v) : v;
  return typeof n === "number" && Number.isFinite(n) ? n : fallback;
};
const record = (v: unknown): Record<string, unknown> =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};

/**
 * The account as the screens expect it, whatever an older app version saved
 * or an older server sent (missing kycStep, fullName "" instead of null…).
 */
export function readPublicUser(value: unknown): PublicUser {
  const v = record(value);
  const fullName = text(v["fullName"]).trim();
  const accountNumber = text(v["accountNumber"]).trim();
  const email = text(v["email"]).trim().slice(0, 254);
  return {
    phone: text(v["phone"]),
    fullName: fullName || null,
    tier: finite(v["tier"], 1),
    status: text(v["status"]),
    accountNumber: accountNumber || null,
    bankName: text(v["bankName"]) || "VFD Microfinance Bank",
    onboardingComplete: v["onboardingComplete"] === true,
    kycStep: finite(v["kycStep"], 0),
    hasPersonal: v["hasPersonal"] !== false,
    businesses:
      v["businesses"] === undefined || v["businesses"] === null
        ? null
        : Math.max(0, Math.floor(finite(v["businesses"], 0))),
    email: email || null,
    emailVerified: !!email && v["emailVerified"] === true,
  };
}

function isStoredSession(value: unknown): value is StoredSession {
  if (!value || typeof value !== "object") return false;
  const v = value as Partial<StoredSession>;
  return (
    typeof v.accessToken === "string" &&
    typeof v.refreshToken === "string" &&
    typeof v.expiresAt === "number" &&
    !!v.user &&
    typeof v.user === "object" &&
    typeof (v.user as PublicUser).phone === "string"
  );
}

function newDeviceId(): string {
  const bytes = new Uint8Array(16);
  if (typeof crypto !== "undefined" && crypto.getRandomValues) crypto.getRandomValues(bytes);
  else for (let i = 0; i < bytes.length; i += 1) bytes[i] = Math.floor(Math.random() * 256);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Writes are queued so a quick rotate-then-sign-out can never land out of order. */
function persist(key: string, value: string | null): Promise<void> {
  const run = writes.then(async () => {
    const { secureRemove, secureSet } = await import("./secure-store");
    try {
      if (value === null) await secureRemove(key);
      else await secureSet(key, value);
    } catch {
      /* storage unavailable: the session stays in memory for this launch */
    }
  });
  writes = run;
  return run;
}

/**
 * Load the stored session and device id. Every screen that reads the session
 * awaits this first; it runs once per launch.
 */
export function initSession(): Promise<void> {
  ready ??= (async () => {
    const { secureGet } = await import("./secure-store");
    try {
      const stored = await secureGet(DEVICE_KEY);
      device = stored && /^[\w.:-]{8,128}$/.test(stored) ? stored : null;
    } catch {
      device = null;
    }
    if (!device) {
      device = newDeviceId();
      void persist(DEVICE_KEY, device);
    }
    try {
      const raw = await secureGet(SESSION_KEY);
      const parsed: unknown = raw ? JSON.parse(raw) : null;
      // Unless something signed in while we were loading.
      if (!session)
        session = isStoredSession(parsed) ? { ...parsed, user: readPublicUser(parsed.user) } : null;
    } catch {
      /* unreadable: signed out */
    }
  })();
  return ready;
}

/** A stable, opaque per-install id. The server binds refresh tokens to it. */
function deviceId(): string {
  device ??= newDeviceId();
  return device;
}

export function currentUser(): PublicUser | null {
  return session?.user ?? null;
}

/** Fired when the signed-in account's email details change (a /me refresh, a code confirmed). */
export const USER_CHANGED_EVENT = "nella-user";

function saveSession(next: StoredSession): void {
  const before = session?.user;
  session = next;
  void persist(SESSION_KEY, JSON.stringify(next));
  if (
    typeof window !== "undefined" &&
    (before?.email !== next.user.email || before?.emailVerified !== next.user.emailVerified)
  )
    window.dispatchEvent(new Event(USER_CHANGED_EVENT));
}

function clearSession(): void {
  session = null;
  clearBillCache();
  void persist(SESSION_KEY, null);
}

// The reason the last session ended, for the sign-in screen to show once.
let signedOutReason: string | null = null;

/** Read (and forget) why the customer was signed out. */
export function takeSignedOutReason(): string | null {
  const reason = signedOutReason;
  signedOutReason = null;
  return reason;
}

function sessionEnded(message: string): void {
  clearSession();
  signedOutReason = message;
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(UNAUTHORIZED_EVENT, { detail: message }));
  }
}

// ---------------------------------------------------------------------------
// Requests

interface ErrorEnvelope {
  error?: { code?: unknown; message?: unknown };
}

type CallInit = RequestInit & { timeoutMs?: number };

/**
 * Every request has a time limit, so a bad connection ends in a clear
 * message instead of a spinner that never stops. Money executes pass their
 * own longer limit (and a lost answer is settled by payment-reconcile, never
 * re-sent blind); uploads get longer too.
 */
export const DEFAULT_TIMEOUT_MS = 15_000;
export const UPLOAD_TIMEOUT_MS = 60_000;

const isUpload = (body: unknown) =>
  (typeof FormData !== "undefined" && body instanceof FormData) ||
  (typeof Blob !== "undefined" && body instanceof Blob);

/** How long a failed read waits before its one automatic second try. */
export const GET_RETRY_DELAY_MS = 350;

/** A read that never reached Nella, or met a gateway hiccup: worth one more try. */
function worthRetrying(error: unknown): boolean {
  if (!(error instanceof ApiError)) return false;
  if (error.status === 502 || error.status === 503 || error.status === 504) return true;
  // A dropped connection, not a time-out (that already waited long enough)
  // and not a phone that knows it is offline.
  return (
    error.status === 0 &&
    error.code === "offline" &&
    !(typeof navigator !== "undefined" && navigator.onLine === false)
  );
}

/**
 * One request, with ONE automatic retry for reads only (GET, no body) after
 * a short pause. Anything that changes something — every POST, PUT, PATCH and
 * DELETE, so every quote, payment and PIN — is sent exactly once: a lost
 * payment answer is settled by payment-reconcile, never by sending it again.
 */
async function call<T>(path: string, init: CallInit = {}): Promise<T> {
  const method = (init.method ?? "GET").toUpperCase();
  try {
    return await callOnce<T>(path, init);
  } catch (error) {
    if (method !== "GET" || init.body || init.signal?.aborted || !worthRetrying(error)) throw error;
    await new Promise((resolve) => setTimeout(resolve, GET_RETRY_DELAY_MS));
    if (init.signal?.aborted) throw error;
    return callOnce<T>(path, init);
  }
}

async function callOnce<T>(path: string, init: CallInit = {}): Promise<T> {
  const { timeoutMs: asked, ...request } = init;
  const timeoutMs = asked ?? (isUpload(request.body) ? UPLOAD_TIMEOUT_MS : DEFAULT_TIMEOUT_MS);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  // A caller's own signal (a cancelled reply) still cancels the request.
  const outer = request.signal;
  if (outer) {
    if (outer.aborted) controller.abort();
    else outer.addEventListener("abort", () => controller.abort(), { once: true });
  }
  const method = request.method ?? "GET";
  const began = Date.now();
  let res: Response;
  let text: string;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      ...request,
      signal: controller.signal,
      headers: {
        accept: "application/json",
        ...(request.body ? { "content-type": "application/json" } : {}),
        ...(request.headers || {}),
      },
    });
    // The limit covers the whole answer, not just its first byte.
    text = await res.text();
  } catch {
    if (controller.signal.aborted && !outer?.aborted) {
      recordRequest(path, method, Date.now() - began, "timeout");
      throw new ApiError(0, "timeout", "Nella took too long to answer. Check your connection.");
    }
    throw new ApiError(0, "offline", "You’re offline. Check your connection and try again.");
  } finally {
    clearTimeout(timer);
  }
  recordRequest(path, method, Date.now() - began, res.status);
  let body: unknown = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = null;
  }
  if (!res.ok) {
    const envelope = (body || {}) as ErrorEnvelope;
    const code =
      typeof envelope.error?.code === "string" ? envelope.error.code : `http_${res.status}`;
    const message =
      typeof envelope.error?.message === "string"
        ? envelope.error.message
        : "Something went wrong. Please try again.";
    throw new ApiError(res.status, code, message);
  }
  return body as T;
}

function authHeaders(token: string): Record<string, string> {
  return { authorization: `Bearer ${token}`, "x-nella-device": deviceId() };
}

// The hang detector sends its batches with this session (see diag.ts).
startDiag(API_BASE, () => (session ? authHeaders(session.accessToken) : {}));

/** Refresh this long before the access token runs out. */
const REFRESH_EARLY_MS = 60_000;

let refreshing: Promise<boolean> | null = null;

/**
 * Rotate the tokens. Single-flight: every caller that needs a refresh at the
 * same moment shares one request, because the server treats a replayed
 * refresh token as theft and revokes the whole session.
 */
function refreshSession(): Promise<boolean> {
  refreshing ??= (async () => {
    const current = session;
    if (!current?.refreshToken) return false;
    try {
      const rotated = await call<{
        ok: true;
        accessToken: string;
        refreshToken: string;
        expiresIn: number;
        user?: unknown;
      }>("/api/mobile/v1/auth/refresh", {
        method: "POST",
        headers: { "x-nella-device": deviceId() },
        body: JSON.stringify({ refreshToken: current.refreshToken, deviceId: deviceId() }),
      });
      // Signed out (or someone else signed in) while this was in flight.
      if (session !== current) return session !== null;
      const grant = requireGrant(rotated);
      // Newer servers send the account with the tokens (personal or business-only).
      const fresh =
        rotated.user && typeof rotated.user === "object" ? readPublicUser(rotated.user) : null;
      saveSession({
        ...grant,
        expiresAt: Date.now() + rotated.expiresIn * 1000,
        user: fresh?.phone ? fresh : current.user,
      });
      return true;
    } catch (error) {
      // No answer is not a refusal: keep the session and let the caller say offline.
      if (error instanceof ApiError && (error.status === 0 || error.status >= 500)) throw error;
      if (session === current) sessionEnded("Your session expired. Please sign in again.");
      return false;
    }
  })().finally(() => {
    refreshing = null;
  });
  return refreshing;
}

function unauthorized(): ApiError {
  return new ApiError(401, "unauthorized", "Your session expired. Please sign in again.");
}

/**
 * A 401 that means the session is no good. A 401 with another code is a
 * refusal of what was typed (wrong_pin, invalid_credentials): it must never
 * sign the customer out.
 */
function sessionRefused(error: unknown): error is ApiError {
  return (
    error instanceof ApiError &&
    error.status === 401 &&
    (error.code === "unauthorized" || error.code === "http_401")
  );
}

/** A personal route refused a business-only sign-in: tell the app (it rethrows as usual). */
function noticeNoPersonal(error: unknown): void {
  if (
    error instanceof ApiError &&
    error.status === 403 &&
    error.code === "no_personal_account" &&
    typeof window !== "undefined"
  )
    window.dispatchEvent(new CustomEvent(NO_PERSONAL_EVENT, { detail: error.message }));
}

/**
 * Told whenever an authenticated call succeeds (audit2 security-api-5: a
 * balance that failed to load is read again once Nella answers). Listeners
 * must be cheap; one throwing never breaks the call.
 */
const authedOkListeners = new Set<() => void>();
export function onAuthedSuccess(listener: () => void): () => void {
  authedOkListeners.add(listener);
  return () => authedOkListeners.delete(listener);
}
function noteAuthedOk(): void {
  for (const listener of authedOkListeners) {
    try {
      listener();
    } catch {
      /* a listener never breaks a call */
    }
  }
}

/** An authenticated call: refreshes early, one silent refresh on 401, then signed out. */
async function authed<T>(path: string, init: CallInit = {}): Promise<T> {
  await initSession();
  if (!session) throw unauthorized();
  if (refreshing || session.expiresAt - Date.now() < REFRESH_EARLY_MS) {
    // A failed early refresh because we are offline still lets the call try.
    const ok = await refreshSession().catch(() => true);
    if (!ok || !session) throw unauthorized();
  }
  const first = session;
  try {
    const out = await call<T>(path, {
      ...init,
      headers: { ...authHeaders(first.accessToken), ...(init.headers || {}) },
    });
    noteAuthedOk();
    return out;
  } catch (error) {
    noticeNoPersonal(error);
    if (!sessionRefused(error)) throw error;
    // Another call may already have rotated the token while this one was out.
    const rotated = session !== first && session !== null;
    if (!rotated && !(await refreshSession())) throw unauthorized();
    const now = session as StoredSession | null;
    if (!now) throw unauthorized();
    try {
      return await call<T>(path, {
        ...init,
        headers: { ...authHeaders(now.accessToken), ...(init.headers || {}) },
      });
    } catch (retryError) {
      noticeNoPersonal(retryError);
      if (sessionRefused(retryError)) {
        // A personal account that appeared on a business-only number says so
        // ("Sign in again with your Nella PIN to open your personal account.").
        const why =
          retryError.code === "unauthorized" && retryError.message
            ? retryError.message
            : "Your session expired. Please sign in again.";
        if (session === now) sessionEnded(why);
        throw unauthorized();
      }
      throw retryError;
    }
  }
}

// ---------------------------------------------------------------------------
// Auth

export interface SignInResult {
  user: PublicUser;
}

/**
 * A session is only ever saved from a reply that really granted one: anything
 * else (an `ok:false` refusal sent with HTTP 200, a proxy page, an empty body)
 * is refused here instead of signing the customer into an empty account.
 */
function requireGrant(res: unknown): { accessToken: string; refreshToken: string } {
  const r = (res ?? {}) as {
    ok?: unknown;
    accessToken?: unknown;
    refreshToken?: unknown;
    message?: unknown;
    code?: unknown;
  };
  const errMsg =
    typeof r.message === "string" && r.message.trim()
      ? r.message
      : "Couldn’t sign you in. Check your number and PIN, then try again.";
  if (
    r.ok === false ||
    typeof r.accessToken !== "string" ||
    !r.accessToken ||
    typeof r.refreshToken !== "string" ||
    !r.refreshToken
  )
    throw new ApiError(401, typeof r.code === "string" ? r.code : "bad_credentials", errMsg);
  return { accessToken: r.accessToken, refreshToken: r.refreshToken };
}

export async function signIn(phone: string, pin: string): Promise<SignInResult> {
  await initSession();
  const res = await call<{
    ok: true;
    accessToken: string;
    refreshToken: string;
    expiresIn: number;
    user: PublicUser;
  }>("/api/mobile/v1/auth/login", {
    method: "POST",
    headers: { "x-nella-device": deviceId() },
    // The same capabilities as signInWithPin (signin-code.ts; audit 2,
    // app-auth-3), so every app login is on one path: the server answers a
    // login without them from an unknown phone with update_required.
    body: JSON.stringify({
      phone,
      pin,
      deviceId: deviceId(),
      capabilities: ["signin_code", "signin_code_reuse"],
    }),
  });
  const grant = requireGrant(res);
  signedOutReason = null;
  const user = readPublicUser(res.user);
  saveSession({
    ...grant,
    expiresAt: Date.now() + finite(res.expiresIn, 1800) * 1000,
    user,
  });
  return { user };
}

/**
 * Sign-out, phone half: the session leaves the phone now, with no network.
 * Returns the access token the server half needs (null: nobody signed in).
 */
export async function endSessionLocally(): Promise<string | null> {
  await initSession();
  const had = session;
  clearSession();
  await writes;
  return had?.accessToken ?? null;
}

/**
 * Sign-out, server half: revokes the session, this device’s push tokens and
 * its business proof (api.mobile.v1.auth.logout). Best effort with the token
 * captured before the session left the phone; it never throws.
 */
export async function logoutOnServer(accessToken: string): Promise<void> {
  try {
    await call("/api/mobile/v1/auth/logout", {
      method: "POST",
      headers: authHeaders(accessToken),
      timeoutMs: 8_000,
    });
  } catch {
    /* offline, or already expired: the session runs out on the server */
  }
}

/** End the session here and on the server. Resolves once the local copy is gone. */
export async function signOut(): Promise<void> {
  const token = await endSessionLocally();
  if (token) await logoutOnServer(token);
}

/**
 * Replace the signed-in account's details with what the server just sent
 * (personal/open turns a business-only sign-in into a personal one).
 */
export function updateStoredUser(value: unknown): PublicUser | null {
  if (!session) return null;
  const user = readPublicUser(value);
  if (!user.phone) return session.user;
  saveSession({ ...session, user });
  return user;
}

/** Re-read the account (name, tier, KYC) after sign-in, on launch and on resume. */
export async function me(): Promise<PublicUser> {
  const res = await authed<{ ok: true; user: unknown }>("/api/mobile/v1/me");
  const user = readPublicUser(res?.user);
  if (session) saveSession({ ...session, user });
  return user;
}

// ---------------------------------------------------------------------------
// Money

export async function balance(): Promise<{
  balanceMinor: number;
  currency: string;
  accountNumber: string;
  bankName: string;
  asOf: string;
}> {
  return authed("/api/mobile/v1/balance");
}

const ABSORBED_CHARGE = /bank charge absorbed by nella/i;

/**
 * A "bank charge absorbed by Nella" line (owner decision, 31 Dec 2026): Nella
 * paid that charge, so it is not the customer's money out. The server stops
 * sending them; this keeps an older server's or a cached answer's lines out too.
 */
export function isAbsorbedBankCharge(raw: unknown): boolean {
  const t = record(raw);
  return ["description", "memo", "narration", "remarks"].some((key) =>
    ABSORBED_CHARGE.test(text(t[key])),
  );
}

export async function history(
  page = 1,
  pageSize = 50,
  /** A search in the customer's own words ("Tunde last week", "DSTV"). */
  q = "",
): Promise<{
  transactions: Transaction[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}> {
  const res = record(
    await authed<unknown>(
      `/api/mobile/v1/history?page=${page}&pageSize=${pageSize}${q.trim() ? `&q=${encodeURIComponent(q.trim().slice(0, 200))}` : ""}`,
    ),
  );
  const transactions = (Array.isArray(res["transactions"]) ? res["transactions"] : []).flatMap(
    (raw): Transaction[] => {
      const t = record(raw);
      const id = text(t["id"]) || String(finite(t["id"], 0) || "");
      const reference = text(t["reference"]) || id;
      if (!reference) return [];
      // Nella's own bank charge (it paid it, not the customer): never a line in Activity.
      if (isAbsorbedBankCharge(t)) return [];
      return [
        {
          id: id || reference,
          reference,
          type: t["type"] === "credit" ? "credit" : "debit",
          amountMinor: finite(t["amountMinor"]),
          currency: text(t["currency"]) || "NGN",
          description: text(t["description"]) || (t["type"] === "credit" ? "Credit" : "Debit"),
          createdAt: text(t["createdAt"]),
          ...(text(t["status"]).trim() ? { status: text(t["status"]).trim().toLowerCase() } : {}),
        },
      ];
    },
  );
  return {
    transactions,
    total: finite(res["total"], transactions.length),
    page: finite(res["page"], page),
    pageSize: finite(res["pageSize"], pageSize),
    totalPages: finite(res["totalPages"], 1),
  };
}

export async function beneficiaries(): Promise<Beneficiary[]> {
  // The server lists {accountNo, bank, name, kind}; older builds sent `account`.
  const res = record(await authed<unknown>("/api/mobile/v1/beneficiaries"));
  const list = Array.isArray(res["beneficiaries"]) ? res["beneficiaries"] : [];
  return list.flatMap((raw): Beneficiary[] => {
    const b = record(raw);
    const account = text(b["account"]) || text(b["accountNo"]);
    if (!account) return [];
    return [{ name: text(b["name"]) || "Saved recipient", account, bank: text(b["bank"]) }];
  });
}

export async function removeBeneficiary(account: string, bank: string): Promise<void> {
  const query = `account=${encodeURIComponent(account)}&bank=${encodeURIComponent(bank)}`;
  await authed(`/api/mobile/v1/beneficiaries?${query}`, { method: "DELETE" });
}

/**
 * A refusal the customer can read. Some server paths pass an internal word
 * through ("rails", "timeout"); those never reach the screen.
 */
export function readableRefusal(value: unknown, fallback: string): string {
  const words = typeof value === "string" ? value.trim() : "";
  return words && !/^[a-z0-9_]+$/.test(words) ? words : fallback;
}

export async function nameEnquiry(
  account: string,
  bank: string,
): Promise<{ ok: true; name: string; account: string } | { ok: false; message: string }> {
  const res = record(
    await authed<unknown>("/api/mobile/v1/transfer/name-enquiry", {
      method: "POST",
      body: JSON.stringify({ account, bank }),
    }),
  );
  const name = text(res["name"]).trim();
  if (res["ok"] === true && name)
    return { ok: true, name, account: text(res["account"]) || account };
  return {
    ok: false,
    message: readableRefusal(res["message"], "The bank couldn’t confirm that account right now."),
  };
}

/** Transfer quote refusals carry `reason`; make sure it is words and the figures are numbers or null. */
export function readTransferQuote(value: unknown): TransferQuote {
  const v = record(value);
  if (v["ok"] === true) return v as unknown as TransferQuote;
  const orNull = (n: unknown) => (typeof n === "number" && Number.isFinite(n) ? n : null);
  return {
    ok: false,
    reason: readableRefusal(
      v["reason"] ?? v["message"],
      "Nella couldn’t prepare that transfer right now. Nothing was sent — please try again.",
    ),
    shortByMinor: orNull(v["shortByMinor"]),
    maxSendableMinor: orNull(v["maxSendableMinor"]),
  };
}

export async function quoteTransfer(input: {
  amountMinor: number;
  toAccount: string;
  toBank: string;
  narration?: string;
}): Promise<TransferQuote> {
  return readTransferQuote(
    await authed<unknown>("/api/mobile/v1/transfer/quote", {
      method: "POST",
      body: JSON.stringify(input),
    }),
  );
}

/** How long to wait for an execute before treating the answer as lost. */
const EXECUTE_TIMEOUT_MS = 45_000;

export async function executeTransfer(pin: string, reference: string): Promise<ExecuteResult> {
  return authed("/api/mobile/v1/transfer/execute", {
    method: "POST",
    body: JSON.stringify({ pin, reference }),
    timeoutMs: EXECUTE_TIMEOUT_MS,
  });
}

// ---------------------------------------------------------------------------
// Bills

export type BillCategory = "airtime" | "data" | "electricity" | "cable";

/**
 * Billers and their plans change rarely, and one purchase used to ask for
 * them three times (choices, review, quote). Kept for the session for a few
 * minutes; two callers at once share one request; a failure is never kept.
 * Prices are still the server's: every purchase is quoted again before a PIN.
 */
export const BILL_CACHE_MS = 10 * 60_000;
type Kept<T> = { at: number; value: Promise<T> };
const billerCache = new Map<string, Kept<MobileBiller[]>>();
const itemCache = new Map<string, Kept<BillItemsResult>>();

function kept<T>(cache: Map<string, Kept<T>>, key: string, load: () => Promise<T>): Promise<T> {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < BILL_CACHE_MS) return hit.value;
  const value = load();
  const entry = { at: Date.now(), value };
  cache.set(key, entry);
  value.catch(() => {
    if (cache.get(key) === entry) cache.delete(key);
  });
  return value;
}

/** Forget the kept billers and plans (sign-out, tests). */
export function clearBillCache(): void {
  billerCache.clear();
  itemCache.clear();
}

/** Warm the biller list (and nothing else) so the first question is instant. */
export function prefetchBillers(category: BillCategory): void {
  void billBillers(category).catch(() => undefined);
}

export function billBillers(category: BillCategory): Promise<MobileBiller[]> {
  return kept(billerCache, category, () => loadBillers(category));
}

export interface BillItemsResult {
  biller: MobileBiller;
  items: MobileBillItem[];
  openAmount: boolean;
}

export function billItems(billerId: string): Promise<BillItemsResult> {
  return kept(itemCache, billerId, () => loadBillItems(billerId));
}

async function loadBillers(category: BillCategory): Promise<MobileBiller[]> {
  const res = record(await authed<unknown>(`/api/mobile/v1/bills/billers?category=${category}`));
  return (Array.isArray(res["billers"]) ? res["billers"] : []).flatMap((raw): MobileBiller[] => {
    const b = record(raw);
    const id = text(b["id"]);
    return id
      ? [
          {
            id,
            name: text(b["name"]) || id,
            division: text(b["division"]),
            product: text(b["product"]),
          },
        ]
      : [];
  });
}

async function loadBillItems(billerId: string): Promise<BillItemsResult> {
  const res = record(
    await authed<unknown>(`/api/mobile/v1/bills/items?billerId=${encodeURIComponent(billerId)}`),
  );
  const b = record(res["biller"]);
  const items = (Array.isArray(res["items"]) ? res["items"] : []).flatMap(
    (raw): MobileBillItem[] => {
      const i = record(raw);
      const code = text(i["code"]);
      return code
        ? [
            {
              code,
              name: text(i["name"]) || code,
              amountMinor: finite(i["amountMinor"]),
              fixed: i["fixed"] === true,
            },
          ]
        : [];
    },
  );
  return {
    biller: {
      id: text(b["id"]) || billerId,
      name: text(b["name"]),
      division: text(b["division"]),
      product: text(b["product"]),
    },
    items,
    openAmount: res["openAmount"] === true,
  };
}

export async function quoteBill(input: {
  billerId: string;
  paymentItem?: string;
  itemName?: string;
  customerId: string;
  amountMinor?: number;
}): Promise<BillQuote> {
  return authed("/api/mobile/v1/bills/quote", { method: "POST", body: JSON.stringify(input) });
}

export async function executeBill(pin: string, reference: string): Promise<ExecuteResult> {
  return authed("/api/mobile/v1/bills/execute", {
    method: "POST",
    body: JSON.stringify({ pin, reference }),
    timeoutMs: EXECUTE_TIMEOUT_MS,
  });
}

// ---------------------------------------------------------------------------
// Receipts

export async function receipt(reference: string): Promise<ReceiptPreview> {
  const res = record(
    await authed<unknown>(`/api/mobile/v1/receipt?reference=${encodeURIComponent(reference)}`),
  );
  const r = record(res["receipt"]);
  const amountMinor = finite(r["amountMinor"], Number.NaN);
  const amount = finite(r["amount"], Number.isFinite(amountMinor) ? amountMinor / 100 : 0);
  const rows = (Array.isArray(r["rows"]) ? r["rows"] : []).flatMap((row): [string, string][] =>
    Array.isArray(row) && typeof row[0] === "string"
      ? [[row[0], typeof row[1] === "string" ? row[1] : String(row[1] ?? "")]]
      : [],
  );
  return {
    title: text(r["title"]) || "Receipt",
    amount,
    amountMinor: Number.isFinite(amountMinor) ? amountMinor : Math.round(amount * 100),
    rows,
  };
}

// ---------------------------------------------------------------------------
// Banks and account safety

export interface Bank {
  code: string;
  name: string;
}

let bankList: Promise<Bank[]> | null = null;

/** Every bank VFD can send to — the same list chat uses. Cached for the session. */
export function banks(): Promise<Bank[]> {
  bankList ??= authed<{ ok: true; banks: Bank[] }>("/api/mobile/v1/banks")
    .then((res) => (Array.isArray(res.banks) ? res.banks : []))
    .catch((error: unknown) => {
      bankList = null;
      throw error;
    });
  return bankList;
}

/** The customer's emergency stop. Only support can unfreeze. */
export async function freezeAccount(): Promise<{ status: string; message: string }> {
  return authed("/api/mobile/v1/account/freeze", {
    method: "POST",
    body: JSON.stringify({ confirm: true }),
  });
}

/** Resolves once every queued write to the device store has finished. */
export async function storageSettled(): Promise<void> {
  await writes;
}

/** Test hook: forget everything in memory, as if the app had just launched. */
export function __resetForTests(): void {
  session = null;
  device = null;
  ready = null;
  refreshing = null;
  signedOutReason = null;
  writes = Promise.resolve();
  bankList = null;
  clearBillCache();
}

// ---------------------------------------------------------------------------
// App v2 (Dec 2026): one door for the new client modules (api-v2.ts,
// converse.ts, push.ts, signup). Same session, refresh and error handling as
// every call above; `apiPublic` is for the signed-out sign-up steps.

export function apiRequest<T>(
  path: string,
  init: RequestInit & { timeoutMs?: number } = {},
): Promise<T> {
  return authed<T>(path, init);
}

export async function apiPublic<T>(
  path: string,
  init: RequestInit & { timeoutMs?: number } = {},
): Promise<T> {
  await initSession();
  return call<T>(path, {
    ...init,
    headers: { "x-nella-device": deviceId(), ...(init.headers || {}) },
  });
}

/** This install's device id (sent as x-nella-device). */
export async function currentDeviceId(): Promise<string> {
  await initSession();
  return deviceId();
}

/** Start a session from a sign-up completion (same shape as /auth/login). */
export async function adoptSession(res: {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  user: unknown;
}): Promise<PublicUser> {
  await initSession();
  const grant = requireGrant(res);
  signedOutReason = null;
  const user = readPublicUser(res.user);
  saveSession({
    ...grant,
    expiresAt: Date.now() + finite(res.expiresIn, 1800) * 1000,
    user,
  });
  return user;
}

/** Statement PDFs and receipt pictures can be large: a longer limit than JSON calls. */
const BLOB_TIMEOUT_MS = 45_000;

/** An authenticated binary download (statement PDF). One silent refresh on 401. */
export async function apiBlob(path: string, init: RequestInit = {}): Promise<Blob> {
  await initSession();
  if (!session) throw unauthorized();
  const attempt = async (token: string) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), BLOB_TIMEOUT_MS);
    const began = Date.now();
    try {
      const res = await fetch(`${API_BASE}${path}`, {
        ...init,
        signal: controller.signal,
        headers: { ...authHeaders(token), ...(init.headers || {}) },
      });
      recordRequest(path, init.method ?? "GET", Date.now() - began, res.status);
      return res;
    } catch {
      if (controller.signal.aborted) {
        recordRequest(path, init.method ?? "GET", Date.now() - began, "timeout");
        throw new ApiError(0, "timeout", "Nella took too long to answer. Check your connection.");
      }
      throw new ApiError(0, "offline", "You’re offline. Check your connection and try again.");
    } finally {
      clearTimeout(timer);
    }
  };
  let res = await attempt(session.accessToken);
  if (res.status === 401) {
    if (!(await refreshSession()) || !session) throw unauthorized();
    res = await attempt((session as StoredSession).accessToken);
  }
  if (!res.ok) {
    let message = "Something went wrong. Please try again.";
    let code = `http_${res.status}`;
    try {
      const body = (await res.json()) as ErrorEnvelope;
      if (typeof body.error?.message === "string") message = body.error.message;
      if (typeof body.error?.code === "string") code = body.error.code;
    } catch {
      /* not JSON */
    }
    throw new ApiError(res.status, code, message);
  }
  return res.blob();
}

/** The server this build talks to (for the Nella for Business client). */
export function apiBase(): string {
  return API_BASE;
}
