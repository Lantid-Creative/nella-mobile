import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { __resetForTests } from "./api";
import { billCategoriesV2, validateBillV2 } from "./api-v2";
import {
  MORE_BILLS_CHIP,
  TOPUPS_CHIP,
  __resetBillsExtraForTests,
  cleanBillId,
  customerIdLabel,
  extraBillApproval,
  extraBillAsk,
  localPhone,
  mustCheckId,
  offeredExtraCategories,
  serviceChoices,
  setBillPrefill,
  takeBillPrefill,
} from "./bills-extra";

const json = (body: unknown) =>
  new Response(JSON.stringify(body), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
let fetchMock: ReturnType<typeof vi.fn>;
const route = (handler: (url: string, init: RequestInit) => Response) => {
  fetchMock = vi.fn((input: RequestInfo | URL, init: RequestInit = {}) =>
    Promise.resolve(handler(String(input), init)),
  );
  vi.stubGlobal("fetch", fetchMock);
};

beforeEach(() => {
  localStorage.clear();
  __resetForTests();
  __resetBillsExtraForTests();
  localStorage.setItem(
    "nella.auth.v1",
    JSON.stringify({
      accessToken: "a1",
      refreshToken: "r1",
      expiresAt: Date.now() + 3_600_000,
      user: {
        phone: "2348031234567",
        fullName: "Ada Obi",
        tier: 2,
        status: "active",
        onboardingComplete: true,
      },
    }),
  );
});
afterEach(() => vi.unstubAllGlobals());

describe("typed asks", () => {
  it("reads betting, exam and internet asks with the provider and amount", () => {
    expect(extraBillAsk("fund my SportyBet 5k")).toEqual({
      category: "betting",
      name: "SportyBet",
      amountMinor: 500_000,
      explicit: true,
    });
    expect(extraBillAsk("Bet9ja")).toMatchObject({
      category: "betting",
      name: "Bet9ja",
      amountMinor: null,
    });
    expect(extraBillAsk("load 1xbet with 2,500")).toMatchObject({
      name: "1xbet",
      amountMinor: 250_000,
    });
    expect(extraBillAsk("buy 2 waec pins")).toMatchObject({
      category: "education",
      name: "waec",
      amountMinor: null,
    });
    expect(extraBillAsk("renew my smile internet")).toMatchObject({ category: "internet" });
    expect(extraBillAsk("Exam PINs")).toMatchObject({ category: "education", explicit: true });
  });

  it("leaves small talk, transfers and refusals alone", () => {
    expect(extraBillAsk("smile")).toBeNull();
    expect(extraBillAsk("the internet is slow today in my area and everywhere")).toBeNull();
    expect(extraBillAsk("send 5k to my sportybet friend")).toBeNull();
    expect(extraBillAsk("don't fund my sportybet")).toBeNull();
    expect(extraBillAsk("buy airtime 500")).toBeNull();
    expect(extraBillAsk("fund my account")).toBeNull();
    expect(extraBillAsk(MORE_BILLS_CHIP)).toBeNull();
  });

  it("hands the ask to the screen once", () => {
    setBillPrefill(extraBillAsk("fund my sportybet"));
    expect(takeBillPrefill()?.category).toBe("betting");
    expect(takeBillPrefill()).toBeNull();
  });
});

describe("IDs and labels", () => {
  it("asks for the right ID and checks it when the provider can", () => {
    expect(customerIdLabel("betting", "SportyBet")).toBe("SportyBet user ID");
    expect(customerIdLabel("internet", "Smile")).toBe("Smile account number");
    expect(customerIdLabel("education", "JAMB", "UTME e-PIN")).toBe("JAMB profile code");
    expect(customerIdLabel("education", "WAEC", "Result checker")).toBe(
      "Phone number to link the PIN to",
    );
    expect(mustCheckId("betting", "SportyBet")).toBe(true);
    expect(mustCheckId("education", "WAEC", "Result checker")).toBe(false);
    expect(mustCheckId("education", "JAMB", "UTME")).toBe(true);
  });

  it("cleans IDs without losing letters", () => {
    expect(cleanBillId("betting", " AB 12 cd ")).toBe("AB12cd");
    expect(cleanBillId("education", "+234 803 123 4567")).toBe("08031234567");
    expect(localPhone("2348031234567")).toBe("08031234567");
  });
});

describe("the approval sheet", () => {
  it("shows the checked name, the fee and the total — and nothing promotional", () => {
    const a = extraBillApproval(
      {
        ok: true,
        reference: "NB1",
        billerName: "SportyBet",
        itemName: "Wallet funding",
        customerId: "12345678",
        customerName: "ADA OBI",
        amountMinor: 500_000,
        convenienceMinor: 3_000,
        totalMinor: 503_000,
        expiresIn: 180,
      },
      "betting",
      "SportyBet user ID",
      1_000,
    );
    expect(a.kind).toBe("bill");
    expect(a.expiresAt).toBe(181_000);
    expect(a.totalMinor).toBe(503_000);
    expect(a.receipt.title).toBe("Betting wallet funding");
    const rows = Object.fromEntries(a.receipt.rows);
    expect(rows["SportyBet user ID"]).toBe("12345678");
    expect(rows["Account name"]).toBe("ADA OBI");
    expect(rows["Fee"]).toBe("₦30.00");
    expect(rows["Total"]).toBe("₦5,030.00");
    expect(JSON.stringify(a)).not.toMatch(/bonus|win|odds|jackpot|whatsapp/i);
  });
});

describe("bills API helpers", () => {
  it("reads the offered categories and caches the extras", async () => {
    route(() =>
      json({
        ok: true,
        categories: ["airtime", "data", "electricity", "cable", "betting", "bogus"],
      }),
    );
    expect(await billCategoriesV2()).toEqual([
      "airtime",
      "data",
      "electricity",
      "cable",
      "betting",
    ]);
    expect(await offeredExtraCategories()).toEqual(["betting"]);
    await offeredExtraCategories();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("drops the extra chip only when the server offers none", async () => {
    route(() => json({ ok: true, categories: ["airtime", "data"] }));
    expect(serviceChoices(["Buy airtime"])).toEqual(["Buy airtime", MORE_BILLS_CHIP, TOPUPS_CHIP]);
    await offeredExtraCategories();
    expect(serviceChoices(["Buy airtime"])).toEqual(["Buy airtime", TOPUPS_CHIP]);
  });

  it("validates an ID and passes the provider's refusal through", async () => {
    route((url, init) => {
      const body = JSON.parse(String(init.body)) as { customerId: string };
      expect(url).toContain("/api/mobile/v1/bills/validate");
      return json(
        body.customerId === "good"
          ? { ok: true, name: "ADA OBI" }
          : { ok: false, message: "Invalid user ID — check the number and try again." },
      );
    });
    expect(await validateBillV2({ billerId: "b", paymentItem: "i", customerId: "good" })).toEqual({
      ok: true,
      name: "ADA OBI",
    });
    expect(await validateBillV2({ billerId: "b", paymentItem: "i", customerId: "bad" })).toEqual({
      ok: false,
      message: "Invalid user ID — check the number and try again.",
    });
  });
});
