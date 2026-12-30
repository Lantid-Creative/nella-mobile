import { describe, expect, it } from "vitest";
import { accountFollowUp, isPaymentProblem, mergeBankChoices } from "./chat-intents";
import { paymentService } from "./chat-payments";

describe("isPaymentProblem", () => {
  it.each([
    "I sent 5000 to my sister yesterday but she never got it",
    "my money never arrived",
    "transfer failed but I was debited",
    "the airtime didn't come",
    "where is my money",
    "I sent to the wrong account",
    "no token after paying for electricity",
    "she hasn't received it",
  ])("hears a problem in %j", (text) => {
    expect(isPaymentProblem(text)).toBe(true);
  });

  it.each([
    "Send ₦25,000 to 0123456789 GTBank",
    "Buy airtime",
    "Check my balance",
    "send money",
    "₦1,000 airtime to 08031000009 MTN",
  ])("leaves a request alone: %j", (text) => {
    expect(isPaymentProblem(text)).toBe(false);
  });

  it("is checked before a complaint could start a transfer", () => {
    // paymentService alone still reads "sent … 0123456789" as a transfer.
    expect(paymentService("I sent 5000 to 0123456789 and it never arrived")).toBe("transfer");
    expect(isPaymentProblem("I sent 5000 to 0123456789 and it never arrived")).toBe(true);
  });
});

describe("mergeBankChoices", () => {
  const popular = ["GTBank", "Access Bank", "UBA", "OPay"];
  it("keeps popular banks first and adds the rest of VFD's list, sorted", () => {
    const merged = mergeBankChoices(popular, [
      { code: "058", name: "GUARANTY TRUST BANK" },
      { code: "076", name: "Polaris Bank" },
      { code: "050", name: "Ecobank Nigeria" },
      { code: "033", name: "United Bank for Africa" },
      { code: "999992", name: "OPAY (PAYCOM)" },
      { code: "101", name: "Providus Bank" },
    ]);
    expect(merged).toEqual([
      "GTBank",
      "Access Bank",
      "UBA",
      "OPay",
      "Ecobank Nigeria",
      "Polaris Bank",
      "Providus Bank",
    ]);
  });

  it("drops blanks and duplicates", () => {
    expect(
      mergeBankChoices(
        ["GTBank"],
        [
          { code: "1", name: " " },
          { code: "2", name: "Keystone Bank" },
          { code: "3", name: "keystone bank" },
        ],
      ),
    ).toEqual(["GTBank", "Keystone Bank"]);
  });
});

describe("next-step chips land where they say", () => {
  it.each([
    ["Report a problem", "support"],
    ["Help & support", "support"],
    ["Activity & receipts", "activity"],
  ] as const)("%s opens %s", async (chip, panel) => {
    const { panelForMessage } = await import("./app-provisions");
    expect(panelForMessage(chip)).toBe(panel);
  });

  it("never starts a payment from a support chip", () => {
    expect(paymentService("Report a problem")).toBeNull();
    expect(paymentService("Help & support")).toBeNull();
    expect(isPaymentProblem("Report a problem")).toBe(false);
  });
});

describe("signInError", () => {
  it("warns before the lockout and points a PIN-less account to Help, never WhatsApp", async () => {
    const { signInError } = await import("./mobile-ux");
    const { ApiError } = await import("./api");
    expect(
      signInError(new ApiError(401, "invalid_credentials", "Wrong phone number or PIN.")),
    ).toMatch(/30 minutes/);
    expect(signInError(new ApiError(409, "no_pin", "x"))).toMatch(/Get help/);
    expect(signInError(new ApiError(409, "no_pin", "x"))).not.toMatch(/WhatsApp/);
    expect(signInError(new ApiError(429, "rate_limited", "Try again in 5 minutes."))).toBe(
      "Try again in 5 minutes.",
    );
    expect(signInError(new Error("boom"))).toMatch(/connection/);
  });
});

describe("accountFollowUp", () => {
  it('shows the card or savings for intents that only said "Okay, let us…"', () => {
    expect(accountFollowUp("card_fund", 5000)).toEqual({
      show: "card",
      hint: expect.stringContaining("Tap Fund on your card below and enter ₦5,000"),
    });
    expect(accountFollowUp("card_reveal", null)?.show).toBe("card");
    expect(accountFollowUp("savings_deposit", null)).toEqual({
      show: "savings",
      hint: expect.stringMatching(/^Tap Add money below\. /),
    });
    expect(accountFollowUp("savings_lock", 20000, "pcm")?.hint).toMatch(/Lock/);
  });
  it("leaves every other intent alone", () => {
    for (const name of ["transfer", "airtime", "none", "support", "request_money", "toString"])
      expect(accountFollowUp(name, 1000)).toBeNull();
  });
  it("speaks Hausa, Yoruba and Igbo, keeping the button name and the amount", () => {
    for (const lang of ["ha", "yo", "ig"] as const) {
      const hint = accountFollowUp("card_fund", 5000, lang)!.hint;
      expect(hint).toContain("Fund");
      expect(hint).toContain("₦5,000");
      expect(hint).not.toBe(accountFollowUp("card_fund", 5000, "en")!.hint);
      expect(accountFollowUp("savings_lock", null, lang)!.hint).toContain("Lock");
    }
  });
});
