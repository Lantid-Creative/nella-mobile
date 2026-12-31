// The three business flows that used to need the Nella WhatsApp chat (owner,
// 27 Dec 2026: "signed-in app users must never need WhatsApp"), as pure logic
// the screens share and the tests check:
//
//  - the business bank account (POST /business/bank-account*): which step to
//    show for the server's status, the held-BVN countdown, what each refusal
//    means and what the screen should do about it;
//  - switching on a business our team set up (POST /business/activate): what
//    each refusal means;
//  - the sales agent's setup checklist (merchant call agentSetup): the steps
//    in order, which one is next, and how a WhatsApp connect link ended.
//
// The server decides everything; nothing here opens, activates or connects.
import { ApiError } from "./api";

const str = (v: unknown): string => (typeof v === "string" ? v : "");
const obj = (v: unknown): Record<string, unknown> =>
  v && typeof v === "object" ? (v as Record<string, unknown>) : {};

// ------------------------------------------------------ business bank account --

export type BankStatus =
  "none" | "awaiting_nin" | "opening" | "failed" | "open" | "agent_only" | "personal_needed";

const BANK_STATUSES: BankStatus[] = [
  "none",
  "awaiting_nin",
  "opening",
  "failed",
  "open",
  "agent_only",
  "personal_needed",
];

export interface BizBankAccount {
  businessId: string;
  name: string;
  status: BankStatus;
  accountNo: string | null;
  bank: string | null;
  /** awaiting_nin: when the held BVN is dropped (ISO). */
  bvnHeldUntil: string | null;
  failure: { reason: "missing" | "in_use" | "bank"; message: string } | null;
  canStart: boolean;
}

/** The server's AppBankView, whatever came back. */
export function readBankAccount(value: unknown): BizBankAccount {
  const v = obj(value);
  const status = BANK_STATUSES.includes(v["status"] as BankStatus)
    ? (v["status"] as BankStatus)
    : "none";
  const f = v["failure"] ? obj(v["failure"]) : null;
  const reason = f?.["reason"];
  return {
    businessId: str(v["businessId"]),
    name: str(v["name"]) || "Your business",
    status,
    accountNo: str(v["accountNo"]) || null,
    bank: str(v["bank"]) || null,
    bvnHeldUntil: str(v["bvnHeldUntil"]) || null,
    failure: f
      ? {
          reason: reason === "missing" || reason === "in_use" ? reason : "bank",
          message: str(f["message"]),
        }
      : null,
    canStart: v["canStart"] === true,
  };
}

/** What the bank screen shows. "bvn" is reached by tapping Start (or after a refusal). */
export type BankStep =
  "intro" | "bvn" | "nin" | "opening" | "failed" | "open" | "agent_only" | "personal_needed";

/** Seconds the held BVN still has (0 when none or gone). */
export function heldSecondsLeft(until: string | null, now = Date.now()): number {
  if (!until) return 0;
  const t = new Date(until).getTime();
  if (!Number.isFinite(t)) return 0;
  return Math.max(0, Math.floor((t - now) / 1000));
}

/** "29:05" for a countdown. */
export function countdownWords(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** The step for the server's status. A BVN held but run out is the start again. */
export function bankStep(account: BizBankAccount, now = Date.now()): BankStep {
  switch (account.status) {
    case "open":
      return "open";
    case "agent_only":
      return "agent_only";
    case "personal_needed":
      return "personal_needed";
    case "opening":
      return "opening";
    case "failed":
      return "failed";
    case "awaiting_nin":
      return heldSecondsLeft(account.bvnHeldUntil, now) > 0 ? "nin" : "intro";
    default:
      return "intro";
  }
}

/** What the screen does after a refusal. */
export type BankErrorAction =
  | "fix_bvn" // the BVN field: try again
  | "fix_nin" // the NIN field: try again
  | "bvn" // the held BVN is gone: back to the BVN step
  | "personal" // a business-only sign-in: open a personal account first
  | "reload" // the account moved on (open, opening, agent-only): read it again
  | "support" // the bank cannot open it as it stands: our team
  | "code" // this phone has not confirmed the business code
  | "retry"; // say it and let them try again

const BANK_FALLBACK: Record<string, string> = {
  invalid_bvn: "A BVN is 11 digits.",
  invalid_nin: "A NIN is 11 digits.",
  invalid_business: "Choose your business again.",
  owner_only: "Only the business owner can open its bank account.",
  no_access: "You do not have access to that business.",
  code_needed: "Confirm the WhatsApp code on this phone first.",
  not_found: "That business is not active on Nella.",
  already_open: "The account is already open.",
  agent_only: "This business is on Nella for the sales agent only.",
  personal_account_needed:
    "A business bank account is opened by a verified Nella customer. Open your personal Nella account first, then come back here.",
  opening: "The account is being opened right now. Check again in a minute.",
  bvn_needed: "Enter the director’s BVN again. A BVN is kept for 30 minutes only.",
  bank_missing:
    "Some business details the bank needs are missing. Message our team from Help & support and we will finish it with you.",
  bank_in_use:
    "The bank already has an account for this registration number. Our team will check it with you in Help & support.",
  bank_bank:
    "The bank could not open the account with those details. Check that the BVN and NIN belong to the same director, then try again.",
  unavailable: "We cannot open business accounts in the app right now. Please try again later.",
  // A linked business whose owner number had no Nella PIN (audit 2, app-business-R1). Since
  // 31 Dec 2026 its payments are approved here with this login's own PIN, so a server that
  // still refuses is an older one: our team finishes it.
  owner_pin_needed:
    "Payments from this business are approved here with your own Nella PIN. If the account still won’t open, message our team from Help & support and we will finish it with you.",
};

const BANK_ACTION: Record<string, BankErrorAction> = {
  invalid_bvn: "fix_bvn",
  invalid_nin: "fix_nin",
  bvn_needed: "bvn",
  bank_bank: "bvn",
  personal_account_needed: "personal",
  already_open: "reload",
  opening: "reload",
  agent_only: "reload",
  not_found: "reload",
  bank_missing: "support",
  bank_in_use: "support",
  owner_pin_needed: "support",
  code_needed: "code",
};

/** A refusal from the bank-account calls, in words, with what to do next. */
export function bankErrorView(e: unknown): { message: string; action: BankErrorAction } {
  if (e instanceof ApiError) {
    // An older server's owner_pin_needed words send the owner to the other number: not any more.
    const message =
      (e.code === "owner_pin_needed" ? "" : e.message) ||
      BANK_FALLBACK[e.code] ||
      "Something went wrong. Please try again.";
    return { message, action: BANK_ACTION[e.code] ?? "retry" };
  }
  return {
    message:
      e instanceof Error && e.message ? e.message : "Something went wrong. Please try again.",
    action: "retry",
  };
}

/** 11 digits typed with or without spaces. */
export function elevenDigitsOnly(raw: string): string {
  return raw.replace(/\D/g, "").slice(0, 11);
}

// ------------------------------------------------- switching on a business --

export type ActivationErrorAction =
  | "pin" // the PIN again
  | "locked" // too many wrong PINs: later
  | "code" // confirm the business code on this phone first
  | "reload" // not waiting any more: read the business home again
  | "open" // already active: open it
  | "signin" // no PIN on this login: sign in again
  | "retry";

const ACTIVATION_FALLBACK: Record<string, string> = {
  invalid_pin: "Your PIN is 4 digits.",
  wrong_pin: "That PIN is not right.",
  locked: "Too many wrong PINs. Try again in 30 minutes.",
  code_needed: "Confirm the WhatsApp code on this phone first.",
  not_waiting: "There is no business waiting for this number to switch it on.",
  no_pin: "Sign in to the app again, then switch your business on.",
  already_active: "This business is already active.",
  invalid_answer: "Answer yes or no.",
};

const ACTIVATION_ACTION: Record<string, ActivationErrorAction> = {
  invalid_pin: "pin",
  wrong_pin: "pin",
  locked: "locked",
  code_needed: "code",
  not_waiting: "reload",
  already_active: "open",
  no_pin: "signin",
};

export function activationErrorView(e: unknown): {
  message: string;
  action: ActivationErrorAction;
} {
  if (e instanceof ApiError) {
    return {
      message:
        e.message || ACTIVATION_FALLBACK[e.code] || "Something went wrong. Please try again.",
      action: ACTIVATION_ACTION[e.code] ?? "retry",
    };
  }
  return {
    message:
      e instanceof Error && e.message ? e.message : "Something went wrong. Please try again.",
    action: "retry",
  };
}

// ------------------------------------------------------ sales agent setup --

export type AgentSetupStep =
  "add_agent" | "verify_owner" | "choose_plan" | "connect_number" | "switch_on";
export type AgentSetupState =
  AgentSetupStep | "live" | "paused" | "stopped_by_nella" | "number_problem";

export const AGENT_STEPS: AgentSetupStep[] = [
  "add_agent",
  "verify_owner",
  "choose_plan",
  "connect_number",
  "switch_on",
];

const AGENT_STATES: AgentSetupState[] = [
  ...AGENT_STEPS,
  "live",
  "paused",
  "stopped_by_nella",
  "number_problem",
];

export interface AgentSetup {
  state: AgentSetupState;
  steps: Array<{ id: AgentSetupStep; done: boolean }>;
  products: string;
  plan: { code: string; name: string; expiresAt: string | null } | null;
  planEnded: boolean;
  channel: { status: string; displayPhone: string | null; coexistence: boolean } | null;
  connectAvailable: boolean;
  enabled: boolean;
  paused: boolean;
  pausedAt: string | null;
  stoppedByNella: boolean;
}

/** The server's agentSetup answer, whatever came back. */
export function readAgentSetup(value: unknown): AgentSetup {
  const v = obj(value);
  const raw = Array.isArray(v["steps"]) ? v["steps"] : [];
  const given = new Map<string, boolean>();
  for (const s of raw) {
    const o = obj(s);
    if (AGENT_STEPS.includes(o["id"] as AgentSetupStep))
      given.set(str(o["id"]), o["done"] === true);
  }
  const steps = AGENT_STEPS.map((id) => ({ id, done: given.get(id) ?? false }));
  const state = AGENT_STATES.includes(v["state"] as AgentSetupState)
    ? (v["state"] as AgentSetupState)
    : (steps.find((s) => !s.done)?.id ?? "live");
  const plan = v["plan"] ? obj(v["plan"]) : null;
  const ch = v["channel"] ? obj(v["channel"]) : null;
  return {
    state,
    steps,
    products: str(v["products"]) || "account",
    plan: plan
      ? {
          code: str(plan["code"]),
          name: str(plan["name"]) || "Your plan",
          expiresAt: str(plan["expiresAt"]) || null,
        }
      : null,
    planEnded: v["planEnded"] === true,
    channel: ch
      ? {
          status: str(ch["status"]),
          displayPhone: str(ch["displayPhone"]) || null,
          coexistence: ch["coexistence"] === true,
        }
      : null,
    connectAvailable: v["connectAvailable"] === true,
    enabled: v["enabled"] === true,
    paused: v["paused"] === true,
    pausedAt: str(v["pausedAt"]) || null,
    stoppedByNella: v["stoppedByNella"] === true,
  };
}

/** The step the owner is on (null once every step is done). */
export function currentAgentStep(
  setup: Pick<AgentSetup, "state" | "steps">,
): AgentSetupStep | null {
  if (setup.state === "number_problem") return "connect_number";
  if ((AGENT_STEPS as string[]).includes(setup.state)) return setup.state as AgentSetupStep;
  // live, paused or stopped by Nella: every step is done.
  return null;
}

export type ChecklistStatus = "done" | "current" | "todo";

/** The checklist rows: done, the one to do now, the ones after it. */
export function agentChecklist(
  setup: Pick<AgentSetup, "state" | "steps">,
): Array<{ id: AgentSetupStep; status: ChecklistStatus }> {
  const current = currentAgentStep(setup);
  return setup.steps.map((s) => ({
    id: s.id,
    status: s.id === current ? "current" : s.done ? "done" : "todo",
  }));
}

/** Every step done (Nella answers, is paused, or was stopped by Nella). */
export function agentSetupFinished(setup: Pick<AgentSetup, "state">): boolean {
  return setup.state === "live" || setup.state === "paused" || setup.state === "stopped_by_nella";
}

export const AGENT_STEP_WORDS: Record<AgentSetupStep, { title: string; text: string }> = {
  add_agent: {
    title: "Add the sales agent",
    text: "Nella answers your customers on your own WhatsApp Business number, takes orders and bookings.",
  },
  verify_owner: {
    title: "Confirm it’s you",
    text: "The owner’s NIN, checked once. Meta asks us to know who runs the number.",
  },
  choose_plan: {
    title: "Choose a plan",
    text: "Pick monthly or yearly, then pay from the business account or by transfer.",
  },
  connect_number: {
    title: "Connect your WhatsApp Business number",
    text: "Log in with Meta on a secure usenella.com page and choose the number.",
  },
  switch_on: {
    title: "Switch Nella on",
    text: "Nella starts answering the customers who message your number.",
  },
};

export type ConnectStatus = "PENDING" | "CONNECTED" | "ERROR" | "CANCELLED" | "EXPIRED";

export interface ConnectLinkStatus {
  status: ConnectStatus;
  message: string | null;
  lastError: string | null;
  opened: boolean;
  expiresAt: string | null;
}

export function readConnectStatus(value: unknown): ConnectLinkStatus {
  const v = obj(value);
  const s = str(v["status"]).toUpperCase();
  return {
    status: (["PENDING", "CONNECTED", "ERROR", "CANCELLED", "EXPIRED"].includes(s)
      ? s
      : "PENDING") as ConnectStatus,
    message: str(v["message"]) || null,
    lastError: str(v["lastError"]) || null,
    opened: v["opened"] === true,
    expiresAt: str(v["expiresAt"]) || null,
  };
}

/** How a connect link ended, in words; `again`: offer to connect again. */
export function connectOutcome(s: ConnectLinkStatus): {
  tone: "ok" | "wait" | "error";
  message: string;
  again: boolean;
} {
  switch (s.status) {
    case "CONNECTED":
      return {
        tone: "ok",
        message: s.message || "Your WhatsApp Business number is connected.",
        again: false,
      };
    case "ERROR":
      return {
        tone: "error",
        message: s.message || s.lastError || "Meta did not connect the number. Please try again.",
        again: true,
      };
    case "CANCELLED":
      return {
        tone: "error",
        message:
          "You closed the connect page before it finished. Nothing changed — tap Connect again when you’re ready.",
        again: true,
      };
    case "EXPIRED":
      return {
        tone: "error",
        message:
          "That connect link has run out (they last 15 minutes). Press Connect for a new one.",
        again: true,
      };
    default:
      return s.lastError
        ? { tone: "error", message: s.lastError, again: true }
        : {
            tone: "wait",
            message: s.opened
              ? "Not finished yet. Finish on the connect page, then come back here."
              : "The connect page has not been opened yet.",
            again: true,
          };
  }
}
