import { describe, expect, it } from "vitest";
import { cardFromBody, normalizeCard } from "./card-normalize";
import { knownCards } from "./cards";

describe("normalizeCard", () => {
  it("drops unknown kinds and non-objects", () => {
    expect(knownCards([{ kind: "loan_offer" }, null, 42, "x", { kind: "receipt" }])).toEqual([]);
    expect(knownCards("not a list")).toEqual([]);
  });

  it("fills missing lists and numbers instead of leaving undefined", () => {
    const spending = normalizeCard({ kind: "spending" });
    expect(spending).toMatchObject({
      kind: "spending",
      period: "month",
      totalOutKobo: 0,
      totalInKobo: 0,
      categories: [],
      topRecipients: [],
    });
    expect(normalizeCard({ kind: "budgets", items: null })).toEqual({ kind: "budgets", items: [] });
    expect(normalizeCard({ kind: "savings" })).toEqual({
      kind: "savings",
      totalKobo: 0,
      plans: [],
    });
  });

  it("reads numeric strings and drops non-object list items", () => {
    const card = normalizeCard({
      kind: "card_transactions",
      items: [null, { id: "r1", amountKobo: "440000", merchant: "", status: "Successful" }],
    });
    expect(card).toEqual({
      kind: "card_transactions",
      items: [
        {
          id: "r1",
          at: "",
          merchant: "Card transaction",
          amountKobo: 440000,
          direction: "debit",
          status: "Successful",
        },
      ],
    });
  });

  it("keeps an inbox item written by an older server drawable", () => {
    const [card] = knownCards([
      {
        kind: "scheduled",
        items: [
          {
            id: 7,
            at: null,
            amountKobo: null,
            recipient: null,
            bankName: "",
            status: "processing",
          },
        ],
      },
    ]);
    expect(card).toEqual({
      kind: "scheduled",
      items: [{ id: "7", at: "", amountKobo: 0, recipient: "Recipient", status: "scheduled" }],
    });
  });

  it("a virtual card with empty server strings still has a design and brand", () => {
    const card = normalizeCard({
      kind: "virtual_card",
      card: { id: "c", last4: "", expiry: "", holder: "", status: "ISSUED" },
      eligible: true,
    });
    expect(card).toMatchObject({
      card: { brand: "Card", design: "nella", status: "pending", balanceKobo: 0, expiry: "" },
    });
  });

  it("limits: null is 'no cap', a missing figure is not", () => {
    expect(normalizeCard({ kind: "limits", tier: 3, perTransferKobo: null })).toEqual({
      kind: "limits",
      tier: "Tier 3",
      perTransferKobo: null,
    });
    const missing = normalizeCard({ kind: "limits" }) as { perTransferKobo: number | null };
    expect(missing.perTransferKobo).not.toBeNull();
    expect(Number.isNaN(missing.perTransferKobo)).toBe(true);
  });

  it("a receipt card without its receipt and an empty insight are skipped", () => {
    expect(normalizeCard({ kind: "receipt" })).toBeNull();
    expect(normalizeCard({ kind: "insight", lines: [] })).toBeNull();
  });
});

describe("cardFromBody", () => {
  it("unwraps the server's {ok, card} envelope", () => {
    const card = cardFromBody(
      { ok: true, card: { kind: "statement", from: "2026-11-01", to: "2026-11-30", count: 3 } },
      "statement",
    );
    expect(card).toMatchObject({ kind: "statement", from: "2026-11-01", count: 3, openingKobo: 0 });
  });

  it("reads a top-level body too, and never returns undefined fields", () => {
    expect(cardFromBody({ ok: true, totalKobo: 500, plans: [{ id: "p" }] }, "savings")).toEqual({
      kind: "savings",
      totalKobo: 500,
      plans: [{ id: "p", product: "Savings", kind: "anytime", balanceKobo: 0, interestKobo: 0 }],
    });
    expect(cardFromBody(null, "referral")).toMatchObject({
      kind: "referral",
      code: "",
      rewardKobo: 0,
    });
  });

  it("keeps the virtual card's own `card` field (it is the card info, not a wrapper)", () => {
    const card = cardFromBody(
      { ok: true, kind: "virtual_card", card: null, eligible: false, reason: "Finish setup" },
      "virtual_card",
    );
    expect(card).toEqual({
      kind: "virtual_card",
      card: null,
      eligible: false,
      reason: "Finish setup",
    });
  });
});
