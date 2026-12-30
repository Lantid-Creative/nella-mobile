// Signing in on a phone the account has not used before (28 Dec 2026).
//
// The app tells the server it can show a code step (`capabilities:
// ["signin_code"]`). When the PIN is right but this phone is new to the
// account, the server answers `code_required` with a hold token instead of a
// session and sends a 6-digit code to the account's WhatsApp;
// POST /auth/login-code with that code finishes the sign-in. A phone the
// account already used, and a server without the step, answer with the
// session straight away — so this one function covers both.
//
// The PIN and the code go to the server and nowhere else. The hold token is
// kept for the code's own 10 minutes (30 Dec 2026), so leaving for WhatsApp to
// read the code, or the phone closing the app meanwhile, comes back to the
// code step instead of asking for another code (three an hour is the limit).
// On a phone it sits in the protected store; in the browser build in
// sessionStorage. NEVER the PIN and never the code: see saveSignInHold.
// Server: nella/src/lib/signin-code.ts.
import { ApiError, adoptSession, apiPublic, currentDeviceId, type PublicUser } from "./api";
import { isNativeShell } from "./native";
import { secureGet, secureRemove, secureSet } from "./secure-store";

const BASE = "/api/mobile/v1/auth";
export const SIGNIN_CODE_CAPABILITY = "signin_code";
/** With it, a PIN typed again while a code is live reuses that code (no new message, no budget). */
export const SIGNIN_CODE_REUSE_CAPABILITY = "signin_code_reuse";
export const SIGNIN_CODE_LENGTH = 6;

export type SignInOutcome =
  | { step: "done"; user: PublicUser }
  | {
      step: "code";
      loginToken: string;
      expiresIn: number;
      message: string;
      /** How the code went. The server says "sms" when it did; anything else is WhatsApp. */
      channel: "whatsapp" | "sms";
      /** No new code was sent: the one already sent still works (`expiresIn` = seconds left). */
      reused: boolean;
    };

type LoginReply = {
  ok?: unknown;
  code?: unknown;
  loginToken?: unknown;
  expiresIn?: unknown;
  message?: unknown;
  channel?: unknown;
  reused?: unknown;
  accessToken?: unknown;
  refreshToken?: unknown;
  user?: unknown;
};

async function adopt(res: LoginReply): Promise<PublicUser> {
  return adoptSession({
    accessToken: res.accessToken as string,
    refreshToken: res.refreshToken as string,
    expiresIn: Number(res.expiresIn),
    user: res.user,
  });
}

/** PIN sign-in that may stop at the code step. Refusals throw ApiError, as signIn() does. */
export async function signInWithPin(
  phone: string,
  pin: string,
  /** `resend`: only when the customer tapped "Send the code again" (a new code, counted). */
  options: { resend?: boolean } = {},
): Promise<SignInOutcome> {
  const deviceId = await currentDeviceId();
  const res = await apiPublic<LoginReply | null>(`${BASE}/login`, {
    method: "POST",
    body: JSON.stringify({
      phone,
      pin,
      deviceId,
      capabilities: [SIGNIN_CODE_CAPABILITY, SIGNIN_CODE_REUSE_CAPABILITY],
      ...(options.resend ? { resend: true } : {}),
    }),
  });
  if (res && res.ok === false && res.code === "code_required") {
    if (typeof res.loginToken !== "string" || !res.loginToken)
      throw new ApiError(0, "bad_response", "Something went wrong on our side. Please try again.");
    const expiresIn = Number(res.expiresIn);
    return {
      step: "code",
      loginToken: res.loginToken,
      expiresIn: Number.isFinite(expiresIn) && expiresIn > 0 ? expiresIn : 600,
      message: typeof res.message === "string" ? res.message : "",
      channel: res.channel === "sms" ? "sms" : "whatsapp",
      reused: res.reused === true,
    };
  }
  // adoptSession refuses anything that is not a real grant (requireGrant).
  return { step: "done", user: await adopt(res ?? {}) };
}

/** Finish a held sign-in with the code from WhatsApp. `code_expired`: ask for the PIN again. */
export async function finishSignInWithCode(
  loginToken: string,
  code: string,
): Promise<{ user: PublicUser }> {
  if (!new RegExp(`^\\d{${SIGNIN_CODE_LENGTH}}$`).test(code))
    throw new ApiError(422, "invalid_code", `Enter the ${SIGNIN_CODE_LENGTH}-digit code.`);
  const deviceId = await currentDeviceId();
  const res = await apiPublic<LoginReply | null>(`${BASE}/login-code`, {
    method: "POST",
    body: JSON.stringify({ loginToken, code, deviceId }),
  });
  return { user: await adopt(res ?? {}) };
}

// ------------------------------------------------------------------- hold --

const HOLD_KEY = "nella.signin.hold.v1";
/** The longest a hold is ever picked up again (the server's code lifetime). */
const HOLD_MAX_MS = 10 * 60_000;

/** A sign-in waiting for its code: the number, the hold token and when it ends. Nothing else. */
export interface SignInHold {
  /** National format, 0XXXXXXXXXX. */
  phone: string;
  loginToken: string;
  /** When the code stops working (ms since epoch). */
  expiresAt: number;
  channel: "whatsapp" | "sms";
  /** When "Send the code again" may be tapped (ms since epoch; app-auth-6): the 60 s survive a reload. 0: now. */
  resendAt?: number;
}

/** The longest the resend wait can be (RESEND_AFTER_SEC in signup.ts). */
const RESEND_MAX_MS = 60_000;

const holdStore = {
  async get(): Promise<string | null> {
    if (isNativeShell()) return secureGet(HOLD_KEY);
    try {
      return sessionStorage.getItem(HOLD_KEY);
    } catch {
      return null;
    }
  },
  async set(value: string): Promise<void> {
    if (isNativeShell()) return secureSet(HOLD_KEY, value);
    sessionStorage.setItem(HOLD_KEY, value);
  },
  async remove(): Promise<void> {
    if (isNativeShell()) return secureRemove(HOLD_KEY);
    try {
      sessionStorage.removeItem(HOLD_KEY);
    } catch {
      /* nothing kept */
    }
  },
};

/** Keep the code step. Best effort: a phone that cannot store it just asks for the PIN again. */
export async function saveSignInHold(hold: SignInHold): Promise<void> {
  // Built field by field: only these five values are ever written (no PIN, no code).
  const kept: SignInHold = {
    phone: hold.phone,
    loginToken: hold.loginToken,
    expiresAt: hold.expiresAt,
    channel: hold.channel === "sms" ? "sms" : "whatsapp",
    resendAt: typeof hold.resendAt === "number" ? hold.resendAt : 0,
  };
  try {
    await holdStore.set(JSON.stringify(kept));
  } catch {
    /* not kept */
  }
}

export async function clearSignInHold(): Promise<void> {
  try {
    await holdStore.remove();
  } catch {
    /* nothing more to do */
  }
}

/** A code step that can still be finished, or null. Anything stale or odd is removed. */
export async function loadSignInHold(now = Date.now()): Promise<SignInHold | null> {
  let raw: string | null = null;
  try {
    raw = await holdStore.get();
  } catch {
    raw = null;
  }
  if (!raw) return null;
  let v: Partial<Record<keyof SignInHold, unknown>> | null = null;
  try {
    v = JSON.parse(raw) as Partial<Record<keyof SignInHold, unknown>>;
  } catch {
    v = null;
  }
  const phone = typeof v?.phone === "string" && /^0[789][01]\d{8}$/.test(v.phone) ? v.phone : "";
  const loginToken =
    typeof v?.loginToken === "string" && /^[\w-]{20,200}$/.test(v.loginToken) ? v.loginToken : "";
  const expiresAt = typeof v?.expiresAt === "number" ? v.expiresAt : 0;
  // Ten seconds of slack: a code about to run out is not worth showing.
  if (!phone || !loginToken || expiresAt - now < 10_000 || expiresAt - now > HOLD_MAX_MS) {
    void clearSignInHold();
    return null;
  }
  // A wait still running (never more than the 60 s, whatever was stored).
  const resendAt =
    typeof v?.resendAt === "number" && v.resendAt > now && v.resendAt - now <= RESEND_MAX_MS
      ? v.resendAt
      : 0;
  return {
    phone,
    loginToken,
    expiresAt,
    channel: v?.channel === "sms" ? "sms" : "whatsapp",
    resendAt,
  };
}
