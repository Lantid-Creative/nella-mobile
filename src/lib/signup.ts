// Opening a Nella account in the app (Dec 2026, app v2 — contract "Growth").
//
//   POST /signup/start    { phone }                       → OTP on WhatsApp
//   POST /signup/verify   { phone, code }                 → { signupToken }
//   POST /signup/complete { signupToken, nin, dob, bvn, address, pin, referral? }
//                                                          → same shape as /auth/login
//
// The full name is not asked: the bank reads it from the BVN/NIN. The NIN,
// BVN, date of birth, address and PIN live only in the sign-up screen's
// memory until /signup/complete answers, and the server is the judge of every
// rule (these checks only save a round trip).
//
// What IS kept for up to 30 minutes (28 Dec 2026), so leaving for WhatsApp to
// read the code — or the phone closing the app meanwhile — does not start the
// customer over: the phone number, the step, and the sign-up token the code
// earned. On a phone they sit in the protected store (secure-store.ts); in
// the browser build in sessionStorage. See saveSignupProgress.
import { ApiError, apiPublic, type PublicUser } from "./api";
import { normalizePhone } from "./mobile-ux";
import { isNativeShell } from "./native";
import { secureGet, secureRemove, secureSet } from "./secure-store";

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
  /** The server can send this number its code by SMS instead (said with `unreachable`). */
  readonly smsAvailable: boolean;
  /**
   * The server's wait before another try is worth it (bank_pending, bank_busy,
   * with_team: audit 2, wa-onboarding-support-R1). 0 when it gave none.
   */
  retryAfterSeconds = 0;
  constructor(code: string, message: string, step: SignupStep | null = null, smsAvailable = false) {
    super(message);
    this.name = "SignupError";
    this.code = code;
    this.step = step;
    this.smsAvailable = smsAvailable;
  }
}

/** A server wait in whole seconds, capped at two hours; 0 for anything else. Pure. */
export function retryWait(value: unknown): number {
  const n = typeof value === "number" ? value : Number.NaN;
  return Number.isFinite(n) && n > 0 ? Math.min(7200, Math.ceil(n)) : 0;
}

/**
 * How long the sign-up token stays good after the bank kept the customer
 * waiting: the server keeps it 20 minutes (90 for with_team). Pure.
 */
export function tokenLifeAfter(code: string): number {
  if (code === "with_team") return 90 * 60_000;
  if (code === "bank_pending" || code === "bank_busy") return 20 * 60_000;
  return 0;
}

/** "Open my account (4:59)" while the wait runs: m:ss, or h:mm:ss past an hour. Pure. */
export function waitClock(seconds: number): string {
  const s = Math.max(0, Math.ceil(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = String(s % 60).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${r}` : `${m}:${r}`;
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

/** WhatsApp could not be reached and SMS can be tried: the button is under the words. */
export const UNREACHABLE_SMS =
  "I couldn't reach this number on WhatsApp. Check the number, or tap Send by SMS instead.";
/** WhatsApp could not be reached and there is no SMS: no button promised; Get help is under it. */
export const UNREACHABLE_NO_SMS =
  "I couldn't reach this number on WhatsApp. Check the number is right and has WhatsApp, then try again. If it still doesn't work, tap Get help.";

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
  // What the server really sends for /signup/start (audit 2, app-auth-1). The
  // words depend on whether SMS is offered (unreachableWords); this is without.
  unreachable: {
    message: UNREACHABLE_NO_SMS,
    step: "phone",
  },
  // The same person already banks with Nella on another number (app-auth-2):
  // the screen offers "Log in instead" with an empty phone field.
  account_on_other_number: {
    message:
      "These details already have a Nella account on another phone number. If that is you, log in with that number and its PIN. To move the account to this number, we have asked the other number to confirm: once it says yes (within 15 minutes), log in here with this number and the same PIN.",
    step: null,
  },
  otp_send_failed: {
    message: "The code didn't go out just now. Give it a minute and tap “Send the code again”.",
    step: "otp",
  },
  // The server gives one answer for wrong, expired and out of tries, and the
  // code may have come by SMS: so no "check WhatsApp", and a way out is named.
  invalid_code: {
    message: "That code is wrong or has expired. Check the digits, or ask for a new code.",
    step: "otp",
  },
  code_invalid: {
    message: "That code is wrong or has expired. Check the digits, or ask for a new code.",
    step: "otp",
  },
  otp_invalid: {
    message: "That code is wrong or has expired. Check the digits, or ask for a new code.",
    step: "otp",
  },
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
  // The wait differs by limit (an hour for codes to one number): the server's
  // own sentence is shown when it sends one (toSignupError); this is the fallback.
  rate_limited: {
    message: "That's a lot of tries. Please wait a while before you try again.",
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
      "The bank couldn't find that NIN. Check the 11 digits: dial *346# to see your NIN, or look at your NIN slip or the NIMC app.",
    step: "nin",
  },
  invalid_nin: {
    message:
      "The bank couldn't find that NIN. Check the 11 digits: dial *346# to see your NIN, or look at your NIN slip or the NIMC app.",
    step: "nin",
  },
  // Stays on the screen it was asked from: after a WhatsApp failure there is
  // no code at all, so the code step would be a dead end.
  sms_unavailable: {
    message: "I couldn't send the code by SMS just now. Please try again in a minute.",
    step: null,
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
    message: "That NIN has been checked too many times today. Please try again tomorrow.",
    step: "nin",
  },
  dob_mismatch: {
    message:
      "That date of birth doesn't match your NIN record. Check the day, month and year, and use the date on your NIN.",
    step: "dob",
  },
  under_age: {
    message:
      "You need to be 18 or older to open a Nella account. We'd love to have you when you turn 18 🙂",
    step: "dob",
  },
  bvn_in_use: {
    message:
      "That BVN is already linked to another Nella account. Log in with that number, or go back and tap Help on the log-in screen.",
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
    message: "Opening accounts in the app is paused for a moment. Please try again a little later.",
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
    : {
        message:
          appWords(message) || (message ? NOT_OPENED : "Please check your details and try again."),
        step: null,
      };
}

/**
 * A server sentence fit for the app, or "" when it was written for the
 * WhatsApp chat ("reply support", "send your NIN here again", "you'll get a
 * message here"): someone using the app is never told to do things in WhatsApp.
 */
export function appWords(message: string | null | undefined): string {
  const text = (message ?? "").trim();
  if (!text) return "";
  return /whatsapp|\breply\b|\bhere again\b|\bmessage here\b|\bin this chat\b|\btype\b/i.test(text)
    ? ""
    : text;
}

/** The bank said no for a reason the app has no better words for. */
const NOT_OPENED =
  "The bank couldn't open your account just now. Nothing is lost. Please try again in a few minutes.";

/** Turn anything the sign-up calls throw into a SignupError the screen can show. */
export function toSignupError(err: unknown): SignupError {
  if (err instanceof SignupError) return err;
  if (err instanceof ApiError) {
    const known = CODES[err.code];
    if (known) {
      const said = SERVER_WORDS.has(err.code) ? appWords(err.message) : "";
      return new SignupError(err.code, said || known.message, known.step);
    }
    if (err.status >= 500 || err.status === 0)
      return new SignupError(
        err.code,
        "Something went wrong on our side. Nothing is lost — please try again.",
      );
    return new SignupError(
      err.code,
      appWords(err.message) || "Please check your details and try again.",
    );
  }
  return new SignupError("unknown", "Couldn’t reach Nella. Check your connection and try again.");
}

type Outcome<T> =
  | (T & { ok?: true })
  | { ok: false; code?: string; message?: string; field?: string; sms?: boolean };

/** The answers the bank can refuse on its own (server `field`, 28 Dec 2026), in the app's words. */
const FIELD_PROBLEM: Partial<Record<string, { message: string; step: SignupStep }>> = {
  nin: { message: CODES["nin_invalid"]!.message, step: "nin" },
  dob: { message: CODES["dob_mismatch"]!.message, step: "dob" },
};
const FIELD_STEPS: readonly SignupStep[] = ["nin", "dob", "bvn", "address", "pin", "referral"];

/** A business refusal (HTTP 200, ok:false) becomes a SignupError too. */
function settle<T>(res: Outcome<T>): T {
  if (res && typeof res === "object" && (res as { ok?: unknown }).ok === false) {
    const {
      code = "refused",
      message,
      field,
      sms,
      triesLeft,
      retryAfterSeconds,
    } = res as {
      code?: string;
      message?: string;
      field?: string;
      sms?: boolean;
      triesLeft?: unknown;
      retryAfterSeconds?: unknown;
    };
    const known = CODES[code];
    if (code === "unreachable")
      throw new SignupError(
        code,
        sms === true ? UNREACHABLE_SMS : UNREACHABLE_NO_SMS,
        "phone",
        sms === true,
      );
    if (SERVER_WORDS.has(code)) {
      const err = new SignupError(
        code,
        appWords(message) || known?.message || NOT_OPENED,
        known?.step ?? null,
        sms === true,
      );
      err.retryAfterSeconds = retryWait(retryAfterSeconds);
      throw err;
    }
    // A wrong code that can be typed again (the server says how many tries
    // are left); out of time or tries is `code_expired`.
    if (code === "invalid_code" && typeof triesLeft === "number" && triesLeft > 0)
      throw new SignupError(
        code,
        `That code isn't right. Check the digits and type it again. ${triesLeft} ${triesLeft === 1 ? "try" : "tries"} left.`,
        "otp",
      );
    // The bank refused one answer (`not_opened` + field): straight back to
    // that step, in the app's own words; everything else typed is kept.
    const byField = !known && field ? FIELD_PROBLEM[field] : undefined;
    const fieldStep = FIELD_STEPS.find((s) => s === field) ?? null;
    throw new SignupError(
      code,
      known?.message ??
        byField?.message ??
        (appWords(message) || (message ? NOT_OPENED : "Please check your details and try again.")),
      known?.step ?? byField?.step ?? fieldStep,
      sms === true,
    );
  }
  return res as T;
}

/**
 * How long the app waits for /signup/complete. The server waits for the bank
 * up to about 48 s and the proxy cuts at 60 s (contract: "signup (server S3)").
 */
export const COMPLETE_TIMEOUT_MS = 55_000;

/**
 * Codes whose sentence is the server's to write: it knows the wait and the
 * case (contract: "signup (server S3)"). None of them moves the customer off
 * the last step, so everything typed is kept.
 */
const SERVER_WORDS = new Set([
  "bank_pending",
  "bank_busy",
  "with_team",
  "account_on_other_number",
  "in_progress",
  "rate_limited",
]);

async function post<T>(path: string, body: unknown, timeoutMs = 30_000): Promise<T> {
  try {
    const res = await apiPublic<Outcome<T>>(`${BASE}${path}`, {
      method: "POST",
      body: JSON.stringify(body),
      timeoutMs,
    });
    return settle(res);
  } catch (err) {
    throw toSignupError(err);
  }
}

// -------------------------------------------------------------------- api --

export interface SignupStart {
  /** The normalized number (0XXXXXXXXXX). */
  phone: string;
  /** How this code went. */
  channel: "whatsapp" | "sms";
  /** The server can send the code by SMS too ("Send by SMS instead"). An older server: false. */
  smsAvailable: boolean;
}

/**
 * Send the 6-digit code to the phone — on WhatsApp, or with `channel: "sms"`
 * as a text message (same code rules, same 3-an-hour limit; the server only
 * allows it after a WhatsApp code was asked for the number).
 */
export async function startSignup(rawPhone: string, channel?: "sms"): Promise<SignupStart> {
  const phone = normalizePhone(rawPhone);
  if (!phone) throw new SignupError("invalid_phone", CODES["invalid_phone"]!.message, "phone");
  const res = await post<{ sms?: unknown; channel?: unknown } | null>(
    "/start",
    channel ? { phone, channel } : { phone },
  );
  return {
    phone,
    channel: res?.channel === "sms" ? "sms" : "whatsapp",
    smsAvailable: res?.sms === true,
  };
}

/** Check the code; the token it returns carries the sign-up to completion. */
export async function verifySignup(
  phone: string,
  code: string,
): Promise<{ signupToken: string; expiresIn: number }> {
  if (!new RegExp(`^\\d{${OTP_LENGTH}}$`).test(code))
    throw new SignupError("invalid_code", `Enter the ${OTP_LENGTH}-digit code.`, "otp");
  const res = await post<{ signupToken?: unknown; expiresIn?: unknown }>("/verify", {
    phone,
    code,
  });
  if (typeof res.signupToken !== "string" || !res.signupToken)
    throw new SignupError("bad_response", "Something went wrong on our side. Please try again.");
  const expiresIn = Number(res.expiresIn);
  return {
    signupToken: res.signupToken,
    expiresIn: Number.isFinite(expiresIn) && expiresIn > 0 ? expiresIn : SIGNUP_TOKEN_SEC,
  };
}

// --------------------------------------------------------------- progress --
// Leaving the app to read the code on WhatsApp must not start the customer
// over (28 Dec 2026). Kept for 30 minutes at most: the phone number, the step
// and the sign-up token. NEVER the NIN, BVN, date of birth, address or PIN —
// the type below has no place for them, and loadSignupProgress rebuilds the
// object field by field, so nothing else can ride along.

const PROGRESS_KEY = "nella.signup.progress.v1";
/** How long a sign-up in progress can be picked up again. */
export const SIGNUP_RESUME_MS = 30 * 60_000;
/** The server's sign-up token lifetime when it does not say (signup.ts SIGNUP_TOKEN_TTL_MS). */
const SIGNUP_TOKEN_SEC = 20 * 60;
/** The code itself lasts 10 minutes on the server. */
const CODE_LIFE_MS = 10 * 60_000;

export interface SignupProgress {
  /** National format, 0XXXXXXXXXX. */
  phone: string;
  /** Where they were. Only "otp" (waiting for the code) and later steps are worth keeping. */
  step: SignupStep;
  /** The sign-up token, once the code was confirmed; "" before. */
  token: string;
  /** When the token stops working (ms since epoch); 0 without a token. */
  tokenExpiresAt: number;
  smsAvailable: boolean;
  /** How the last code went (app-auth-7): a resumed code step must not say WhatsApp after an SMS. */
  channel?: "whatsapp" | "sms";
  savedAt: number;
}

/** What a relaunch can pick up: the step to show, with the number filled in. */
export interface SignupResume {
  phone: string;
  /** "nin": the number is still confirmed. "otp": the code is still on its way. "phone": start, number kept. */
  step: "phone" | "otp" | "nin";
  token: string;
  /** When the token stops working (ms since epoch); 0 without one. */
  tokenExpiresAt: number;
  smsAvailable: boolean;
  /** How the code went: "sms" only when the last code was sent by SMS. */
  channel: "whatsapp" | "sms";
  /** True when answers typed after the code were lost (they are never kept). */
  lostAnswers: boolean;
}

const STEPS: readonly SignupStep[] = [
  "phone",
  "otp",
  "nin",
  "dob",
  "bvn",
  "address",
  "pin",
  "pinConfirm",
  "referral",
];

const progressStore = {
  async get(): Promise<string | null> {
    if (isNativeShell()) return secureGet(PROGRESS_KEY);
    try {
      return sessionStorage.getItem(PROGRESS_KEY);
    } catch {
      return null;
    }
  },
  async set(value: string): Promise<void> {
    if (isNativeShell()) return secureSet(PROGRESS_KEY, value);
    sessionStorage.setItem(PROGRESS_KEY, value);
  },
  async remove(): Promise<void> {
    if (isNativeShell()) return secureRemove(PROGRESS_KEY);
    try {
      sessionStorage.removeItem(PROGRESS_KEY);
    } catch {
      /* nothing kept */
    }
  },
};

/** Keep where the sign-up is. Best effort: a phone that cannot store it just starts over. */
export async function saveSignupProgress(
  progress: Omit<SignupProgress, "savedAt">,
  now = Date.now(),
): Promise<void> {
  // Built field by field: only these seven values are ever written.
  const kept: SignupProgress = {
    phone: progress.phone,
    step: progress.step,
    token: progress.token,
    tokenExpiresAt: progress.tokenExpiresAt,
    smsAvailable: progress.smsAvailable,
    channel: progress.channel === "sms" ? "sms" : "whatsapp",
    savedAt: now,
  };
  try {
    await progressStore.set(JSON.stringify(kept));
  } catch {
    /* not kept */
  }
}

export async function clearSignupProgress(): Promise<void> {
  try {
    await progressStore.remove();
  } catch {
    /* nothing more to do */
  }
}

/** Read (and validate) a sign-up in progress; anything stale or odd is removed. */
export async function loadSignupProgress(now = Date.now()): Promise<SignupResume | null> {
  let raw: string | null = null;
  try {
    raw = await progressStore.get();
  } catch {
    raw = null;
  }
  if (!raw) return null;
  let v: Partial<Record<keyof SignupProgress, unknown>>;
  try {
    v = JSON.parse(raw) as Partial<Record<keyof SignupProgress, unknown>>;
  } catch {
    void clearSignupProgress();
    return null;
  }
  const phone = typeof v.phone === "string" && /^0[789][01]\d{8}$/.test(v.phone) ? v.phone : "";
  const step = STEPS.find((s) => s === v.step);
  const savedAt = typeof v.savedAt === "number" ? v.savedAt : 0;
  const token = typeof v.token === "string" && /^[\w-]{20,100}$/.test(v.token) ? v.token : "";
  const tokenExpiresAt = typeof v.tokenExpiresAt === "number" ? v.tokenExpiresAt : 0;
  if (!phone || !step || savedAt > now || now - savedAt > SIGNUP_RESUME_MS) {
    void clearSignupProgress();
    return null;
  }
  const smsAvailable = v.smsAvailable === true;
  const channel = v.channel === "sms" ? "sms" : "whatsapp";
  // The number is still confirmed: carry on from the NIN (a minute of slack,
  // so a token about to run out does not fail on the last step).
  if (token && tokenExpiresAt - now > 60_000)
    return {
      phone,
      step: "nin",
      token,
      tokenExpiresAt,
      smsAvailable,
      channel,
      lostAnswers: step !== "nin" && step !== "otp" && step !== "phone",
    };
  // Still waiting for the code, and it can still be right.
  if (!token && step === "otp" && now - savedAt < CODE_LIFE_MS)
    return {
      phone,
      step: "otp",
      token: "",
      tokenExpiresAt: 0,
      smsAvailable,
      channel,
      lostAnswers: false,
    };
  return {
    phone,
    step: "phone",
    token: "",
    tokenExpiresAt: 0,
    smsAvailable: false,
    channel: "whatsapp",
    lostAnswers: Boolean(token),
  };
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

/** Said when the last step got no answer in time: the account may be open already. */
export const OPENING_TIMEOUT =
  "This is taking longer than usual. Your account may still be opening. Wait a minute and tap “Open my account” again, or go back and log in with your number and the PIN you just chose.";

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
  const res = await post<Partial<SignupSession>>(
    "/complete",
    {
      signupToken: details.signupToken,
      nin: details.nin,
      dob: details.dob,
      bvn: details.bvn,
      address,
      pin: details.pin,
      ...(referral ? { referral } : {}),
    },
    COMPLETE_TIMEOUT_MS,
  ).catch((err: unknown) => {
    // No answer in 55 seconds is not a "no": the bank may still be opening
    // the account, so the customer is told that instead of "check your connection".
    if (err instanceof SignupError && err.code === "timeout")
      throw new SignupError("timeout", OPENING_TIMEOUT, null);
    throw err;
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
