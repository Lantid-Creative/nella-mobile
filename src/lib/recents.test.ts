import { beforeEach, describe, expect, it } from "vitest";
import type { Beneficiary } from "./api";
import { answerPayment, startPayment } from "./chat-payments";
import {
  banksMostUsedFirst,
  draftForPayee,
  noteRecipient,
  payeeLabel,
  recentFirst,
  recentPayeeChips,
} from "./recents";

const PHONE = "2348031234567";
const MAMA: Beneficiary = { name: "Mama", account: "0123456789", bank: "GTBank" };
const BOLA: Beneficiary = { name: "Bola", account: "1111111111", bank: "Access Bank" };
const CHIDI: Beneficiary = { name: "Chidi", account: "2222222222", bank: "GTBank" };

beforeEach(() => localStorage.clear());

describe("tapping a saved recipient starts a transfer", () => {
  it("seeds the account and bank, so the next question is the amount", () => {
    const draft = draftForPayee(MAMA);
    expect(draft).toMatchObject({
      service: "transfer",
      destination: "0123456789",
      provider: "GTBank",
      amount: "",
    });
    const turn = startPayment("transfer", "", "Ada", draft);
    expect(turn.state?.field).toBe("amount");
    expect(turn.state?.draft).toMatchObject({ destination: "0123456789", provider: "GTBank" });
    // Nothing is paid by the tap: amount, then the review (a note is optional).
    if (!turn.state) throw new Error("expected a question");
    const amount = answerPayment(turn.state, "5000", "Ada");
    expect(amount.state?.field).toBe("review");
    if (!amount.state) throw new Error("expected a question");
    const review = answerPayment(amount.state, "Change narration to Upkeep", "Ada");
    expect(review.state?.field).toBe("review");
    expect(review.state?.draft).toMatchObject({
      destination: "0123456789",
      provider: "GTBank",
      amount: "5000",
      narration: "Upkeep",
    });
  });

  it("uses the bank's full name when the list knows it", () => {
    expect(draftForPayee(MAMA, "Guaranty Trust Bank").provider).toBe("Guaranty Trust Bank");
  });
});

describe("recent recipients", () => {
  it("labels a recipient without the full account number", () => {
    expect(payeeLabel(MAMA)).toBe("Mama · GTBank ••6789");
    expect(payeeLabel(MAMA)).not.toContain("0123456789");
  });

  it("puts the people paid most recently first, then the server's order", () => {
    const list = [BOLA, CHIDI, MAMA];
    expect(recentFirst(PHONE, list)).toEqual(list);
    noteRecipient(PHONE, MAMA.account, MAMA.bank);
    noteRecipient(PHONE, CHIDI.account, CHIDI.bank);
    expect(recentFirst(PHONE, list).map((b) => b.name)).toEqual(["Chidi", "Mama", "Bola"]);
    // Another customer on the same phone has their own order.
    expect(recentFirst("2348030000000", list)).toEqual(list);
  });

  it("stores only the last four digits and the bank on the phone", () => {
    noteRecipient(PHONE, MAMA.account, MAMA.bank);
    const stored = JSON.stringify({ ...localStorage });
    expect(stored).not.toContain("0123456789");
    expect(stored).not.toContain("Mama");
    expect(stored).toContain("6789");
  });

  it("offers at most the asked number of chips", () => {
    const many = Array.from({ length: 9 }, (_, i) => ({
      name: `P${i}`,
      account: `${i}`.repeat(10),
      bank: "GTBank",
    }));
    expect(recentPayeeChips(PHONE, many).size).toBe(5);
    expect(recentPayeeChips(PHONE, many, 3).size).toBe(3);
    expect(recentPayeeChips(PHONE, [])).toEqual(new Map());
  });

  it("lists the customer's most-used banks first", () => {
    const choices = ["Access Bank", "GTBank", "Kuda", "Zenith Bank"];
    expect(banksMostUsedFirst(choices, [MAMA, CHIDI, BOLA])).toEqual([
      "GTBank",
      "Access Bank",
      "Kuda",
      "Zenith Bank",
    ]);
    expect(banksMostUsedFirst(choices, [])).toEqual(choices);
  });
});
