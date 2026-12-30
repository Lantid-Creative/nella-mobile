// Nella for Business inside the app (26 Dec 2026).
//
// Two doors on the server:
//  - /api/mobile/v1/business[/<action>] with the app's own session: which
//    businesses this number holds, the one-time WhatsApp code that proves the
//    number on this phone, opening a business, and the business application.
//  - /api/merchant/call with a business bearer token from /business/open: the
//    same functions the web dashboard uses (orders, point of sale, bookings,
//    the sales agent's chats). The token is kept in the phone's protected store
//    and is opened again (silently, on a device that already proved its number)
//    when it runs out.
import { ApiError, apiBase, apiRequest, currentDeviceId, currentUser } from "./api";
import { secureGet, secureRemove, secureSet } from "./secure-store";
import {
  readAgentSetup,
  readBankAccount,
  readConnectStatus,
  type AgentSetup,
  type BizBankAccount,
  type ConnectLinkStatus,
} from "./business-setup";

export type BizRole = "Owner" | "Manager" | "Accountant" | "Cashier";
export type BizProducts = "account" | "agent" | "both";

export interface BizSeat {
  businessId: string;
  name: string;
  role: BizRole;
  /** The number the seat belongs to (this login's own, or a linked one). Older servers: absent. */
  phone?: string;
  /** From a business number linked to this login (27 Dec 2026). */
  linked?: boolean;
  /** This device may open it now. Older servers: absent (use BizHome.trusted). */
  trusted?: boolean;
}

/** A business number linked to this login. */
export interface BizLink {
  phone: string;
  how: "code" | "merge";
  linkedAt: string;
  /** The link's code was confirmed on this device. */
  trusted: boolean;
  businesses: number;
}

export interface BizApplication {
  id: string;
  status: "DRAFT" | "PENDING_KYB" | "ACTIVE" | "REJECTED" | "SUSPENDED" | "AWAITING_OWNER" | string;
  products: BizProducts | null;
  name: string | null;
  regType: "RC" | "BN" | null;
  regNumber: string | null;
  tin: string | null;
  address: string | null;
  incorporatedOn: string | null;
  hasDoc: boolean;
  note: string | null;
  missing: string[];
}

/** A business our team set up for this number, waiting for it to say "yes, it's mine". */
export interface BizActivation {
  businessId: string;
  name: string;
  regType: string;
  regNumber: string;
  accountNo: string | null;
  bank: string;
  /** Already said yes once (in the chat), the PIN not chosen there. */
  confirmed: boolean;
}

export interface BizHome {
  seats: BizSeat[];
  /** This device proved the login's own number. */
  trusted: boolean;
  /** Business numbers linked to this login (empty on older servers). */
  links: BizLink[];
  /** This is a personal sign-in (older servers: true). */
  hasPersonal: boolean;
  notice: string | null;
  canApply: boolean;
  personalVerified: boolean;
  application: BizApplication | null;
  /** A staff-added business waiting for this number (older servers: absent). */
  activation?: BizActivation | null;
}

export interface OpenBusiness {
  token: string;
  expiresAt: number;
  business: { id: string; name: string };
  role: BizRole;
}

const OPEN_KEY = "nella.business.v1";
const JSON_POST = (body: unknown): RequestInit => ({
  method: "POST",
  body: JSON.stringify(body ?? {}),
});

const str = (v: unknown): string => (typeof v === "string" ? v : "");
const ROLES: BizRole[] = ["Owner", "Manager", "Accountant", "Cashier"];

/** The business home as the screens use it, whatever an older server sent. */
export function readBizHome(value: unknown): BizHome {
  const v = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  const seats = (Array.isArray(v["seats"]) ? v["seats"] : []).flatMap((raw): BizSeat[] => {
    const s = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
    const businessId = str(s["businessId"]);
    if (!businessId) return [];
    const role = ROLES.includes(s["role"] as BizRole) ? (s["role"] as BizRole) : "Cashier";
    return [
      {
        businessId,
        name: str(s["name"]) || "Your business",
        role,
        ...(str(s["phone"]) ? { phone: str(s["phone"]) } : {}),
        ...(typeof s["linked"] === "boolean" ? { linked: s["linked"] } : {}),
        ...(typeof s["trusted"] === "boolean" ? { trusted: s["trusted"] } : {}),
      },
    ];
  });
  const links = (Array.isArray(v["links"]) ? v["links"] : []).flatMap((raw): BizLink[] => {
    const l = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
    const phone = str(l["phone"]);
    if (!phone) return [];
    return [
      {
        phone,
        how: l["how"] === "merge" ? "merge" : "code",
        linkedAt: str(l["linkedAt"]),
        trusted: l["trusted"] === true,
        businesses: typeof l["businesses"] === "number" ? l["businesses"] : 0,
      },
    ];
  });
  return {
    seats,
    trusted: v["trusted"] === true,
    links,
    hasPersonal: v["hasPersonal"] !== false,
    notice: str(v["notice"]) || null,
    canApply: v["canApply"] === true,
    personalVerified: v["personalVerified"] === true,
    application: (v["application"] as BizApplication | null | undefined) ?? null,
    activation: readActivation(v["activation"]),
  };
}

function readActivation(value: unknown): BizActivation | null {
  const a = (value && typeof value === "object" ? value : null) as Record<string, unknown> | null;
  const businessId = str(a?.["businessId"]);
  if (!a || !businessId) return null;
  return {
    businessId,
    name: str(a["name"]) || "Your business",
    regType: str(a["regType"]),
    regNumber: str(a["regNumber"]),
    accountNo: str(a["accountNo"]) || null,
    bank: str(a["bank"]),
    confirmed: a["confirmed"] === true,
  };
}

// The last answer, per login, so the switcher and the business side draw at
// once while a fresh one loads.
let homeCache: { phone: string; home: BizHome; at: number } | null = null;
const listeners = new Set<(home: BizHome) => void>();

/** The business home last loaded for this number in this launch, if any. */
export function cachedBusinessHome(phone: string | null | undefined): BizHome | null {
  return phone && homeCache?.phone === phone ? homeCache.home : null;
}

/** The cached home for this number is younger than `maxAgeMs`. */
export function businessHomeFresh(phone: string | null | undefined, maxAgeMs: number): boolean {
  return !!phone && homeCache?.phone === phone && Date.now() - homeCache.at < maxAgeMs;
}

/** Called with every fresh business home (the switcher and the gate stay in step). */
export function onBusinessHome(listener: (home: BizHome) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export async function businessHome(): Promise<BizHome> {
  const phone = currentUser()?.phone ?? "";
  const home = readBizHome(await apiRequest<unknown>("/api/mobile/v1/business"));
  homeCache = { phone, home, at: Date.now() };
  for (const l of listeners) l(home);
  return home;
}

let homeInFlight: Promise<BizHome> | null = null;

/** A fresh business home, shared by everyone asking at the same moment. */
export function loadBusinessHome(): Promise<BizHome> {
  homeInFlight ??= businessHome().finally(() => {
    homeInFlight = null;
  });
  return homeInFlight;
}

/** Load it in the background when the cached one is older than `maxAgeMs`. */
export function prefetchBusinessHome(maxAgeMs = 60_000): void {
  const phone = currentUser()?.phone;
  if (homeCache && homeCache.phone === phone && Date.now() - homeCache.at < maxAgeMs) return;
  void loadBusinessHome().catch(() => undefined);
}

/** Forget the cached home (sign-out, or the login changed). */
export function forgetBusinessHome(): void {
  homeCache = null;
}

// What the business side should do first when it opens ("Apply for a
// business" or "Add a business on another number" tapped in the chat; the
// sales agent's setup after the WhatsApp connect page sent the owner back).
export type BusinessIntent = "apply" | "status" | "agent" | null;
let intent: BusinessIntent = null;
export function setBusinessIntent(next: BusinessIntent): void {
  intent = next;
}
export function takeBusinessIntent(): BusinessIntent {
  const i = intent;
  intent = null;
  return i;
}

// ------------------------------------------------- business numbers linked --

/** Send the business WhatsApp code to another number, to link its businesses. */
export async function sendLinkCode(phone: string): Promise<{ expiresIn: number }> {
  const r = await apiRequest<{ expiresIn?: number }>(
    "/api/mobile/v1/business/link-code",
    JSON_POST({ phone }),
  );
  return { expiresIn: typeof r?.expiresIn === "number" ? r.expiresIn : 600 };
}

/** Check that number's code: its businesses join this login, and this phone may open them. */
export async function verifyLinkCode(phone: string, code: string): Promise<BizLink | null> {
  const r = await apiRequest<{ link?: BizLink }>(
    "/api/mobile/v1/business/link-verify",
    JSON_POST({ phone, code }),
  );
  forgetBusinessHome();
  return r?.link ?? null;
}

/** Remove a linked number: its businesses leave this login (and its app sessions end). */
export async function unlinkNumber(phone: string): Promise<boolean> {
  const r = await apiRequest<{ unlinked?: boolean }>(
    "/api/mobile/v1/business/unlink",
    JSON_POST({ phone }),
  );
  forgetBusinessHome();
  if (opened) {
    // The business open on this phone may have come from that number.
    const home = await businessHome().catch(() => null);
    if (home && !home.seats.some((s) => s.businessId === opened?.business.id))
      await closeBusiness();
  }
  return r?.unlinked !== false;
}

export async function sendBusinessCode(): Promise<void> {
  await apiRequest("/api/mobile/v1/business/code", JSON_POST({}));
}

export async function verifyBusinessCode(code: string): Promise<void> {
  await apiRequest("/api/mobile/v1/business/verify", JSON_POST({ code }));
}

// --------------------------------------------------------- open business --

let opened: OpenBusiness | null = null;

function isOpen(v: unknown): v is OpenBusiness {
  const o = v as OpenBusiness | null;
  return !!o && typeof o.token === "string" && typeof o.expiresAt === "number" && !!o.business?.id;
}

/** The business open on this phone as already loaded in this launch (no storage read). */
export function openedBusinessNow(): OpenBusiness | null {
  return opened;
}

/** The business open on this phone, if its session has not run out. */
export async function openedBusiness(): Promise<OpenBusiness | null> {
  if (!opened) {
    try {
      const raw = await secureGet(OPEN_KEY);
      const parsed: unknown = raw ? JSON.parse(raw) : null;
      opened = isOpen(parsed) ? parsed : null;
    } catch {
      opened = null;
    }
  }
  return opened;
}

export async function openBusiness(businessId: string): Promise<OpenBusiness> {
  const r = await apiRequest<OpenBusiness & { ok: true }>(
    "/api/mobile/v1/business/open",
    JSON_POST({ businessId }),
  );
  opened = { token: r.token, expiresAt: r.expiresAt, business: r.business, role: r.role };
  await secureSet(OPEN_KEY, JSON.stringify(opened));
  return opened;
}

/** Close the business on this phone (back to personal); the server session ends when it runs out. */
export async function closeBusiness(): Promise<void> {
  opened = null;
  await secureRemove(OPEN_KEY);
}

/** App sign-out: forget the business and this device's WhatsApp proof, on the server too. */
export async function forgetBusiness(): Promise<void> {
  try {
    await apiRequest("/api/mobile/v1/business/forget", JSON_POST({}));
  } catch {
    /* signed out already, or offline: the server forgets it when the app session ends */
  }
  forgetBusinessHome();
  await closeBusiness();
}

/** The dashboard said the business session is gone. */
export class BusinessSignedOut extends Error {}

const BIZ_CALL_TIMEOUT_MS = 30_000;

/**
 * One dashboard function, as the web dashboard calls it. A run-out session is
 * opened again once (the device already proved its number); a refusal comes
 * back as an ApiError with the dashboard's own words.
 */
export async function bizCall<T>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  let current = await openedBusiness();
  if (!current) throw new BusinessSignedOut("Open your business first.");
  if (current.expiresAt - Date.now() < 60_000) current = await openBusiness(current.business.id);
  const attempt = async (token: string) => {
    let res: Response;
    // A time limit, so a bad connection ends in a message, not an endless spinner.
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), BIZ_CALL_TIMEOUT_MS);
    try {
      res = await fetch(`${apiBase()}/api/merchant/call`, {
        signal: controller.signal,
        method: "POST",
        headers: {
          accept: "application/json",
          "content-type": "application/json",
          authorization: `Bearer ${token}`,
        },
        credentials: "omit",
        body: JSON.stringify({ fn, args }),
      });
    } catch {
      if (controller.signal.aborted)
        throw new ApiError(
          0,
          "timeout",
          "Nella took too long to answer. Check your connection, then look before you try again.",
        );
      throw new ApiError(0, "offline", "You’re offline. Check your connection and try again.");
    } finally {
      clearTimeout(timer);
    }
    const body = (await res.json().catch(() => ({}))) as { data?: T; error?: string };
    return { res, body };
  };
  let { res, body } = await attempt(current.token);
  if (res.status === 401) {
    try {
      current = await openBusiness(current.business.id);
    } catch (e) {
      await closeBusiness();
      if (e instanceof ApiError && e.status !== 0) throw new BusinessSignedOut(e.message);
      throw e;
    }
    ({ res, body } = await attempt(current.token));
    if (res.status === 401) {
      await closeBusiness();
      throw new BusinessSignedOut("Please open your business again.");
    }
  }
  if (!res.ok)
    throw new ApiError(
      res.status,
      `http_${res.status}`,
      body.error || "Something went wrong. Please try again.",
    );
  return body.data as T;
}

// ----------------------------------------------- business bank account --
// The owner opens the business's bank account in the app (27 Dec 2026): a
// director's BVN (the server holds it encrypted for 30 minutes), then the same
// director's NIN, and the partner bank opens it in the business's name. Neither
// number is kept on the phone.

async function bankCall(action: string, body: Record<string, unknown>): Promise<BizBankAccount> {
  const r = await apiRequest<{ account?: unknown }>(
    `/api/mobile/v1/business/${action}`,
    JSON_POST(body),
  );
  return readBankAccount(r?.account);
}

export const bankAccount = (businessId: string) => bankCall("bank-account", { businessId });
export const bankAccountBvn = (businessId: string, bvn: string) =>
  bankCall("bank-account-bvn", { businessId, bvn });
export const bankAccountNin = (businessId: string, nin: string) =>
  bankCall("bank-account-nin", { businessId, nin });
export const bankAccountCancel = (businessId: string) =>
  bankCall("bank-account-cancel", { businessId });

// ------------------------------------------- switching on a staff-added one --

/**
 * "Is this your business?" Yes needs the owner's PIN (sent only here, never
 * kept); no tells our team to check the number.
 */
export async function activateBusiness(
  businessId: string,
  answer: "yes" | "no",
  pin = "",
): Promise<{ status: "ACTIVE" | "DECLINED"; name: string }> {
  const r = await apiRequest<{ status?: string; name?: string }>(
    "/api/mobile/v1/business/activate",
    JSON_POST(answer === "yes" ? { businessId, answer, pin } : { businessId, answer }),
  );
  forgetBusinessHome();
  return { status: r?.status === "DECLINED" ? "DECLINED" : "ACTIVE", name: str(r?.name) };
}

// ------------------------------------------------------------ application --

export type BizApplicationInput = Partial<
  Record<
    "products" | "name" | "regType" | "regNumber" | "tin" | "address" | "incorporatedOn",
    string
  >
>;

export async function saveApplication(input: BizApplicationInput): Promise<BizApplication> {
  const r = await apiRequest<{ application: BizApplication }>(
    "/api/mobile/v1/business/application",
    JSON_POST(input),
  );
  return r.application;
}

/** The CAC certificate: a photo (JPG or PNG) or a PDF, under 5 MB. */
export async function uploadCertificate(file: Blob, name: string): Promise<BizApplication> {
  const r = await apiRequest<{ application: BizApplication }>(
    `/api/mobile/v1/business/application-document?name=${encodeURIComponent(name.slice(0, 100))}`,
    {
      method: "POST",
      body: file,
      headers: { "content-type": file.type || "application/octet-stream" },
      timeoutMs: 60_000,
    },
  );
  return r.application;
}

export async function submitApplication(): Promise<BizApplication> {
  const r = await apiRequest<{ application: BizApplication }>(
    "/api/mobile/v1/business/application-submit",
    JSON_POST({}),
  );
  return r.application;
}

export async function cancelApplication(): Promise<void> {
  await apiRequest("/api/mobile/v1/business/application-cancel", JSON_POST({}));
}

// ----------------------------------------------------------------- shapes --
// The dashboard's own shapes (server src/lib/merchant-types.ts), the parts the app shows.

export interface BizMe {
  id: string;
  name: string;
  owner: string;
  role?: BizRole;
  mustChangePassword?: boolean;
  features?: Partial<
    Record<"shop" | "broadcasts" | "bookings" | "tickets" | "subscriptions" | "agent", boolean>
  >;
  products?: BizProducts;
}
export interface BizOrder {
  id: string;
  code: string;
  customer: string;
  phone: string;
  items: Array<{ name: string; qty: number; priceMinor: number }>;
  totalMinor: number;
  status: string;
  channel: "WHATSAPP" | "WEB" | "POS" | string;
  createdAt: string;
}
export interface BizOverview {
  revenueMinor: number;
  profitMinor: number;
  ordersToday: number;
  pendingOrders: number;
  lowStock: Array<{ id: string; name: string; stock: number; lowStockAt: number }>;
  recent: BizOrder[];
  productsCount: number;
  outOfStock: number;
  lowStockCount: number;
}
export interface BizProduct {
  id: string;
  name: string;
  priceMinor: number;
  stock: number;
  active: boolean;
  archivedAt: string | null;
  options: Array<{ id: string; label: string; priceMinor: number; stock: number; active: boolean }>;
}
export interface BizAppointment {
  id: string;
  code: string;
  service: string;
  customer: string;
  phone: string;
  startsAt: string;
  durationMin: number;
  status: "BOOKED" | "HELD" | "DONE" | "CANCELLED" | string;
  note: string;
  source?: string;
}
export interface BizConversation {
  id: string;
  customerPhone: string;
  customerName: string | null;
  lastMessageAt: string | null;
  lastText: string | null;
  unread: number;
  ownerHolds: boolean;
  windowOpen: boolean;
  needsOwner: boolean;
  handoffReason: string | null;
}
export interface BizThread extends Omit<BizConversation, "lastMessageAt" | "lastText" | "unread"> {
  messages: Array<{
    id: string;
    direction: "in" | "out";
    author: string;
    type: string;
    text: string | null;
    createdAt: string;
  }>;
}
export interface BizClaim {
  id: string;
  orderCode: string;
  amountMinor: number;
  status: "PENDING" | "CONFIRMED" | "REJECTED";
  customerName: string | null;
  createdAt: string;
}

export interface BizWallet {
  accountNo: string | null;
  bank: string;
  bankStatus: string;
  balanceMinor: number;
  entries: Array<{
    ref: string | null;
    direction: "CREDIT" | "DEBIT" | string;
    amountMinor: number;
    memo: string | null;
    createdAt: string;
  }>;
}
export interface BizWithdrawal {
  reference: string;
  toName: string;
  feeMinor: number;
  message: string;
}
export interface BizInvoice {
  id: string;
  number: string;
  customer: string;
  phone: string;
  totalMinor: number;
  status: string;
}
export interface BizTicketCheck {
  ok: boolean;
  reason?: string;
  code: string;
  holder?: string;
  event?: string;
}
export interface BizAgentSettings {
  enabled: boolean;
  pausedAt: string | null;
  hours: Record<string, unknown>;
  holidays: string[];
  outsideHours: "silent" | "away_message";
  awayMessage: string;
  takeoverMinutes: number;
}
/** The sales agent plans (agentPlanGet), the parts the app shows. */
export interface BizAgentPlanTransfer {
  code: string;
  amountMinor: number;
  planCode: string;
  planName: string;
  cycle: "month" | "year";
  expiresAt: string;
  bank: { accountNo: string; bankName: string; accountName: string };
}
export interface BizAgentPlans {
  enforced: boolean;
  current: null | { code: string; name: string; expiresAt: string | null };
  endedPlan: string | null;
  offers: Array<{
    code: string;
    name: string;
    quotas: {
      repliesPerMonth: number | null;
      conversationsPerMonth: number | null;
      agentProducts: number | null;
      inboxSeats: number | null;
    };
    monthMinor: number | null;
    yearMinor: number | null;
    discounted: number;
  }>;
  payFromAccount: boolean;
  pendingTransfer: BizAgentPlanTransfer | null;
}
export interface BizOwnerId {
  needed: boolean;
  verifiedAt: string | null;
  name: string | null;
  last4: string | null;
  triesLeft: number;
}
export interface BizConnectLink {
  ticketId: string;
  url: string;
  expiresAt: string;
  returnUrl: string;
}

export interface BizAgentStatus {
  products: BizProducts;
  needsOwner: number;
  claimsPending: number;
  settings: BizAgentSettings;
  channel: null | { displayPhone: string; status: string };
}
/** A payment waiting for the owner's PIN (withdrawal, bulk payout, refund, plan). */
export interface BizApproval {
  reference: string;
  business: string;
  amountMinor: number;
  feeMinor: number;
  toName: string;
  toBank: string;
  toAccountLast4: string;
  bulk: boolean;
  note: string;
  startedBy: string;
}
export interface BizApprovalResult {
  ok: boolean;
  code?: string;
  /** With code "no_pending" or "unconfirmed": where the approval stands. */
  status?: string;
  message: string;
  retryable?: boolean;
}

/** Payments waiting for this owner's PIN. Uses the personal session (approvals belong to the owner's number). */
export async function businessApprovals(): Promise<BizApproval[]> {
  const r = await apiRequest<{ approvals: BizApproval[] }>(
    "/api/mobile/v1/business/approvals",
    JSON_POST({}),
  );
  return r.approvals || [];
}

/**
 * Approve one with the owner's PIN: the same approval as the WhatsApp PIN
 * screen (the server checks the PIN, its lockouts and the limits). The PIN
 * goes only here and is never kept.
 */
export async function approveBusinessPayment(
  reference: string,
  pin: string,
): Promise<BizApprovalResult> {
  // The approve call sends the bank transfer before it answers, so it gets
  // the same long limit a personal payment's execute has.
  return apiRequest<BizApprovalResult>("/api/mobile/v1/business/approve", {
    ...JSON_POST({ reference, pin }),
    timeoutMs: APPROVE_TIMEOUT_MS,
  });
}

/** As long as a personal payment's execute (api.ts EXECUTE_TIMEOUT_MS). */
export const APPROVE_TIMEOUT_MS = 45_000;

/**
 * Where an approval stands after an answer that never came (a 5xx, a
 * time-out, no network): the money may or may not have moved.
 *   waiting  still waiting for the PIN: nothing was sent
 *   sent     approved and sent
 *   running  being sent right now
 *   closed   turned down or expired: nothing was sent
 *   unknown  could not be confirmed (also the server's FAILED, which is how
 *            an unknown bank outcome is stored: never read as "not sent")
 */
export type BizApprovalOutcome = "waiting" | "sent" | "running" | "closed" | "unknown";

export function approvalOutcomeFromStatus(status: unknown): BizApprovalOutcome {
  switch (String(status || "").toUpperCase()) {
    case "WAITING":
      return "waiting";
    case "APPROVED":
      return "sent";
    case "RUNNING":
      return "running";
    case "CANCELLED":
    case "EXPIRED":
      return "closed";
    default:
      return "unknown";
  }
}

/**
 * Asks the server where one approval stands. Newer servers answer
 * `business/approval-status`; on an older one the waiting list is read
 * instead (still listed = nothing was sent). Never throws: no answer is
 * "unknown".
 */
export async function businessApprovalOutcome(reference: string): Promise<BizApprovalOutcome> {
  try {
    const r = await apiRequest<{ status?: unknown }>(
      "/api/mobile/v1/business/approval-status",
      JSON_POST({ reference }),
    );
    if (typeof r?.status === "string") return approvalOutcomeFromStatus(r.status);
  } catch (e) {
    // Only "no such action" (an older server) falls through to the list.
    if (!(e instanceof ApiError) || (e.status !== 404 && e.status !== 400)) return "unknown";
  }
  try {
    const list = await businessApprovals();
    return list.some((a) => a.reference === reference) ? "waiting" : "unknown";
  } catch {
    return "unknown";
  }
}

export async function declineBusinessPayment(reference: string): Promise<BizApprovalResult> {
  return apiRequest<BizApprovalResult>("/api/mobile/v1/business/decline", JSON_POST({ reference }));
}

export const biz = {
  me: () => bizCall<BizMe>("sessionMe"),
  overview: () => bizCall<BizOverview>("overview"),
  orders: (status = "") => bizCall<BizOrder[]>("ordersList", { status }),
  advanceOrder: (id: string) => bizCall<BizOrder>("ordersAdvance", { id }),
  cancelOrder: (id: string) => bizCall<BizOrder>("ordersCancel", { id }),
  products: () => bizCall<BizProduct[]>("productsList"),
  posCheckout: (
    items: Array<{ id: string; qty: number; variantId?: string }>,
    method: string,
    customer: { name: string; phone: string },
  ) =>
    bizCall<BizOrder>("posCheckout", {
      items,
      method,
      customer: customer.name,
      phone: customer.phone,
    }),
  appointments: (from?: string) =>
    bizCall<BizAppointment[]>("appointmentsList", from ? { from } : {}),
  appointmentDone: (id: string) =>
    bizCall<{ id: string; status: string }>("appointmentDone", { id }),
  appointmentCancel: (id: string) =>
    bizCall<{ id: string; status: string }>("appointmentCancel", { id }),
  inbox: (q = "") => bizCall<BizConversation[]>("agentInbox", { q }),
  thread: (conversationId: string) => bizCall<BizThread>("agentThread", { conversationId }),
  reply: (conversationId: string, text: string) =>
    bizCall<{ ok: boolean }>("agentReply", { conversationId, text }),
  takeover: (conversationId: string) =>
    bizCall<{ ok: boolean }>("agentTakeover", { conversationId }),
  handBack: (conversationId: string) =>
    bizCall<{ ok: boolean }>("agentHandBack", { conversationId }),
  claims: () => bizCall<BizClaim[]>("agentClaims"),
  claimDecide: (id: string, received: boolean) =>
    bizCall<{ status: string }>("agentClaimDecide", { id, received, note: "" }),
  // Money (Owner, Manager, Accountant).
  wallet: () => bizCall<BizWallet>("walletGet"),
  withdraw: (amountMinor: number, toAccount: string, toBank: string) =>
    bizCall<BizWithdrawal>("withdrawRequest", { amountMinor, toAccount, toBank }),
  // Ask a customer to pay: a one-line invoice, sent on WhatsApp with the account to pay into.
  // Two steps, kept apart so a send that fails is tried again for the SAME
  // invoice (requestPayment below made a new invoice on every retry).
  createPaymentInvoice: (customer: string, phone: string, item: string, amountMinor: number) =>
    bizCall<BizInvoice>("invoicesCreate", {
      customer,
      phone,
      items: [{ name: item, qty: 1, priceMinor: amountMinor }],
      dueInDays: 7,
    }),
  sendInvoice: (id: string) => bizCall<{ status: string }>("invoicesSend", { id }),
  // An unsent request whose details are being changed: cancelled first, so
  // the change never leaves a second invoice behind.
  cancelInvoice: (id: string) => bizCall<unknown>("invoicesCancel", { id }),
  // Products (editing: Owner and Manager; a cashier counts stock).
  saveProduct: (p: {
    id?: string;
    name?: string;
    priceMinor?: number;
    stock?: number;
    active?: boolean;
  }) => bizCall<BizProduct>("productsSave", p),
  setStock: (id: string, stock: number, variantId?: string) =>
    bizCall<{ product: BizProduct }>(
      "productsSetStock",
      variantId ? { id, stock, variantId } : { id, stock },
    ),
  changeStock: (id: string, delta: number, variantId?: string) =>
    bizCall<{ product: BizProduct }>(
      "productsStock",
      variantId ? { id, delta, variantId } : { id, delta },
    ),
  toggleProduct: (id: string) => bizCall<BizProduct>("productsToggle", { id }),
  productPhoto: (id: string, dataUrl: string) =>
    bizCall<{ id: string; hasImage: boolean }>("productsImage", { id, data: dataUrl }),
  // Bookings and tickets.
  appointmentMove: (id: string, startsAt: string) =>
    bizCall<{ id: string; startsAt: string }>("appointmentMove", { id, startsAt }),
  ticketCheck: (code: string) => bizCall<BizTicketCheck>("ticketsVerify", { code }),
  // The sales agent: pause and away (Owner).
  agentStatus: () => bizCall<BizAgentStatus>("agentStatus"),
  agentSettingsSave: (s: Omit<BizAgentSettings, "pausedAt"> & { paused: boolean }) =>
    bizCall<BizAgentSettings>("agentSettingsSave", s),
  // The sales agent's setup in the app (27 Dec 2026; owner, behind the agent feature).
  agentSetup: async (): Promise<AgentSetup> => readAgentSetup(await bizCall<unknown>("agentSetup")),
  agentUseSalesAgent: () =>
    bizCall<{ ok: boolean; products: string }>("agentUseSalesAgent", { on: true }),
  agentVerifyOwner: (nin: string) => bizCall<BizOwnerId>("agentVerifyOwner", { nin }),
  agentPlans: () => bizCall<BizAgentPlans>("agentPlanGet"),
  /** The payment then waits for the owner's PIN under "Waiting for your PIN". */
  agentPlanPayAccount: (code: string, cycle: "month" | "year") =>
    bizCall<{ reference: string; amountMinor: number; message: string }>("agentPlanPayAccount", {
      code,
      cycle,
    }),
  agentPlanPayTransfer: (code: string, cycle: "month" | "year") =>
    bizCall<BizAgentPlanTransfer>("agentPlanPayTransfer", { code, cycle }),
  agentPause: (paused: boolean) =>
    bizCall<{ paused: boolean; pausedAt: string | null; enabled: boolean }>("agentPause", {
      paused,
    }),
  agentConnectLink: () => bizCall<BizConnectLink>("agentConnectLink"),
  agentConnectLinkStatus: async (ticketId: string): Promise<ConnectLinkStatus> =>
    readConnectStatus(await bizCall<unknown>("agentConnectLinkStatus", { ticketId })),
};

/** ₦ from kobo, no decimals when whole. */
export function naira(minor: number): string {
  const v = (Number(minor) || 0) / 100;
  return `₦${v.toLocaleString("en-NG", { minimumFractionDigits: v % 1 ? 2 : 0, maximumFractionDigits: 2 })}`;
}

/** Make sure the device id is loaded before the first business call. */
export async function businessReady(): Promise<void> {
  await currentDeviceId();
}
