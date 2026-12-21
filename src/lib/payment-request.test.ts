import { describe, expect, it } from "vitest";
import { findAmount, findBank, parsePaymentRequest } from "./payment-request";

describe("parsePaymentRequest — transfers", () => {
  it.each<[string, { provider?: string; destination?: string; amount?: string }]>([
    [
      "send 5000 to 0123456789 gtb",
      { provider: "GTBank", destination: "0123456789", amount: "5000" },
    ],
    ["Send ₦5,000 to 0123456789 GTBank", { provider: "GTBank", amount: "5000" }],
    ["send ₦ 5000 to 0123456789 zenith", { provider: "Zenith Bank", amount: "5000" }],
    ["send N5000 to 0123456789 opay", { provider: "OPay", amount: "5000" }],
    ["transfer 500.000 to 0123456789 kuda", { provider: "Kuda", amount: "500000" }],
    ["send 5k to 0123456789 uba", { provider: "UBA", amount: "5000" }],
    ["send 1.5k to 0123456789 moniepoint", { provider: "Moniepoint", amount: "1500" }],
    ["send 2m to 0123456789 first bank", { provider: "First Bank", amount: "2000000" }],
    ["send 5,000.50 naira to 0123456789 wema", { provider: "Wema Bank", amount: "5000.5" }],
    [
      "1212121212 GTB 1000 naira",
      { provider: "GTBank", destination: "1212121212", amount: "1000" },
    ],
    ["send 5000 to union 0123456789", { provider: "Union", amount: "5000" }],
    ["send 5000 to 0123456789 access", { provider: "Access Bank", amount: "5000" }],
    ["send 5000 to 0123456789 access bank", { provider: "Access Bank", amount: "5000" }],
    ["send 5000 to 0123456789 union bank", { provider: "Union", amount: "5000" }],
  ])("%s", (text, expected) => {
    expect(parsePaymentRequest("transfer", text)).toMatchObject(expected);
  });

  it.each([
    // Two banks named: ask rather than guess the first in a list.
    "send 5000 to union 0123456789 for first bank stuff",
    "send 5000 to 0123456789 gtb or zenith",
    // Everyday words are not banks.
    "I need access to send 5000 to 0123456789",
    "send 5000 to 0123456789 for the union meeting",
  ])("names no single bank: %s", (text) => {
    expect(parsePaymentRequest("transfer", text).provider).toBeUndefined();
  });

  it("an amount with a currency beats a count of things", () => {
    expect(
      parsePaymentRequest("transfer", "send to 0123456789 gtb for 2 bags of rice 5000 naira")
        .amount,
    ).toBe("5000");
    expect(
      parsePaymentRequest("transfer", "pay 0123456789 gtb for 2 bags of rice").amount,
    ).toBeUndefined();
  });

  it("never reads the account number as money", () => {
    expect(parsePaymentRequest("transfer", "0123456789 gtb").amount).toBeUndefined();
  });
});

describe("parsePaymentRequest — bills", () => {
  it("never reads a phone number or a data size as money", () => {
    const details = parsePaymentRequest("data", "buy 2GB data for 08034648447 MTN");
    expect(details).toMatchObject({ plan: "2GB", destination: "08034648447", provider: "MTN" });
    expect(details.amount).toBeUndefined();
  });

  it("reads airtime amounts with or without a marker", () => {
    expect(parsePaymentRequest("airtime", "₦1000 airtime to 08012345678 MTN").amount).toBe("1000");
    expect(parsePaymentRequest("airtime", "recharge 08012345678 with 500").amount).toBe("500");
  });

  it("uses the customer's own number for 'for me'", () => {
    expect(parsePaymentRequest("airtime", "buy 500 airtime for me", "2348012345678")).toMatchObject(
      {
        destination: "08012345678",
        amount: "500",
      },
    );
  });
});

describe("findAmount", () => {
  it.each<[string, number | undefined]>([
    ["5000", 5000],
    ["₦5,000", 5000],
    ["NGN 2500", 2500],
    ["N 750", 750],
    ["500.000", 500000],
    ["10k", 10000],
    ["MTN 5000", undefined],
    ["for 3 days", undefined],
    ["hello", undefined],
  ])("%s → %s", (text, amount) => {
    expect(findAmount(text)).toBe(amount);
  });
});

describe("findBank", () => {
  it("prefers nothing over a guess", () => {
    expect(findBank("first things first")).toBeNull();
    expect(findBank("Access")?.name).toBe("Access Bank");
  });
});

describe("startPayment uses the parser's bank, not a list-order guess", () => {
  it("asks for the bank when two are named", async () => {
    const { startPayment } = await import("./chat-payments");
    const turn = startPayment(
      "transfer",
      "send 5000 to union 0123456789 for first bank stuff",
      "Ada",
    );
    expect(turn.state?.draft.provider).toBe("");
    expect(turn.state?.field).toBe("provider");
  });
});
