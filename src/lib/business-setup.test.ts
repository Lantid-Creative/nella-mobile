import { describe, expect, it } from "vitest";
import { ApiError } from "./api";
import {
  activationErrorView,
  agentChecklist,
  agentSetupFinished,
  bankErrorView,
  bankStep,
  connectOutcome,
  countdownWords,
  currentAgentStep,
  heldSecondsLeft,
  readAgentSetup,
  readBankAccount,
  readConnectStatus,
} from "./business-setup";
import { readBizHome } from "./business-api";
import { applyLabel } from "./account-side";
import { parseBusinessDeepLink, parseDeepLink } from "./deep-links";
import { setupPagesFor } from "@/components/business/business-workspace";

const NOW = Date.parse("2026-12-27T10:00:00.000Z");
const account = (over: Record<string, unknown> = {}) =>
  readBankAccount({
    businessId: "b1",
    name: "Ada Kitchen",
    status: "none",
    accountNo: null,
    bank: null,
    bvnHeldUntil: null,
    failure: null,
    canStart: true,
    ...over,
  });

describe("business bank account: status → step", () => {
  it.each([
    ["none", "intro"],
    ["opening", "opening"],
    ["failed", "failed"],
    ["agent_only", "agent_only"],
    ["personal_needed", "personal_needed"],
  ])("%s → %s", (status, step) => {
    expect(bankStep(account({ status }), NOW)).toBe(step);
  });

  it("an open account shows the account", () => {
    const a = account({ status: "open", accountNo: "1002003004", bank: "VFD Microfinance Bank" });
    expect(bankStep(a, NOW)).toBe("open");
    expect(a.accountNo).toBe("1002003004");
  });

  it("a held BVN goes to the NIN; one that ran out starts again", () => {
    const held = account({ status: "awaiting_nin", bvnHeldUntil: "2026-12-27T10:29:00.000Z" });
    expect(bankStep(held, NOW)).toBe("nin");
    expect(heldSecondsLeft(held.bvnHeldUntil, NOW)).toBe(29 * 60);
    const gone = account({ status: "awaiting_nin", bvnHeldUntil: "2026-12-27T09:59:00.000Z" });
    expect(bankStep(gone, NOW)).toBe("intro");
    expect(bankStep(account({ status: "awaiting_nin", bvnHeldUntil: null }), NOW)).toBe("intro");
  });

  it("reads odd answers safely", () => {
    const a = readBankAccount({ status: "weird", failure: { reason: "x", message: "m" } });
    expect(a.status).toBe("none");
    expect(a.name).toBe("Your business");
    expect(a.failure).toEqual({ reason: "bank", message: "m" });
    expect(readBankAccount(null).status).toBe("none");
  });

  it("counts down in minutes and seconds", () => {
    expect(countdownWords(29 * 60 + 5)).toBe("29:05");
    expect(countdownWords(0)).toBe("0:00");
    expect(countdownWords(-3)).toBe("0:00");
    expect(heldSecondsLeft("not a date", NOW)).toBe(0);
  });
});

describe("business bank account: refusals", () => {
  const err = (status: number, code: string, message = "") => new ApiError(status, code, message);
  it.each([
    [400, "invalid_bvn", "fix_bvn"],
    [400, "invalid_nin", "fix_nin"],
    [409, "bvn_needed", "bvn"],
    [422, "bank_bank", "bvn"],
    [409, "personal_account_needed", "personal"],
    [409, "already_open", "reload"],
    [409, "opening", "reload"],
    [409, "agent_only", "reload"],
    [404, "not_found", "reload"],
    [422, "bank_missing", "support"],
    [422, "bank_in_use", "support"],
    [403, "code_needed", "code"],
    [403, "owner_only", "retry"],
    [503, "unavailable", "retry"],
    [500, "server_error", "retry"],
  ])("%s %s → %s", (status, code, action) => {
    expect(bankErrorView(err(status, code)).action).toBe(action);
  });

  it("keeps the server's words, with a fallback", () => {
    expect(bankErrorView(err(400, "invalid_bvn", "A BVN is 11 digits.")).message).toBe(
      "A BVN is 11 digits.",
    );
    expect(bankErrorView(err(409, "bvn_needed")).message).toMatch(/30 minutes/);
    expect(bankErrorView(new Error("offline")).message).toBe("offline");
    expect(bankErrorView("x").message).toMatch(/try again/);
  });
});

describe("switching on a staff-added business: refusals", () => {
  it.each([
    ["invalid_pin", "pin"],
    ["wrong_pin", "pin"],
    ["locked", "locked"],
    ["code_needed", "code"],
    ["not_waiting", "reload"],
    ["already_active", "open"],
    ["no_pin", "signin"],
    ["invalid_answer", "retry"],
  ])("%s → %s", (code, action) => {
    expect(activationErrorView(new ApiError(400, code, "")).action).toBe(action);
  });
  it("words come from the server first", () => {
    expect(
      activationErrorView(new ApiError(401, "wrong_pin", "That PIN is not right.")).message,
    ).toBe("That PIN is not right.");
    expect(activationErrorView(new ApiError(423, "locked", "")).message).toMatch(/30 minutes/);
  });
});

describe("the business home's activation", () => {
  it("is read when the server sends it", () => {
    const home = readBizHome({
      seats: [],
      activation: {
        businessId: "b7",
        name: "Obi Pharmacy",
        regType: "RC",
        regNumber: "1234567",
        accountNo: "1002003004",
        bank: "VFD Microfinance Bank",
        confirmed: false,
      },
    });
    expect(home.activation?.name).toBe("Obi Pharmacy");
    expect(applyLabel(home)).toEqual({
      label: "Switch on Obi Pharmacy",
      inReview: true,
      activate: true,
    });
  });
  it("is null from older servers or junk", () => {
    expect(readBizHome({ seats: [] }).activation).toBeNull();
    expect(readBizHome({ activation: { name: "x" } }).activation).toBeNull();
  });
});

const setup = (over: Record<string, unknown> = {}) =>
  readAgentSetup({
    state: "choose_plan",
    steps: [
      { id: "add_agent", done: true, call: "" },
      { id: "verify_owner", done: true, call: "" },
      { id: "choose_plan", done: false, call: "" },
      { id: "connect_number", done: false, call: "" },
      { id: "switch_on", done: false, call: "" },
    ],
    products: "both",
    plan: null,
    planEnded: false,
    channel: null,
    connectAvailable: true,
    enabled: false,
    paused: false,
    pausedAt: null,
    stoppedByNella: false,
    ...over,
  });

describe("sales agent setup checklist", () => {
  it("marks done, the one to do now, and the ones after", () => {
    expect(agentChecklist(setup()).map((r) => r.status)).toEqual([
      "done",
      "done",
      "current",
      "todo",
      "todo",
    ]);
    expect(currentAgentStep(setup())).toBe("choose_plan");
  });

  it("a number that stopped working is the connect step", () => {
    const s = setup({
      state: "number_problem",
      steps: [
        { id: "add_agent", done: true },
        { id: "verify_owner", done: true },
        { id: "choose_plan", done: true },
        { id: "connect_number", done: false },
        { id: "switch_on", done: true },
      ],
      channel: { status: "ERROR", displayPhone: "+234 803 123 4567", coexistence: true },
    });
    expect(currentAgentStep(s)).toBe("connect_number");
    expect(agentChecklist(s)[3]!.status).toBe("current");
    expect(agentSetupFinished(s)).toBe(false);
  });

  it.each(["live", "paused", "stopped_by_nella"])("%s is finished", (state) => {
    const s = setup({ state, steps: [] });
    expect(agentSetupFinished(s)).toBe(true);
    expect(currentAgentStep(s)).toBeNull();
    expect(agentChecklist(s).every((r) => r.status === "todo" || r.status === "done")).toBe(true);
  });

  it("reads an unknown state from the steps, and always has the five steps in order", () => {
    const s = readAgentSetup({ state: "nope", steps: [{ id: "add_agent", done: true }] });
    expect(s.state).toBe("verify_owner");
    expect(s.steps.map((x) => x.id)).toEqual([
      "add_agent",
      "verify_owner",
      "choose_plan",
      "connect_number",
      "switch_on",
    ]);
    expect(readAgentSetup(null).state).toBe("add_agent");
  });
});

describe("how a WhatsApp connect link ended", () => {
  const st = (over: Record<string, unknown>) => readConnectStatus({ status: "PENDING", ...over });
  it("connected", () => {
    expect(connectOutcome(st({ status: "CONNECTED" }))).toMatchObject({ tone: "ok", again: false });
  });
  it("error keeps Meta's words", () => {
    expect(connectOutcome(st({ status: "ERROR", message: "Number in use" }))).toEqual({
      tone: "error",
      message: "Number in use",
      again: true,
    });
  });
  it("cancelled and expired offer again", () => {
    expect(connectOutcome(st({ status: "CANCELLED" })).again).toBe(true);
    expect(connectOutcome(st({ status: "EXPIRED" })).message).toMatch(/15 minutes/);
  });
  it("pending: not opened, unfinished, or a refused try", () => {
    expect(connectOutcome(st({ opened: false })).message).toMatch(/not been opened/);
    expect(connectOutcome(st({ opened: true })).tone).toBe("wait");
    expect(connectOutcome(st({ opened: true, lastError: "Meta said no" }))).toMatchObject({
      tone: "error",
      message: "Meta said no",
    });
  });
  it("reads junk as pending", () => {
    expect(readConnectStatus({ status: "??" }).status).toBe("PENDING");
  });
});

describe("the connect page's return link", () => {
  it.each([
    "creative.lantid.nella://business?whatsapp=done",
    "creative.lantid.nella://business/?whatsapp=DONE",
  ])("%s", (url) => {
    expect(parseBusinessDeepLink(url)).toEqual({ whatsapp: "done" });
    expect(parseDeepLink(url)).toBeNull();
  });
  it.each([
    "creative.lantid.nella://business",
    "creative.lantid.nella://chat?whatsapp=done",
    "https://usenella.com/business?whatsapp=done",
    "",
  ])("ignores %s", (url) => {
    expect(parseBusinessDeepLink(url)).toBeNull();
  });
});

describe("owner setup pages", () => {
  it("owner of both: bank account and sales agent", () => {
    expect(setupPagesFor("Owner", { agent: true }, "both")).toEqual(["bank", "agent"]);
  });
  it("sales-agent-only: no bank page", () => {
    expect(setupPagesFor("Owner", { agent: true }, "agent")).toEqual(["agent"]);
  });
  it("agent feature off: bank only", () => {
    expect(setupPagesFor("Owner", {}, "account")).toEqual(["bank"]);
  });
  it("team members set nothing up", () => {
    expect(setupPagesFor("Manager", { agent: true }, "both")).toEqual([]);
    expect(setupPagesFor("Accountant", { agent: true }, "both")).toEqual([]);
  });
});
