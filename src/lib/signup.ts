// Opening a Nella account in the app (Dec 2026, app v2 — contract "Growth").
//
//   POST /signup/start    { phone }                       → OTP on WhatsApp
//   POST /signup/verify   { phone, code }                 → { signupToken }
//   POST /signup/complete { signupToken, nin, dob, bvn, address, pin, referral? }
//                                                          → same shape as /auth/login
//
// The full name is not asked: the bank reads it from the BVN/NIN. Nothing
// here is stored on the device — the NIN, BVN and PIN live only in the
// sign-up screen's memory until /signup/complete answers, and the server is
// the judge of every rule (these checks only save a round trip).
import { ApiError, apiPublic, type PublicUser } from "./api";
import { normalizePhone } from "./mobile-ux";

const BASE = "/api/mobile/v1/signup";

/** Seconds before "Send the code again" unlocks. */
export const RESEND_AFTER_SEC = 60;
export const OTP_LENGTH = 6;

/**
 * sessionStorage key set when an account was just opened here:
 * `{ name: string|null, at: number }`. The chat reads (and removes) it on its
 * first open to greet the new customer.
 */
export const SIGNUP_WELCOME_KEY = "nella.signup.welcome.v1";

export interface SignupSession {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  user: PublicUser;
}

/** A refusal the sign-up screen can show as-is, plus which step to go back to. */
export class SignupError extends Error {
  readonly code: string;
  readonly step: SignupStep | null;
  constructor(code: string, message: string, step: SignupStep | null = null) {
    super(message);
    this.name = "SignupError";
    this.code = code;
    this.step = step;
  }
}

export type SignupStep =
  "phone" | "otp" | "nin" | "dob" | "bvn" | "address" | "pin" | "pinConfirm" | "referral";

// ------------------------------------------------------------------ rules --

/**
 * Why a PIN is too easy to guess, or null when it is fine. Mirrors the
 * server's weakPinReason (nella/src/lib/onboarding-v2.ts) word for word.
 */
export function weakPinReason(pin: string, dobIso?: string): string | null {
  if (!/^\d{4}$/.test(pin)) return "it must be exactly 4 digits";
  const d = pin.split("").map(Number);
  if (d.every((x) => x === d[0])) return "all four digits are the same";
  const step = d[1]! - d[0]!;
  if ((step === 1 || step === -1) && d.every((x, i) => i === 0 || x - d[i - 1]! === step))
    return "it is a straight run of digits";
  if (pin.slice(0, 2) === pin.slice(2)) return "it repeats the same two digits";
  if (pin === "2580" || pin === "0852") return "it is a well-known keypad pattern";
  if (dobIso && pin === dobIso.slice(0, 4)) return "it is your birth year";
  return null;
}

/** The friendly sentence for a weak PIN. */
export function weakPinMessage(reason: string): string {
  return `Let's pick a PIN that's harder to guess — ${reason}. Avoid things like 1234, 0000 or your birth year.`;
}

/** NIN and BVN are both 11 digits. */
export const elevenDigits = (value: string) => /^\d{11}$/.test(value);

/** Age in whole years on `today` for an ISO date (YYYY-MM-DD), or null if invalid. */
export function ageOn(dobIso: string, today: Date = new Date()): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dobIso);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const dob = new Date(Date.UTC(y, mo - 1, d));
  if (dob.getUTCFullYear() !== y || dob.getUTCMonth() !== mo - 1 || dob.getUTCDate() !== d)
    return null;
  const ty = today.getFullYear();
  const tm = today.getMonth() + 1;
  const td = today.getDate();
  let age = ty - y;
  if (tm < mo || (tm === mo && td < d)) age -= 1;
  return age;
}

/** What is wrong with a date of birth, or null when it will do. */
export function dobProblem(dobIso: string, today: Date = new Date()): string | null {
  const age = ageOn(dobIso, today);
  if (age === null)
    return dobIso
      ? "That date doesn't exist — check the day and month."
      : "Enter the day, month and year you were born, e.g. 07 / 03 / 1994.";
  if (age < 0 || age > 120) return "That date doesn't look right — check the year.";
  if (age < 18)
    return "You need to be 18 or older to open a Nella account. We'd love to have you when you turn 18 🙂";
  return null;
}

/** The latest date of birth that is 18 today, as YYYY-MM-DD (for the date input's max). */
export function latestAdultDob(today: Date = new Date()): string {
  const y = today.getFullYear() - 18;
  const m = String(today.getMonth() + 1).padStart(2, "0");
  const d = String(today.getDate()).padStart(2, "0");
  // 29 Feb on a non-leap year: the input clamps it, ageOn handles the edge.
  return `${y}-${m}-${d}`;
}

/** Tidy an address: single spaces, trimmed. Null when it is too short to deliver to. */
export function cleanAddress(raw: string): string | null {
  const value = raw.replace(/\s+/g, " ").trim();
  if (value.length < 10 || !/[a-z]/i.test(value)) return null;
  return value.slice(0, 200);
}

/** Referral codes: letters and digits, 3–20 characters, upper-cased. Empty = none. */
export function cleanReferral(raw: string): string | null | undefined {
  const value = raw.replace(/\s+/g, "").toUpperCase();
  if (!value) return undefined;
  return /^[A-Z0-9_-]{3,20}$/.test(value) ? value : null;
}

// --------------------------------------------------------------- messages --

/** The customer-facing sentence (and step to return to) for a server code. */
const CODES: Record<string, { message: string; step: SignupStep | null }> = {
  invalid_phone: {
    message: "That number doesn't look like a Nigerian mobile line. Check it and try again.",
    step: "phone",
  },
  phone_invalid: {
    message: "That number doesn't look like a Nigerian mobile line. Check it and try again.",
    step: "phone",
  },
  account_exists: {
    message: "This number already has a Nella account. Log in with your PIN instead.",
    step: "phone",
  },
  phone_taken: {
    message: "This number already has a Nella account. Log in with your PIN instead.",
    step: "phone",
  },
  whatsapp_unreachable: {
    message:
      "I couldn't send the code to that number on WhatsApp. Make sure WhatsApp is on this line and try again.",
    step: "phone",
  },
  otp_send_failed: {
    message: "The code didn't go out just now. Give it a minute and tap “Send the code again”.",
    step: "otp",
  },
  invalid_code: { message: "That code isn't right. Check WhatsApp and try again.", step: "otp" },
  code_invalid: { message: "That code isn't right. Check WhatsApp and try again.", step: "otp" },
  otp_invalid: { message: "That code isn't right. Check WhatsApp and try again.", step: "otp" },
  code_expired: {
    message: "That code has expired. Tap “Send the code again” for a fresh one.",
    step: "otp",
  },
  otp_expired: {
    message: "That code has expired. Tap “Send the code again” for a fresh one.",
    step: "otp",
  },
  too_many_attempts: {
    message: "Too many tries for now. Wait a few minutes, then ask for a fresh code.",
    step: "otp",
  },
  rate_limited: {
    message: "Easy — that's a lot of tries. Please wait a minute and try again.",
    step: null,
  },
  signup_expired: {
    message: "This sign-up timed out for your safety. Let's confirm your number again.",
    step: "phone",
  },
  invalid_token: {
    message: "This sign-up timed out for your safety. Let's confirm your number again.",
    step: "phone",
  },
  nin_invalid: {
    message:
      "The bank couldn't find that NIN. Check the 11 digits on your NIN slip or the NIMC app.",
    step: "nin",
  },
  invalid_nin: {
    message:
      "The bank couldn't find that NIN. Check the 11 digits on your NIN slip or the NIMC app.",
    step: "nin",
  },
  bvn_invalid: {
    message:
      "The bank couldn't find that BVN. Dial *565*0# on the line you used for your BVN to see it.",
    step: "bvn",
  },
  invalid_bvn: {
    message:
      "The bank couldn't find that BVN. Dial *565*0# on the line you used for your BVN to see it.",
    step: "bvn",
  },
  identity_mismatch: {
    message:
      "Your NIN and BVN don't seem to belong to the same person. Check both numbers — they must both be yours.",
    step: "nin",
  },
  invalid_dob: {
    message: "Check your date of birth — use the date on your BVN record.",
    step: "dob",
  },
  nin_limit: {
    message:
      "That NIN has been checked too many times today. Please try again tomorrow, or open your account on WhatsApp with Nella.",
    step: "nin",
  },
  dob_mismatch: {
    message: "That date of birth doesn't match your BVN. Use the date on your BVN record.",
    step: "dob",
  },
  under_age: {
    message:
      "You need to be 18 or older to open a Nella account. We'd love to have you when you turn 18 🙂",
    step: "dob",
  },
  bvn_in_use: {
    message:
      "That BVN is already linked to another Nella account. Log in with that number, or talk to us on WhatsApp.",
    step: "bvn",
  },
  invalid_address: {
    message: "Add a little more to your address — house number, street and town.",
    step: "address",
  },
  weak_pin: {
    message:
      "Let's pick a PIN that's harder to guess. Avoid things like 1234, 0000 or your birth year.",
    step: "pin",
  },
  invalid_pin: { message: "Your PIN must be exactly 4 digits.", step: "pin" },
  invalid_referral: {
    message: "That referral code isn't one we know. Check it, or skip this step.",
    step: "referral",
  },
  referral_invalid: {
    message: "That referral code isn't one we know. Check it, or skip this step.",
    step: "referral",
  },
  bank_busy: {
    message: "The bank didn't answer just now. Nothing is lost — try again in a few minutes.",
    step: null,
  },
  provider_unavailable: {
    message: "The bank didn't answer just now. Nothing is lost — try again in a few minutes.",
    step: null,
  },
  signup_closed: {
    message: "Opening accounts in the app is paused for a moment. You can open one on WhatsApp.",
    step: null,
  },
  offline: {
    message: "You’re offline. Check your connection and try again.",
    step: null,
  },
  timeout: {
    message: "Nella took too long to answer. Check your connection and try again.",
    step: null,
  },
};

/**
 * The sentence and step for a sign-up refusal code (also used by "Open a
 * personal account" from a business sign-in, which answers the same codes).
 */
export function signupProblem(
  code: string,
  message?: string | null,
): { message: string; step: SignupStep | null } {
  const known = CODES[code];
  return known
    ? { message: known.message, step: known.step }
    : { message: message || "Please check your details and try again.", step: null };
}

/** Turn anything the sign-up calls throw into a SignupError the screen can show. */
export function toSignupError(err: unknown): SignupError {
  if (err instanceof SignupError) return err;
  if (err instanceof ApiError) {
    const known = CODES[err.code];
    if (known) return new SignupError(err.code, known.message, known.step);
    if (err.status >= 500 || err.status === 0)
      return new SignupError(
        err.code,
        "Something went wrong on our side. Nothing is lost — please try again.",
      );
    return new SignupError(err.code, err.message || "Please check your details and try again.");
  }
  return new SignupError("unknown", "Couldn’t reach Nella. Check your connection and try again.");
}

type Outcome<T> = (T & { ok?: true }) | { ok: false; code?: string; message?: string };

/** A business refusal (HTTP 200, ok:false) becomes a SignupError too. */
function settle<T>(res: Outcome<T>): T {
  if (res && typeof res === "object" && (res as { ok?: unknown }).ok === false) {
    const { code = "refused", message } = res as { code?: string; message?: string };
    const known = CODES[code];
    throw new SignupError(
      code,
      known?.message ?? message ?? "Please check your details and try again.",
      known?.step ?? null,
    );
  }
  return res as T;
}

async function post<T>(path: string, body: unknown): Promise<T> {
  try {
    const res = await apiPublic<Outcome<T>>(`${BASE}${path}`, {
      method: "POST",
      body: JSON.stringify(body),
      timeoutMs: 30_000,
    });
    return settle(res);
  } catch (err) {
    throw toSignupError(err);
  }
}

// -------------------------------------------------------------------- api --

/** Send the 6-digit code to the phone on WhatsApp. Returns the normalized number. */
export async function startSignup(rawPhone: string): Promise<{ phone: string }> {
  const phone = normalizePhone(rawPhone);
  if (!phone) throw new SignupError("invalid_phone", CODES["invalid_phone"]!.message, "phone");
  await post<unknown>("/start", { phone });
  return { phone };
}

/** Check the code; the token it returns carries the sign-up to completion. */
export async function verifySignup(phone: string, code: string): Promise<{ signupToken: string }> {
  if (!new RegExp(`^\\d{${OTP_LENGTH}}$`).test(code))
    throw new SignupError("invalid_code", `Enter the ${OTP_LENGTH}-digit code.`, "otp");
  const res = await post<{ signupToken?: unknown }>("/verify", { phone, code });
  if (typeof res.signupToken !== "string" || !res.signupToken)
    throw new SignupError("bad_response", "Something went wrong on our side. Please try again.");
  return { signupToken: res.signupToken };
}

export interface SignupDetails {
  signupToken: string;
  nin: string;
  dob: string;
  bvn: string;
  address: string;
  pin: string;
  referral?: string;
}

/** Validate locally (same rules as the server), then open the account. */
export async function completeSignup(details: SignupDetails): Promise<SignupSession> {
  if (!elevenDigits(details.nin))
    throw new SignupError("invalid_nin", "Your NIN is 11 digits.", "nin");
  const dob = dobProblem(details.dob);
  if (dob) throw new SignupError("invalid_dob", dob, "dob");
  if (!elevenDigits(details.bvn))
    throw new SignupError("invalid_bvn", "Your BVN is 11 digits.", "bvn");
  const address = cleanAddress(details.address);
  if (!address)
    throw new SignupError("invalid_address", CODES["invalid_address"]!.message, "address");
  const weak = weakPinReason(details.pin, details.dob);
  if (weak) throw new SignupError("weak_pin", weakPinMessage(weak), "pin");
  const referral = details.referral ? cleanReferral(details.referral) : undefined;
  if (referral === null)
    throw new SignupError("invalid_referral", CODES["invalid_referral"]!.message, "referral");
  const res = await post<Partial<SignupSession>>("/complete", {
    signupToken: details.signupToken,
    nin: details.nin,
    dob: details.dob,
    bvn: details.bvn,
    address,
    pin: details.pin,
    ...(referral ? { referral } : {}),
  });
  if (
    typeof res.accessToken !== "string" ||
    typeof res.refreshToken !== "string" ||
    typeof res.expiresIn !== "number" ||
    !res.user ||
    typeof res.user.phone !== "string"
  )
    throw new SignupError("bad_response", "Your account may be ready — log in with your new PIN.");
  return res as SignupSession;
}
