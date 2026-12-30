import { offlineReply } from "./replies";
import { findBank, networkName, parsePaymentRequest } from "./payment-request";
import { WALLET_BANKS } from "./bank-suggest";
import { normalisePhone } from "./chat-store";
import type { ConverseIntent } from "./cards";
import { PAYMENT_PHRASES, type Lang } from "./phrases";
import {
  NELLA_PROVIDER,
  isNellaTransfer,
  paymentPreview,
  scheduleError,
  validatePaymentDraft,
  type MoneyService,
  type PaymentDraft,
  type ReceiptPreview,
} from "./app-provisions";

export type PaymentField = "provider" | "destination" | "plan" | "amount" | "narration";
export type PaymentConversation = {
  draft: PaymentDraft;
  field: PaymentField | "review";
  editing?: boolean;
};

/**
 * Still the same payment at the same step? The bank's name check replaces the
 * payment object (it adds the name), so identity is the wrong test: a side
 * question answered after the name landed would drop Approve and Edit.
 */
export function samePaymentStep(
  a: PaymentConversation | null | undefined,
  b: PaymentConversation | null | undefined,
): boolean {
  if (!a || !b) return false;
  if (a === b) return true;
  return (
    a.field === b.field &&
    a.draft.service === b.draft.service &&
    a.draft.amount === b.draft.amount &&
    a.draft.destination === b.draft.destination &&
    a.draft.provider.trim().toLowerCase() === b.draft.provider.trim().toLowerCase()
  );
}
type Turn = {
  state: PaymentConversation | null;
  text: string;
  preview?: ReceiptPreview;
  choices?: string[];
};
export const TRANSFER_BANKS = [
  "GTBank",
  "Access Bank",
  "Zenith Bank",
  "UBA",
  "First Bank",
  "OPay",
  "Moniepoint",
  "PalmPay",
  "Kuda",
  "Wema Bank",
  "VFD",
  "Fidelity",
  "Sterling",
  "Union",
  "Stanbic",
  "FCMB",
];
const providers: Record<MoneyService, string[]> = {
  transfer: TRANSFER_BANKS,
  airtime: ["MTN", "Airtel", "Glo", "9mobile"],
  data: ["MTN", "Airtel", "Glo", "9mobile"],
  electricity: ["Ikeja Electric", "Eko Electric", "Abuja Electric", "Ibadan Electric"],
  cable: ["DStv", "GOtv", "StarTimes"],
};
export function paymentService(text: string): MoneyService | "services" | null {
  if (/\b(refund|dispute|complaint|pin|recover|freeze|business|payroll|invoice)\b/i.test(text))
    return null;
  if (/\b(airtime|recharge)\b/i.test(text)) return "airtime";
  if (/\bdata\b/i.test(text)) return "data";
  if (/\b(electricity|electric|nepa|meter|prepaid|postpaid)\b/i.test(text)) return "electricity";
  if (/\b(cable|dstv|gotv|startimes)\b/i.test(text)) return "cable";
  if (/\b(send|transfer)\b/i.test(text) || /\b\d{10}\b/.test(text)) return "transfer";
  if (/\b(pay|money services)\b/i.test(text)) return "services";
  return null;
}
/** The choice that turns a transfer into a free Nella-to-Nella one, by phone number. */
export const NELLA_CHOICE = "Nella (phone number)";

/** A Nigerian mobile number anywhere in a message: "08012345678", "+234 801 234 5678". */
const PHONE_IN_TEXT = /(?:\+?234\s?|\b0)[789][01]\d(?:[\s-]?\d){7}\b/;

/** "0XXXXXXXXXX" for a phone number written any common way, else null. */
export function phoneIn(raw: string): { text: string; phone: string } | null {
  const match = raw.match(PHONE_IN_TEXT)?.[0];
  if (!match) return null;
  const local = normalisePhone(match);
  return local ? { text: match, phone: `0${local}` } : null;
}

/** The question for each step, in the customer's language (src/lib/phrases.ts). */
const questions = (draft: PaymentDraft, lang: Lang = "en"): Record<PaymentField, string> => {
  const p = PAYMENT_PHRASES[lang];
  return {
    provider:
      draft.service === "transfer"
        ? p.askBank
        : draft.service === "electricity" || draft.service === "cable"
          ? p.askBiller
          : p.askNetwork,
    destination: isNellaTransfer(draft)
      ? p.askNellaPhone
      : draft.service === "transfer"
        ? p.askAccount
        : draft.service === "electricity"
          ? p.askMeter
          : draft.service === "cable"
            ? p.askSmartcard
            : p.askPhone,
    plan:
      draft.service === "electricity"
        ? p.askMeterType
        : draft.service === "cable"
          ? p.askPackage
          : p.askDataPlan,
    amount: p.askAmount,
    narration: p.askNarration,
  };
};
function choices(state: PaymentConversation): string[] {
  if (state.field === "provider")
    return state.draft.service === "transfer"
      ? // An account number is already in: Nella-to-Nella goes by phone, so
        // only banks are on offer. With no number yet, Nella stays a choice.
        /^\d{10}$/.test(state.draft.destination)
        ? TRANSFER_BANKS
        : [NELLA_CHOICE, ...TRANSFER_BANKS]
      : providers[state.draft.service];
  // Data plans and TV packages come from the provider's own live list (the
  // chat loads them); nothing made up is ever offered here.
  if (state.field === "plan" && state.draft.service === "electricity")
    return ["Prepaid", "Postpaid"];
  // Buying for yourself is the usual case: one tap instead of typing your number.
  if (
    state.field === "destination" &&
    (state.draft.service === "airtime" || state.draft.service === "data")
  )
    return ["My number"];
  // Airtime is bought in round amounts: offer the usual ones, any amount can still be typed.
  if (state.field === "amount" && state.draft.service === "airtime")
    return ["₦200", "₦500", "₦1,000", "₦2,000"];
  if (state.field === "narration") return ["Rent", "Family", "Skip"];
  if (state.field === "review") return ["Approve payment", "Edit details"];
  return [];
}
/** The order the details are asked in: a transfer starts with the account number. */
export function paymentFieldOrder(draft: Pick<PaymentDraft, "service">): PaymentField[] {
  return draft.service === "transfer" ? ["destination", "provider"] : ["provider", "destination"];
}
/**
 * "What is it for?" was a whole extra turn before every transfer review, and
 * most answers were a Skip tap. It is no longer asked (the server dropped it
 * on WhatsApp the same day — TRANSFER_NARRATION_ASK): a transfer goes straight
 * to the review, and "Edit details → Change narration" still adds a note. Set
 * `on` to bring the question back.
 */
export const narrationAsk = { on: false };
function next(draft: PaymentDraft, sender: string, narrationDone = false, lang: Lang = "en"): Turn {
  const fields: PaymentField[] = [
    ...paymentFieldOrder(draft),
    ...(["data", "cable", "electricity"].includes(draft.service) ? ["plan" as const] : []),
    // A plan picked from the provider's list already carries its price.
    ...(draft.planFixed ? [] : ["amount" as const]),
  ];
  const field =
    fields.find((key) => !draft[key]) ??
    (narrationAsk.on && draft.service === "transfer" && !narrationDone && !draft.narration
      ? "narration"
      : "review");
  const state: PaymentConversation = { draft, field };
  if (field !== "review")
    return { state, text: questions(draft, lang)[field], choices: choices(state) };
  const error = validatePaymentDraft(draft);
  if (error)
    return {
      state: { draft, field: "amount" },
      text: `${error} ${PAYMENT_PHRASES[lang].askAmount}`,
    };
  return {
    state,
    text: PAYMENT_PHRASES[lang].review,
    preview: paymentPreview(draft, sender),
    choices: choices(state),
  };
}
export function startPayment(
  service: MoneyService,
  raw: string,
  sender: string,
  seed?: PaymentDraft,
  customerPhone?: string,
  lang: Lang = "en",
): Turn {
  const draft: PaymentDraft = seed
    ? { ...seed }
    : { service, provider: "", destination: "", plan: "", amount: "", narration: "" };
  // Keep the existing complete-message payment parser as the source of transfer/mobile details.
  const parsed = offlineReply(raw).flatMap((part) =>
    part.card?.kind === "approval"
      ? [part.card]
      : part.card?.kind === "narration"
        ? [part.card.pending]
        : [],
  )[0];
  if (parsed && parsed.service === service)
    Object.assign(draft, {
      amount: String(parsed.amount),
      provider: parsed.bank,
      destination: parsed.account,
    });
  if (!seed) {
    // "send 2k to 08012345678": a phone number and no account number is a
    // free Nella-to-Nella transfer. The phone is taken out before the amount
    // is read, so it can never be mistaken for money.
    const phone = service === "transfer" ? phoneIn(raw) : null;
    if (phone && !/\b\d{10}\b/.test(raw.replace(phone.text, " "))) {
      const rest = raw.replace(phone.text, " ");
      const details = parsePaymentRequest(service, rest, customerPhone);
      // "send 9300 to 0816… opay": a wallet bank is named, and those banks
      // number accounts by the phone without its 0 — so this is a bank
      // transfer to that account, never a Nella-to-Nella one. The bank still
      // confirms the name before anything is approved.
      const named = /\bnella\b/i.test(rest) ? null : findBank(rest)?.name;
      if (named && WALLET_BANKS.includes(named)) {
        Object.assign(draft, {
          provider: named,
          destination: phone.phone.slice(1),
          amount: details.amount ?? "",
          narration: "",
        });
        return next(draft, sender, false, lang);
      }
      Object.assign(draft, {
        provider: NELLA_PROVIDER,
        destination: phone.phone,
        amount: details.amount ?? "",
        narration: "",
      });
      return next(draft, sender, false, lang);
    }
    const details = parsePaymentRequest(service, raw, customerPhone);
    Object.assign(draft, details);
    // A legacy parser may mistake a data-plan size for money, or take the
    // first bank in its list when a message names two; only keep the amount
    // and provider the conversational parser identified.
    draft.amount = details.amount ?? "";
    draft.provider = details.provider ?? "";
  }
  return next(draft, sender, false, lang);
}
/**
 * A data plan or TV package belongs to its provider: "Change network" from
 * MTN to Airtel drops "MTN 2GB Monthly" and its price, so the next question
 * is the new network's plan list (audit 2, app-bills-4). Mutates `after`.
 */
export function dropTiedPlan(before: PaymentDraft, after: PaymentDraft): void {
  if (after.service !== "data" && after.service !== "cable") return;
  if (!before.provider.trim() || !before.plan) return;
  if (after.provider.trim().toLowerCase() === before.provider.trim().toLowerCase()) return;
  if (after.plan !== before.plan) return;
  after.plan = "";
  after.planFixed = false;
  if (before.planFixed) after.amount = "";
}

export function answerPayment(
  state: PaymentConversation,
  raw: string,
  sender: string,
  customerPhone?: string,
  lang: Lang = "en",
): Turn {
  const p = PAYMENT_PHRASES[lang];
  const text = raw.trim();
  if (
    /^(?:please\s+)?(?:cancel|stop|never ?mind|forget (?:it|am)|abort)(?:\s+(?:it|this|that|(?:the\s+)?(?:payment|transfer)))?[.!]*$/i.test(
      text,
    )
  )
    return { state: null, text: p.cancelled };
  const edit = text.match(
    /^(?:edit|change)\s+(amount|bank|provider|network|biller|account|phone|meter|smartcard|number|plan|package|narration)(?:\s+(?:to\s+)?(.+))?$/i,
  );
  if (/^edit details$/i.test(text))
    return {
      state,
      text: p.editWhat,
      choices: [
        "Change amount",
        state.draft.service === "transfer"
          ? "Change bank"
          : state.draft.service === "airtime" || state.draft.service === "data"
            ? "Change network"
            : "Change biller",
        "Change number",
        ...(state.draft.service === "transfer"
          ? ["Change narration"]
          : state.draft.service !== "airtime"
            ? ["Change plan"]
            : []),
      ],
    };
  if (edit?.[1]) {
    const key = edit[1].toLowerCase();
    const field: PaymentField =
      key === "bank" || key === "provider" || key === "network" || key === "biller"
        ? "provider"
        : ["account", "phone", "meter", "smartcard", "number"].includes(key)
          ? "destination"
          : key === "package" || key === "plan"
            ? "plan"
            : key === "narration"
              ? "narration"
              : "amount";
    const updated = { ...state, field, editing: true };
    return edit[2]
      ? answerPayment(updated, edit[2], sender, customerPhone, lang)
      : { state: updated, text: questions(state.draft, lang)[field], choices: choices(updated) };
  }
  if (state.field === "review")
    return {
      state,
      text: p.reviewAgain,
      choices: choices(state),
    };
  const draft = { ...state.draft };
  // A new plan drops the old plan’s fixed price: ask for (or re-price) it again.
  if (state.field === "plan" && draft.planFixed) {
    draft.planFixed = false;
    draft.amount = "";
  }
  if (state.field !== "narration") {
    const extracted = parsePaymentRequest(draft.service, text, customerPhone);
    const details = state.editing
      ? extracted[state.field]
        ? { [state.field]: extracted[state.field] }
        : {}
      : extracted;
    // A standalone numeric reply belongs to the field currently being asked.
    if (state.field !== "amount" && /^\d+(?:\.\d+)?$/.test(text)) delete details.amount;
    // A Nella-to-Nella transfer goes by phone number: an account number typed
    // here is refused below with the right question, not taken as the answer.
    if (
      state.field === "destination" &&
      isNellaTransfer(draft) &&
      details.destination &&
      !/^0[789][01]\d{8}$/.test(details.destination)
    )
      delete details.destination;
    if (Object.keys(details).length) {
      Object.assign(draft, details);
      dropTiedPlan(state.draft, draft);
      const amountError =
        draft.amount &&
        (!Number.isFinite(Number(draft.amount)) || Number(draft.amount) <= 0
          ? p.errAmountZero
          : Number(draft.amount) < 100
            ? p.errAmountMin
            : "");
      if (amountError)
        return {
          state: { draft: { ...draft, amount: "" }, field: "amount" },
          text: `${amountError} ${p.askAmount}`,
        };
      return next(draft, sender, state.editing === true, lang);
    }
  }
  let error = "";
  if (state.field === "provider" && draft.service === "transfer" && /^nella\b/i.test(text)) {
    draft.provider = NELLA_PROVIDER;
    if (draft.destination && !/^0[789][01]\d{8}$/.test(draft.destination)) draft.destination = "";
    return next(draft, sender, state.editing === true, lang);
  }
  if (state.field === "amount") {
    const match = text
      .replace(/,/g, "")
      .match(/^(?:₦|NGN|naira)?\s*(\d+(?:\.\d{1,2})?)\s*(k)?(?:\s*naira)?$/i);
    const amount = match?.[1] ? Number(match[1]) * (match[2] ? 1000 : 1) : NaN;
    if (!Number.isFinite(amount) || amount <= 0) error = p.errAmountZero;
    else if (amount < 100) error = p.errAmountMin;
    else {
      draft.amount = String(amount);
      // A typed amount replaces a plan's fixed price; the quote checks it again.
      draft.planFixed = false;
    }
  } else if (state.field === "destination") {
    const number = text.replace(/[\s-]/g, "");
    // The account number is asked before the bank, so a phone number here
    // (11 digits, or +234…) means a free Nella-to-Nella transfer.
    // "Change number" on a bank transfer invites a Nella phone number too, so
    // one is taken there as well — except at a wallet bank, whose account
    // number is the phone without its 0.
    const changing = draft.service === "transfer" && state.editing === true;
    const walletBank = WALLET_BANKS.includes(draft.provider.trim());
    const nellaByPhone = draft.service === "transfer" && (!draft.provider.trim() || changing);
    const phone = isNellaTransfer(draft) || nellaByPhone ? phoneIn(text) : null;
    const valid = isNellaTransfer(draft)
      ? /^0[789][01]\d{8}$/
      : draft.service === "transfer"
        ? /^\d{10}$/
        : draft.service === "airtime" || draft.service === "data"
          ? /^0[789][01]\d{8}$/
          : /^\d{6,20}$/;
    if (phone && walletBank && !isNellaTransfer(draft)) {
      draft.destination = phone.phone.slice(1);
    } else if (phone) {
      draft.destination = phone.phone;
      if (nellaByPhone) draft.provider = NELLA_PROVIDER;
    } else if (!valid.test(number)) error = p.errNumber;
    else draft.destination = number;
  } else if (state.field === "plan" && draft.service === "electricity") {
    if (!/^(prepaid|postpaid)$/i.test(text)) error = p.errMeterType;
    else draft.plan = `${text.charAt(0).toUpperCase()}${text.slice(1).toLowerCase()}`;
  } else if (
    state.field === "provider" &&
    (draft.service === "airtime" || draft.service === "data")
  ) {
    // Only a real network is taken ("etisalat" is 9mobile): anything else is
    // asked again with the four networks, not carried to the PIN step to fail.
    const network = networkName(text);
    if (!network)
      return { state, text: questions(draft, lang)[state.field], choices: choices(state) };
    draft.provider = network;
  } else if (state.field === "narration")
    draft.narration = /^skip$/i.test(text) ? "" : text.slice(0, 100);
  else draft[state.field] = text.slice(0, 80);
  if (state.field === "provider") dropTiedPlan(state.draft, draft);
  if (error)
    return {
      state,
      text: `${error} ${questions(draft, lang)[state.field]}`,
      choices: choices(state),
    };
  return next(draft, sender, state.field === "narration" || Boolean(state.draft.amount), lang);
}

// ---------------------------------------------------------------------------
// Money intents from the server (POST /converse). The server's AI only
// proposes: its slots seed the same draft the customer could have typed, the
// local parser still reads the message, and every payment goes through the
// usual review, live quote and approval. Slot names are read generously
// ("amount" or "amountNaira", "account" or "accountNumber"…).

type Slots = ConverseIntent["slots"];

function slot(slots: Slots, ...names: string[]): string | undefined {
  for (const name of names) {
    const value = slots[name];
    if (typeof value === "number" && Number.isFinite(value)) return String(value);
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return undefined;
}

function billService(slots: Slots, raw: string): MoneyService | null {
  const hint = `${slot(slots, "category", "service", "type", "kind") ?? ""} ${slot(slots, "biller", "provider") ?? ""}`;
  const fromSlots = paymentService(hint);
  if (fromSlots && fromSlots !== "services" && fromSlots !== "transfer") return fromSlots;
  if (/\b(tv|cable)\b/i.test(hint)) return "cable";
  const fromText = paymentService(raw);
  return fromText && fromText !== "services" && fromText !== "transfer" ? fromText : null;
}

/** What a request for money (or a split) needs. */
export type MoneyRequestPlan = { amount: number | null; note: string; payers: string[] };

export type IntentPlan =
  | { kind: "payment"; turn: Turn; note?: string }
  | { kind: "request"; request: MoneyRequestPlan }
  | { kind: "services" };

/** Turn a server money intent into the next step of the app's own payment flow. */
export function paymentFromIntent(
  intent: ConverseIntent,
  raw: string,
  sender: string,
  customerPhone?: string,
  payees: readonly { name: string; account: string; bank: string }[] = [],
  lang: Lang = "en",
): IntentPlan | null {
  const { slots } = intent;
  const amountText = slot(slots, "amount", "amountNaira", "naira");
  const amountValue = amountText ? Number(amountText.replace(/[,₦\s]/g, "")) : NaN;
  const amount = Number.isFinite(amountValue) && amountValue > 0 ? amountValue : null;

  if (intent.name === "request_money" || intent.name === "split") {
    const payers = (slot(slots, "payers", "phones", "people") ?? "")
      .split(/[,;\s]+/)
      .flatMap((p) => {
        const local = normalisePhone(p);
        return local ? [`0${local}`] : [];
      });
    return {
      kind: "request",
      request: {
        amount,
        note: (slot(slots, "note", "narration", "reason", "for") ?? "").slice(0, 80),
        payers: [...new Set(payers)],
      },
    };
  }

  const service: MoneyService | null =
    intent.name === "airtime"
      ? "airtime"
      : intent.name === "data"
        ? "data"
        : intent.name === "bill"
          ? billService(slots, raw)
          : intent.name === "transfer" ||
              intent.name === "nella_transfer" ||
              intent.name === "schedule"
            ? "transfer"
            : null;
  if (!service) return intent.name === "bill" ? { kind: "services" } : null;

  // What the customer's own words say, then what the server adds.
  const local = startPayment(service, raw, sender, undefined, customerPhone).state?.draft ?? {
    service,
    provider: "",
    destination: "",
    plan: "",
    amount: "",
    narration: "",
  };
  const draft: PaymentDraft = { ...local };
  if (!draft.amount && amount) draft.amount = String(amount);
  const narration = slot(slots, "narration", "note", "reason");
  if (!draft.narration && narration) draft.narration = narration.slice(0, 100);
  let payeeNote = "";

  if (service === "transfer") {
    const phoneSlot = slot(slots, "phone", "recipientPhone", "to_phone");
    const account = slot(slots, "accountNumber", "account", "account_number")?.replace(/\D/g, "");
    const phone = phoneSlot ? normalisePhone(phoneSlot) : null;
    if (!draft.destination) {
      if ((intent.name === "nella_transfer" || !account) && phone) {
        draft.provider = NELLA_PROVIDER;
        draft.destination = `0${phone}`;
      } else if (account && /^\d{10}$/.test(account)) draft.destination = account;
    }
    if (intent.name === "nella_transfer" && !draft.provider) draft.provider = NELLA_PROVIDER;
    const bank = slot(slots, "bank", "bankName", "bank_name");
    if (!draft.provider && bank) draft.provider = findBank(bank)?.name ?? bank.slice(0, 60);
    // "send 1000 to Mama": a saved payee's name fills the account and bank.
    const spoken = slot(slots, "recipient", "beneficiary")?.trim();
    const named = spoken?.toLowerCase();
    if (!draft.destination && named) {
      const match =
        payees.find((p) => p.name.trim().toLowerCase() === named) ??
        payees.find((p) => p.name.trim().toLowerCase().startsWith(named));
      if (match && /^\d{10}$/.test(match.account)) {
        draft.destination = match.account;
        if (!draft.provider) draft.provider = findBank(match.bank)?.name ?? match.bank;
        // Say who it is going to: "Mama" alone could be anyone.
        payeeNote = `Sending to ${match.name} · ${draft.provider} ••${match.account.slice(-4)}.`;
      } else {
        // A name Nella doesn't know: say why it asks for bank details.
        const who = (spoken ?? "").replace(/\b\w/g, (c) => c.toUpperCase());
        payeeNote = `I couldn’t find ${who} in your saved payees, so I need their bank details.`;
      }
    }
  } else {
    const destination = slot(slots, "phone", "customerId", "meter", "smartcard", "number");
    if (!draft.destination && destination) {
      if (service === "airtime" || service === "data") {
        const phone = normalisePhone(destination);
        if (phone) draft.destination = `0${phone}`;
      } else if (/^\d{6,20}$/.test(destination.replace(/\s/g, "")))
        draft.destination = destination.replace(/\s/g, "");
    }
    // A network is only ever the one the customer named: the local parser
    // above has it when they did. The server's guess (it can read one off the
    // phone number's prefix, which ported lines make wrong) is never used, so
    // the app asks "Which network?" instead.
    const provider = slot(slots, "biller", "provider");
    if (!draft.provider && provider && service !== "airtime" && service !== "data")
      draft.provider = provider.slice(0, 60);
    const plan = slot(slots, "plan", "package", "meterType");
    if (!draft.plan && plan) draft.plan = plan.slice(0, 80);
  }

  let note: string | undefined;
  const when = slot(slots, "scheduleAt", "when", "date");
  if (service === "transfer" && when) {
    const at = Date.parse(when);
    const iso = Number.isNaN(at) ? undefined : new Date(at).toISOString();
    const problem = scheduleError(iso ?? when);
    if (problem)
      note = `${problem} I’ve set it up to send now instead — change it before you approve if you like.`;
    else draft.scheduleAt = iso;
  }
  const repeat = slot(slots, "repeat", "frequency")?.toLowerCase();
  if (service === "transfer" && (repeat === "weekly" || repeat === "monthly"))
    draft.repeat = repeat;

  const turn = startPayment(service, "", sender, draft, undefined, lang);
  const said = [payeeNote, note].filter(Boolean).join(" ");
  return { kind: "payment", turn, ...(said ? { note: said } : {}) };
}
