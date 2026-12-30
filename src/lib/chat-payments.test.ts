import { describe, expect, it } from "vitest";
import { answerPayment, narrationAsk, paymentFromIntent, startPayment } from "./chat-payments";

describe("Chat-only payments", () => {
  it("breakdown amount editing preserves the recipient, provider and narration", () => {
    let turn = startPayment("transfer", "Send 1000 to 1212121212 GTB", "Ada");
    if (!turn.state) throw new Error("Expected state");
    turn = answerPayment(turn.state, "Change narration to Rent", "Ada");
    if (!turn.state) throw new Error("Expected review");
    turn = answerPayment(turn.state, "Change amount", "Ada");
    expect(turn.state?.field).toBe("amount");
    if (!turn.state) throw new Error("Expected edit");
    turn = answerPayment(turn.state, "2000", "Ada");
    expect(turn.state?.draft).toMatchObject({
      amount: "2000",
      destination: "1212121212",
      provider: "GTBank",
      narration: "Rent",
    });
    expect(turn.state?.field).toBe("review");
  });
  it("a recipient edit does not silently overwrite the amount or bank from a multi-detail reply", () => {
    const initial = startPayment("airtime", "₦1000 airtime to 08012345678 MTN", "Ada");
    if (!initial.state) throw new Error("Expected review");
    const edit = answerPayment(initial.state, "Change number", "Ada");
    if (!edit.state) throw new Error("Expected edit");
    const changed = answerPayment(edit.state, "08034648447 Airtel 2000 naira", "Ada");
    expect(changed.state?.draft).toMatchObject({
      destination: "08034648447",
      provider: "MTN",
      amount: "1000",
    });
    expect(initial.state.draft.destination).toBe("08012345678");
  });
  it("understands the requested bare-amount transfer and GTB alias", () => {
    const turn = startPayment("transfer", "Send 1000 to 1212121212 GTB", "Ada");
    expect(turn.state?.draft).toMatchObject({
      amount: "1000",
      destination: "1212121212",
      provider: "GTBank",
    });
    // The purpose question is no longer asked: straight to the review.
    expect(turn.state?.field).toBe("review");
  });
  it("retains the requested airtime phone and asks for the missing network", () => {
    const turn = startPayment("airtime", "buy airtime for 08034648447", "Ada");
    expect(turn.state?.draft.destination).toBe("08034648447");
    expect(turn.state?.draft.amount).toBe("");
    expect(turn.state?.field).toBe("provider");
    if (!turn.state) throw new Error("Expected conversation");
    const reply = answerPayment(turn.state, "MTN 1000", "Ada");
    expect(reply.preview?.amount).toBe(1000);
    expect(reply.preview?.rows).toContainEqual(["Phone number", "08034648447"]);
  });
  it("uses the active customer's number for buy data for me without guessing network or plan", () => {
    const turn = startPayment("data", "buy data for me", "Ada", undefined, "8034648447");
    expect(turn.state?.draft).toMatchObject({
      destination: "08034648447",
      provider: "",
      plan: "",
      amount: "",
    });
    expect(turn.state?.field).toBe("provider");
    if (!turn.state) throw new Error("Expected conversation");
    const reply = answerPayment(turn.state, "MTN 2GB", "Ada", "8034648447");
    expect(reply.state?.draft.plan).toBe("2GB");
    expect(reply.state?.draft.amount).toBe("");
    expect(reply.state?.field).toBe("amount");
  });
  it("asks for a phone when self-purchase has no valid active phone", () => {
    const turn = startPayment("data", "buy data for me MTN", "Ada");
    expect(turn.state?.field).toBe("destination");
  });
  it("accepts multiple transfer details in a reply and canonicalizes GTB", () => {
    const state = startPayment("transfer", "Send money", "Ada").state;
    if (!state) throw new Error("Expected conversation");
    const turn = answerPayment(state, "1212121212 GTB 1000 naira", "Ada");
    expect(turn.state?.draft).toMatchObject({
      destination: "1212121212",
      provider: "GTBank",
      amount: "1000",
    });
    expect(turn.state?.field).toBe("review");
  });
  it("does not interpret a phone or data-plan size as an amount", () => {
    const turn = startPayment("data", "buy 2GB data for 08034648447 MTN", "Ada");
    expect(turn.state?.draft.amount).toBe("");
    expect(turn.state?.draft.plan).toBe("2GB");
    expect(turn.state?.field).toBe("amount");
  });
  it("collects bank, account number and amount through chat, then reviews", () => {
    let turn = startPayment("transfer", "Send money", "Ada");
    for (const answer of ["GTBank", "0123456789", "5000"]) {
      if (!turn.state) throw new Error("Expected an active conversation");
      turn = answerPayment(turn.state, answer, "Ada");
    }
    expect(turn.state?.field).toBe("review");
    expect(turn.preview?.amount).toBe(5000);
    expect(turn.preview?.rows).toContainEqual(["Recipient account", "0123456789"]);
    expect(turn.preview?.rows).toContainEqual(["Status", "Not sent — awaiting your approval"]);
  });
  it("rejects invalid account numbers without advancing", () => {
    const state = startPayment("transfer", "Send money to GTBank", "Ada").state;
    if (!state) throw new Error("Expected state");
    expect(answerPayment(state, "123", "Ada").state?.field).toBe("destination");
  });
  it("edits amount in chat and cancels without execution", () => {
    const state = startPayment("airtime", "₦1000 airtime to 08012345678 MTN", "Ada").state;
    if (!state) throw new Error("Expected state");
    expect(answerPayment(state, "Change amount to 2000", "Ada").preview?.amount).toBe(2000);
    expect(answerPayment(state, "Cancel", "Ada").state).toBeNull();
  });
  it("keeps the original complete transfer parser", () => {
    expect(
      startPayment("transfer", "send ₦5,000 to 0123456789 GTBank", "Ada").state?.draft.amount,
    ).toBe("5000");
  });
  it("requires electricity meter type before review", () => {
    const state = startPayment(
      "electricity",
      "₦1000 Ikeja Electric meter 12345678901",
      "Ada",
    ).state;
    expect(state?.field).toBe("plan");
    if (!state) throw new Error("Expected state");
    // Audit 2 (app-bills-11): an electricity "plan" is the meter type.
    expect(answerPayment(state, "Prepaid", "Ada").preview?.rows).toContainEqual([
      "Meter type",
      "Prepaid",
    ]);
  });
  it("collects data and cable plans through chat", () => {
    for (const [service, provider, number, plan] of [
      ["data", "MTN", "08012345678", "2GB"],
      ["cable", "DStv", "12345678901", "Compact"],
    ] as const) {
      let turn = startPayment(service, "", "Ada");
      for (const answer of [provider, number, plan, "1000"]) {
        if (!turn.state) throw new Error("Expected conversation");
        turn = answerPayment(turn.state, answer, "Ada");
      }
      expect(turn.preview?.rows).toContainEqual(["Plan / package", plan]);
      expect(turn.preview?.amount).toBe(1000);
    }
  });
});

describe("Buying airtime or data for yourself", () => {
  it("offers My number and fills the signed-in phone when tapped", () => {
    const network = startPayment("airtime", "buy airtime", "Ada", undefined, "2348012345678");
    const asking = answerPayment(network.state!, "MTN", "Ada", "2348012345678");
    expect(asking.state?.field).toBe("destination");
    expect(asking.choices).toEqual(["My number"]);
    const next = answerPayment(asking.state!, "My number", "Ada", "2348012345678");
    expect(next.state?.draft.destination).toBe("08012345678");
    expect(next.state?.field).toBe("amount");
    expect(next.choices).toEqual(["₦200", "₦500", "₦1,000", "₦2,000"]);
    const review = answerPayment(next.state!, "₦1,000", "Ada", "2348012345678");
    expect(review.state?.draft.amount).toBe("1000");
    expect(review.state?.field).toBe("review");
  });
});

describe("Cancelling a payment in words", () => {
  const asking = startPayment("transfer", "send money", "Ada").state!;
  it.each([
    "cancel",
    "Cancel it",
    "cancel payment",
    "cancel the transfer",
    "stop",
    "never mind",
    "forget it",
    "please cancel.",
  ])("%s cancels without touching money", (said) => {
    const turn = answerPayment(asking, said, "Ada");
    expect(turn.state).toBeNull();
    expect(turn.text).toMatch(/No payment was submitted/);
  });
  it("a narration that only starts with a cancel word is still a narration", () => {
    const review = startPayment("transfer", "send 5000 to 0123456789 gtbank", "Ada").state!;
    const atNarration = answerPayment(review, "Change narration", "Ada").state!;
    expect(atNarration.field).toBe("narration");
    const noted = answerPayment(atNarration, "stop by the market", "Ada");
    expect(noted.state?.field).toBe("review");
    expect(noted.state?.draft.narration).toBe("stop by the market");
  });
  it("still asks what a transfer is for when the question is switched back on", () => {
    narrationAsk.on = true;
    try {
      const turn = startPayment("transfer", "send 5000 to 0123456789 gtbank", "Ada");
      expect(turn.state?.field).toBe("narration");
      expect(answerPayment(turn.state!, "Skip", "Ada").state?.field).toBe("review");
    } finally {
      narrationAsk.on = false;
    }
  });
});

describe("Money intents from Nella's server", () => {
  const intent = (name: string, slots: Record<string, string | number | null>) =>
    ({ name, slots, missing: [], confidence: 0.9 }) as Parameters<typeof paymentFromIntent>[0];

  it("routes a transfer intent into the review flow, never straight to payment", () => {
    const plan = paymentFromIntent(
      intent("transfer", { amount: 5000, accountNumber: "0123456789", bank: "gtb" }),
      "send 5k to my guy",
      "Ada",
    );
    expect(plan?.kind).toBe("payment");
    if (plan?.kind !== "payment") throw new Error("expected payment");
    expect(plan.turn.state?.draft).toMatchObject({
      service: "transfer",
      amount: "5000",
      destination: "0123456789",
      provider: "GTBank",
    });
    expect(plan.turn.state?.field).toBe("review");
  });

  it("fills a saved payee's account and bank from their name", () => {
    const plan = paymentFromIntent(
      intent("transfer", { amountNaira: 1000, recipient: "mama" }),
      "send 1000 to Mama",
      "Ada",
      undefined,
      [{ name: "Mama", account: "0123456789", bank: "GTBank" }],
    );
    if (plan?.kind !== "payment") throw new Error("expected payment");
    expect(plan.turn.state?.draft).toMatchObject({
      destination: "0123456789",
      provider: "GTBank",
      amount: "1000",
    });
    // Nella says who "Mama" is, without the full account number.
    expect(plan.note).toBe("Sending to Mama · GTBank ••6789.");
  });

  it("says why it asks for bank details when the name is not a saved payee", () => {
    const plan = paymentFromIntent(
      intent("transfer", { amountNaira: 1000, recipient: "tunde" }),
      "send 1000 to tunde",
      "Ada",
      undefined,
      [{ name: "Mama", account: "0123456789", bank: "GTBank" }],
    );
    if (plan?.kind !== "payment") throw new Error("expected payment");
    expect(plan.note).toMatch(/couldn’t find Tunde in your saved payees/);
    expect(plan.turn.state?.field).toBe("destination");
  });

  it("the customer's own words win over the server's slots", () => {
    const plan = paymentFromIntent(
      intent("transfer", { amount: 9000 }),
      "send 2000 to 1212121212 GTB",
      "Ada",
    );
    if (plan?.kind !== "payment") throw new Error("expected payment");
    expect(plan.turn.state?.draft.amount).toBe("2000");
  });

  it("a Nella-to-Nella transfer goes by phone, free", () => {
    const plan = paymentFromIntent(
      intent("nella_transfer", { phone: "+2348034648447", amount: 1500 }),
      "",
      "Ada",
    );
    if (plan?.kind !== "payment") throw new Error("expected payment");
    expect(plan.turn.state?.draft).toMatchObject({ provider: "Nella", destination: "08034648447" });
    expect(plan.turn.preview?.rows).toContainEqual(["Fee", "Free — Nella to Nella"]);
  });

  it("schedules and repeats a transfer, and drops an impossible date", () => {
    const at = new Date(Date.now() + 3 * 86_400_000).toISOString();
    const plan = paymentFromIntent(
      intent("schedule", {
        amount: 2000,
        accountNumber: "0123456789",
        bank: "Kuda",
        scheduleAt: at,
        repeat: "monthly",
      }),
      "",
      "Ada",
    );
    if (plan?.kind !== "payment") throw new Error("expected payment");
    expect(plan.turn.state?.draft).toMatchObject({ scheduleAt: at, repeat: "monthly" });
    const past = paymentFromIntent(
      intent("schedule", {
        amount: 2000,
        accountNumber: "0123456789",
        bank: "Kuda",
        scheduleAt: "2020-01-01",
      }),
      "",
      "Ada",
    );
    if (past?.kind !== "payment") throw new Error("expected payment");
    expect(past.turn.state?.draft.scheduleAt).toBeUndefined();
    expect(past.note).toMatch(/passed/);
  });

  it("airtime and bills use their own services; an unknown bill asks which", () => {
    const air = paymentFromIntent(
      intent("airtime", { network: "mtn", phone: "08034648447", amount: 500 }),
      // The network is the customer's own word: a server slot alone is never used.
      "buy 500 mtn airtime",
      "Ada",
    );
    if (air?.kind !== "payment") throw new Error("expected payment");
    expect(air.turn.state?.draft).toMatchObject({
      service: "airtime",
      provider: "MTN",
      destination: "08034648447",
    });
    const tv = paymentFromIntent(
      intent("bill", { category: "cable", biller: "DStv" }),
      "pay dstv",
      "Ada",
    );
    expect(tv?.kind === "payment" && tv.turn.state?.draft.service).toBe("cable");
    expect(paymentFromIntent(intent("bill", {}), "pay my bill", "Ada")).toEqual({
      kind: "services",
    });
  });

  it("requests and splits become a request plan, not a payment", () => {
    expect(
      paymentFromIntent(
        intent("split", { amount: 30000, payers: "08034648447, 08012345678", note: "dinner" }),
        "",
        "Ada",
      ),
    ).toEqual({
      kind: "request",
      request: { amount: 30000, note: "dinner", payers: ["08034648447", "08012345678"] },
    });
  });

  it("a typed phone number makes a Nella transfer and is never read as money", () => {
    const turn = startPayment("transfer", "send 2k to 0803 464 8447", "Ada");
    expect(turn.state?.draft).toMatchObject({
      provider: "Nella",
      destination: "08034648447",
      amount: "2000",
    });
  });
});
