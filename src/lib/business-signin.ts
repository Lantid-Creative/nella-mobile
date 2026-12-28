// Business-only sign-in and its ways to a personal account (27 Dec 2026).
//
// "I have a business on Nella" is for owners and staff with no personal
// Nella account:
//   POST /auth/business/start    { phone }                    → WhatsApp code
//   POST /auth/business/verify   { phone, code, deviceId }    → { setupToken, reset }
//   POST /auth/business/complete { setupToken, pin, deviceId } → as /auth/login
// `reset` says the number already had a business PIN: the same three steps
// are its "Forgot PIN". Later, from the business side:
//   POST /personal/open { pin, nin, dob, bvn, address, referral?, newPin? }
//   POST /personal/link { phone, pin }  → as /auth/login, for the personal number
// The PIN, NIN and BVN live only in the screens' memory until these answer.
import {
  ApiError,
  adoptSession,
  apiPublic,
  apiRequest,
  currentDeviceId,
  updateStoredUser,
  type PublicUser,
} from "./api";
import { signupProblem, type SignupStep } from "./signup";

const BASE = "/api/mobile/v1";

export type BizSignInStep = "phone" | "code" | "pin" | "pinConfirm";

/** What to offer beside the message. */
export type BizSignInAction = "login" | "signup" | "restart" | null;

export interface BizSignInProblem {
  code: string;
  message: string;
  /** The step to show it on (null: stay where they are). */
  step: BizSignInStep | null;
  action: BizSignInAction;
}

const WORDS: Record<string, Omit<BizSignInProblem, "code"> & { useServer?: boolean }> = {
  invalid_phone: {
    message: "That number doesn't look like a Nigerian mobile line. Check it and try again.",
    step: "phone",
    action: null,
  },
  has_personal: {
    message:
      "You already have a personal Nella account on this number. Log in with your phone number and PIN — your business is under “Switch account” in your profile.",
    step: "phone",
    action: "login",
  },
  has_pin: {
    message:
      "This number already has a Nella PIN. Log in with your phone number and that PIN — your business is under “Switch account” in your profile.",
    step: "phone",
    action: "login",
  },
  merged: {
    message:
      "This number's businesses were added to another Nella account. Log in with that account's phone number and PIN.",
    step: "phone",
    action: "login",
    useServer: true,
  },
  no_business: {
    message:
      "We couldn't find a business on Nella with this number as its owner or on its team. To apply for a business, open a personal Nella account first — or ask the business owner to add this number to their team.",
    step: "phone",
    action: "signup",
  },
  business_not_ready: {
    message: "This business can't be opened in the app yet.",
    step: "phone",
    action: null,
    useServer: true,
  },
  rate_limited: {
    message: "That's a lot of tries. Please wait a few minutes and try again.",
    step: null,
    action: null,
    useServer: true,
  },
  too_many: {
    message: "That's a lot of tries. Please wait a few minutes and try again.",
    step: null,
    action: null,
    useServer: true,
  },
  refused: {
    message: "Nella couldn't send the code just now. Please try again in a minute.",
    step: null,
    action: null,
    useServer: true,
  },
  invalid_code: {
    message: "That code isn't right. Check WhatsApp and try again.",
    step: "code",
    action: null,
    useServer: true,
  },
  invalid_device: {
    message: "This phone couldn't be identified. Close Nella, open it again and start over.",
    step: "phone",
    action: "restart",
  },
  invalid_token: {
    message: "Your sign-in timed out for your safety. Start again with your phone number.",
    step: "phone",
    action: "restart",
  },
  invalid_pin: { message: "Your PIN is 4 digits.", step: "pin", action: null },
  weak_pin: {
    message: "Choose a PIN that's harder to guess. Avoid things like 1234, 0000 or 1212.",
    step: "pin",
    action: null,
    useServer: true,
  },
};

/** A server word like "rails" never reaches the screen. */
const readable = (m: string | undefined): string =>
  m && m.trim() && !/^[a-z0-9_]+$/.test(m.trim()) ? m.trim() : "";

/** The words, step and next move for anything the business sign-in calls throw. */
export function businessSignInProblem(err: unknown): BizSignInProblem {
  if (!(err instanceof ApiError))
    return {
      code: "unknown",
      message: "Couldn’t reach Nella. Check your connection and try again.",
      step: null,
      action: null,
    };
  const known = WORDS[err.code];
  if (known) {
    const { useServer, ...rest } = known;
    return {
      code: err.code,
      ...rest,
      message: (useServer && readable(err.message)) || rest.message,
    };
  }
  if (err.status === 0) return { code: err.code, message: err.message, step: null, action: null };
  if (err.status >= 500)
    return {
      code: err.code,
      message: "Something went wrong on our side. Nothing is lost — please try again.",
      step: null,
      action: null,
    };
  return {
    code: err.code,
    message: readable(err.message) || "Please check your details and try again.",
    step: null,
    action: null,
  };
}

/** Send the business sign-in code to the number on WhatsApp. */
export async function startBusinessSignIn(phone: string): Promise<{ expiresIn: number }> {
  const r = await apiPublic<{ expiresIn?: number }>(`${BASE}/auth/business/start`, {
    method: "POST",
    body: JSON.stringify({ phone }),
    timeoutMs: 30_000,
  });
  return { expiresIn: typeof r?.expiresIn === "number" ? r.expiresIn : 600 };
}

/** Check the code. `reset`: the number already had a PIN, which the next step replaces. */
export async function verifyBusinessSignIn(
  phone: string,
  code: string,
): Promise<{ setupToken: string; reset: boolean }> {
  const deviceId = await currentDeviceId();
  const r = await apiPublic<{ setupToken?: unknown; reset?: unknown }>(
    `${BASE}/auth/business/verify`,
    { method: "POST", body: JSON.stringify({ phone, code, deviceId }), timeoutMs: 30_000 },
  );
  if (typeof r?.setupToken !== "string" || !r.setupToken)
    throw new ApiError(500, "bad_response", "Something went wrong on our side. Please try again.");
  return { setupToken: r.setupToken, reset: r.reset === true };
}

/** Set the app PIN: the business-only session starts and this phone may open the business. */
export async function completeBusinessSignIn(setupToken: string, pin: string): Promise<PublicUser> {
  const deviceId = await currentDeviceId();
  const r = await apiPublic<{
    accessToken: string;
    refreshToken: string;
    expiresIn: number;
    user: unknown;
  }>(`${BASE}/auth/business/complete`, {
    method: "POST",
    body: JSON.stringify({ setupToken, pin, deviceId }),
    timeoutMs: 30_000,
  });
  const user = await adoptSession(r);
  // Older servers: the session is a business one even if the user says nothing.
  return r?.user && typeof r.user === "object" && "hasPersonal" in r.user
    ? user
    : { ...user, hasPersonal: false };
}

// ------------------------------------------------------- personal account --

/** Steps of "Open a personal account" (the sign-up's questions, the current PIN first). */
export type OpenPersonalStep =
  "pin" | "nin" | "dob" | "bvn" | "address" | "referral" | "newPin" | "newPinConfirm";

export interface OpenPersonalProblem {
  code: string;
  message: string;
  step: OpenPersonalStep | null;
  /** has_personal: the account is personal already — go to it. */
  alreadyPersonal: boolean;
}

/** A refusal the person can fix, answered with HTTP 200 like /signup/complete. */
export class OpenPersonalRefusal extends Error {
  readonly code: string;
  readonly field: string | null;
  constructor(code: string, message: string, field: string | null = null) {
    super(message);
    this.name = "OpenPersonalRefusal";
    this.code = code;
    this.field = field;
  }
}

const FROM_SIGNUP: Partial<Record<SignupStep, OpenPersonalStep>> = {
  nin: "nin",
  dob: "dob",
  bvn: "bvn",
  address: "address",
  referral: "referral",
  pin: "newPin",
  pinConfirm: "newPin",
};

export function openPersonalProblem(err: unknown): OpenPersonalProblem {
  if (err instanceof OpenPersonalRefusal) {
    const p = signupProblem(err.code, readable(err.message));
    const fromField = err.field ? FROM_SIGNUP[err.field as SignupStep] : undefined;
    const step = (p.step ? FROM_SIGNUP[p.step] : undefined) ?? fromField ?? null;
    const message =
      err.code === "weak_pin"
        ? "Your PIN is too easy to guess for a bank account. Choose a new one — you'll use it for both sides."
        : p.message;
    return { code: err.code, message, step, alreadyPersonal: false };
  }
  if (err instanceof ApiError) {
    switch (err.code) {
      case "wrong_pin":
        return {
          code: err.code,
          message: readable(err.message) || "Wrong PIN. Try again.",
          step: "pin",
          alreadyPersonal: false,
        };
      case "locked":
        return {
          code: err.code,
          message:
            readable(err.message) ||
            "Too many wrong PINs. Try again in 30 minutes or contact support.",
          step: "pin",
          alreadyPersonal: false,
        };
      case "invalid_pin":
        return {
          code: err.code,
          message: "Your PIN is 4 digits.",
          step: "pin",
          alreadyPersonal: false,
        };
      case "has_personal":
        return {
          code: err.code,
          message: "You already have a personal Nella account.",
          step: null,
          alreadyPersonal: true,
        };
      default: {
        const p = businessSignInProblem(err);
        return { code: err.code, message: p.message, step: null, alreadyPersonal: false };
      }
    }
  }
  return {
    code: "unknown",
    message: "Couldn’t reach Nella. Check your connection and try again.",
    step: null,
    alreadyPersonal: false,
  };
}

export interface OpenPersonalInput {
  pin: string;
  nin: string;
  dob: string;
  bvn: string;
  address: string;
  referral?: string;
  newPin?: string;
}

/** Open the personal account on this number. The session is a personal one from the answer on. */
export async function openPersonalAccount(input: OpenPersonalInput): Promise<PublicUser> {
  const r = await apiRequest<{
    ok?: boolean;
    code?: string;
    message?: string;
    field?: string;
    user?: unknown;
  }>(`${BASE}/personal/open`, {
    method: "POST",
    body: JSON.stringify({
      pin: input.pin,
      nin: input.nin,
      dob: input.dob,
      bvn: input.bvn,
      address: input.address,
      ...(input.referral ? { referral: input.referral } : {}),
      ...(input.newPin ? { newPin: input.newPin } : {}),
    }),
    timeoutMs: 60_000,
  });
  if (!r || r.ok === false)
    throw new OpenPersonalRefusal(r?.code || "refused", r?.message || "", r?.field || null);
  const user = updateStoredUser({ ...(r.user as object), hasPersonal: true });
  if (!user) throw new ApiError(401, "unauthorized", "Your session expired. Please sign in again.");
  return user;
}

/** Words for "Link my personal account" refusals. */
export function linkPersonalProblem(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.code === "invalid_credentials")
      return "Wrong phone number or PIN. A few more wrong tries lock it for 30 minutes.";
    if (err.code === "same_number")
      return "That's the number you signed in with. Enter the number of your personal Nella account.";
    if (err.code === "invalid_phone")
      return "That number doesn't look like a Nigerian mobile line. Check it and try again.";
    if (err.code === "invalid_pin") return "Your PIN is 4 digits.";
    if (err.status === 0) return err.message;
    if (err.status >= 500) return "Something went wrong on our side. Please try again.";
    return readable(err.message) || "That didn't work. Please try again.";
  }
  return "Couldn’t reach Nella. Check your connection and try again.";
}

/**
 * Join this business-only sign-in to the personal account on another number
 * (that account's phone + PIN). The answer is a session for the personal
 * number, which replaces this one; the business number becomes a linked one.
 */
export async function linkPersonalAccount(phone: string, pin: string): Promise<PublicUser> {
  const r = await apiRequest<{
    accessToken: string;
    refreshToken: string;
    expiresIn: number;
    user: unknown;
  }>(`${BASE}/personal/link`, {
    method: "POST",
    body: JSON.stringify({ phone, pin }),
    timeoutMs: 30_000,
  });
  return adoptSession(r);
}

// ------------------------------------------------- linking business numbers --

export type LinkStep = "phone" | "code";

/** Words and step for "Add a business on another number" refusals. */
export function linkNumberProblem(err: unknown): {
  code: string;
  message: string;
  step: LinkStep | null;
} {
  if (!(err instanceof ApiError))
    return {
      code: "unknown",
      message: "Couldn’t reach Nella. Check your connection and try again.",
      step: null,
    };
  const server = readable(err.message);
  switch (err.code) {
    case "invalid_phone":
      return { code: err.code, message: WORDS["invalid_phone"]!.message, step: "phone" };
    case "same_number":
      return {
        code: err.code,
        message: "That's the number you're signed in with. Enter the business's other number.",
        step: "phone",
      };
    case "no_business":
      return {
        code: err.code,
        message:
          server ||
          "We couldn't find a business on Nella with that number as its owner or on its team.",
        step: "phone",
      };
    case "business_not_ready":
    case "too_many_links":
      return {
        code: err.code,
        message: server || "That number can't be added right now.",
        step: "phone",
      };
    case "invalid_code":
      return {
        code: err.code,
        message: server || "That code isn't right. Check WhatsApp on that number and try again.",
        step: "code",
      };
    case "rate_limited":
    case "too_many":
      return { code: err.code, message: server || WORDS["rate_limited"]!.message, step: null };
    default: {
      const p = businessSignInProblem(err);
      return { code: err.code, message: p.message, step: null };
    }
  }
}
