// Chat review fixes (29 Dec 2026): bank suggestions, tappable fallbacks and
// failures, the chip marker, and the tolerant readers for the new card data.
import { beforeEach, describe, expect, it, vi } from "vitest";

const apiRequest = vi.fn();
vi.mock("./api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./api")>();
  return { ...actual, apiRequest: (...args: unknown[]) => apiRequest(...args) };
});

import {
  CHANGE_NUMBER,
  WALLET_BANKS,
  lookAlikeBanks,
  mostUsedBanks,
  notOnNella,
  orderBankChoices,
  phoneShaped,
  suggestBanks,
} from "./bank-suggest";
import { knownCards } from "./cards";
import { normalizeCard, readSupportThread } from "./card-normalize";
import { startPayment } from "./chat-payments";
import { converse, readConverse } from "./converse";
import { interpretExecute } from "./payment-reconcile";
import {
  QUOTE_AGAIN,
  RETRY_SAY,
  fallbackActions,
  isRetryAsk,
  isSupportAsk,
  outcomeFailure,
  quoteFailure,
  screenTarget,
} from "./quick-actions";

const ALL = [
  "Access Bank",
  "FCMB",
  "FCMB MFB",
  "First Bank",
  "FirstMonie Wallet",
  "GTBank",
  "Kuda",
  "Moniepoint",
  "Moniepoint MFB",
  "OPay",
  "PalmPay",
  "Zenith Bank",
];

beforeEach(() => apiRequest.mockReset());

describe("bank suggestions", () => {
  it("offers the look-alikes of the bank that failed", () => {
    expect(lookAlikeBanks("FCMB", ALL)).toEqual(["FCMB MFB"]);
    expect(lookAlikeBanks("FCMB MFB", ALL)).toEqual(["FCMB"]);
    expect(lookAlikeBanks("Moniepoint", ALL)).toEqual(["Moniepoint MFB"]);
    expect(lookAlikeBanks("First Bank", ALL)).toEqual(["FirstMonie Wallet"]);
    expect(lookAlikeBanks("Zenith Bank", ALL)).toEqual([]);
    expect(lookAlikeBanks("", ALL)).toEqual([]);
  });

  it("leads with wallet banks only for a phone-shaped account number", () => {
    expect(phoneShaped("8161234567")).toBe(true);
    expect(phoneShaped("0123456789")).toBe(false);
    expect(suggestBanks({ account: "8161234567", all: ALL })).toEqual(WALLET_BANKS);
    expect(suggestBanks({ account: "0123456789", all: ALL })).toEqual([]);
  });

  it("orders: look-alikes, wallets, the failed bank again, then most-used — nothing twice", () => {
    expect(
      suggestBanks({
        failedBank: "Moniepoint",
        account: "8161234567",
        all: ALL,
        mostUsed: ["GTBank", "OPay"],
      }),
    ).toEqual(["Moniepoint MFB", "OPay", "PalmPay", "Moniepoint", "Kuda", "GTBank"]);
  });

  it("the whole list keeps every bank, with Change number after the suggestions", () => {
    const list = orderBankChoices({ names: ALL, account: "0123456789", failedBank: "FCMB" });
    expect(list.slice(0, 3)).toEqual(["FCMB MFB", "FCMB", CHANGE_NUMBER]);
    expect([...list].sort()).toEqual([...ALL, CHANGE_NUMBER].sort());
    // Nothing failed and not a phone: the caller's order is untouched.
    expect(orderBankChoices({ names: ALL, account: "0123456789", mostUsed: ["Kuda"] })).toEqual(
      ALL,
    );
  });

  it("counts the customer's most-used banks, never Nella", () => {
    const payees = [{ bank: "OPay" }, { bank: "GTBank" }, { bank: "opay" }, { bank: "Nella" }];
    expect(mostUsedBanks(payees)).toEqual(["OPay", "GTBank"]);
  });

  it("knows the server's not-on-Nella refusal", () => {
    expect(
      notOnNella(
        "That number doesn't have a Nella account yet. Send to their bank account instead.",
      ),
    ).toBe(true);
    expect(notOnNella("Insufficient balance.")).toBe(false);
  });

  it("a phone number with a wallet bank named is a bank transfer, not Nella-to-Nella", () => {
    const turn = startPayment("transfer", "Transfer 9300 to 08161234567 opay", "Ada Obi");
    expect(turn.state?.draft).toMatchObject({
      provider: "OPay",
      destination: "8161234567",
      amount: "9300",
    });
    // No bank named: still the free Nella transfer by phone.
    const nella = startPayment("transfer", "send 2k to 08161234567", "Ada Obi");
    expect(nella.state?.draft.destination).toBe("08161234567");
    expect(nella.state?.draft.provider).not.toBe("OPay");
    // A bank that does not number accounts by phone is left alone.
    const gt = startPayment("transfer", "send 2k to 08161234567 gtbank", "Ada Obi");
    expect(gt.state?.draft.destination).toBe("08161234567");
  });
});

describe("tappable fallback and failure cards", () => {
  it("the local fallback card passes the same reader as a server card", () => {
    const card = fallbackActions();
    expect(card.items.map((i) => i.label)).toEqual([
      "Balance",
      "Send money",
      "Buy airtime",
      "Buy data",
      "Pay a bill",
      "My card",
      "Support",
    ]);
    expect(knownCards([card, fallbackActions("unavailable")])).toHaveLength(2);
  });

  it("reads actions tolerantly: unknown screens fall back to text, empty items go", () => {
    const card = normalizeCard({
      kind: "actions",
      title: "Savings",
      reason: "guide",
      items: [
        { label: "Open Savings", say: "My savings", open: "savings", icon: "savings" },
        { label: "Open the vault", say: "My savings", open: "vault_from_the_future" },
        { label: "No text" },
        "junk",
      ],
    });
    expect(card).toEqual({
      kind: "actions",
      title: "Savings",
      reason: "guide",
      items: [
        { label: "Open Savings", say: "My savings", open: "savings", icon: "savings" },
        { label: "Open the vault", say: "My savings" },
      ],
    });
    expect(normalizeCard({ kind: "actions", title: "x", items: [] })).toBeNull();
  });

  it("reads a failure, and never guesses whether money moved", () => {
    const card = normalizeCard({
      kind: "failure",
      title: "Your card was not created",
      what: "The bank refused it.",
      money: "something_new",
      action: { kind: "fixing", label: "We're fixing it — case NS-10042" },
      caseRef: "NS-10042",
    });
    expect(card).toMatchObject({
      money: "checking",
      caseRef: "NS-10042",
      action: { kind: "fixing" },
    });
    expect(normalizeCard({ kind: "failure", title: "x" })).toBeNull();
    const odd = normalizeCard({
      kind: "failure",
      what: "No",
      money: "not_moved",
      action: { kind: "open", label: "Go", open: "nowhere", say: "Help" },
      caseRef: "<b>",
    });
    expect(odd).toMatchObject({ action: { kind: "retry", label: "Go", say: "Help" } });
    expect(odd && "caseRef" in odd).toBe(false);
  });

  it("builds the payment failure cards: nothing moved → retry with the saved details", () => {
    expect(quoteFailure("Your balance is short.", { short: true })).toMatchObject({
      money: "not_moved",
      action: { kind: "retry", label: "Change amount", say: "Change amount" },
    });
    expect(quoteFailure("The bank did not answer.").action).toEqual({
      kind: "retry",
      label: "Try again",
      say: RETRY_SAY,
    });
    const expired = interpretExecute({
      ok: false,
      code: "expired",
      message: "That approval expired.",
    });
    expect(expired).toMatchObject({ state: "failed", code: "expired", retryable: false });
    if (expired.state !== "failed") throw new Error("expected a failure");
    expect(outcomeFailure(expired, "NLM1", true)).toMatchObject({
      title: "That quote ran out",
      money: "not_moved",
      reference: "NLM1",
      action: { kind: "retry", label: QUOTE_AGAIN, say: RETRY_SAY },
    });
    // Details gone (after a restart): no retry button that would do nothing.
    expect(
      outcomeFailure({ state: "failed", message: "Declined.", retryable: false }, "NLM1", false)
        .action,
    ).toMatchObject({ kind: "open", open: "support" });
    // Still being confirmed: never a retry.
    expect(outcomeFailure({ state: "unknown", message: "Checking." }, "NLM1", true)).toMatchObject({
      money: "checking",
      action: { kind: "open", open: "activity" },
    });
  });

  it("reads retry and support asks", () => {
    for (const t of ["retry", "Try again", "again", "Quote again", "send it again"])
      expect([t, isRetryAsk(t)]).toEqual([t, true]);
    expect(isRetryAsk("send 500 again to mum")).toBe(false);
    for (const t of [
      "Talk to a person",
      "Support",
      "customer care",
      "Help & support",
      "Report a problem",
      "I want to speak to an agent",
    ])
      expect([t, isSupportAsk(t)]).toEqual([t, true]);
    for (const t of [
      "my transfer has not arrived, support",
      "support my card was declined",
      "Send money",
    ])
      expect([t, isSupportAsk(t)]).toEqual([t, false]);
  });

  it("every screen has somewhere to go", () => {
    expect(screenTarget("email")).toEqual({ type: "settings", section: "email" });
    expect(screenTarget("app_lock")).toEqual({ type: "panel", panel: "security" });
    expect(screenTarget("support")).toEqual({ type: "panel", panel: "support" });
    expect(screenTarget("savings")).toEqual({ type: "say", text: "My savings" });
    expect(screenTarget("upgrade")).toEqual({ type: "upgrade" });
  });
});

describe("contract additions", () => {
  it("a tap is marked in the /converse request; typing sends no marker (as older builds)", async () => {
    apiRequest.mockResolvedValue({ reply: "ok", cards: [], chips: [] });
    await converse("My card", { via: "chip" });
    await converse("my card please", { via: "typed" });
    await converse("my card");
    const bodies = apiRequest.mock.calls.map(
      ([, init]) => JSON.parse((init as { body: string }).body) as Record<string, unknown>,
    );
    expect(bodies[0]).toEqual({ text: "My card", via: "chip" });
    expect(bodies[1]).toEqual({ text: "my card please" });
    expect(bodies[2]).toEqual({ text: "my card" });
  });

  it("a fallback answer keeps its buttons through the reader", () => {
    const r = readConverse({
      reply: "I did not quite catch that.",
      chips: ["Balance"],
      cards: [fallbackActions(), { kind: "hologram" }],
      intent: { name: "none", slots: {}, missing: [], confidence: 0 },
    });
    expect(r.cards.map((c) => c.kind)).toEqual(["actions"]);
    expect(r.chips).toEqual(["Balance"]);
  });

  it("reads the support thread's case, hours and whose turn it is", () => {
    const thread = readSupportThread({
      id: "st_1",
      status: "open",
      caseRef: "NS-10042",
      caseStatus: "open",
      awaiting: "team",
      replyBy: "2026-12-29T11:00:00.000Z",
      replyByLabel: "12pm today",
      hours: {
        window: "Mon–Sat, 8am–8pm",
        replyHours: 2,
        staffed: true,
        promise: "We reply within 2 hours (Mon–Sat, 8am–8pm).",
      },
      messages: [{ id: "1", at: "2026-12-29T09:00:00.000Z", from: "customer", text: "Help" }],
    });
    expect(thread).toMatchObject({
      caseRef: "NS-10042",
      awaiting: "team",
      replyByLabel: "12pm today",
      hours: { staffed: true },
    });
    // An older server, or odd values: the thread still reads, without the extras.
    const old = readSupportThread({
      id: "st_1",
      status: "open",
      caseRef: "javascript:1",
      awaiting: "nobody",
      replyBy: "soon",
      messages: [],
    });
    expect(old).toEqual({ id: "st_1", status: "open", messages: [] });
  });

  it("reads the card checklist", () => {
    const card = normalizeCard({
      kind: "virtual_card",
      card: null,
      eligible: true,
      checks: [
        { key: "identity", label: "Identity linked at the bank", ok: true },
        {
          key: "balance",
          label: "Balance of at least ₦2,500",
          ok: false,
          hint: "Add ₦463.88 more.",
          open: "account",
        },
        { label: "" },
      ],
    });
    expect(card).toMatchObject({
      checks: [
        { key: "identity", ok: true },
        { key: "balance", ok: false, open: "account" },
      ],
    });
    expect(normalizeCard({ kind: "virtual_card", card: null, eligible: true })).not.toHaveProperty(
      "checks",
    );
  });
});
