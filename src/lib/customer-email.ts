// The customer's own email (28 Dec 2026): add or change it, confirm it with
// the 6-digit code the server emails, and have a receipt emailed to it.
//
//   PUT  /profile/email          { email|null } → { ok, email, verified, codeSent, expiresIn?, codeError? }
//                                 refusals (HTTP 200) { ok:false, code: invalid_email | email_typo, message, suggestion? }
//   POST /profile/email/verify   { code }       → { ok, email, verified:true } | { ok:false, code: invalid_code | no_email }
//   POST /profile/email/resend                  → { ok, expiresIn } | { ok:false, code: rate_limited | … }
//   POST /receipt/email          { reference }  → { ok, to: "to***@gmail.com" }
//                                 errors as HTTP + { error:{code,message} }: 409 no_verified_email, 429 rate_limited, …
//
// Every one of them refuses a business-only sign-in (requireSession), so the
// app shows none of this there. What the screens draw comes from the session
// user /me already carries (email, emailVerified): no extra request on launch.
import { useEffect, useState } from "react";
import {
  ApiError,
  USER_CHANGED_EVENT,
  apiRequest,
  currentUser,
  hasPersonalAccount,
  updateStoredUser,
} from "./api";

const BASE = "/api/mobile/v1";

/** Server rules (email-verify.ts): 10 minutes, 5 tries per code. */
export const EMAIL_CODE_TTL_SEC = 600;
export const EMAIL_CODE_TRIES = 5;
export const EMAIL_CODE_LENGTH = 6;

export interface EmailState {
  email: string | null;
  verified: boolean;
  /** False on a business-only sign-in: the email endpoints refuse it. */
  available: boolean;
}

export function emailState(): EmailState {
  const u = currentUser();
  return {
    email: u?.email ?? null,
    verified: !!u?.email && u.emailVerified === true,
    available: hasPersonalAccount(u),
  };
}

/** The signed-in account's email, kept current as /me refreshes or a code is confirmed. */
export function useEmailState(): EmailState {
  const [state, setState] = useState(emailState);
  useEffect(() => {
    const sync = () => setState(emailState());
    sync();
    window.addEventListener(USER_CHANGED_EVENT, sync);
    return () => window.removeEventListener(USER_CHANGED_EVENT, sync);
  }, []);
  return state;
}

/** Keep the saved session user in step with what the server just said. */
function remember(email: string | null, verified: boolean): void {
  const u = currentUser();
  if (u) updateStoredUser({ ...u, email, emailVerified: !!email && verified });
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object";
const str = (v: unknown) => (typeof v === "string" ? v : "");
const seconds = (v: unknown, fallback: number) =>
  typeof v === "number" && Number.isFinite(v) && v > 0 ? Math.round(v) : fallback;

/** "Couldn't reach Nella" words for a thrown call, the server's own words when it sent some. */
export function emailFailure(error: unknown, fallback: string): string {
  if (error instanceof ApiError) {
    if (error.status === 0) return "You’re offline. Check your connection and try again.";
    if (error.message) return error.message;
  }
  return fallback;
}

export type SaveEmailResult =
  | {
      ok: true;
      email: string | null;
      verified: boolean;
      codeSent: boolean;
      expiresIn: number;
      /** Saved, but no code went out (rate_limited, email_unavailable, send_failed). */
      codeError?: { code: string; message: string };
    }
  | { ok: false; code: string; message: string; suggestion?: string };

export async function saveEmail(email: string | null): Promise<SaveEmailResult> {
  const res = await apiRequest<unknown>(`${BASE}/profile/email`, {
    method: "PUT",
    body: JSON.stringify({ email }),
  });
  const v = isObj(res) ? res : {};
  if (v["ok"] === false) {
    const suggestion = str(v["suggestion"]);
    return {
      ok: false,
      code: str(v["code"]) || "invalid_email",
      message: str(v["message"]) || "That email doesn’t look right. Check it and try again.",
      ...(suggestion ? { suggestion } : {}),
    };
  }
  const saved = str(v["email"]) || null;
  const verified = !!saved && v["verified"] === true;
  remember(saved, verified);
  const codeError = isObj(v["codeError"])
    ? { code: str(v["codeError"]["code"]), message: str(v["codeError"]["message"]) }
    : null;
  return {
    ok: true,
    email: saved,
    verified,
    codeSent: v["codeSent"] === true,
    expiresIn: seconds(v["expiresIn"], EMAIL_CODE_TTL_SEC),
    ...(codeError && codeError.message ? { codeError } : {}),
  };
}

export type VerifyEmailResult =
  { ok: true; email: string } | { ok: false; code: string; message: string };

export async function verifyEmail(code: string): Promise<VerifyEmailResult> {
  const res = await apiRequest<unknown>(`${BASE}/profile/email/verify`, {
    method: "POST",
    body: JSON.stringify({ code }),
  });
  const v = isObj(res) ? res : {};
  if (v["ok"] === false)
    return {
      ok: false,
      code: str(v["code"]) || "invalid_code",
      message: str(v["message"]) || "That code is wrong or has expired. Ask for a new one.",
    };
  const email = str(v["email"]) || emailState().email || "";
  remember(email || null, true);
  return { ok: true, email };
}

export type ResendResult =
  | {
      ok: true;
      expiresIn: number;
      /**
       * Nothing was emailed: the code already sent still works (31 Dec 2026,
       * app-profile-email-2). `resendIn`: seconds until a new one may be
       * asked for; `sentAt`: when the live one went out.
       */
      reused?: boolean;
      resendIn?: number;
      sentAt?: string;
    }
  | { ok: false; code: string; message: string };

/**
 * Ask for a code. `reuse`: the code step is being (re)opened, so a code still
 * live on the server is kept and nothing new is emailed. Older servers ignore it.
 */
export async function resendEmailCode(opts: { reuse?: boolean } = {}): Promise<ResendResult> {
  const res = await apiRequest<unknown>(`${BASE}/profile/email/resend`, {
    method: "POST",
    ...(opts.reuse ? { body: JSON.stringify({ reuse: true }) } : {}),
  });
  const v = isObj(res) ? res : {};
  if (v["ok"] === false) {
    const code = str(v["code"]);
    // Confirmed elsewhere (the WhatsApp chat takes the code too).
    if (code === "already_verified") remember(emailState().email, true);
    return {
      ok: false,
      code,
      message: str(v["message"]) || "We couldn’t send a new code. Try again in a moment.",
    };
  }
  const expiresIn = seconds(v["expiresIn"], EMAIL_CODE_TTL_SEC);
  if (v["reused"] !== true) return { ok: true, expiresIn };
  const wait = v["resendIn"];
  const sentAt = str(v["sentAt"]);
  return {
    ok: true,
    expiresIn,
    reused: true,
    resendIn: typeof wait === "number" && Number.isFinite(wait) && wait > 0 ? Math.round(wait) : 0,
    ...(sentAt ? { sentAt } : {}),
  };
}

export type ReceiptEmailResult =
  | { ok: true; to: string }
  | {
      ok: false;
      /** no_verified_email → add or confirm the email first; rate_limited → the hourly cap. */
      code: string;
      message: string;
    };

/** Email the customer's own receipt PDF to their verified address. */
export async function emailReceipt(reference: string): Promise<ReceiptEmailResult> {
  try {
    const res = await apiRequest<unknown>(`${BASE}/receipt/email`, {
      method: "POST",
      body: JSON.stringify({ reference }),
    });
    const v = isObj(res) ? res : {};
    if (v["ok"] === false)
      return {
        ok: false,
        code: str(v["code"]),
        message: str(v["message"]) || "We couldn’t send the email. Try again, or download the PDF.",
      };
    return { ok: true, to: str(v["to"]) || maskEmail(emailState().email) };
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    if (error.code === "no_verified_email") {
      // The server knows best: our copy said verified, it says not.
      remember(emailState().email, false);
      return { ok: false, code: error.code, message: error.message };
    }
    if (error.code === "rate_limited" || error.status === 429)
      return {
        ok: false,
        code: "rate_limited",
        message:
          "You’ve had a lot of emails from us this hour. Try again in an hour — or download the PDF now.",
      };
    return {
      ok: false,
      code: error.code,
      message: emailFailure(error, "We couldn’t send the email. Try again, or download the PDF."),
    };
  }
}

/** "to***@gmail.com", as the server masks it. */
export function maskEmail(email: string | null | undefined): string {
  const e = String(email || "");
  const at = e.indexOf("@");
  if (at < 1) return "your email";
  return `${e.slice(0, Math.min(2, at))}***${e.slice(at)}`;
}

/** A quick shape check before the server's (which also catches typos like gmial.com). */
export function looksLikeEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value.trim());
}
