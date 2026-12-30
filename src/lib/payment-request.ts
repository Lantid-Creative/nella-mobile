import { normalisePhone } from "./chat-store";
import type { MoneyService, PaymentDraft } from "./app-provisions";

// Bank names. "strong" patterns only ever mean the bank; "weak" ones are
// everyday words ("access", "union", "first") that only count as a bank when
// they sit where a bank goes: next to the account number, or after to/at/in.
const banks: { name: string; strong: RegExp; weak?: RegExp }[] = [
  { name: "GTBank", strong: /\b(?:gtb|gtbank|gt bank|guaranty trust(?: bank)?)\b/gi },
  { name: "Access Bank", strong: /\baccess bank\b/gi, weak: /\baccess\b/gi },
  { name: "Zenith Bank", strong: /\bzenith(?: bank)?\b/gi },
  { name: "UBA", strong: /\b(?:uba|united bank for africa)\b/gi },
  { name: "First Bank", strong: /\b(?:first ?bank|fbn)\b/gi, weak: /\bfirst\b/gi },
  { name: "OPay", strong: /\bopay\b/gi },
  { name: "Moniepoint", strong: /\bmoniepoint\b/gi },
  { name: "PalmPay", strong: /\bpalmpay\b/gi },
  { name: "Kuda", strong: /\bkuda\b/gi },
  { name: "Wema Bank", strong: /\bwema(?: bank)?\b/gi },
  { name: "VFD", strong: /\bvfd\b/gi },
  { name: "Fidelity", strong: /\bfidelity(?: bank)?\b/gi },
  { name: "Sterling", strong: /\bsterling(?: bank)?\b/gi },
  { name: "Union", strong: /\bunion bank\b/gi, weak: /\bunion\b/gi },
  { name: "Stanbic", strong: /\bstanbic(?: ibtc)?\b/gi },
  { name: "FCMB", strong: /\bfcmb\b/gi },
];

type Found = { name: string; text: string; index: number };

function matchesOf(pattern: RegExp, raw: string): { text: string; index: number }[] {
  return [...raw.matchAll(new RegExp(pattern.source, pattern.flags))].map((m) => ({
    text: m[0],
    index: m.index ?? 0,
  }));
}

/**
 * The one bank the message names, or null when it names none or more than
 * one ("send 5000 to union 0123456789 for first bank stuff" is ambiguous:
 * Nella asks rather than guess).
 */
export function findBank(raw: string, account?: string): Found | null {
  const accountAt = account ? raw.indexOf(account) : -1;
  const found: Found[] = [];
  for (const bank of banks) {
    const strong = matchesOf(bank.strong, raw);
    strong.forEach((m) => found.push({ name: bank.name, ...m }));
    if (!bank.weak) continue;
    for (const m of matchesOf(bank.weak, raw)) {
      if (strong.some((s) => m.index >= s.index && m.index < s.index + s.text.length)) continue;
      const before = raw.slice(Math.max(0, m.index - 6), m.index).toLowerCase();
      const end = m.index + m.text.length;
      const accountEnd = accountAt + (account?.length ?? 0);
      const nextToAccount =
        accountAt >= 0 &&
        ((end <= accountAt && /^\s*$/.test(raw.slice(end, accountAt))) ||
          (m.index >= accountEnd && /^\s*$/.test(raw.slice(accountEnd, m.index))));
      if (nextToAccount || /\b(?:to|at|in|via)\s+$/.test(before) || raw.trim() === m.text)
        found.push({ name: bank.name, ...m });
    }
  }
  const names = new Set(found.map((f) => f.name));
  if (names.size !== 1) return null;
  return found.sort((a, b) => a.index - b.index)[0] ?? null;
}

/** "5,000" / "500.000" (dot thousands) / "1.5" → a number, or NaN. */
function toNumber(digits: string): number {
  const text = digits.replace(/,/g, "");
  if (/^\d{1,3}(?:\.\d{3})+$/.test(text)) return Number(text.replace(/\./g, ""));
  return Number(text);
}

const NUM = String.raw`(\d{1,3}(?:[,.]\d{3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)`;

function scaled(value: string, suffix: string | undefined): number {
  const base = toNumber(value);
  const unit = suffix?.toLowerCase();
  return unit === "k" ? base * 1000 : unit === "m" ? base * 1_000_000 : base;
}

/**
 * The amount of money in a message, or undefined. Order of trust:
 *  1. a currency marker (₦, N, NGN, naira) or a k/m suffix — the largest one;
 *  2. a number right after send/transfer/pay/buy/recharge/amount/for/of/with,
 *     unless it counts things ("2 bags") or is a data size;
 *  3. a reply that is only a number.
 * "for 2 bags of rice 5000 naira" is 5000, never 2.
 */
export function findAmount(text: string): number | undefined {
  const marked: number[] = [];
  const patterns = [
    new RegExp(String.raw`(?:₦|\bNGN|\bN(?=\s?\d))\s?${NUM}\s*([km])?\b`, "gi"),
    new RegExp(String.raw`(?<![\w.,])${NUM}\s*([km])?\s*(?:naira|ngn)\b`, "gi"),
    new RegExp(String.raw`(?<![\w.,])${NUM}\s*([km])\b`, "gi"),
  ];
  for (const pattern of patterns)
    for (const m of text.matchAll(pattern)) {
      const value = scaled(m[1] ?? "", m[2]);
      if (Number.isFinite(value) && value > 0) marked.push(value);
    }
  if (marked.length) return Math.max(...marked);
  const keyword = text.match(
    new RegExp(
      String.raw`\b(?:send|transfer|pay|buy|recharge|amount(?:\s+of)?|worth(?:\s+of)?|for|of|with)\s+${NUM}(?![\d.,]*\s*(?:gb|mb)\b)(?!\s*(?:bags?|pieces?|items?|people|days?|months?|years?)\b)`,
      "i",
    ),
  );
  if (keyword?.[1]) return toNumber(keyword[1]);
  const alone = text.match(new RegExp(String.raw`^\s*${NUM}\s*$`));
  if (alone?.[1]) return toNumber(alone[1]);
  return undefined;
}

const NETWORK_NAMES: Record<string, string> = {
  mtn: "MTN",
  airtel: "Airtel",
  glo: "Glo",
  "9mobile": "9mobile",
  etisalat: "9mobile",
};

/** "mtn" → "MTN", "etisalat" / "9 mobile" → "9mobile"; null for anything that is not a network. */
export function networkName(raw: string): string | null {
  return NETWORK_NAMES[raw.toLowerCase().replace(/[^a-z0-9]/g, "")] ?? null;
}

/** Extract only explicit editable details; never guess a network, plan or approval. */
export function parsePaymentRequest(
  service: MoneyService,
  raw: string,
  customerPhone?: string,
): Partial<PaymentDraft> {
  const details: Partial<PaymentDraft> = {};
  const number = raw.match(
    service === "transfer"
      ? /\b\d{10}\b/
      : service === "airtime" || service === "data"
        ? // Written any common way: "08031111222", "0803 111 1222", "+234 803-111-1222".
          /(?:\+?234[\s-]?|\b0)[789][01]\d(?:[\s-]?\d){7}\b/
        : /\b\d{6,20}\b/,
  )?.[0];
  const bank = service === "transfer" ? findBank(raw, number) : null;
  const provider =
    service === "transfer"
      ? bank?.name
      : raw.match(
          service === "airtime" || service === "data"
            ? /\b(MTN|Airtel|Glo|9\s?mobile|Etisalat)\b/i
            : service === "cable"
              ? /\b(DStv|GOtv|StarTimes)\b/i
              : /\b(Ikeja|Eko|Abuja|Ibadan) Electric\b/i,
        )?.[0];
  // The network as the customer named it, spelled the one way the app shows it
  // ("mtn" → MTN, "etisalat" → 9mobile, its name since 2017). Never guessed.
  if (provider)
    details.provider =
      service === "airtime" || service === "data" ? (networkName(provider) ?? provider) : provider;
  if (number) {
    const phone = normalisePhone(number);
    if (service === "airtime" || service === "data") {
      if (phone) details.destination = `0${phone}`;
    } else details.destination = number;
  } else if (
    (service === "airtime" || service === "data") &&
    /\b(?:for me|my (?:phone|number|line)|myself)\b/i.test(raw)
  ) {
    const phone = customerPhone ? normalisePhone(customerPhone) : null;
    if (phone) details.destination = `0${phone}`;
  }
  const plan =
    service === "electricity"
      ? raw.match(/\b(prepaid|postpaid)\b/i)?.[0]
      : service === "data"
        ? raw.match(/\b\d+(?:\.\d+)?\s*(?:GB|MB)\b/i)?.[0]
        : undefined;
  // "prepaid" is shown as "Prepaid", however it was typed.
  if (plan)
    details.plan =
      service === "electricity"
        ? `${plan.charAt(0).toUpperCase()}${plan.slice(1).toLowerCase()}`
        : plan;
  // Remove recipient, plan and provider before looking for money, so an
  // account number, a phone number or "2GB" is never read as an amount.
  const remainder = raw
    .replace(number ?? /$^/, " ")
    .replace(plan ?? /$^/, " ")
    .replace(bank?.text ?? provider ?? /$^/, " ");
  let amount = findAmount(remainder);
  // "airtime 200 for 0803 111 1222 airtel": with the phone and the network
  // taken out, the one number left in an airtime message is the amount.
  if (amount === undefined && service === "airtime") {
    const numbers = [
      ...remainder.matchAll(new RegExp(String.raw`(?<![\w.,])${NUM}(?![\w.,]*\w)`, "g")),
    ];
    const token = numbers.length === 1 ? (numbers[0]?.[1] ?? "") : "";
    // A mistyped phone number ("0803111122") is never money.
    const only = /^[1-9]/.test(token) ? toNumber(token) : NaN;
    if (Number.isFinite(only) && only > 0 && only <= 100_000) amount = only;
  }
  if (amount !== undefined) details.amount = String(amount);
  return details;
}
