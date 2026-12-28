// Personal and business in one app (owner, 27 Dec 2026).
//
// People with both sides switch in one tap and the app reopens on the side
// they used last; business-only sign-ins (no personal Nella account) always
// open the business side. This file holds the pure parts: which side to open,
// the last side per phone number (localStorage: a side and a business id,
// nothing that authorises anything) and the list the switcher shows.
import { hasPersonalAccount, type PublicUser } from "./api";
import type { BizHome, BizSeat } from "./business-api";

export type SideName = "personal" | "business";

export interface LastSide {
  side: SideName;
  /** The business last open on the business side, if one was. */
  businessId: string | null;
}

const KEY = "nella.side.v1";
/** Phones remembered at most (a shared family phone, a few staff). */
const MAX_PHONES = 8;

interface Stored {
  side: SideName;
  businessId: string | null;
  at: number;
}

/** The 10 digits after +234, whatever shape the number came in. */
export function phoneKey(phone: string | null | undefined): string | null {
  const digits = String(phone ?? "").replace(/\D/g, "");
  const ten = digits.startsWith("234")
    ? digits.slice(3)
    : digits.startsWith("0")
      ? digits.slice(1)
      : digits;
  return /^[789]\d{9}$/.test(ten) ? ten : null;
}

function readAll(): Record<string, Stored> {
  try {
    const raw = localStorage.getItem(KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const out: Record<string, Stored> = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      const s = v as Partial<Stored> | null;
      if (!phoneKey(k) || !s || (s.side !== "personal" && s.side !== "business")) continue;
      out[k] = {
        side: s.side,
        businessId:
          typeof s.businessId === "string" && /^[\w-]{1,64}$/.test(s.businessId)
            ? s.businessId
            : null,
        at: typeof s.at === "number" && Number.isFinite(s.at) ? s.at : 0,
      };
    }
    return out;
  } catch {
    return {};
  }
}

/** The side this number used last on this phone, or null. */
export function lastSide(phone: string | null | undefined): LastSide | null {
  const key = phoneKey(phone);
  if (!key) return null;
  const s = readAll()[key];
  return s ? { side: s.side, businessId: s.businessId } : null;
}

/**
 * Remember the side in use. The business last open stays remembered (a
 * business side without an id, or the personal side, keeps it), so coming
 * back to the business side opens it again.
 */
export function rememberSide(
  phone: string | null | undefined,
  side: SideName,
  businessId?: string | null,
  now: number = Date.now(),
): void {
  const key = phoneKey(phone);
  if (!key) return;
  const all = readAll();
  const before = all[key];
  all[key] = {
    side,
    businessId: (side === "business" ? businessId : null) ?? before?.businessId ?? null,
    at: now,
  };
  const kept = Object.entries(all)
    .sort((a, b) => b[1].at - a[1].at)
    .slice(0, MAX_PHONES);
  try {
    localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(kept)));
  } catch {
    /* storage unavailable: the app opens on the personal side next time */
  }
}

/** Where a launch goes: sign-in, the chat, or the business side. */
export function launchPath(
  user: PublicUser | null,
  last: LastSide | null = user ? lastSide(user.phone) : null,
): "/auth" | "/chat" | "/business" {
  if (!user) return "/auth";
  if (!hasPersonalAccount(user)) return "/business";
  return last?.side === "business" ? "/business" : "/chat";
}

// The first screen of this launch decides once (the splash, or /chat when the
// app was opened straight onto it); later visits to /chat are the customer's choice.
let launchDecided = false;

/** True the first time it is asked in this launch. */
export function takeLaunch(): boolean {
  if (launchDecided) return false;
  launchDecided = true;
  return true;
}

/** Test hook. */
export function __resetLaunchForTests(): void {
  launchDecided = false;
}

// ------------------------------------------------------------ switcher --

export type SwitcherEntry =
  | { kind: "personal"; active: boolean }
  | { kind: "open-personal" }
  | { kind: "link-personal" }
  | {
      kind: "business";
      businessId: string;
      name: string;
      role: string;
      /** The number the business is on, when it is a linked one. */
      linkedPhone: string | null;
      needsCode: boolean;
      active: boolean;
    }
  | { kind: "add-number" }
  | { kind: "apply"; label: string; inReview: boolean; activate?: boolean }
  /** Older server or not loaded: one door to the business side. */
  | { kind: "business-home" };

/** This device may open the seat now (older servers only say it for the whole number). */
export function seatTrusted(seat: BizSeat, home: Pick<BizHome, "trusted">): boolean {
  return typeof seat.trusted === "boolean" ? seat.trusted : home.trusted;
}

export function applyLabel(
  home: BizHome,
): { label: string; inReview: boolean; activate?: boolean } | null {
  // A business our team set up for this number: switched on here, in the app.
  if (home.activation)
    return { label: `Switch on ${home.activation.name}`, inReview: true, activate: true };
  const status = home.application?.status;
  if (status === "PENDING_KYB" || status === "AWAITING_OWNER")
    return { label: "Your business application", inReview: true };
  if (!home.canApply) return null;
  if (status === "DRAFT") return { label: "Continue your business application", inReview: false };
  if (status === "REJECTED") return { label: "Fix and apply again", inReview: false };
  return { label: "Apply for a business account", inReview: false };
}

/**
 * The switcher, top to bottom. With a personal account: Personal, each
 * business, add a number, apply. Business-only: each business, add a number,
 * then the two ways to a personal account.
 */
export function switcherEntries(input: {
  hasPersonal: boolean;
  home: BizHome | null;
  current: { side: SideName; businessId?: string | null };
}): SwitcherEntry[] {
  const { hasPersonal, home, current } = input;
  const out: SwitcherEntry[] = [];
  if (hasPersonal) out.push({ kind: "personal", active: current.side === "personal" });
  if (!home) {
    if (hasPersonal) out.push({ kind: "business-home" });
  } else {
    for (const s of home.seats) {
      out.push({
        kind: "business",
        businessId: s.businessId,
        name: s.name || "Your business",
        role: s.role,
        linkedPhone: s.linked && s.phone ? s.phone : null,
        needsCode: !seatTrusted(s, home),
        active: current.side === "business" && current.businessId === s.businessId,
      });
    }
    out.push({ kind: "add-number" });
    const apply = applyLabel(home);
    if (apply && (hasPersonal || apply.inReview)) out.push({ kind: "apply", ...apply });
  }
  if (!hasPersonal) out.push({ kind: "open-personal" }, { kind: "link-personal" });
  return out;
}

/** "Ada Kitchen" or "Personal" — what the switcher button says. */
export function sideTitle(
  current: { side: SideName; businessId?: string | null },
  home: BizHome | null,
  fallback = "Nella for Business",
): string {
  if (current.side === "personal") return "Personal";
  const seat = home?.seats.find((s) => s.businessId === current.businessId);
  return seat?.name || fallback;
}

// A personal-banking call was refused for a business-only sign-in: the
// business side says why once, with the ways to a personal account.
let noPersonalNotice: string | null = null;
export function setNoPersonalNotice(message: string | null): void {
  noPersonalNotice = message;
}
export function takeNoPersonalNotice(): string | null {
  const n = noPersonalNotice;
  noPersonalNotice = null;
  return n;
}
