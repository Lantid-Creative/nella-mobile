// The last account that signed in on this phone (Dec 2026 sign-in redesign).
//
// Signing out keeps the chat (logout.ts), so the sign-in page can say
// "Welcome back, Ada" and ask only for the PIN. Kept: the phone number (it
// is already the key of the saved chat) and a first name for the greeting —
// nothing that authorises anything; the PIN is always asked. "Not you?"
// forgets it.
const KEY = "nella.lastAccount.v1";

export interface RememberedAccount {
  /** National format, 0XXXXXXXXXX. */
  phone: string;
  firstName: string | null;
  /** A business-only sign-in ("I have a business on Nella"): Forgot PIN goes through its code. */
  business: boolean;
}

export function rememberedAccount(): RememberedAccount | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<RememberedAccount>;
    if (typeof parsed.phone !== "string" || !/^0[789][01]\d{8}$/.test(parsed.phone)) return null;
    const firstName =
      typeof parsed.firstName === "string" && /^[\p{L}' -]{1,40}$/u.test(parsed.firstName)
        ? parsed.firstName
        : null;
    return { phone: parsed.phone, firstName, business: parsed.business === true };
  } catch {
    return null;
  }
}

export function rememberAccount(
  phone: string,
  fullName: string | null | undefined,
  business = false,
): void {
  const first = fullName?.trim().split(/\s+/)[0] ?? "";
  const firstName = first ? first.charAt(0).toUpperCase() + first.slice(1).toLowerCase() : null;
  try {
    localStorage.setItem(
      KEY,
      JSON.stringify(business ? { phone, firstName, business } : { phone, firstName }),
    );
  } catch {
    /* storage unavailable: the page asks for the number next time */
  }
}

export function forgetAccount(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* nothing kept */
  }
}
