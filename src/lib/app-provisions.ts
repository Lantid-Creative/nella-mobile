export type MoneyService = "transfer" | "airtime" | "data" | "electricity" | "cable";
export type AppPanel =
  | MoneyService
  | "services"
  /** Betting wallet funding, internet and exam PINs (bills-more.tsx). */
  | "more_bills"
  | "account"
  | "onboarding"
  | "activity"
  | "notifications"
  | "beneficiaries"
  | "scheduled"
  | "security"
  | "support"
  | "insights"
  | "business"
  | "referrals"
  /** Crypto home: opened as a chat card ("My crypto"), not a panel. */
  | "crypto"
  /** My payment requests and the ones sent to me (requests-panel.tsx). */
  | "requests"
  /** Recurring airtime and data top-ups (topups-panel.tsx). */
  | "topups";

export const SERVICE_LABELS: Record<MoneyService, string> = {
  transfer: "Send money",
  airtime: "Buy airtime",
  data: "Buy data",
  electricity: "Electricity",
  cable: "Cable TV",
};

/** Presentation-only intents. Existing detailed payment parsing remains unchanged. */
export function panelForMessage(raw: string): AppPanel | null {
  const text = raw.trim().toLowerCase();
  if (/\b(refund|dispute|complaint)\b|^report a problem$/.test(text)) return "support";
  if (
    /\b(forgot|reset|change)\s+(?:my\s+|payment\s+)?pin\b|\b(recover|freeze|unblock)\s+(?:my\s+)?account\b/.test(
      text,
    )
  )
    return "security";
  if (/^(send money|transfer money)$/.test(text)) return "transfer";
  if (/^(buy airtime|recharge)$/.test(text)) return "airtime";
  if (/^(buy data|data plans)$/.test(text)) return "data";
  if (/^(pay a bill|pay bills|electricity)$/.test(text)) return "services";
  if (/^(cable|cable tv)$/.test(text)) return "cable";
  if (/\b(fund|funding)\b|\baccount details\b|\bmy account\b/.test(text)) return "account";
  if (/onboard|verify.*identity|verification|complete.*setup/.test(text)) return "onboarding";
  if (/notification|alerts/.test(text)) return "notifications";
  if (/recent activity|transaction history|receipts/.test(text)) return "activity";
  if (/beneficiar/.test(text)) return "beneficiaries";
  if (/scheduled|reminder/.test(text)) return "scheduled";
  if (/security|change pin|freeze|unblock/.test(text)) return "security";
  if (/support|help|agent/.test(text)) return "support";
  if (/spending|insights|statement/.test(text)) return "insights";
  if (/invoice|payroll|business|payment request|bulk/.test(text)) return "business";
  if (/\b(refer|referral|referrals|ambassador|ambassadors)\b/.test(text)) return "referrals";
  return null;
}

export type PaymentDraft = {
  service: MoneyService;
  amount: string;
  destination: string;
  provider: string;
  narration: string;
  plan: string;
  /** The plan was picked from the provider's list and its price is the amount. */
  planFixed?: boolean | undefined;
  /** The bank's name for the account, once checked (transfers only). */
  recipientName?: string | undefined;
  /** The account and bank that name belongs to: "0123456789|GTBank". */
  recipientKey?: string | undefined;
  /** A scheduled transfer: when to send it (ISO, at most 90 days ahead). */
  scheduleAt?: string | undefined;
  /** A recurring transfer. */
  repeat?: "weekly" | "monthly" | undefined;
};

/** The "bank" a Nella-to-Nella transfer uses: the recipient is a phone number, and it is free. */
export const NELLA_PROVIDER = "Nella";

/** A transfer to another Nella customer by phone number (free, instant). */
export const isNellaTransfer = (draft: Pick<PaymentDraft, "service" | "provider">) =>
  draft.service === "transfer" && draft.provider.trim().toLowerCase() === "nella";

/** "Fri 26 Dec, 9:00" — how a scheduled time reads in chat and on the review. */
export function scheduleLabel(iso: string): string {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return iso;
  return at.toLocaleString([], {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  });
}

/** A schedule the server will take: in the future and at most 90 days ahead. */
export function scheduleError(iso: string | undefined, now = Date.now()): string | null {
  if (!iso) return null;
  const at = Date.parse(iso);
  if (Number.isNaN(at)) return "I couldn’t read that date. Try “tomorrow 9am” or “on 30 Dec”.";
  if (at <= now) return "That time has passed. Pick a time in the future.";
  if (at - now > 90 * 86_400_000) return "I can schedule up to 90 days ahead.";
  return null;
}

/** Which account and bank a checked name belongs to. */
export const recipientKeyOf = (draft: Pick<PaymentDraft, "destination" | "provider">) =>
  `${draft.destination}|${draft.provider.trim().toLowerCase()}`;

/** The checked name, only while it still belongs to the account and bank in the draft. */
export const verifiedRecipient = (draft: PaymentDraft): string | null =>
  draft.recipientName && draft.recipientKey === recipientKeyOf(draft) ? draft.recipientName : null;

export function validatePaymentDraft(draft: PaymentDraft): string | null {
  const amount = Number(draft.amount);
  if (!Number.isFinite(amount) || amount <= 0) return "Enter an amount greater than zero.";
  // The server's ₦100 minimum applies to every amount the customer types.
  if (!draft.planFixed && amount < 100) return "The minimum amount is ₦100.";
  if (!draft.provider.trim()) return "Choose a bank or provider.";
  if (isNellaTransfer(draft)) {
    if (!/^0[789][01]\d{8}$/.test(draft.destination))
      return "Enter the Nella customer’s phone number.";
  } else if (draft.service === "transfer" && !/^\d{10}$/.test(draft.destination))
    return "Enter a 10-digit account number.";
  const scheduled = scheduleError(draft.scheduleAt);
  if (scheduled) return scheduled;
  if (
    (draft.service === "airtime" || draft.service === "data") &&
    !/^0[789][01]\d{8}$/.test(draft.destination)
  )
    return "Enter a valid Nigerian phone number.";
  if (
    (draft.service === "electricity" || draft.service === "cable") &&
    !/^\d{6,20}$/.test(draft.destination)
  )
    return "Enter the meter or smartcard number.";
  if ((draft.service === "data" || draft.service === "cable") && !draft.plan.trim())
    return "Select a plan or package.";
  if (draft.service === "electricity" && !draft.plan.trim()) return "Choose prepaid or postpaid.";
  return null;
}

export type ReceiptPreview = { title: string; amount: number; rows: [string, string][] };
export function paymentPreview(draft: PaymentDraft, sender: string): ReceiptPreview {
  if (isNellaTransfer(draft))
    return {
      title: SERVICE_LABELS.transfer,
      amount: Number(draft.amount),
      rows: [
        ["Status", "Not sent — awaiting your approval"],
        ["Sender", sender],
        ["Recipient phone", draft.destination],
        ["Bank", NELLA_PROVIDER],
        ...(draft.narration ? [["Narration", draft.narration] as [string, string]] : []),
        ...scheduleRows(draft),
        ["Account name", "Shown before you approve"],
        ["Fee", "Free — Nella to Nella"],
        ["Reference", "Not issued"],
      ],
    };
  return {
    title: SERVICE_LABELS[draft.service],
    amount: Number(draft.amount),
    rows: [
      ["Status", "Not sent — awaiting your approval"],
      ["Sender", sender],
      [
        draft.service === "transfer"
          ? "Recipient account"
          : draft.service === "electricity"
            ? "Meter number"
            : draft.service === "cable"
              ? "Smartcard number"
              : "Phone number",
        draft.destination,
      ],
      [draft.service === "transfer" ? "Bank" : "Provider", draft.provider],
      // An electricity "plan" is the meter type (audit 2, app-bills-11).
      ...(draft.plan
        ? [
            [draft.service === "electricity" ? "Meter type" : "Plan / package", draft.plan] as [
              string,
              string,
            ],
          ]
        : []),
      ...(draft.narration ? [["Narration", draft.narration] as [string, string]] : []),
      ...(draft.service === "transfer"
        ? [
            ["Account name", verifiedRecipient(draft) ?? "Checking with the bank…"] as [
              string,
              string,
            ],
          ]
        : []),
      ...scheduleRows(draft),
      ["Fee", "Awaiting provider quote"],
      ["Reference", "Not issued"],
      ["Session ID", "Not issued"],
    ],
  };
}

function scheduleRows(draft: PaymentDraft): [string, string][] {
  return [
    ...(draft.scheduleAt ? [["When", scheduleLabel(draft.scheduleAt)] as [string, string]] : []),
    ...(draft.repeat
      ? [["Repeats", draft.repeat === "weekly" ? "Every week" : "Every month"] as [string, string]]
      : []),
  ];
}

export function previewReceiptText(receipt: ReceiptPreview): string {
  return [
    "NELLA — PAYMENT PREVIEW",
    "NOT A PROOF OF PAYMENT",
    receipt.title,
    `NGN ${receipt.amount.toFixed(2)}`,
    ...receipt.rows.map(([key, value]) => `${key}: ${value}`),
  ].join("\n");
}

/**
 * A scheduled or repeating transfer, said in a sentence at its review so the
 * customer never approves "send later" believing it is "send now"
 * (app-transfers #1). Null for an ordinary payment.
 */
export function scheduleSentence(
  draft: Pick<PaymentDraft, "scheduleAt" | "repeat">,
): string | null {
  const every = draft.repeat === "weekly" ? "every week" : "every month";
  if (draft.scheduleAt) {
    const when = scheduleLabel(draft.scheduleAt);
    return draft.repeat
      ? `This is a repeating payment: first on ${when}, then ${every}. Nothing is sent before then.`
      : `This is a scheduled payment: it goes out on ${when}, not now.`;
  }
  return draft.repeat ? `This is a repeating payment: it is sent ${every}.` : null;
}
