import { ApiError } from "./api";
/**
 * A phone number as shown beside the fixed "+234": the 10 digits after the
 * country code, "707 443 0088". People type it with the 0 or the 234 out of
 * habit, so both are dropped as they type.
 */
export function formatPhone(raw: string) {
  let value = raw.replace(/\D/g, "").slice(0, 14);
  if (value.startsWith("234")) value = value.slice(3);
  if (value.startsWith("0")) value = value.slice(1);
  value = value.slice(0, 10);
  return [value.slice(0, 3), value.slice(3, 6), value.slice(6)]
    .filter(Boolean)
    .join(" ");
}
export const loginPinReady = (phone: string, pin: string) =>
  /^(?:234|0)?[789][01]\d{8}$/.test(phone.replace(/\D/g, "")) && /^\d{4}$/.test(pin);

/**
 * The one shape the API is given: an 11-digit national number (0XXXXXXXXXX).
 *
 * People type what they know — "0807 443 0088", "8074430088", "+234 807 443
 * 0088" — and a reviewer copies whatever the store console shows. All of them
 * are the same line, so normalise before the request instead of rejecting the
 * one that is not the canonical shape.
 */
export function normalizePhone(raw: string): string | null {
  let digits = raw.replace(/\D/g, "");
  if (digits.startsWith("234")) digits = digits.slice(3);
  if (/^[789][01]\d{8}$/.test(digits)) return `0${digits}`;
  if (/^0[789][01]\d{8}$/.test(digits)) return digits;
  return null;
}

/** What a failed sign-in says: the server's words, plus what to do next. */
export function signInError(err: unknown): string {
  if (!(err instanceof ApiError))
    return "Couldn’t reach Nella. Check your connection and try again.";
  if (err.code === "invalid_credentials")
    return "Wrong phone number or PIN. A few more wrong tries lock sign-in for 30 minutes — tap Forgot PIN if you’re not sure.";
  if (err.code === "no_pin")
    return "This account has no PIN yet. Set one in your WhatsApp chat with Nella, then log in here.";
  return err.message;
}
