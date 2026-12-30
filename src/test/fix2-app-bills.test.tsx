// Bills fix round 2, 31 Dec 2026 (audit 2: app-bills). Synthetic numbers only.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const calls = vi.hoisted(() => ({
  quote: vi.fn(),
  validate: vi.fn(),
}));

vi.mock("@/lib/api", async (orig) => ({
  ...(await orig<typeof import("@/lib/api")>()),
  billItems: vi.fn(async (id: string) => ({
    biller: { id, name: id, division: "", product: "" },
    items: [{ code: "SB", name: "Wallet funding", amountMinor: 0, fixed: false }],
    openAmount: true,
  })),
  quoteBill: calls.quote,
}));
vi.mock("@/lib/api-v2", async (orig) => ({
  ...(await orig<typeof import("@/lib/api-v2")>()),
  billCategoriesV2: vi.fn(async () => ["betting"]),
  billBillersV2: vi.fn(async () => [
    { id: "sporty", name: "SportyBet", division: "C", product: "P" },
  ]),
  validateBillV2: calls.validate,
}));

import type { MobileBillItem } from "@/lib/api";
import type { PaymentDraft } from "@/lib/app-provisions";
import { paymentPreview } from "@/lib/app-provisions";
import {
  defaultTopupPlan,
  expandBillerAliases,
  findBiller,
  groupToken,
  pickBillItem,
} from "@/lib/bill-items";
import { answerPayment, startPayment } from "@/lib/chat-payments";
import { isPaymentProblem, isWrongNumberAtReview } from "@/lib/chat-intents";
import { outcomeFailure } from "@/lib/quick-actions";
import { parsePaymentRequest } from "@/lib/payment-request";
import { writePending } from "@/lib/payment-reconcile";
import { FailureCard } from "@/components/cards/actions";
import { MessageContent } from "@/components/chat/message-content";
import { BillsMorePanel } from "@/components/bills-more";
import { __resetBillsExtraForTests, extraBillAsk, setBillPrefill } from "@/lib/bills-extra";
import type { CardContext } from "@/lib/cards";

const PHONE = "2348011110000";
const source = (path: string) => readFileSync(resolve(process.cwd(), path), "utf8");
const item = (name: string, code: string, naira = 0): MobileBillItem => ({
  name,
  code,
  amountMinor: naira * 100,
  fixed: naira > 0,
});
const draft = (over: Partial<PaymentDraft>): PaymentDraft => ({
  service: "electricity",
  provider: "",
  destination: "",
  plan: "",
  amount: "",
  narration: "",
  ...over,
});

beforeEach(() => window.localStorage.clear());

describe("app-bills-1: an electricity option tapped from the list is that option", () => {
  const eko = [item("Eko Token Purchase", "EKEDC_TOKEN"), item("Eko Bill Payment", "EKEDC_BILL")];

  it("is picked by its exact name or code, not looped on 'Which option?'", () => {
    expect(pickBillItem(eko, draft({ plan: "Eko Token Purchase" }))).toEqual({
      kind: "item",
      item: eko[0],
    });
    expect(pickBillItem(eko, draft({ plan: "EKEDC_BILL" }))).toEqual({
      kind: "item",
      item: eko[1],
    });
    // "Prepaid" alone still asks: neither name says it.
    expect(pickBillItem(eko, draft({ plan: "Prepaid" })).kind).toBe("choose");
  });

  it("still picks prepaid/postpaid by the words for the usual names", () => {
    const ikeja = [item("Ikeja Prepaid", "IKEDC_PRE"), item("Ikeja Postpaid", "IKEDC_POST")];
    expect(pickBillItem(ikeja, draft({ plan: "Postpaid" }))).toEqual({
      kind: "item",
      item: ikeja[1],
    });
  });
});

describe("app-bills-2 / R3: recurring top-up pre-selects only the whole size and the period", () => {
  const MTN = [
    item("MTN 1GB Weekly", "W1", 800),
    item("MTN 11GB Monthly", "M11", 3_500),
    item("MTN 1.5GB Monthly", "M15", 1_200),
    item("MTN 2GB Monthly", "M2", 1_500),
    item("MTN 1GB Monthly (30 days)", "M1", 1_000),
  ];

  it("'1GB monthly' is the 1GB monthly plan, never 11GB", () => {
    expect(defaultTopupPlan(MTN, "1GB", "monthly")?.code).toBe("M1");
  });

  it("no exact size, or no plan of the repeat's period, leaves it unselected", () => {
    expect(defaultTopupPlan(MTN, "5GB", "monthly")).toBeNull();
    expect(defaultTopupPlan(MTN, "2GB", "weekly")).toBeNull();
    expect(defaultTopupPlan(MTN, "1GB", "weekly")?.code).toBe("W1");
  });

  it("the form uses it instead of the substring match", () => {
    const panel = source("src/components/topups-panel.tsx");
    expect(panel).toMatch(/defaultTopupPlan\(res\.items, prefill\.size, repeat\)/);
    expect(panel).not.toMatch(/sized\[0\]/);
  });
});

describe("app-bills-R1: the betting sheet keeps the 'still being confirmed' guard", () => {
  beforeEach(() => {
    __resetBillsExtraForTests();
    calls.quote.mockReset();
    calls.validate.mockReset();
  });

  it("does not quote, or open the PIN sheet, while a payment is being confirmed", async () => {
    writePending({ kind: "bill", reference: "NLB11110000", startedAt: Date.now(), phone: PHONE });
    setBillPrefill(extraBillAsk("fund my SportyBet 2k"));
    calls.validate.mockResolvedValue({ ok: true, name: "TEST CUSTOMER" });
    const onQuoted = vi.fn();
    render(<BillsMorePanel phone={PHONE} onQuoted={onQuoted} />);
    fireEvent.change(await screen.findByLabelText(/SportyBet user ID/), {
      target: { value: "11110000" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Continue/ }));
    await screen.findByText("TEST CUSTOMER");
    fireEvent.click(screen.getByRole("button", { name: /Review and approve/ }));
    expect(await screen.findByText(/NLB11110000\) is still being confirmed/)).toBeTruthy();
    expect(calls.quote).not.toHaveBeenCalled();
    expect(onQuoted).not.toHaveBeenCalled();
  });

  it("the chat checks frozen and pending again before the sheet's quote opens the PIN", () => {
    const chat = source("src/routes/chat.tsx");
    expect(chat).toMatch(
      /onBillQuoted=\{\(quoted\) => leaveSheets\(\(\) => approveSheetBill\(quoted\)\)\}/,
    );
    const guard = chat.slice(
      chat.indexOf("const approveSheetBill"),
      chat.indexOf("const prepareApproval"),
    );
    expect(guard).toMatch(/FROZEN/);
    expect(guard).toMatch(/blockingPending\(user\.phone\)/);
    expect(guard.indexOf("blockingPending")).toBeLessThan(guard.indexOf("setApproval(quoted)"));
  });
});

describe("app-bills-4: Change network drops the old network's plan and price", () => {
  it("MTN 2GB Monthly → Airtel asks for the Airtel plan", () => {
    const review = startPayment("data", "", "Test", {
      service: "data",
      provider: "MTN",
      destination: "08011110000",
      plan: "MTN 2GB Monthly",
      amount: "1500",
      narration: "",
      planFixed: true,
    });
    expect(review.state?.field).toBe("review");
    const ask = answerPayment(review.state!, "Change network", "Test");
    const next = answerPayment(ask.state!, "Airtel", "Test");
    expect(next.state?.field).toBe("plan");
    expect(next.state?.draft).toMatchObject({ provider: "Airtel", plan: "", amount: "" });
    expect(next.state?.draft.planFixed).toBeFalsy();
    // Typed in one go.
    const typed = answerPayment(review.state!, "Change network to Glo", "Test");
    expect(typed.state?.draft).toMatchObject({ provider: "Glo", plan: "" });
  });

  it("changing the number keeps the plan", () => {
    const review = startPayment("data", "", "Test", {
      service: "data",
      provider: "MTN",
      destination: "08011110000",
      plan: "MTN 2GB Monthly",
      amount: "1500",
      narration: "",
      planFixed: true,
    });
    const ask = answerPayment(review.state!, "Change number", "Test");
    const next = answerPayment(ask.state!, "08022220000", "Test");
    expect(next.state?.draft).toMatchObject({ plan: "MTN 2GB Monthly", amount: "1500" });
  });
});

describe("app-bills-5: 'wrong number' at the review changes the number", () => {
  it("reads the review-time words, not complaints about a past payment", () => {
    for (const t of [
      "wait that's the wrong number",
      "wrong meter number",
      "not that number",
      "change the number",
    ])
      expect(isWrongNumberAtReview(t)).toBe(true);
    for (const t of [
      "I sent money to the wrong account 0801111000",
      "where is my money",
      // Review fix: a complaint about an earlier payment, typed with no digits.
      "I sent money to the wrong account",
      "my airtime went to the wrong number yesterday",
      "e don go wrong number",
    ])
      expect(isWrongNumberAtReview(t)).toBe(false);
    expect(isWrongNumberAtReview("oops I typed the wrong number")).toBe(true);
  });

  it("the chat checks it only at the review and with nothing pending, before the complaint path", () => {
    const chat = source("src/routes/chat.tsx");
    const at = chat.indexOf("isWrongNumberAtReview(t)");
    expect(at).toBeGreaterThan(0);
    expect(chat.slice(at - 120, at)).toMatch(/current\?\.field === "review" && !readPending\(\)/);
    expect(at).toBeLessThan(chat.indexOf("if (isPaymentProblem(t))"));
    expect(chat.slice(at, at + 200)).toMatch(/"Change number"/);
    expect(source("AGENTS.md")).toMatch(/isWrongNumberAtReview/);
  });
});

describe("app-bills-6: the refund card says the money is coming back", () => {
  it("uses the returning money state and its own footer", () => {
    const card = outcomeFailure(
      {
        state: "processing",
        code: "refund_pending",
        message: "We are returning your ₦500.00 — I will confirm here when it is back.",
      },
      "NLB11110000",
      false,
    );
    expect(card.money).toBe("returning");
    const ctx = { say: vi.fn(), open: vi.fn(), post: vi.fn() } as unknown as CardContext;
    render(<FailureCard card={card} ctx={ctx} />);
    expect(screen.getByText(/on its way back to your Nella account/)).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/confirming whether money moved/);
  });

  it("a payment still being confirmed keeps 'checking'", () => {
    const card = outcomeFailure(
      { state: "processing", message: "Still processing." },
      "NLB1",
      false,
    );
    expect(card.money).toBe("checking");
  });
});

describe("app-bills-7: a payment still being confirmed is said after reopening", () => {
  it("posts one unsaved line with the reference and Activity & receipts", () => {
    const chat = source("src/routes/chat.tsx");
    const notice = chat.slice(
      chat.indexOf("let noticed = false"),
      chat.indexOf("const refresh = () =>"),
    );
    expect(notice).toMatch(/readPending\(\)/);
    expect(notice).toMatch(/Ref \$\{record\.reference\}/);
    expect(notice).toMatch(/ephemeral: true/);
    expect(notice).toMatch(/"Activity & receipts"/);
  });
});

describe("app-bills-8 / R2: providers and packages in a sentence, and short disco names", () => {
  const discos = [
    { name: "Abuja Electricity" },
    { name: "Ibadan Electricity" },
    { name: "Ikeja Prepaid" },
    { name: "Ikeja Postpaid" },
    { name: "Eko Electricity" },
    { name: "Port Harcourt Electricity" },
  ];

  it("reads the disco from the sentence", () => {
    const abuja = parsePaymentRequest(
      "electricity",
      "pay 5000 abuja electricity prepaid meter 45011110000",
    );
    expect(abuja).toMatchObject({ plan: "Prepaid", destination: "45011110000", amount: "5000" });
    expect(findBiller(discos, abuja.provider ?? "", abuja.plan)?.name).toBe("Abuja Electricity");
    const ikeja = parsePaymentRequest("electricity", "pay 3000 ikeja prepaid 45011110000");
    expect(findBiller(discos, ikeja.provider ?? "", ikeja.plan)?.name).toBe("Ikeja Prepaid");
    const ikedc = parsePaymentRequest("electricity", "Pay IKEDC prepaid meter 45011110000 5000");
    expect(findBiller(discos, ikedc.provider ?? "", ikedc.plan)?.name).toBe("Ikeja Prepaid");
  });

  it("maps the short names to the live list", () => {
    expect(findBiller(discos, "IKEDC", "Postpaid")?.name).toBe("Ikeja Postpaid");
    expect(findBiller(discos, "aedc")?.name).toBe("Abuja Electricity");
    expect(findBiller(discos, "EKEDC")?.name).toBe("Eko Electricity");
    expect(findBiller(discos, "PHED")?.name).toBe("Port Harcourt Electricity");
    expect(findBiller(discos, "kedco")).toBeNull();
    expect(expandBillerAliases("IKEDC_POST")).toBe("ikeja POST");
    // A live name that is itself a short name is still found as typed.
    expect(findBiller([{ name: "IKEDC" }], "IKEDC")?.name).toBe("IKEDC");
  });

  it("reads the TV package after the provider", () => {
    expect(parsePaymentRequest("cable", "pay dstv compact for 7011110000")).toMatchObject({
      provider: "dstv",
      plan: "compact",
      destination: "7011110000",
    });
    expect(parsePaymentRequest("cable", "renew my gotv max").plan).toBe("max");
    expect(parsePaymentRequest("cable", "dstv compact plus 7011110000").plan).toBe("compact plus");
    expect(parsePaymentRequest("cable", "pay dstv for 7011110000").plan).toBeUndefined();
    const items = [item("DStv Compact", "C", 19_000), item("DStv Compact Plus", "CP", 30_000)];
    expect(
      pickBillItem(items, draft({ service: "cable", provider: "DStv", plan: "compact plus" })),
    ).toEqual({ kind: "item", item: items[1] });
  });

  it("the chat checks a typed provider on the live list before the next step", () => {
    const chat = source("src/routes/chat.tsx");
    expect(chat).toMatch(/const resolveProvider = async/);
    expect(chat).toMatch(/void resolveProvider\(turn, prefix, delay, planLookedUp\)/);
  });
});

describe("app-bills-9: the meter token is shown once, in groups of four", () => {
  it("groups digits for display only", () => {
    expect(groupToken("11112222333344445555")).toBe("1111 2222 3333 4444 5555");
    expect(groupToken("WAEC-PIN")).toBe("WAEC-PIN");
  });

  it("the plain receipt has no second Token row, and Copy copies the raw digits", () => {
    render(
      <MessageContent
        m={{
          id: "m1",
          role: "nella",
          at: Date.now(),
          text: "Here's your receipt.",
          card: {
            kind: "receipt",
            title: "BILL PAYMENT — Ikeja Prepaid",
            amount: 5000,
            rows: [
              ["Status", "BILL_UNKNOWN"],
              ["Service", "Electricity"],
              ["Token", "11112222333344445555"],
            ],
          },
        }}
        account={{ accountNumber: null, bankName: "" }}
        onEditPreview={undefined}
      />,
    );
    expect(screen.getAllByText(/1111 ?2222/)).toHaveLength(1);
    expect(screen.getByText("1111 2222 3333 4444 5555")).toBeTruthy();
    // app-bills-10, app side: a status code reads as words.
    expect(screen.getByText("Being confirmed")).toBeTruthy();
    expect(source("src/components/chat/message-content.tsx")).toMatch(
      /copy\("token", token\.value,/,
    );
  });
});

describe("app-bills-11: the electricity breakdown says Meter type", () => {
  it("labels the meter type and keeps the pencil on it", () => {
    const preview = paymentPreview(
      draft({
        provider: "Ikeja Prepaid",
        destination: "45011110000",
        plan: "Prepaid",
        amount: "5000",
      }),
      "Test",
    );
    expect(preview.rows).toContainEqual(["Meter type", "Prepaid"]);
    expect(preview.rows.map(([k]) => k)).not.toContain("Plan / package");
    const data = paymentPreview(
      { ...draft({ service: "data", provider: "MTN", plan: "MTN 1GB", amount: "500" }) },
      "Test",
    );
    expect(data.rows.map(([k]) => k)).toContain("Plan / package");
    expect(source("src/components/payment-preview-card.tsx")).toMatch(/key === "Meter type"/);
  });
});

describe("app-bills-12: an offline Pidgin wrong-number complaint is a complaint", () => {
  it("is not a new purchase", () => {
    expect(isPaymentProblem("I buy airtime 500 for wrong number abeg")).toBe(true);
    expect(isPaymentProblem("buy airtime 500 for 08011110000")).toBe(false);
    expect(isPaymentProblem("I no get airtime, buy 500 airtime for me")).toBe(false);
  });
});
