// The chat's local transcript (19 Nov 2026, Dec 2026).
//
// Messages are the customer's own history on this phone: the conversation
// survives a restart, but nothing here authorises money. A receipt card only
// ever comes from the server's receipt, and an approval card is a set of
// details awaiting a quote — never a payment.
//
// What survives a restart is plain conversation only. Cards (balances,
// receipts, previews, approvals) and money answers (marked `ephemeral`) stay
// in memory for this session and are never written to the device, and long
// digit runs (account, meter and phone numbers) are masked in what is kept.
// Nella's server is the record of every payment; Activity shows it again.
//
// App v2 answers arrive as live cards (`cards`, see lib/cards.ts). They carry
// balances and amounts, so they are never written down either: a saved Nella
// message keeps its words (with naira amounts masked) and, when it came from
// a question, the question itself (`refetch`) so the card can be fetched
// fresh from the server with one tap after a restart.
import type { ReceiptPreview } from "./app-provisions";
import type { Card as LiveCard } from "./cards";
import { z } from "zod";
import { readStoredValue, writeStoredValue, STORAGE_NOTICE } from "./local-store";

export type ApprovalCard = {
  kind: "approval";
  service: "transfer" | "airtime" | "data" | "electricity" | "cable";
  amount: number;
  account: string;
  bank: string;
  narration?: string | undefined;
  status: "pending" | "approved" | "cancelled";
};

export type Card =
  | { kind: "preview"; preview: ReceiptPreview }
  | { kind: "balance"; amount: string }
  | { kind: "narration"; pending: ApprovalCard; done?: boolean | undefined }
  | ApprovalCard
  | {
      kind: "receipt";
      title: string;
      amount: number;
      rows: [string, string][];
      /** Draws the WhatsApp receipt picture (GET /receipt/image). */
      reference?: string | undefined;
    };

export type ChatMedia = {
  kind: "image" | "audio";
  label: string;
  previewUrl?: string | undefined;
  durationSeconds?: number | undefined;
};

export type AccountUser = { name: string; phone: string };

export type ChatMsg = {
  id: string;
  role: "user" | "nella";
  text?: string | undefined;
  card?: Card | undefined;
  media?: ChatMedia | undefined;
  replyTo?: { id: string; role: "user" | "nella"; text: string } | undefined;
  reactions?: string[] | undefined;
  /** Balances, activity, receipts and payment results: this session only. */
  ephemeral?: boolean | undefined;
  /** Live cards from the server (app v2). Shown this session only. */
  cards?: LiveCard[] | undefined;
  /** What to ask Nella again to redraw this message's cards after a restart. */
  refetch?: string | undefined;
  /**
   * A payment this chat completed (or scheduled). After a restart its saved
   * line says so, with the reference only, and "Show receipt" redraws the
   * receipt from the server — never the amount or the account.
   */
  paid?: { reference: string; scheduled?: boolean | undefined } | undefined;
  /** A customer message Nella never got: tap to send again. */
  failed?: boolean | undefined;
  /** Where a message came from: a reply, the inbox (alerts, support), or WhatsApp. */
  source?: "inbox" | "whatsapp" | undefined;
  at: number;
};

const CHAT_PREFIX = "nella.chat.";
const chatKey = (phone: string) => `${CHAT_PREFIX}v2.${phone}`;

/** "0123456789" → "••••••6789": numbers that identify accounts never rest on the device. */
export const maskNumbers = (text: string): string =>
  text.replace(/\d{7,}/g, (digits) => "•".repeat(digits.length - 4) + digits.slice(-4));

/** "₦12,500.00" → "₦•••": what Nella said about money never rests on the device. */
export const maskAmounts = (text: string): string =>
  text.replace(/(?:₦|\bNGN\s?)\s?\d[\d,]*(?:\.\d+)?(?:\s?[km]\b)?/gi, "₦•••");

/** Whether money moved, in the words the failure card uses (cards/actions.tsx). */
const FAILURE_MONEY: Record<"not_moved" | "moved" | "refunded", string> = {
  not_moved: "No money left your account.",
  refunded: "The money is back in your account.",
  moved: "The money left your account.",
};

/**
 * A failure card as words, so "did not go through" never survives a restart
 * without saying what became of the money (app-chat-core #7). A payment still
 * being confirmed is not written down: it is checked again at launch.
 */
function failureWords(text: string | undefined, cards: LiveCard[] | undefined): string | null {
  const card = cards?.find((c) => c.kind === "failure");
  if (!card || card.kind !== "failure" || card.money === "checking" || card.money === "returning")
    return null;
  const money = FAILURE_MONEY[card.money];
  const parts: string[] = [];
  for (const part of [text, card.title, card.what, money]) {
    const words = (part ?? "").trim();
    if (!words) continue;
    const key = words.toLowerCase().replace(/[.!\s]+$/, "");
    if (parts.some((p) => p.toLowerCase().includes(key))) continue;
    parts.push(/[.!?…]$/.test(words) ? words : `${words}.`);
  }
  if (card.reference) parts.push(`Ref ${card.reference}`);
  return parts.join(" ");
}

/** A payment reference as the server makes them ("NLQT8AEB17XYZ"): letters, digits, dashes. */
const PAID_REF = /^[A-Za-z0-9-]{4,60}$/;

/**
 * The one plain line a completed payment leaves after a restart (app-chat-
 * transfers-2): without it the thread showed only "Send 25000 to …" with no
 * answer, and the payment looked like it had failed.
 */
export const paidLine = (paid: { reference: string; scheduled?: boolean | undefined }) =>
  `${paid.scheduled ? "Payment scheduled" : "Payment sent"}. Ref ${paid.reference}`;

/** Only plain conversation is written down; see the note at the top. */
export function persistableMessages(msgs: ChatMsg[]): ChatMsg[] {
  return msgs.flatMap((message) => {
    if (message.paid && message.role === "nella" && PAID_REF.test(message.paid.reference)) {
      const paid = {
        reference: message.paid.reference,
        ...(message.paid.scheduled ? { scheduled: true } : {}),
      };
      return [
        { id: message.id, role: "nella" as const, text: paidLine(paid), paid, at: message.at },
      ];
    }
    const failure = failureWords(message.text, message.cards);
    if ((message.ephemeral && failure === null) || message.card) return [];
    const { media: originalMedia, cards, ephemeral: _ephemeral, failed, ...rest } = message;
    const kept: ChatMsg = { ...rest };
    if (failure !== null) {
      kept.text = failure;
      delete kept.refetch;
    }
    // A message Nella never got stays marked, so it is not read as unanswered.
    if (failed && kept.role === "user") kept.failed = true;
    if (cards?.length && !kept.text && !kept.refetch) return [];
    if (kept.text !== undefined) {
      kept.text = maskNumbers(kept.text);
      if (kept.role === "nella") kept.text = maskAmounts(kept.text);
    }
    if (kept.refetch !== undefined) kept.refetch = maskNumbers(kept.refetch).slice(0, 200);
    if (kept.replyTo) kept.replyTo = { ...kept.replyTo, text: maskNumbers(kept.replyTo.text) };
    if (originalMedia) {
      const { previewUrl: _previewUrl, ...media } = originalMedia;
      media.label = originalMedia.kind === "image" ? "Image attachment" : "Voice attachment";
      kept.media = media;
    }
    return [kept];
  });
}

// A payment being prepared lives in memory only. This flag (no details) says
// one was open when the app last stopped, so the next launch can say it was
// not finished instead of leaving its last question hanging (app-chat-core #7).
const UNFINISHED_PREFIX = "nella.payment.unfinished.";

export const UNFINISHED_NOTE =
  "That payment was not finished, so nothing was sent. Start it again when you’re ready.";

export function markUnfinishedPayment(phone: string, open: boolean): void {
  try {
    if (open) localStorage.setItem(UNFINISHED_PREFIX + phone, "1");
    else localStorage.removeItem(UNFINISHED_PREFIX + phone);
  } catch {
    /* storage unavailable: the next launch simply says nothing */
  }
}

/** True once, when a payment was open at the last stop. */
export function takeUnfinishedPayment(phone: string): boolean {
  try {
    const open = localStorage.getItem(UNFINISHED_PREFIX + phone) === "1";
    if (open) localStorage.removeItem(UNFINISHED_PREFIX + phone);
    return open;
  } catch {
    return false;
  }
}

/** Remove every saved transcript on this device (sign-out). */
export function clearAllChats(): void {
  try {
    const keys: string[] = [];
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i);
      if (key?.startsWith(CHAT_PREFIX)) keys.push(key);
    }
    keys.forEach((key) => localStorage.removeItem(key));
  } catch {
    /* storage unavailable: nothing was saved */
  }
}

const approvalSchema = z.object({
  kind: z.literal("approval"),
  service: z.enum(["transfer", "airtime", "data", "electricity", "cable"]),
  amount: z.number().finite().positive(),
  account: z.string(),
  bank: z.string(),
  narration: z.string().optional(),
  status: z.enum(["pending", "approved", "cancelled"]),
});
const receiptSchema = z.object({
  kind: z.literal("receipt"),
  reference: z.string().optional(),
  title: z.string(),
  amount: z.number().finite(),
  rows: z.array(z.tuple([z.string(), z.string()])),
});
const messageSchema = z.object({
  id: z.string(),
  role: z.enum(["user", "nella"]),
  text: z.string().optional(),
  at: z.number().finite(),
  card: z
    .union([
      approvalSchema,
      z.object({ kind: z.literal("preview"), preview: receiptSchema }),
      z.object({ kind: z.literal("balance"), amount: z.string() }),
      z.object({
        kind: z.literal("narration"),
        pending: approvalSchema,
        done: z.boolean().optional(),
      }),
      receiptSchema,
    ])
    .optional(),
  media: z
    .object({
      kind: z.enum(["image", "audio"]),
      label: z.string(),
      previewUrl: z.string().optional(),
      durationSeconds: z.number().finite().optional(),
    })
    .optional(),
  replyTo: z
    .object({ id: z.string(), role: z.enum(["user", "nella"]), text: z.string().max(200) })
    .optional(),
  reactions: z.array(z.string().max(8)).max(5).optional(),
  refetch: z.string().max(200).optional(),
  paid: z
    .object({ reference: z.string().regex(PAID_REF), scheduled: z.boolean().optional() })
    .optional(),
  failed: z.boolean().optional(),
  source: z.enum(["inbox", "whatsapp"]).optional(),
});

/** Normalise Nigerian numbers to 10 digits after +234 (e.g. 8012345678). */
export function normalisePhone(raw: string): string | null {
  let d = raw.replace(/\D/g, "");
  if (d.startsWith("234")) d = d.slice(3);
  if (d.startsWith("0")) d = d.slice(1);
  return /^[789][01]\d{8}$/.test(d) ? d : null;
}

/** "08012345678" → "+234 801 234 5678"-style input value (10 digits). */
export const nationalPhone = (phone: string): string => {
  let d = phone.replace(/\D/g, "");
  if (d.startsWith("234")) d = d.slice(3);
  if (d.startsWith("0")) d = d.slice(1);
  return d.slice(0, 10);
};

/** A number the server will accept: 234 + 10 digits. */
export const e164 = (raw: string): string | null => {
  const local = normalisePhone(raw);
  return local ? `234${local}` : null;
};

const LEGACY_CHAT_COPY: Record<string, string> = {
  "Bill photo · preview only": "Payment photo",
  "Voice note · preview only": "Voice note",
  "I’ve received this voice note in the preview, but I can’t transcribe it here. No audio was uploaded and no payment was started.":
    "Voice messages can’t be transcribed right now. Please type your request instead.",
  "I can’t read payment details from photos in this preview. Please type the biller and amount instead. Nothing has been paid.":
    "I can’t read payment details from this photo yet. Enter the biller and amount to continue. No payment has been made.",
  "Your real activity and receipts will appear here after the live account is connected. This preview does not have transaction history.":
    "Your activity and receipts are currently unavailable.",
  "Support chat isn’t connected in this preview. In the live app, this is where you’ll be able to reach the support team.":
    "Support chat is currently unavailable.",
};

export const loadChat = (phone: string) => {
  const raw = readStoredValue(chatKey(phone));
  const messages: ChatMsg[] = Array.isArray(raw)
    ? raw.flatMap((value) => {
        const parsed = messageSchema.safeParse(value);
        return parsed.success ? [parsed.data] : [];
      })
    : [];
  // Older builds saved cards and full numbers: drop and mask them on the way in.
  return persistableMessages(messages).map((message): ChatMsg => {
    if (!message.media) {
      if (message.text === undefined) return message;
      const migratedText = LEGACY_CHAT_COPY[message.text];
      return migratedText === undefined ? message : { ...message, text: migratedText };
    }

    const { previewUrl: _previewUrl, ...media } = message.media;
    media.label = message.media.kind === "image" ? "Image attachment" : "Voice attachment";
    const migratedMessage: ChatMsg = { ...message, media };
    if (message.text !== undefined) {
      migratedMessage.text = LEGACY_CHAT_COPY[message.text] ?? message.text;
    }
    return migratedMessage;
  });
};

export const saveChat = (phone: string, msgs: ChatMsg[]) =>
  writeStoredValue(chatKey(phone), persistableMessages(msgs));

export { STORAGE_NOTICE };

/** ₦5,000.00. A missing or broken amount shows as ₦— instead of crashing the screen. */
export const naira = (n: number) =>
  !Number.isFinite(n)
    ? "₦—"
    : "₦" + n.toLocaleString("en-NG", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
