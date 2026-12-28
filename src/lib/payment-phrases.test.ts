import { describe, expect, it } from "vitest";
import { answerPayment, paymentFieldOrder, startPayment } from "./chat-payments";
import { levelLine, levelName, overTransferLimit } from "./limits";
import { PAYMENT_PHRASES } from "./phrases";

const LANGS = ["en", "pcm", "ha", "yo", "ig"] as const;

describe("payment questions in five languages", () => {
  it("every language has every line, and none is empty", () => {
    const keys = Object.keys(PAYMENT_PHRASES.en).sort();
    for (const lang of LANGS) {
      const table = PAYMENT_PHRASES[lang] as unknown as Record<string, unknown>;
      expect(Object.keys(table).sort(), lang).toEqual(keys);
      for (const key of keys) {
        const value = table[key];
        const said =
          typeof value === "function"
            ? (value as (...a: string[]) => string)("₦50,000", "₦30,000", "Basic")
            : value;
        expect(typeof said, `${lang}.${key}`).toBe("string");
        expect((said as string).trim().length, `${lang}.${key}`).toBeGreaterThan(1);
      }
    }
  });

  it("the over-limit note carries the amount and the limit in every language", () => {
    for (const lang of LANGS) {
      const said = PAYMENT_PHRASES[lang].overLimit("₦50,000", "₦30,000", "Basic");
      expect(said, lang).toContain("₦50,000");
      expect(said, lang).toContain("₦30,000");
    }
  });

  it("Hausa uses no hooked letters and never tells anyone to use WhatsApp", () => {
    for (const lang of LANGS) {
      for (const value of Object.values(PAYMENT_PHRASES[lang])) {
        const said = typeof value === "function" ? value("₦1", "₦2", "Basic") : value;
        expect(said, lang).not.toMatch(/whatsapp/i);
        if (lang === "ha") expect(said).not.toMatch(/[ɓɗƙƴƁƊƘƳ]/);
      }
    }
  });

  it("asks in the customer's language", () => {
    const turn = startPayment("transfer", "", "Ada", undefined, undefined, "ha");
    expect(turn.text).toBe(PAYMENT_PHRASES.ha.askAccount);
    const english = startPayment("transfer", "", "Ada");
    expect(english.text).toBe(PAYMENT_PHRASES.en.askAccount);
  });
});

describe("a transfer asks for the account number before the bank", () => {
  it("orders the questions", () => {
    expect(paymentFieldOrder({ service: "transfer" })).toEqual(["destination", "provider"]);
    expect(paymentFieldOrder({ service: "airtime" })).toEqual(["provider", "destination"]);
  });
  it("asks account, then bank, then amount", () => {
    const first = startPayment("transfer", "", "Ada");
    expect(first.state?.field).toBe("destination");
    if (!first.state) throw new Error("expected a question");
    const second = answerPayment(first.state, "0123456789", "Ada");
    expect(second.state?.field).toBe("provider");
    if (!second.state) throw new Error("expected a question");
    const third = answerPayment(second.state, "GTBank", "Ada");
    expect(third.state?.field).toBe("amount");
    expect(third.state?.draft).toMatchObject({ destination: "0123456789", provider: "GTBank" });
  });
});

describe("transfer levels", () => {
  it("names the level by the server's limit", () => {
    expect(levelName(30_000 * 100)).toBe("Basic");
    expect(levelName(100_000 * 100)).toBe("Standard");
    expect(levelName(null)).toBe("Full");
    expect(levelLine(30_000 * 100)).toBe("Basic · up to ₦30,000 per transfer");
    expect(levelLine(null)).toBe("Full · any amount per transfer");
  });
  it("knows when an amount is over the limit", () => {
    const basic = { perTransferKobo: 30_000 * 100 };
    expect(overTransferLimit(30_000, basic)).toBe(false);
    expect(overTransferLimit(30_000.01, basic)).toBe(true);
    expect(overTransferLimit(5_000_000, { perTransferKobo: null })).toBe(false);
    expect(overTransferLimit(50_000, null)).toBe(false);
  });
});
