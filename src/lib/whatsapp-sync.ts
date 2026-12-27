// WhatsApp → app, one way (owner, 27 Dec 2026): what you and Nella say on
// WhatsApp also appears in the app's chat, marked "WhatsApp". Nothing said in
// the app goes to WhatsApp or Meta.
import { apiRequest } from "./api";

export interface WhatsAppItem {
  id: string;
  at: string;
  from: "you" | "nella";
  text: string;
}

export function readWhatsApp(value: unknown): { items: WhatsAppItem[]; next: string | null } {
  const v = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  const raw = Array.isArray(v["items"]) ? (v["items"] as unknown[]) : [];
  const items = raw.flatMap((r): WhatsAppItem[] => {
    if (!r || typeof r !== "object") return [];
    const x = r as Record<string, unknown>;
    const id = typeof x["id"] === "string" || typeof x["id"] === "number" ? String(x["id"]) : "";
    const at = typeof x["at"] === "string" ? x["at"] : "";
    const text = typeof x["text"] === "string" ? x["text"].trim() : "";
    if (!id || !text || Number.isNaN(Date.parse(at))) return [];
    return [{ id, at, from: x["from"] === "you" ? "you" : "nella", text }];
  });
  const next =
    typeof v["next"] === "string" && !Number.isNaN(Date.parse(v["next"])) ? v["next"] : null;
  return { items, next };
}

const KEY = (phone: string) => `nella.wa.v1.${phone}`;
type Cursor = { after: string | null; seen: string[] };

function readCursor(phone: string): Cursor {
  try {
    const v = JSON.parse(localStorage.getItem(KEY(phone)) || "null") as Partial<Cursor> | null;
    if (v && Array.isArray(v.seen))
      return {
        after: typeof v.after === "string" && !Number.isNaN(Date.parse(v.after)) ? v.after : null,
        seen: v.seen.filter((s): s is string => typeof s === "string").slice(-300),
      };
  } catch {
    /* start again */
  }
  return { after: null, seen: [] };
}

function writeCursor(phone: string, c: Cursor): void {
  try {
    localStorage.setItem(KEY(phone), JSON.stringify(c));
  } catch {
    /* the next poll asks again; ids already in the chat are skipped */
  }
}

export function clearWhatsAppCursor(phone: string): void {
  try {
    localStorage.removeItem(KEY(phone));
  } catch {
    /* nothing to do */
  }
}

/** New WhatsApp messages since the last look, oldest first. */
export async function pollWhatsApp(phone: string): Promise<WhatsAppItem[]> {
  const cursor = readCursor(phone);
  const query = cursor.after ? `?after=${encodeURIComponent(cursor.after)}&limit=50` : "?limit=30";
  const { items, next } = readWhatsApp(
    await apiRequest<unknown>(`/api/mobile/v1/whatsapp/messages${query}`),
  );
  const seen = new Set(cursor.seen);
  const fresh = items
    .filter((i) => !seen.has(i.id))
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  // The server's `next` is the last row it read (shown or hidden), so the
  // cursor moves past hidden rows too; null means nothing read: keep ours.
  writeCursor(phone, {
    after: next ?? cursor.after,
    seen: [...cursor.seen, ...fresh.map((f) => f.id)].slice(-300),
  });
  return fresh;
}
