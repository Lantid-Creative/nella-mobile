import { narrationAsk, type PaymentConversation, type PaymentField } from "./chat-payments";
import { nativeHaptic } from "./native";

type Msg = { role: "user" | "nella"; at: number };
const GROUP_GAP = 2 * 60 * 1000;
const dayKey = (at: number) => new Date(at).toDateString();

/** "Today", "Yesterday" or a short date for conversation dividers. */
export function dayLabel(at: number, now = Date.now()) {
  if (dayKey(at) === dayKey(now)) return "Today";
  if (dayKey(at) === dayKey(now - 86_400_000)) return "Yesterday";
  return new Date(at).toLocaleDateString([], { weekday: "short", day: "numeric", month: "short" });
}

/** Grouping hints: a divider on a new day, avatar/time only on the last message of a run. */
export function groupInfo(msgs: Msg[], index: number) {
  const m = msgs[index]!,
    prev = msgs[index - 1],
    next = msgs[index + 1];
  const newDay = !prev || dayKey(prev.at) !== dayKey(m.at);
  const joinsPrev = !!prev && !newDay && prev.role === m.role && m.at - prev.at < GROUP_GAP;
  const joinsNext =
    !!next &&
    dayKey(next.at) === dayKey(m.at) &&
    next.role === m.role &&
    next.at - m.at < GROUP_GAP;
  return { newDay, firstInGroup: !joinsPrev, lastInGroup: !joinsNext };
}

export function greeting(hour = new Date().getHours()) {
  return hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
}

const STEP_LABEL: Record<PaymentField | "review", string> = {
  provider: "Provider",
  destination: "Recipient",
  plan: "Plan",
  amount: "Amount",
  narration: "Reason",
  review: "Review",
};

/** Plain words for the tracker: "Bank" or "Network", never "Provider". */
function stepLabel(key: PaymentField | "review", service: PaymentConversation["draft"]["service"]) {
  if (key === "provider")
    return service === "transfer"
      ? "Bank"
      : service === "airtime" || service === "data"
        ? "Network"
        : "Biller";
  if (key === "destination")
    return service === "transfer"
      ? "Account number"
      : service === "electricity"
        ? "Meter number"
        : service === "cable"
          ? "Smartcard number"
          : "Phone number";
  return STEP_LABEL[key];
}

/** Ordered tracker steps for the active chat payment. */
export function paymentSteps(state: PaymentConversation) {
  const d = state.draft;
  // A transfer asks for the account number first, then the bank.
  const keys: (PaymentField | "review")[] = [
    ...(d.service === "transfer"
      ? (["destination", "provider"] as const)
      : (["provider", "destination"] as const)),
    ...(["data", "cable", "electricity"].includes(d.service) ? ["plan" as const] : []),
    "amount",
    // "What is it for?" is no longer its own step (chat-payments narrationAsk):
    // it only counts while it is being asked, so the bar never skips a number.
    ...(d.service === "transfer" && (narrationAsk.on || state.field === "narration")
      ? ["narration" as const]
      : []),
    "review",
  ];
  const current = keys.indexOf(state.field);
  return keys.map((key, i) => ({
    key,
    label: stepLabel(key, d.service),
    done: i < current,
    current: i === current,
  }));
}

export const filterChoices = (choices: string[], query: string) => {
  const q = query.trim().toLowerCase();
  return q ? choices.filter((c) => c.toLowerCase().includes(q)) : choices;
};

export const haptic = (ms = 8) => {
  void nativeHaptic(ms);
};

/** "2:59" for the quote countdown. */
export function countdownLabel(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}
