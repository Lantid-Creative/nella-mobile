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
  /** The money moved. */
  | { state: "done"; message: string }
  /**
   * The money did not move. `retryable`: the same quote can take another PIN.
   * `code` is the server's reason when it gave one ("expired", "no_pending").
   */
  | { state: "failed"; message: string; retryable: boolean; code?: string }
  /** The server has it and is still confirming: never send it again. */
  | { state: "processing"; message: string }
  /** We could not reach the server to find out. Never send it again yet. */
  | { state: "unknown"; message: string };

const KEY = "nella.pending-payment.v1";

/** After this long an unanswered record stops blocking new payments. */
export const PENDING_BLOCK_MS = 15 * 60_000;

export const PROCESSING_MESSAGE =
  "Your payment is being confirmed by the bank. Don’t send it again — I’ll update you here, or check Activity & receipts.";
export const UNKNOWN_MESSAGE =
  "I couldn’t confirm that payment yet because Nella can’t be reached. Don’t send it again — I’ll check again when you’re back online, or look in Activity & receipts.";
const DONE_MESSAGE = "Your payment went through.";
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

// ---------------------------------------------------------------------------
// Reading the server's answers

const DONE = new Set(["SENT", "SUCCESS", "SUCCESSFUL", "COMPLETED", "NEEDS_SWEEP"]);
const FAILED = new Set(["FAILED", "REVERSED", "DECLINED", "CANCELLED"]);

/** Turn an execute answer into what the customer should be told. */
export function interpretExecute(result: ExecuteResult): PaymentOutcome {
  if (result.ok) return { state: "done", message: result.message || DONE_MESSAGE };
  if (result.code === "already_processed") {
    const status = (result.status || "").toUpperCase();
    if (DONE.has(status))
      return {
        state: "done",
        message: result.message || "This payment already went through — it was not sent twice.",
      };
    if (FAILED.has(status))
      return { state: "failed", message: result.message || FAILED_MESSAGE, retryable: false };
    return { state: "processing", message: PROCESSING_MESSAGE };
  }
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
