// Choose from contacts (28 Dec 2026): airtime, data and Nella-to-Nella sends
// can take the phone number from ONE contact the customer picks.
//
// Privacy, exactly: the phone's own contact picker opens and the app receives
// only what the customer taps. It never lists, reads in bulk, stores or
// uploads the address book. Only the one number then used as the payment
// target is sent to Nella, exactly as if it had been typed; the contact's
// name stays on the phone.
//
//  - Android: the app's own NellaShell plugin (pickContactPhone) starts the
//    system picker on phone numbers. Android grants one-time access to the
//    single number tapped, so NO contacts permission is declared or asked for.
//    (@capacitor-community/contacts is not used on Android: it refuses to
//    work unless READ_CONTACTS *and* WRITE_CONTACTS are both declared.)
//  - iPhone: @capacitor-community/contacts `pickContact` (one contact). That
//    plugin asks for Contacts access first, on the tap, never earlier
//    (NSContactsUsageDescription); a refusal leaves the typed field working.

import { isNativeShell } from "./native";

/**
 * A Nigerian mobile number written any common way ("+234 803 123 4567",
 * "0803-123-4567", "2348031234567", "8031234567", "009 234 803…") as
 * "08031234567", or null when it is not one.
 */
export function normaliseNigerianPhone(raw: string): string | null {
  if (typeof raw !== "string") return null;
  let d = raw.replace(/\D/g, "");
  // An international prefix dialled the long way: 00234… or 009234….
  d = d.replace(/^00(?:9)?(?=234)/, "");
  if (d.startsWith("234") && d.length >= 13) d = d.slice(3);
  if (d.startsWith("0")) d = d.slice(1);
  return /^[789][01]\d{8}$/.test(d) ? `0${d}` : null;
}

/** The distinct Nigerian mobile numbers among a contact's numbers, in order. */
export function contactNumbers(numbers: readonly (string | null | undefined)[]): string[] {
  const seen = new Set<string>();
  for (const n of numbers) {
    const phone = n ? normaliseNigerianPhone(n) : null;
    if (phone) seen.add(phone);
  }
  return [...seen];
}

export type PickedContact =
  | { kind: "picked"; name: string; phones: string[] }
  /** The contact has no Nigerian mobile number. */
  | { kind: "no_number"; name: string }
  | { kind: "denied" }
  | { kind: "cancelled" }
  | { kind: "failed" };

/** Only the installed app has a contact picker; the browser build hides the button. */
export const canPickContact = (): boolean => isNativeShell();

export const CONTACTS_DENIED =
  "Nella can’t open your contacts. Allow Contacts in your phone’s Settings › Apps › Nella, or just type the number.";

function isAndroid(): boolean {
  const bridge = (globalThis as unknown as { Capacitor?: { getPlatform?: () => string } })
    .Capacitor;
  try {
    return bridge?.getPlatform?.() === "android";
  } catch {
    return false;
  }
}

/** Android: the system picker on phone numbers, through the app's own plugin. No permission. */
async function pickOnAndroid(): Promise<PickedContact> {
  const { registerPlugin } = await import("@capacitor/core");
  const shell = registerPlugin<{
    pickContactPhone(): Promise<{ cancelled: boolean; number?: string; name?: string }>;
  }>("NellaShell");
  const picked = await shell.pickContactPhone();
  if (picked.cancelled) return { kind: "cancelled" };
  const name = (picked.name ?? "").trim();
  const phones = contactNumbers([picked.number]);
  return phones.length ? { kind: "picked", name, phones } : { kind: "no_number", name };
}

/** iPhone: one contact from the system picker; Contacts access is asked for on this tap. */
async function pickOnIos(): Promise<PickedContact> {
  const { Contacts } = await import("@capacitor-community/contacts");
  let state = (await Contacts.checkPermissions()).contacts;
  if (state !== "granted" && state !== "limited") {
    if (state === "denied") return { kind: "denied" };
    state = (await Contacts.requestPermissions()).contacts;
    if (state !== "granted" && state !== "limited") return { kind: "denied" };
  }
  const { contact } = await Contacts.pickContact({ projection: { name: true, phones: true } });
  const name = (contact?.name?.display ?? contact?.name?.given ?? "").trim();
  const phones = contactNumbers((contact?.phones ?? []).map((p) => p.number));
  return phones.length ? { kind: "picked", name, phones } : { kind: "no_number", name };
}

/**
 * Open the phone's contact picker and hand back what the customer chose.
 * Never throws. A dismissed picker on iPhone may never answer at all, so
 * callers must not wait on this with a blocking spinner.
 */
export async function pickContact(): Promise<PickedContact> {
  if (!canPickContact()) return { kind: "failed" };
  try {
    return await (isAndroid() ? pickOnAndroid() : pickOnIos());
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (/permission|denied|not authorized/i.test(message)) return { kind: "denied" };
    if (/cancel|dismiss/i.test(message)) return { kind: "cancelled" };
    return { kind: "failed" };
  }
}
