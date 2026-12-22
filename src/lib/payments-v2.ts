// Payment calls added in app v2 (Dec 2026): Nella-to-Nella transfers by phone
// number (free), scheduled and recurring transfers, executing with an
// `approval` (PIN or biometric proof), and payment requests / splits. Quotes,
// fees and limits stay server-owned; see docs/app-v2-contract.md.
import { apiRequest, readTransferQuote, type ExecuteResult, type TransferQuote } from "./api";
import { createRequest } from "./api-v2";
import type { Approval, RequestCard } from "./cards";
import type { PaymentKind } from "./payment-reconcile";

const BASE = "/api/mobile/v1";
const EXECUTE_TIMEOUT_MS = 45_000;

export type TransferQuoteInput = {
  amountMinor: number;
  narration?: string;
  scheduleAt?: string;
  repeat?: "weekly" | "monthly";
} & ({ toAccount: string; toBank: string } | { phone: string });

/** /transfer/quote with the v2 fields: `phone` (Nella-to-Nella), `scheduleAt`, `repeat`. */
export async function quoteTransferV2(input: TransferQuoteInput): Promise<TransferQuote> {
  return readTransferQuote(
    await apiRequest<unknown>(`${BASE}/transfer/quote`, {
      method: "POST",
      body: JSON.stringify(input),
    }),
  );
}

/** Execute a quoted payment with an approval (PIN or biometric proof). */
export function executeWithApproval(
  kind: PaymentKind,
  approval: Approval,
  reference: string,
): Promise<ExecuteResult> {
  const path = kind === "transfer" ? "transfer/execute" : "bills/execute";
  return apiRequest<ExecuteResult>(`${BASE}/${path}`, {
    method: "POST",
    body: JSON.stringify({ reference, approval }),
    timeoutMs: EXECUTE_TIMEOUT_MS,
  });
}

/** Ask for money: one request, or a split across several Nella phone numbers. */
export async function requestMoney(input: {
  amountNaira: number;
  note: string;
  payers?: string[];
}): Promise<RequestCard> {
  const requests = await createRequest(input);
  return {
    kind: "payment_request",
    requests,
    ...(input.payers && input.payers.length > 1
      ? {
          split: {
            totalKobo: Math.round(input.amountNaira * 100),
            people: input.payers.length,
          },
        }
      : {}),
  };
}
