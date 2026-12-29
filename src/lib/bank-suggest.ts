// Which banks to offer first when a transfer needs a bank (chat review, 29 Dec 2026).
//
// Customers were asked "Which bank?" as bare text, and a failed name check
// ("FCMB says there is no account …") sent them back to retype everything —
// when the account was at FCMB MFB all along. The chat now leads the bank
// list with the likely ones:
//
//   - look-alikes of the bank that just failed (FCMB ↔ FCMB MFB, Moniepoint ↔
//     Moniepoint MFB, First Bank ↔ FirstMonie), then that bank again (the bank
//     may only have been slow to answer);
//   - the wallet banks, when the account number is a phone number without its
//     0 (8031234567): OPay, PalmPay, Moniepoint and Kuda number accounts that way;
//   - the customer's own most-used banks (recents.ts) after those.
//
// Pure: names in, names out. Nothing here decides where money goes — the
// customer taps a bank, the bank confirms the name, and the usual review,
// quote and approval follow.

/** Banks whose account numbers are the customer's phone number without the leading 0. */
export const WALLET_BANKS = ["OPay", "PalmPay", "Moniepoint", "Kuda"];

/** "8031234567": ten digits that are a Nigerian mobile number without its 0. */
export const phoneShaped = (account: string): boolean => /^[789][01]\d{8}$/.test(account);

/** What the chip says to go back and fix the number instead of the bank. */
export const CHANGE_NUMBER = "Change number";

const STOP = new Set([
  "bank",
  "mfb",
  "microfinance",
  "micro",
  "finance",
  "plc",
  "ltd",
  "limited",
  "nigeria",
  "nig",
  "of",
  "the",
  "and",
  "for",
  "trust",
  "mortgage",
  "savings",
  "loans",
  "digital",
  "payment",
  "service",
  "services",
  "easy",
  "wallet",
]);

/** Names customers use for the same or a sibling institution. */
const FAMILIES: string[][] = [
  ["fcmb", "first city monument"],
  ["moniepoint", "monie point", "monipoint", "teamapt"],
  ["first bank", "firstbank", "fbn", "firstmonie", "first monie"],
  ["gtbank", "gtb", "gt bank", "guaranty trust", "habari"],
  ["opay", "paycom"],
  ["palmpay", "palm pay"],
  ["uba", "united bank for africa"],
  ["wema", "alat"],
  ["sterling", "onebank", "one bank"],
  ["stanbic", "stanbic ibtc"],
  ["zenith", "zenith easy"],
  ["paystack", "titan"],
  ["access", "diamond"],
  ["vfd", "vbank", "v bank"],
  ["kuda"],
  ["smartcash", "smart cash", "airtel"],
  ["momo", "mtn"],
  ["kredi"],
  ["fairmoney", "fair money"],
  ["carbon", "one finance"],
];

const squash = (name: string) =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

const tokens = (name: string) =>
  squash(name)
    .split(" ")
    .filter((t) => t.length >= 3 && !STOP.has(t));

const familyOf = (name: string): number => {
  const flat = ` ${squash(name)} `;
  const tight = flat.replace(/ /g, "");
  return FAMILIES.findIndex((family) =>
    family.some(
      (alias) => flat.includes(` ${alias} `) || tight.startsWith(alias.replace(/ /g, "")),
    ),
  );
};

/**
 * Other banks on the list that a customer could mean when they said `bank`:
 * the same family, or the same leading word ("FCMB" → "FCMB MFB").
 */
export function lookAlikeBanks(bank: string, all: readonly string[], max = 4): string[] {
  const mine = squash(bank);
  if (!mine) return [];
  const family = familyOf(bank);
  const first = tokens(bank)[0];
  const out: string[] = [];
  for (const name of all) {
    const other = squash(name);
    if (!other || other === mine || out.includes(name)) continue;
    const sameFamily = family >= 0 && familyOf(name) === family;
    const sameLead = !!first && first.length >= 4 && tokens(name)[0] === first;
    if (sameFamily || sameLead) out.push(name);
    if (out.length >= max) break;
  }
  return out;
}

/** The banks this customer pays most (from their saved recipients), most used first. */
export function mostUsedBanks(
  payees: readonly { bank: string }[],
  canonical: (bank: string) => string = (bank) => bank,
  max = 3,
): string[] {
  const counts = new Map<string, { name: string; n: number }>();
  for (const p of payees) {
    const name = canonical(p.bank).trim();
    if (!name || /^nella$/i.test(name)) continue;
    const key = name.toLowerCase();
    const seen = counts.get(key);
    if (seen) seen.n += 1;
    else counts.set(key, { name, n: 1 });
  }
  return [...counts.values()]
    .sort((a, b) => b.n - a.n)
    .slice(0, max)
    .map((c) => c.name);
}

/**
 * The banks to put at the top of the list, in order: look-alikes of the bank
 * that failed, the wallet banks for a phone-shaped number, the failed bank
 * again, then the customer's most-used banks. Names are matched to the
 * spelling on `all` where it has one; nothing is offered twice.
 */
export function suggestBanks(input: {
  failedBank?: string | undefined;
  account: string;
  all: readonly string[];
  mostUsed?: readonly string[] | undefined;
}): string[] {
  const { failedBank = "", account, all, mostUsed = [] } = input;
  const listed = (name: string) => all.find((n) => n.toLowerCase() === name.toLowerCase()) ?? name;
  const wanted = [
    ...(failedBank ? lookAlikeBanks(failedBank, all) : []),
    ...(phoneShaped(account) ? WALLET_BANKS : []),
    ...(failedBank ? [failedBank] : []),
    ...mostUsed,
  ];
  const out: string[] = [];
  for (const name of wanted) {
    const shown = listed(name);
    if (!out.some((n) => n.toLowerCase() === shown.toLowerCase())) out.push(shown);
  }
  return out.slice(0, 8);
}

/**
 * The whole bank list for the chat: the suggestions lead, "Change number"
 * follows them when a name check has just failed, then every other bank in
 * the order it came in (the caller has already put most-used first).
 */
export function orderBankChoices(input: {
  names: readonly string[];
  account: string;
  failedBank?: string | undefined;
  mostUsed?: readonly string[] | undefined;
}): string[] {
  const lead = suggestBanks({
    failedBank: input.failedBank,
    account: input.account,
    all: input.names,
    // The caller's order already leads with most-used banks unless something outranks them.
    mostUsed: input.failedBank || phoneShaped(input.account) ? input.mostUsed : [],
  });
  const taken = new Set(lead.map((n) => n.toLowerCase()));
  const rest = input.names.filter((n) => !taken.has(n.toLowerCase()));
  return [...lead, ...(input.failedBank ? [CHANGE_NUMBER] : []), ...rest];
}

/** The server's "that number is not on Nella" refusal (transfer/quote by phone). */
export const notOnNella = (reason: string): boolean =>
  /doesn['’]?t have a nella (?:account|wallet)|not (?:on|a) nella|no nella (?:account|wallet)/i.test(
    reason,
  );
