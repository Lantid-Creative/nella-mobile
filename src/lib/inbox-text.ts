// What an inbox message (credit alert, payout result, insight) says in its
// bubble, beside the card that carries the facts. Pure.
//
// Audit 2 (30 Dec 2026):
// - app-money-views-6: the morning insight printed its title and lines twice,
//   once as text and once as the card. A bubble that only repeats the
//   insight card is dropped.
// - app-money-views-R3: a credit alert printed amount and sender twice (text
//   and receipt card). With a receipt card the bubble keeps its first line.
// - app-money-views-4: with the balance hidden, "New balance: ₦…" in an alert
//   still showed the figure. It is masked while hidden (maskInboxBalances).
import type { Card, InboxItem } from "@/lib/cards";
import type { ChatMsg } from "@/lib/chat-store";

/** The insight card's own text: its title and lines (the server's insightText). */
export function insightText(card: { title: string; lines: string[] }): string {
  return [card.title, ...card.lines].filter(Boolean).join("\n");
}

const norm = (s: string) => s.replace(/\s+/g, " ").trim();

/** The bubble text for an inbox item, or undefined when the card says it all. */
export function inboxBubble(item: Pick<InboxItem, "text" | "cards">): string | undefined {
  const cards: Card[] = item.cards ?? [];
  const text = item.text ?? "";
  for (const c of cards) {
    if (c.kind === "insight" && norm(text) === norm(insightText(c))) return undefined;
  }
  if (cards.some((c) => c.kind === "receipt")) {
    const first = text.split("\n").find((l) => l.trim());
    return first?.trim() || undefined;
  }
  return text;
}

const BALANCE = /(New balance|Balance|Available balance)(:\s*)(?:₦|NGN\s?)\s?[\d,]+(?:\.\d+)?/gi;

/** "New balance: ₦247,583.05." → "New balance: ₦ ••••." */
export function maskBalanceText(text: string): string {
  return text.replace(BALANCE, (_m, word: string, sep: string) => `${word}${sep}₦ ••••`);
}

/**
 * Inbox messages with the balance masked while it is hidden. Messages that
 * need no change keep their identity, so the thread does not redraw them.
 */
export function maskInboxBalances(msgs: ChatMsg[], hidden: boolean): ChatMsg[] {
  if (!hidden) return msgs;
  let changed = false;
  const out = msgs.map((m) => {
    if (m.source !== "inbox" || !m.text) return m;
    const masked = maskBalanceText(m.text);
    if (masked === m.text) return m;
    changed = true;
    return { ...m, text: masked };
  });
  return changed ? out : msgs;
}
