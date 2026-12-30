// What happened to a payment whose answer we did not get (Dec 2026).
//
// An execute can succeed on the server while the answer is lost on the way
// back (a tunnel, a timeout, the app sent to the background). The quote dies
// with its money, so if the app simply said "try again" the customer would
// re-quote and pay twice. Instead:
//
//  1. Before every execute, the reference is written down (kind, reference,
//     startedAt) so the check survives an app restart.
//  2. When no answer arrives, the app asks the server about the SAME
//     reference — the receipt first, then the execute again. The server
//     answers an executed reference with code "already_processed" and never
//     moves the money twice.
//  3. A fresh quote is only allowed once the server has said the reference
//     was not processed (or the record is old enough that Activity is the
//     place to check).
import {
  ApiError,
  executeBill,
  executeTransfer,
  receipt as fetchReceipt,
  type ExecuteResult,
  type ReceiptPreview,
} from "./api";

export type PaymentKind = "transfer" | "bill";

export type PendingPayment = {
  kind: PaymentKind;
  reference: string;
  startedAt: number;
  phone: string;
};

export type PaymentOutcome =
  /**
   * The money moved — or, with `scheduled`, the transfer was saved for its
   * date and nothing has moved yet (so there is no receipt to show).
   */
  | { state: "done"; message: string; scheduled?: boolean }
  /**
   * The money did not move. `retryable`: the same quote can take another PIN.
   * `code` is the server's reason when it gave one ("expired", "no_pending").
   */
  | { state: "failed"; message: string; retryable: boolean; code?: string }
  /**
   * The server has it and is still confirming (or is returning the money:
   * `code` "refund_pending"): never send it again, never "it failed".
   */
  | { state: "processing"; message: string; code?: string }
  /** We could not reach the server to find out. Never send it again yet. */
  | { state: "unknown"; message: string };

const KEY = "nella.pending-payment.v1";

/** After this long an unanswered record stops blocking new payments. */
export const PENDING_BLOCK_MS = 15 * 60_000;

export const PROCESSING_MESSAGE =
  "Your payment is being confirmed by the bank. Don’t send it again — I’ll update you here, or check Activity & receipts.";
// Not "Nella can't be reached": the phone is often online and only the
// answer was lost (audit 2, app-chat-transfers-11).
export const UNKNOWN_MESSAGE =
  "I couldn’t confirm that payment yet. Don’t send it again — I’ll keep checking and update you here, or look in Activity & receipts.";
const DONE_MESSAGE = "Your payment went through.";
const SCHEDULED_MESSAGE = "Your transfer is scheduled. Nothing has been sent yet.";
const FAILED_MESSAGE = "That payment didn’t go through. No money left your account.";

// ---------------------------------------------------------------------------
// The record

function store(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

export function readPending(): PendingPayment | null {
  try {
    const raw = store()?.getItem(KEY);
    if (!raw) return null;
    const v = JSON.parse(raw) as Partial<PendingPayment>;
    if (
      (v.kind === "transfer" || v.kind === "bill") &&
      typeof v.reference === "string" &&
      v.reference &&
      typeof v.startedAt === "number" &&
      typeof v.phone === "string"
    )
      return v as PendingPayment;
  } catch {
    /* unreadable */
  }
  return null;
}

export function writePending(record: PendingPayment): void {
  try {
    store()?.setItem(KEY, JSON.stringify(record));
  } catch {
    /* storage full: the in-session reconcile still runs */
  }
}

export function clearPending(reference?: string): void {
  try {
    if (reference && readPending()?.reference !== reference) return;
    store()?.removeItem(KEY);
  } catch {
    /* nothing more to do */
  }
}

/** A recent, unresolved payment for this customer blocks a fresh quote. */
export function blockingPending(phone: string, now = Date.now()): PendingPayment | null {
  const record = readPending();
  if (!record || record.phone !== phone) return null;
  return now - record.startedAt < PENDING_BLOCK_MS ? record : null;
}

/** What a new payment says while `blockingPending` holds it back. */
export const pendingBlockText = (reference: string): string =>
  `Your last payment (${reference}) is still being confirmed. To make sure nothing is sent twice, wait for it to settle or check Activity & receipts before paying again.`;

// ---------------------------------------------------------------------------
// Reading the server's answers

// PENDING_TOKEN: the bill is paid, only the meter token is late.
const DONE = new Set([
  "SENT",
  "SUCCESS",
  "SUCCESSFUL",
  "COMPLETED",
  "NEEDS_SWEEP",
  "PENDING_TOKEN",
]);
// REFUNDED: the biller said no and the money is already back.
const FAILED = new Set(["FAILED", "REVERSED", "DECLINED", "CANCELLED", "REFUNDED"]);
/** The money left the wallet and is on its way back: not failed, not retryable yet. */
const REFUNDING = new Set(["NEEDS_REFUND", "REFUND_UNKNOWN"]);

/** Server codes that mean "the outcome is not final" (bills execute, 30 Dec 2026). */
const NOT_FINAL_CODES = new Set(["processing", "refund_pending"]);
/** Codes that only ever mean the approval was refused before any money moved. */
const REFUSED_CODES = new Set([
  "wrong_pin",
  "locked",
  "expired",
  "no_pending",
  "quote_expired",
  "pin_required",
  "invalid_pin",
]);

// Servers before 30 Dec 2026 sent these outcomes with no code at all, only
// words. Reading the words is the safety net for them: when the wording says
// the purchase is still open, it is never shown as failed.
const SAYS_REFUNDING = /\b(?:we are|we’re|we're|i am|i’m|i'm) returning\b|\breturning your\b/i;
const SAYS_NOT_MOVED =
  /\bnothing (?:was|has been) (?:taken|sent|bought|charged|debited|paid)\b|\bno money (?:moved|left)\b|\bnothing left your account\b/i;
const SAYS_OPEN =
  /\bstill (?:being )?(?:process|confirm)|\balready processing\b|\bbeing confirmed\b|\bneeds review\b|\bdo not (?:buy|pay|send|retry)\b|\bdon[’']t (?:buy|pay|send)\b|\bcould not (?:safely )?confirm\b|\bcould not finish recording\b/i;

/**
 * The server's own line, without the WhatsApp hourglass it starts with. A line
 * written for WhatsApp ("reply support", "on WhatsApp") is not shown in the
 * app: the app's own words are used instead.
 */
function plainWords(message: string | undefined, fallback: string): string {
  const text = (message || "").replace(/^[^\p{L}\p{N}]+/u, "").trim();
  return text && !/\breply\b|whatsapp/i.test(text) ? text : fallback;
}

export const REFUNDING_MESSAGE =
  "That purchase did not go through and your money is being returned. Don’t pay for it again yet — I’ll confirm here when it is back.";

/**
 * An ok:false answer that is NOT a failure: the purchase is still being
 * worked on, its outcome is unknown, or the money is being returned.
 */
function notFinal(result: ExecuteResult): PaymentOutcome | null {
  const code = result.code || "";
  const status = (result.status || "").toUpperCase();
  const refunding: PaymentOutcome = {
    state: "processing",
    code: "refund_pending",
    message: plainWords(result.message, REFUNDING_MESSAGE),
  };
  const open: PaymentOutcome = {
    state: "processing",
    message: plainWords(result.message, PROCESSING_MESSAGE),
  };
  if (code === "refund_pending" || REFUNDING.has(status)) return refunding;
  if (NOT_FINAL_CODES.has(code)) return open;
  // A wrong PIN and friends: nothing moved, whatever the words say.
  if (result.retryable === true || REFUSED_CODES.has(code)) return null;
  const words = result.message || "";
  if (SAYS_REFUNDING.test(words)) return refunding;
  if (SAYS_NOT_MOVED.test(words)) return null;
  if (SAYS_OPEN.test(words)) return open;
  return null;
}

/** Turn an execute answer into what the customer should be told. */
export function interpretExecute(result: ExecuteResult): PaymentOutcome {
  if (result.ok) {
    // The server marks a scheduled approval (`scheduled: true`, or status
    // SCHEDULED when the same reference is asked about again).
    const scheduled =
      result.scheduled === true || (result.status || "").toUpperCase() === "SCHEDULED";
    return {
      state: "done",
      message: result.message || (scheduled ? SCHEDULED_MESSAGE : DONE_MESSAGE),
      ...(scheduled ? { scheduled: true } : {}),
    };
  }
  if (result.code === "already_processed") {
    const status = (result.status || "").toUpperCase();
    if (DONE.has(status))
      return {
        state: "done",
        message: result.message || "This payment already went through — it was not sent twice.",
      };
    if (FAILED.has(status))
      return { state: "failed", message: result.message || FAILED_MESSAGE, retryable: false };
    if (REFUNDING.has(status))
      return { state: "processing", code: "refund_pending", message: REFUNDING_MESSAGE };
    return { state: "processing", message: PROCESSING_MESSAGE };
  }
  const pending = notFinal(result);
  if (pending) return pending;
  return {
    state: "failed",
    message: result.message || "That payment was not approved. Nothing was sent.",
    retryable: result.retryable === true,
    ...(result.code ? { code: result.code } : {}),
  };
}

/** The receipt's Status row, when it settles the question. */
export function interpretReceipt(r: ReceiptPreview): PaymentOutcome | null {
  const status = (r.rows.find(([key]) => key === "Status")?.[1] || "").toUpperCase();
  if (DONE.has(status)) return { state: "done", message: DONE_MESSAGE };
  if (status === "REFUNDED")
    return {
      state: "failed",
      message: "That purchase didn’t go through and your money is back in your account.",
      retryable: false,
    };
  if (FAILED.has(status)) return { state: "failed", message: FAILED_MESSAGE, retryable: false };
  // PENDING is both "quoted, never executed" and "in flight": not an answer.
  return null;
}

/** No answer at all (or a server fault mid-payment): the money may have moved. */
export function isAmbiguous(error: unknown): boolean {
  if (!(error instanceof ApiError)) return true;
  return error.status === 0 || error.status >= 500;
}

// ---------------------------------------------------------------------------
// Executing with a safety net

export type ReconcileDeps = {
  execute: (kind: PaymentKind, pin: string, reference: string) => Promise<ExecuteResult>;
  receipt: (reference: string) => Promise<ReceiptPreview>;
  sleep: (ms: number) => Promise<void>;
  now: () => number;
};

const defaultDeps: ReconcileDeps = {
  execute: (kind, pin, reference) =>
    kind === "transfer" ? executeTransfer(pin, reference) : executeBill(pin, reference),
  receipt: fetchReceipt,
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  now: () => Date.now(),
};

/** Back-off between checks after a lost answer. */
export const RECHECK_DELAYS_MS = [1_500, 3_000, 6_000];

function settle(outcome: PaymentOutcome, reference: string): PaymentOutcome {
  if (outcome.state === "done" || outcome.state === "failed") clearPending(reference);
  return outcome;
}

async function askReceipt(deps: ReconcileDeps, reference: string): Promise<PaymentOutcome | null> {
  try {
    return interpretReceipt(await deps.receipt(reference));
  } catch {
    return null; // not found yet, offline: not an answer
  }
}

/**
 * Execute a quoted payment, and if the answer is lost, find out what happened
 * to the SAME reference instead of letting the customer pay twice.
 * `onChecking` fires when the first answer was lost and checks begin.
 */
export async function executeSafely(
  input: { kind: PaymentKind; reference: string; pin: string; phone: string },
  options: { onChecking?: () => void; deps?: Partial<ReconcileDeps> } = {},
): Promise<PaymentOutcome> {
  const deps = { ...defaultDeps, ...options.deps };
  const { kind, reference, pin, phone } = input;
  // An earlier attempt on this reference keeps its original start time.
  const earlier = readPending();
  writePending({
    kind,
    reference,
    phone,
    startedAt: earlier?.reference === reference ? earlier.startedAt : deps.now(),
  });

  try {
    return settle(interpretExecute(await deps.execute(kind, pin, reference)), reference);
  } catch (error) {
    if (!isAmbiguous(error)) {
      // The server answered and refused before any money moved.
      clearPending(reference);
      return {
        state: "failed",
        message:
          error instanceof ApiError
            ? error.message
            : "That payment was not approved. Nothing was sent.",
        retryable: !(error instanceof ApiError && error.status === 401),
      };
    }
  }

  options.onChecking?.();
  for (const delay of RECHECK_DELAYS_MS) {
    await deps.sleep(delay);
    const fromReceipt = await askReceipt(deps, reference);
    if (fromReceipt) return settle(fromReceipt, reference);
    try {
      // Same reference: the server executes it at most once.
      return settle(interpretExecute(await deps.execute(kind, pin, reference)), reference);
    } catch (error) {
      if (!isAmbiguous(error)) {
        // e.g. signed out mid-check: we still don't know, keep the record.
        return { state: "unknown", message: UNKNOWN_MESSAGE };
      }
    }
  }
  return { state: "unknown", message: UNKNOWN_MESSAGE };
}

/**
 * After a restart or a resume: settle a payment that was left unanswered.
 * There is no PIN any more, so only the receipt can answer. Returns null when
 * there is nothing to report yet.
 */
export async function reconcilePending(
  phone: string,
  options: { deps?: Partial<ReconcileDeps> } = {},
): Promise<{ record: PendingPayment; outcome: PaymentOutcome } | null> {
  const deps = { ...defaultDeps, ...options.deps };
  const record = readPending();
  if (!record) return null;
  if (record.phone !== phone) {
    clearPending();
    return null;
  }
  const outcome = await askReceipt(deps, record.reference);
  if (outcome) return { record, outcome: settle(outcome, record.reference) };
  if (deps.now() - record.startedAt >= PENDING_BLOCK_MS) {
    clearPending(record.reference);
    return {
      record,
      outcome: {
        state: "unknown",
        message: `I still can’t confirm your payment ${record.reference}. Check Activity & receipts before you send it again.`,
      },
    };
  }
  return null;
}

// ---------------------------------------------------------------------------
// While the app stays open (app-transfers #6)

/**
 * How long to wait before each re-check of a payment that is "being
 * confirmed". Bounded: fourteen checks over about fifteen minutes — the same
 * window in which the record blocks a new payment.
 */
export const CONFIRM_POLL_MS: readonly number[] = [
  5_000, 10_000, 15_000, 20_000, 30_000, 30_000, 30_000, 60_000, 60_000, 60_000, 120_000, 120_000,
  180_000, 180_000,
];

/**
 * "I'll update you here": keep asking the server about the SAME reference
 * while the app is open, instead of only at the next launch or resume. Only
 * the receipt is read — nothing is executed and no quote is made. `checkNow`
 * is for the moment the phone comes back online. Stops by itself once the
 * payment is settled, the record is gone, or the checks run out.
 */
export function watchPending(
  phone: string,
  onSettled: (settled: { record: PendingPayment; outcome: PaymentOutcome }) => void,
  options: { deps?: Partial<ReconcileDeps>; delays?: readonly number[] } = {},
): { stop: () => void; checkNow: () => Promise<void> } {
  const delays = options.delays ?? CONFIRM_POLL_MS;
  let stopped = false;
  let busy = false;
  let step = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const stop = () => {
    stopped = true;
    if (timer !== undefined) clearTimeout(timer);
  };
  const checkNow = async () => {
    if (stopped || busy) return;
    busy = true;
    try {
      const settled = await reconcilePending(phone, options.deps ? { deps: options.deps } : {});
      if (stopped) return;
      if (settled) {
        stop();
        onSettled(settled);
      } else if (!readPending()) stop();
    } catch {
      /* the next check asks again */
    } finally {
      busy = false;
    }
  };
  const next = () => {
    if (stopped || step >= delays.length) return;
    timer = setTimeout(() => void checkNow().then(next), delays[step++]);
  };
  next();
  return { stop, checkNow };
}
