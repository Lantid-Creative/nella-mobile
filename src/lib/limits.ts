// The customer's transfer level, in the words customers see (28 Dec 2026):
// Basic (₦30,000 per transfer), Standard (₦100,000) and Full (any amount).
// The figures are the server's (GET /limits → LimitsCard); the server's own
// tier names ("Tier 1", "Tier 2") are mapped for display by the limit value,
// never by a number kept in the app.

import { limits as fetchLimits } from "./api-v2";
import type { LimitsCard } from "./cards";

export type LevelName = "Basic" | "Standard" | "Full";

const BASIC_MAX_KOBO = 30_000 * 100;

/** The level a per-transfer limit stands for. null (no cap) is Full. */
export function levelName(perTransferKobo: number | null): LevelName {
  if (perTransferKobo === null) return "Full";
  return perTransferKobo <= BASIC_MAX_KOBO ? "Basic" : "Standard";
}

export const nairaLimit = (kobo: number) => `₦${Math.round(kobo / 100).toLocaleString("en-NG")}`;

/** "Basic · up to ₦30,000 per transfer" / "Full · any amount per transfer". */
export function levelLine(perTransferKobo: number | null): string {
  return perTransferKobo === null
    ? "Full · any amount per transfer"
    : `${levelName(perTransferKobo)} · up to ${nairaLimit(perTransferKobo)} per transfer`;
}

/** True when a transfer of this many naira is over the customer's per-transfer limit. */
export function overTransferLimit(
  amountNaira: number,
  limits: Pick<LimitsCard, "perTransferKobo"> | null | undefined,
): boolean {
  if (!limits || limits.perTransferKobo === null) return false;
  return Number.isFinite(amountNaira) && Math.round(amountNaira * 100) > limits.perTransferKobo;
}

/** The chip that opens the upgrade screen from a review that is over the limit. */
export const RAISE_LIMIT_CHIP = "Raise my limit";

const KEEP_MS = 60_000;
let kept: { phone: string; at: number; value: Promise<LimitsCard> } | null = null;

/**
 * The signed-in customer's limits, shared between screens for a minute (one
 * request at a time). Kept per phone number, so another account signing in on
 * this phone never sees them.
 */
export function myLimits(phone: string, fresh = false): Promise<LimitsCard> {
  if (!fresh && kept && kept.phone === phone && Date.now() - kept.at < KEEP_MS) return kept.value;
  const value = fetchLimits();
  const entry = { phone, at: Date.now(), value };
  kept = entry;
  value.catch(() => {
    if (kept === entry) kept = null;
  });
  return value;
}

/** Forget the kept limits (sign-out, an approved upgrade, tests). */
export function clearLimits(): void {
  kept = null;
}
