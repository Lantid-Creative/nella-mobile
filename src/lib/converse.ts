// The conversation engine's client (app v2, Dec 2026).
//
// Every typed message goes to POST /api/mobile/v1/converse. The server answers
// with a short reply, cards to draw, chips to offer and — for money — an
// intent with slots. The AI only proposes: a money intent is handed to the
// app's own slot-filling, quote and approval flow (chat-payments.ts), never
// executed from here. Voice and snap uploads, and the proactive inbox, live
// here too. See docs/app-v2-contract.md.
import { ApiError, apiRequest } from "./api";
import {
  knownCards,
  type ConverseIntent,
  type ConverseResult,
  type InboxItem,
  type IntentName,
  type SendVia,
} from "./cards";
import { isLang, type Lang } from "./phrases";

export type { Lang } from "./phrases";

const BASE = "/api/mobile/v1";

const INTENTS: readonly IntentName[] = [
  "transfer",
  "nella_transfer",
  "airtime",
  "data",
  "bill",
  "schedule",
  "request_money",
  "split",
  "card_issue",
  "card_fund",
  "card_withdraw",
  "card_reveal",
  "savings_deposit",
  "savings_withdraw",
  "savings_lock",
  "support",
  "none",
];

/** Intents that move (or ask for) money: these run through the app's own payment flow. */
export const MONEY_INTENTS = new Set<IntentName>([
  "transfer",
  "nella_transfer",
  "airtime",
  "data",
  "bill",
  "schedule",
  "request_money",
  "split",
]);

const strings = (value: unknown): string[] =>
  Array.isArray(value)
    ? value.filter((v): v is string => typeof v === "string" && v.trim().length > 0).slice(0, 8)
    : [];

function readIntent(value: unknown): ConverseIntent | undefined {
  if (!value || typeof value !== "object") return undefined;
  const v = value as Partial<ConverseIntent>;
  if (!INTENTS.includes(v.name as IntentName)) return undefined;
  const slots: ConverseIntent["slots"] = {};
  if (v.slots && typeof v.slots === "object") {
    for (const [key, slot] of Object.entries(v.slots)) {
      if (typeof slot === "string" || slot === null) slots[key] = slot;
      else if (typeof slot === "number" && Number.isFinite(slot)) slots[key] = slot;
    }
  }
  return {
    name: v.name as IntentName,
    slots,
    missing: strings(v.missing),
    confidence:
      typeof v.confidence === "number" && Number.isFinite(v.confidence) ? v.confidence : 0,
  };
}

/** Validate the server's answer: unknown cards are dropped, odd fields ignored. */
export function readConverse(value: unknown): ConverseResult {
  const v = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  const intent = readIntent(v["intent"]);
  return {
    reply: typeof v["reply"] === "string" ? v["reply"] : "",
    cards: knownCards(v["cards"]),
    chips: strings(v["chips"]),
    ...(intent ? { intent } : {}),
  };
}

/** A money intent the app should take over, when the server is confident enough. */
export function moneyIntent(result: ConverseResult): ConverseIntent | null {
  const intent = result.intent;
  if (!intent || !MONEY_INTENTS.has(intent.name)) return null;
  return intent.confidence >= 0.5 ? intent : null;
}

/** True when the failure means "no answer from Nella" (offline, timeout, server down). */
export function isOfflineError(error: unknown): boolean {
  if (!(error instanceof ApiError)) return true;
  return error.status === 0 || error.status >= 500;
}

export async function converse(
  text: string,
  options: { lang?: Lang; lastIntent?: string; via?: SendVia | undefined } = {},
): Promise<ConverseResult> {
  const body: Record<string, unknown> = { text: text.slice(0, 1000) };
  if (options.lang) body["lang"] = options.lang;
  // A tapped chip or card button, so the server never logs it as a rephrase.
  if (options.via && options.via !== "typed") body["via"] = options.via;
  if (options.lastIntent) body["context"] = { lastIntent: options.lastIntent };
  const res = await apiRequest<unknown>(`${BASE}/converse`, {
    method: "POST",
    body: JSON.stringify(body),
    timeoutMs: 20_000,
  });
  return readConverse(res);
}

/** The most the server takes for a voice note or a photo. */
export const MAX_UPLOAD_BYTES = 3_500_000;

/**
 * Voice and snap answer a reading failure with HTTP 200 {ok:false, code, message}
 * ("I could not hear speech…"). Surface it like any other refusal instead of
 * treating it as an empty transcript or an empty photo.
 */
function mediaRefusal(res: unknown, fallback: string): ApiError | null {
  if (!res || typeof res !== "object" || (res as { ok?: unknown }).ok !== false) return null;
  const v = res as { code?: unknown; message?: unknown };
  return new ApiError(
    422,
    typeof v.code === "string" ? v.code : "unreadable",
    typeof v.message === "string" && v.message ? v.message : fallback,
  );
}

/** Voice note → transcript. The transcript is only ever a draft for the customer to send. */
export async function transcribe(audio: Blob): Promise<string> {
  if (audio.size > MAX_UPLOAD_BYTES)
    throw new ApiError(413, "too_large", "That voice note is too long. Keep it under a minute.");
  const type = (audio.type || "audio/webm").split(";")[0] || "audio/webm";
  const res = await apiRequest<{ ok?: unknown; transcript?: unknown }>(`${BASE}/converse/voice`, {
    method: "POST",
    body: audio,
    headers: { "content-type": type.startsWith("audio/") ? type : "audio/webm" },
    timeoutMs: 30_000,
  });
  const refused = mediaRefusal(res, "I couldn’t hear that. Try again, or type it instead.");
  if (refused) throw refused;
  return typeof res?.transcript === "string" ? res.transcript.trim() : "";
}

export type SnapFound = { amount?: number; accountNumber?: string; bank?: string };
export type SnapResult = { text: string; found: SnapFound };

export function readSnap(value: unknown): SnapResult {
  const v = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  const raw = (v["found"] && typeof v["found"] === "object" ? v["found"] : {}) as Record<
    string,
    unknown
  >;
  const found: SnapFound = {};
  const amount = typeof raw["amount"] === "string" ? Number(raw["amount"]) : raw["amount"];
  if (typeof amount === "number" && Number.isFinite(amount) && amount > 0) found.amount = amount;
  const account =
    typeof raw["accountNumber"] === "string" ? raw["accountNumber"].replace(/\D/g, "") : "";
  if (/^\d{10}$/.test(account)) found.accountNumber = account;
  if (typeof raw["bank"] === "string" && raw["bank"].trim())
    found.bank = raw["bank"].trim().slice(0, 60);
  return { text: typeof v["text"] === "string" ? v["text"] : "", found };
}

/** Photo of a bill or account details → what Nella could read from it. */
export async function snap(image: Blob, caption = ""): Promise<SnapResult> {
  if (image.size > MAX_UPLOAD_BYTES)
    throw new ApiError(
      413,
      "too_large",
      "That photo is too large. Try again a little further away.",
    );
  const type = ["image/jpeg", "image/png", "image/webp"].includes(image.type)
    ? image.type
    : "image/jpeg";
  const query = caption.trim()
    ? `?caption=${encodeURIComponent(caption.trim().slice(0, 200))}`
    : "";
  const res = await apiRequest<unknown>(`${BASE}/converse/snap${query}`, {
    method: "POST",
    body: image,
    headers: { "content-type": type },
    timeoutMs: 30_000,
  });
  const refused = mediaRefusal(
    res,
    "I couldn’t read that photo. Try again with the details in view.",
  );
  if (refused) throw refused;
  return readSnap(res);
}

// ---------------------------------------------------------------------------
// The inbox: every proactive message (credit alerts, payout results, support
// replies, reminders, insights) is also written here, and pushed.

export function readInbox(value: unknown): InboxItem[] {
  const items =
    (value && typeof value === "object" ? (value as { items?: unknown }).items : null) ?? [];
  if (!Array.isArray(items)) return [];
  return items.flatMap((raw): InboxItem[] => {
    if (!raw || typeof raw !== "object") return [];
    const v = raw as Record<string, unknown>;
    if (typeof v["id"] !== "string" || typeof v["at"] !== "string" || typeof v["text"] !== "string")
      return [];
    if (Number.isNaN(Date.parse(v["at"]))) return [];
    const cards = knownCards(v["cards"]);
    const chips = strings(v["chips"]);
    return [
      {
        id: v["id"],
        at: v["at"],
        text: v["text"],
        ...(cards.length ? { cards } : {}),
        ...(chips.length ? { chips } : {}),
      },
    ];
  });
}

export async function fetchInbox(since: string | null): Promise<InboxItem[]> {
  return (await fetchInboxPage(since)).items;
}

/** One page of the inbox, and whether the server has more after it (`next`). */
export async function fetchInboxPage(
  since: string | null,
): Promise<{ items: InboxItem[]; more: boolean; next: string | null }> {
  const query = since ? `?since=${encodeURIComponent(since)}` : "";
  const res = await apiRequest<unknown>(`${BASE}/inbox${query}`);
  const v = res && typeof res === "object" ? (res as Record<string, unknown>) : {};
  const next =
    typeof v["next"] === "string" && !Number.isNaN(Date.parse(v["next"])) ? v["next"] : null;
  return { items: readInbox(res), more: v["more"] === true && !!next, next };
}

const INBOX_KEY = (phone: string) => `nella.inbox.v1.${phone}`;
/** How far back a fresh install looks, so the first open isn't a flood. */
export const FIRST_LOOK_BACK_MS = 3 * 86_400_000;
const SEEN_LIMIT = 200;

type InboxCursor = { since: string; seen: string[] };

export function readCursor(phone: string, now = Date.now()): InboxCursor {
  try {
    const raw = localStorage.getItem(INBOX_KEY(phone));
    if (raw) {
      const v = JSON.parse(raw) as Partial<InboxCursor>;
      if (
        typeof v.since === "string" &&
        !Number.isNaN(Date.parse(v.since)) &&
        Array.isArray(v.seen)
      )
        return { since: v.since, seen: v.seen.filter((s): s is string => typeof s === "string") };
    }
  } catch {
    /* unreadable: start again */
  }
  return { since: new Date(now - FIRST_LOOK_BACK_MS).toISOString(), seen: [] };
}

function writeCursor(phone: string, cursor: InboxCursor): void {
  try {
    localStorage.setItem(INBOX_KEY(phone), JSON.stringify(cursor));
  } catch {
    /* the next poll asks again; duplicates are dropped by id in memory */
  }
}

/** Forget the inbox position (sign-out). */
export function clearInboxCursor(phone: string): void {
  try {
    localStorage.removeItem(INBOX_KEY(phone));
  } catch {
    /* nothing to do */
  }
}

/**
 * Items not shown before, oldest first, and the cursor moved past them. The
 * newest `at` becomes the next `since`; ids already seen are dropped even if
 * the server sends them again (a `since` boundary is inclusive on some
 * servers).
 */
export function takeNew(
  items: InboxItem[],
  cursor: InboxCursor,
  limit = 10,
): { fresh: InboxItem[]; cursor: InboxCursor } {
  const seen = new Set(cursor.seen);
  const fresh = items
    .filter((item) => !seen.has(item.id))
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  const newest = [...items].sort((a, b) => Date.parse(b.at) - Date.parse(a.at))[0];
  const since =
    newest && Date.parse(newest.at) > Date.parse(cursor.since) ? newest.at : cursor.since;
  return {
    fresh: foldEarlier(fresh, limit),
    cursor: { since, seen: [...cursor.seen, ...fresh.map((f) => f.id)].slice(-SEEN_LIMIT) },
  };
}

/** Lines listed in a folded "N earlier alerts" message. */
const FOLD_LINES = 15;

/**
 * Audit 2 (app-money-views-5): after time away, everything but the newest 10
 * was marked seen and never shown. Now the newest `limit` come as they are and
 * the older ones are folded into ONE message ("5 earlier alerts", a line
 * each), so nothing is lost and the chat is not flooded. Pure.
 */
export function foldEarlier(fresh: InboxItem[], limit = 10): InboxItem[] {
  if (fresh.length <= limit) return fresh;
  const keep = Math.max(1, limit - 1);
  const older = fresh.slice(0, fresh.length - keep);
  const last = older[older.length - 1]!;
  // At most FOLD_LINES lines (the newest of the older ones), so a long time
  // away is not one huge bubble; the rest are counted.
  const listed = older.slice(-FOLD_LINES);
  const lines = listed.map((item) => {
    const first = (item.text.split("\n").find((l) => l.trim()) ?? "").trim();
    return `• ${first.length > 90 ? `${first.slice(0, 89).trimEnd()}…` : first}`;
  });
  const hidden = older.length - listed.length;
  if (hidden > 0) lines.unshift(`• ${hidden} older ${hidden === 1 ? "alert" : "alerts"}`);
  const folded: InboxItem = {
    id: `fold-${older[0]!.id}-${last.id}`,
    at: last.at,
    text: `${older.length} earlier alerts:\n${lines.join("\n")}`,
  };
  return [folded, ...fresh.slice(-keep)];
}

/** Pages the server is asked for in one poll (100 items each). */
const INBOX_PAGES = 5;

/** Poll once: new items for this customer, and the stored cursor advanced. */
export async function pollInbox(phone: string): Promise<InboxItem[]> {
  let cursor = readCursor(phone);
  const all: InboxItem[] = [];
  // Keep reading while the server says more are waiting.
  for (let page = 0; page < INBOX_PAGES; page++) {
    const res = await fetchInboxPage(cursor.since);
    const next = takeNew(res.items, cursor, Number.MAX_SAFE_INTEGER);
    all.push(...next.fresh);
    cursor = next.cursor;
    if (!res.more || !res.next) break;
    if (Date.parse(res.next) > Date.parse(cursor.since)) cursor = { ...cursor, since: res.next };
  }
  writeCursor(phone, cursor);
  return foldEarlier(all);
}

// ---------------------------------------------------------------------------
// Language: English, Pidgin, Hausa, Yoruba or Igbo (phrases.ts). Kept on the
// phone for converse, and on the server for WhatsApp and push copy.

const LANG_KEY = (phone: string) => `nella.lang.v1.${phone}`;

export function storedLang(phone: string | null | undefined): Lang {
  if (!phone) return "en";
  try {
    const saved = localStorage.getItem(LANG_KEY(phone));
    return isLang(saved) ? saved : "en";
  } catch {
    return "en";
  }
}

export async function setLanguage(phone: string, lang: Lang): Promise<void> {
  await apiRequest(`${BASE}/profile/language`, {
    method: "PUT",
    body: JSON.stringify({ lang }),
  });
  try {
    localStorage.setItem(LANG_KEY(phone), lang);
  } catch {
    /* the server keeps it; this phone asks in English until it can save */
  }
}

/** Phones already synced this launch (sign-in or app start), so it runs once. */
const langSynced = new Set<string>();

/**
 * Read the saved choice from the server (GET /profile/language) once per
 * launch. The server is written first on every change, from the app or from
 * WhatsApp, so it always holds the newest choice: when it differs from the
 * phone (or the phone has none), the phone takes it. Returns the language to
 * use now, or null when nothing changed or the server could not be reached.
 */
export async function syncLanguage(phone: string): Promise<Lang | null> {
  if (!phone || langSynced.has(phone)) return null;
  langSynced.add(phone);
  try {
    const res = await apiRequest<{ lang?: unknown }>(`${BASE}/profile/language`, {
      timeoutMs: 10_000,
    });
    const lang = res?.lang;
    if (!isLang(lang)) return null;
    let local: string | null = null;
    try {
      local = localStorage.getItem(LANG_KEY(phone));
    } catch {
      /* no storage: still use the server's choice for this session */
    }
    if (local === lang) return null;
    try {
      localStorage.setItem(LANG_KEY(phone), lang);
    } catch {
      /* used for this session only */
    }
    return lang;
  } catch {
    langSynced.delete(phone);
    return null;
  }
}

// ---------------------------------------------------------------------------
// A customer who just signed up in the app is greeted once on their first
// chat. The sign-up flow leaves {name, at} in sessionStorage; read and delete.

const WELCOME_KEY = "nella.signup.welcome.v1";

export function takeSignupWelcome(now = Date.now()): { name: string } | null {
  try {
    const raw = sessionStorage.getItem(WELCOME_KEY);
    if (!raw) return null;
    sessionStorage.removeItem(WELCOME_KEY);
    const v = JSON.parse(raw) as { name?: unknown; at?: unknown };
    const at = typeof v.at === "number" ? v.at : typeof v.at === "string" ? Date.parse(v.at) : now;
    if (Number.isFinite(at) && now - at > 60 * 60_000) return null;
    return { name: typeof v.name === "string" ? v.name.trim().slice(0, 60) : "" };
  } catch {
    return null;
  }
}

/**
 * The phone is online but Nella did not answer (a server fault or a timeout):
 * that is never "You're offline" (app-chat-core #8).
 */
export function isServerFault(error: unknown, online: boolean): boolean {
  if (!online || !(error instanceof ApiError)) return false;
  return error.status >= 500 || error.code === "timeout";
}

/** What the customer is told when a message got no answer. */
export const NOT_SENT_OFFLINE =
  "You’re offline. Your message wasn’t sent — tap Retry when you reconnect.";
export const NOT_SENT_FAULT =
  "Nella couldn’t answer just now. Your message wasn’t sent — tap to retry.";
