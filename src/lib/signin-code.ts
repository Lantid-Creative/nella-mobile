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
// The PIN and the code go to the server and nowhere else; the hold token
// lives in the log-in screen's memory only.
// Server: nella/src/lib/signin-code.ts.
import { ApiError, adoptSession, apiPublic, currentDeviceId, type PublicUser } from "./api";

const BASE = "/api/mobile/v1/auth";
export const SIGNIN_CODE_CAPABILITY = "signin_code";
export const SIGNIN_CODE_LENGTH = 6;

export type SignInOutcome =
  | { step: "done"; user: PublicUser }
  | { step: "code"; loginToken: string; expiresIn: number; message: string };

type LoginReply = {
  ok?: unknown;
  code?: unknown;
  loginToken?: unknown;
  expiresIn?: unknown;
  message?: unknown;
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
export async function signInWithPin(phone: string, pin: string): Promise<SignInOutcome> {
  const deviceId = await currentDeviceId();
  const res = await apiPublic<LoginReply | null>(`${BASE}/login`, {
    method: "POST",
    body: JSON.stringify({ phone, pin, deviceId, capabilities: [SIGNIN_CODE_CAPABILITY] }),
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
