// Forgot PIN at the log-in screen, picked up again after a trip to WhatsApp
// or the phone closing the app (audit 2, app-auth-5, 30 Dec 2026). Each new
// start sends a new code, and only three go out an hour, so a reload must not
// start over.
//
// Kept, field by field: the phone number, the step ("code" or "nin"), the
// reset token once the code is confirmed, and when the resend wait ends.
// NEVER the NIN, BVN or PIN: the type has no place for them and the reader
// rebuilds the object, so nothing else can ride along. On a phone it sits in
// the protected store; in the browser build in sessionStorage. Dropped after
// the reset completes, on Back to log in and on "Wrong number?".
import { isNativeShell } from "./native";
import { secureGet, secureRemove, secureSet } from "./secure-store";

const KEY = "nella.pinreset.progress.v1";
/** The code itself lasts 10 minutes on the server (pin-recovery-app.ts RESET_CODE_TTL_MS). */
const CODE_LIFE_MS = 10 * 60_000;
/** The reset token lasts 20 minutes (RESET_TOKEN_TTL_MS). */
const TOKEN_LIFE_MS = 20 * 60_000;
const RESEND_MAX_MS = 60_000;

export interface PinResetProgress {
  /** National format, 0XXXXXXXXXX. */
  phone: string;
  /** "code": waiting for the code. "nin": the code is confirmed (token kept). */
  step: "code" | "nin";
  /** The reset token once the code is confirmed; "" before. */
  token: string;
  /** When the code (step "code") or the token (step "nin") stops working, ms since epoch. */
  expiresAt: number;
  /** When "Send the code again" may be tapped; 0: now. */
  resendAt: number;
}

const store = {
  async get(): Promise<string | null> {
    if (isNativeShell()) return secureGet(KEY);
    try {
      return sessionStorage.getItem(KEY);
    } catch {
      return null;
    }
  },
  async set(value: string): Promise<void> {
    if (isNativeShell()) return secureSet(KEY, value);
    sessionStorage.setItem(KEY, value);
  },
  async remove(): Promise<void> {
    if (isNativeShell()) return secureRemove(KEY);
    try {
      sessionStorage.removeItem(KEY);
    } catch {
      /* nothing kept */
    }
  },
};

/** Keep where the reset is. Best effort: a phone that cannot store it starts over. */
export async function savePinResetProgress(p: PinResetProgress): Promise<void> {
  // Built field by field: only these five values are ever written.
  const kept: PinResetProgress = {
    phone: p.phone,
    step: p.step === "nin" ? "nin" : "code",
    token: p.step === "nin" ? p.token : "",
    expiresAt: p.expiresAt,
    resendAt: p.resendAt,
  };
  try {
    await store.set(JSON.stringify(kept));
  } catch {
    /* not kept */
  }
}

export async function clearPinResetProgress(): Promise<void> {
  try {
    await store.remove();
  } catch {
    /* nothing more to do */
  }
}

/** A reset that can still be finished, or null. Anything stale or odd is removed. */
export async function loadPinResetProgress(now = Date.now()): Promise<PinResetProgress | null> {
  let raw: string | null = null;
  try {
    raw = await store.get();
  } catch {
    raw = null;
  }
  if (!raw) return null;
  let v: Partial<Record<keyof PinResetProgress, unknown>> | null = null;
  try {
    v = JSON.parse(raw) as Partial<Record<keyof PinResetProgress, unknown>>;
  } catch {
    v = null;
  }
  const phone = typeof v?.phone === "string" && /^0[789][01]\d{8}$/.test(v.phone) ? v.phone : "";
  const step = v?.step === "nin" ? "nin" : v?.step === "code" ? "code" : null;
  const token = typeof v?.token === "string" && /^[\w-]{20,100}$/.test(v.token) ? v.token : "";
  const expiresAt = typeof v?.expiresAt === "number" ? v.expiresAt : 0;
  const life = step === "nin" ? TOKEN_LIFE_MS : CODE_LIFE_MS;
  // A minute of slack: a code or token about to run out is not worth showing.
  if (
    !phone ||
    !step ||
    (step === "nin" && !token) ||
    expiresAt - now < 60_000 ||
    expiresAt - now > life
  ) {
    void clearPinResetProgress();
    return null;
  }
  const resendAt =
    typeof v?.resendAt === "number" && v.resendAt > now && v.resendAt - now <= RESEND_MAX_MS
      ? v.resendAt
      : 0;
  return { phone, step, token: step === "nin" ? token : "", expiresAt, resendAt };
}
