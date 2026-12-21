// The Nella mobile API client (19 Nov 2026).
//
// One place that knows the base URL, the tokens, the device id and the shape
// of a refusal. Components never call fetch directly: the session is rotated
// here (one shared refresh at a time, early when the token is about to run
// out; a 401 gets one refresh, then the customer is signed out and
// UNAUTHORIZED_EVENT fires), and every money call goes through the v1
// surface the server actually implements.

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
}

export interface Transaction {
  id: string;
  reference: string;
  type: "credit" | "debit";
  amountMinor: number;
  currency: string;
  description: string;
  createdAt: string;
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
      if (!session) session = isStoredSession(parsed) ? parsed : null;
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

function saveSession(next: StoredSession): void {
  session = next;
  void persist(SESSION_KEY, JSON.stringify(next));
}

function clearSession(): void {
  session = null;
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

async function call<T>(path: string, init: CallInit = {}): Promise<T> {
  const { timeoutMs, ...request } = init;
  const controller = timeoutMs ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      ...request,
      ...(controller ? { signal: controller.signal } : {}),
      headers: {
        accept: "application/json",
        ...(request.body ? { "content-type": "application/json" } : {}),
        ...(request.headers || {}),
      },
    });
  } catch {
    if (controller?.signal.aborted)
      throw new ApiError(0, "timeout", "Nella took too long to answer. Check your connection.");
    throw new ApiError(0, "offline", "You’re offline. Check your connection and try again.");
  } finally {
    if (timer) clearTimeout(timer);
  }
  const text = await res.text();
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
      }>("/api/mobile/v1/auth/refresh", {
        method: "POST",
        headers: { "x-nella-device": deviceId() },
        body: JSON.stringify({ refreshToken: current.refreshToken, deviceId: deviceId() }),
      });
      // Signed out (or someone else signed in) while this was in flight.
      if (session !== current) return session !== null;
      saveSession({
        accessToken: rotated.accessToken,
        refreshToken: rotated.refreshToken,
        expiresAt: Date.now() + rotated.expiresIn * 1000,
        user: current.user,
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
    return await call<T>(path, {
      ...init,
      headers: { ...authHeaders(first.accessToken), ...(init.headers || {}) },
    });
  } catch (error) {
    if (!(error instanceof ApiError) || error.status !== 401) throw error;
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
      if (retryError instanceof ApiError && retryError.status === 401) {
        if (session === now) sessionEnded("Your session expired. Please sign in again.");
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
    body: JSON.stringify({ phone, pin, deviceId: deviceId() }),
  });
  signedOutReason = null;
  saveSession({
    accessToken: res.accessToken,
    refreshToken: res.refreshToken,
    expiresAt: Date.now() + res.expiresIn * 1000,
    user: res.user,
  });
  return { user: res.user };
}

/** End the session here and on the server. Resolves once the local copy is gone. */
export async function signOut(): Promise<void> {
  await initSession();
  const had = session;
  clearSession();
  await writes;
  if (!had) return;
  // Best effort: the local session is gone either way.
  try {
    await call("/api/mobile/v1/auth/logout", {
      method: "POST",
      headers: authHeaders(had.accessToken),
      timeoutMs: 8_000,
    });
  } catch {
    /* offline, or already expired */
  }
}

/** Re-read the account (name, tier, KYC) after sign-in, on launch and on resume. */
export async function me(): Promise<PublicUser> {
  const res = await authed<{ ok: true; user: PublicUser }>("/api/mobile/v1/me");
  if (session) saveSession({ ...session, user: res.user });
  return res.user;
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

export async function history(
  page = 1,
  pageSize = 50,
): Promise<{
  transactions: Transaction[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}> {
  return authed(`/api/mobile/v1/history?page=${page}&pageSize=${pageSize}`);
}

export async function beneficiaries(): Promise<Beneficiary[]> {
  const res = await authed<{ ok: true; beneficiaries: Beneficiary[] }>(
    "/api/mobile/v1/beneficiaries",
  );
  return res.beneficiaries;
}

export async function removeBeneficiary(account: string, bank: string): Promise<void> {
  const query = `account=${encodeURIComponent(account)}&bank=${encodeURIComponent(bank)}`;
  await authed(`/api/mobile/v1/beneficiaries?${query}`, { method: "DELETE" });
}

export async function nameEnquiry(
  account: string,
  bank: string,
): Promise<{ ok: true; name: string; account: string } | { ok: false; message: string }> {
  return authed("/api/mobile/v1/transfer/name-enquiry", {
    method: "POST",
    body: JSON.stringify({ account, bank }),
  });
}

export async function quoteTransfer(input: {
  amountMinor: number;
  toAccount: string;
  toBank: string;
  narration?: string;
}): Promise<TransferQuote> {
  return authed("/api/mobile/v1/transfer/quote", {
    method: "POST",
    body: JSON.stringify(input),
  });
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

export async function billBillers(category: BillCategory): Promise<MobileBiller[]> {
  const res = await authed<{ ok: true; billers: MobileBiller[] }>(
    `/api/mobile/v1/bills/billers?category=${category}`,
  );
  return res.billers;
}

export async function billItems(billerId: string): Promise<{
  biller: MobileBiller;
  items: MobileBillItem[];
  openAmount: boolean;
}> {
  return authed(`/api/mobile/v1/bills/items?billerId=${encodeURIComponent(billerId)}`);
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
  const res = await authed<{ ok: true; receipt: ReceiptPreview }>(
    `/api/mobile/v1/receipt?reference=${encodeURIComponent(reference)}`,
  );
  return res.receipt;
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
  user: PublicUser;
}): Promise<void> {
  await initSession();
  signedOutReason = null;
  saveSession({
    accessToken: res.accessToken,
    refreshToken: res.refreshToken,
    expiresAt: Date.now() + res.expiresIn * 1000,
    user: res.user,
  });
}

/** An authenticated binary download (statement PDF). One silent refresh on 401. */
export async function apiBlob(path: string, init: RequestInit = {}): Promise<Blob> {
  await initSession();
  if (!session) throw unauthorized();
  const attempt = async (token: string) => {
    try {
      return await fetch(`${API_BASE}${path}`, {
        ...init,
        headers: { ...authHeaders(token), ...(init.headers || {}) },
      });
    } catch {
      throw new ApiError(0, "offline", "You’re offline. Check your connection and try again.");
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
