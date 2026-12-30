// Bills fix round, 30 Dec 2026 (audit: app-bills).
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import type { ExecuteResult, ReceiptPreview } from "@/lib/api";
import {
  executeSafely,
  interpretExecute,
  interpretReceipt,
  readPending,
  blockingPending,
  type ReconcileDeps,
} from "@/lib/payment-reconcile";
import { outcomeFailure } from "@/lib/quick-actions";
import { findBiller, meterTypeIn, receiptToken } from "@/lib/bill-items";
import { networkName, parsePaymentRequest } from "@/lib/payment-request";
import { answerPayment, paymentFromIntent, startPayment } from "@/lib/chat-payments";
import { paymentsPanelFor } from "@/lib/money-requests";

const source = (path: string) => readFileSync(resolve(process.cwd(), path), "utf8");
const no = (over: Partial<ExecuteResult>): ExecuteResult => ({ ok: false, message: "", ...over });

describe("#1 a bill that is not final is never shown as failed", () => {
  beforeEach(() => window.localStorage.clear());

  it("reads the server's new codes (fix/CONTRACT.md)", () => {
    for (const status of ["SWEEP_UNKNOWN", "BILL_UNKNOWN", "PROCESSING", "UNCONFIRMED"]) {
      const out = interpretExecute(
        no({ code: "processing", status, retryable: false, message: "Still processing. Ref X" }),
      );
      expect(out.state).toBe("processing");
    }
    const refund = interpretExecute(
      no({
        code: "refund_pending",
        status: "NEEDS_REFUND",
        retryable: false,
        message: "We are returning your ₦500.00 — I will confirm here when it is back.",
      }),
    );
    expect(refund).toMatchObject({ state: "processing", code: "refund_pending" });
    expect(refund.message).toMatch(/returning your ₦500\.00/);
  });

  it("a repeat of a reference that is being refunded is not 'being confirmed by the bank'", () => {
    const out = interpretExecute(no({ code: "already_processed", status: "NEEDS_REFUND" }));
    expect(out).toMatchObject({ state: "processing", code: "refund_pending" });
    expect(interpretExecute(no({ code: "already_processed", status: "BILL_UNKNOWN" })).state).toBe(
      "processing",
    );
    expect(interpretExecute(no({ code: "already_processed", status: "REFUNDED" })).state).toBe(
      "failed",
    );
  });

  it("reads the wording of a server that sends no code yet", () => {
    const open = [
      "⏳ That purchase is still processing with the biller. Please do not buy it again — I will confirm here, with your token if there is one. Ref NLB1",
      "⏳ That purchase is still processing with the bank. Please do not buy it again — I will confirm here. Ref NLB1",
      'This purchase is already processing or needs review. Please do not retry; reply "support".',
      'I could not safely confirm this purchase state. Please reply "support" before trying again.',
      'The biller confirmed the purchase, but I could not finish recording it. Please reply "support" before retrying.',
    ];
    for (const message of open) {
      const out = interpretExecute(no({ message, retryable: false }));
      expect(out.state, message).toBe("processing");
      // The WhatsApp hourglass is not part of what the app shows.
      expect(out.message.startsWith("⏳")).toBe(false);
    }
    const refund = interpretExecute(
      no({
        retryable: false,
        message:
          "The biller did not recognise that number, so the purchase did not go through. We are returning your ₦500.00 — I will confirm here when it is back.",
      }),
    );
    expect(refund).toMatchObject({ state: "processing", code: "refund_pending" });
  });

  it("still calls a real refusal a failure", () => {
    const failed = [
      no({ message: "Wrong PIN. 2 tries left.", retryable: true, code: "wrong_pin" }),
      no({ message: "Balance changed — you are now short by ₦200.00.", retryable: true }),
      no({
        message:
          "Another payment from your account is still being processed. Please try again in a minute — nothing was taken.",
      }),
      no({
        message:
          "The purchase did not go through and nothing left your account. Please try again shortly.",
      }),
      no({
        message:
          "The biller does not accept that amount, so the purchase did not go through. Try a different amount. Nothing was taken from your account.",
      }),
      no({ message: "That approval expired after 3 minutes.", code: "expired" }),
      no({
        message: "This purchase was already rejected. Start a new purchase if you still want to.",
      }),
    ];
    for (const result of failed)
      expect(interpretExecute(result).state, result.message).toBe("failed");
  });

  it("keeps the record, so a new payment stays blocked and nothing is quoted again", async () => {
    const deps: Partial<ReconcileDeps> = {
      sleep: () => Promise.resolve(),
      now: () => 1_000_000,
      execute: () =>
        Promise.resolve(
          no({
            retryable: false,
            message:
              "⏳ That purchase is still processing with the biller. Please do not buy it again. Ref NLB7",
          }),
        ),
    };
    const out = await executeSafely(
      { kind: "bill", reference: "NLB7", pin: "1234", phone: "2348011110007" },
      { deps },
    );
    expect(out.state).toBe("processing");
    expect(readPending()?.reference).toBe("NLB7");
    expect(blockingPending("2348011110007", 1_000_500)?.reference).toBe("NLB7");
  });

  it("the card says it is being confirmed or returned, and never offers Try again", () => {
    const open = outcomeFailure(
      { state: "processing", message: "Still processing." },
      "NLB7",
      true,
    );
    expect(open.title).toBe("We’re confirming this payment");
    expect(open.money).toBe("checking");
    expect(open.action).toMatchObject({ kind: "open", open: "activity" });
    const refund = outcomeFailure(
      { state: "processing", code: "refund_pending", message: "We are returning your ₦500.00." },
      "NLB7",
      true,
    );
    expect(refund.title).toBe("Your money is being returned");
    expect(refund.money).not.toBe("not_moved");
    expect(refund.action).not.toMatchObject({ kind: "retry" });
  });

  it("the receipt settles a late token as paid and a refund as money back", () => {
    const receipt = (status: string): ReceiptPreview => ({
      title: "BILL PAYMENT",
      amount: 500,
      amountMinor: 50_000,
      rows: [["Status", status]],
    });
    expect(interpretReceipt(receipt("PENDING_TOKEN"))?.state).toBe("done");
    const back = interpretReceipt(receipt("REFUNDED"));
    expect(back?.state).toBe("failed");
    expect(back?.message).toMatch(/money is back/);
    for (const status of ["NEEDS_REFUND", "BILL_UNKNOWN", "SWEEP_UNKNOWN", "PENDING"])
      expect(interpretReceipt(receipt(status)), status).toBeNull();
  });
});

describe("#2 the provider is found on the live biller list", () => {
  const discos = [
    { id: "1", name: "Abuja Electricity" },
    { id: "2", name: "Ibadan Electricity" },
    { id: "3", name: "Ikeja Prepaid" },
    { id: "4", name: "Ikeja Postpaid" },
  ];
  it("'Ikeja Electric' finds the live Ikeja names, by meter type", () => {
    expect(findBiller(discos, "Ikeja Electric", "Prepaid")?.name).toBe("Ikeja Prepaid");
    expect(findBiller(discos, "Ikeja Electric", "postpaid")?.name).toBe("Ikeja Postpaid");
    expect(findBiller(discos, "ikeja", "Postpaid")?.name).toBe("Ikeja Postpaid");
    expect(findBiller(discos, "Ikeja Prepaid")?.name).toBe("Ikeja Prepaid");
    expect(findBiller(discos, "Abuja Electric", "Prepaid")?.name).toBe("Abuja Electricity");
    expect(findBiller(discos, "Ibadan Electric")?.name).toBe("Ibadan Electricity");
  });
  it("a name that is not sold finds nothing (the chat then shows the list)", () => {
    expect(findBiller(discos, "Eko Electric", "Prepaid")).toBeNull();
    expect(findBiller(discos, "electricity")).toBeNull();
    expect(findBiller(discos, "")).toBeNull();
  });
  it("networks and TV still match the server's names", () => {
    const nets = [{ name: "MTN" }, { name: "AIRTEL" }, { name: "GLO" }, { name: "9MOBILE" }];
    expect(findBiller(nets, "Airtel")?.name).toBe("AIRTEL");
    expect(findBiller(nets, "9mobile")?.name).toBe("9MOBILE");
    const tv = [{ name: "DSTV Subscription" }, { name: "GoTV" }, { name: "Startimes" }];
    expect(findBiller(tv, "DStv")?.name).toBe("DSTV Subscription");
    expect(findBiller(tv, "GOtv")?.name).toBe("GoTV");
  });
  it("a provider name that says the meter type answers that question", () => {
    expect(meterTypeIn("Ikeja Prepaid")).toBe("Prepaid");
    expect(meterTypeIn("Ikeja Postpaid")).toBe("Postpaid");
    expect(meterTypeIn("Abuja Electricity")).toBe("");
  });
  it("the chat builds provider chips from the live list and never dead-ends", () => {
    const chat = source("src/routes/chat.tsx");
    expect(chat).toContain("void askProvider(state, turn, prefix);");
    expect(chat).toContain("offerBillers(billers, draft, billerMissing(draft))");
    expect(chat).not.toContain("on the biller list. Pick another provider.");
    expect(chat).not.toContain("That option isn't available right now. Pick another.");
  });
});

describe("#3 #8 #10 the plan step", () => {
  const chat = source("src/routes/chat.tsx");
  it("askPlan checks against the state it was given, not the last render", () => {
    const body = chat.slice(chat.indexOf("const askPlan = async"));
    expect(body.indexOf("paymentRef.current = state;")).toBeGreaterThan(0);
    expect(body.indexOf("paymentRef.current = state;")).toBeLessThan(body.indexOf("think(true);"));
  });
  it("a list that will not load, or is empty, says so and offers a way on", () => {
    expect(chat).toContain('planTrouble(state, "load")');
    expect(chat).toContain('planTrouble(state, "none")');
    expect(chat).toContain('setChatChoices(why === "load" ? ["Try again", change] : [change]);');
    expect(chat).toContain("Nothing has been paid.");
  });
  it("every plan is offered, not the first twelve", () => {
    expect(chat).not.toContain("slice(0, 12)");
  });
  it("a typed plan is looked up before the amount is asked for (#6)", () => {
    expect(chat).toContain("void resolveTypedPlan(state, turn, prefix);");
  });
});

describe("#4 a plan name is not a schedule", () => {
  it("weekly/monthly next to a data plan stays a purchase", () => {
    expect(paymentsPanelFor("5GB weekly")).toBeNull();
    expect(paymentsPanelFor("buy 1.5GB monthly MTN data for 08031111222")).toBeNull();
    expect(paymentsPanelFor("MTN 2GB Monthly plan")).toBeNull();
    expect(paymentsPanelFor("1GB weekly data")).toBeNull();
  });
  it("every / recurring / auto / renew still open Recurring top-ups", () => {
    expect(paymentsPanelFor("top up my MTN ₦1,000 every Monday")).toBe("topups");
    expect(paymentsPanelFor("buy 2GB data every month")).toBe("topups");
    expect(paymentsPanelFor("renew my 2GB data monthly")).toBe("topups");
    expect(paymentsPanelFor("recurring airtime 500")).toBe("topups");
    expect(paymentsPanelFor("auto top-up my data")).toBe("topups");
    expect(paymentsPanelFor("weekly airtime 500 MTN")).toBe("topups");
  });
  it("the plan step never diverts to the top-up screen", () => {
    expect(source("src/routes/chat.tsx")).toContain(
      'if (ownPanel && !(ownPanel === "topups" && current?.field === "plan")) {',
    );
  });
});

describe("#5 a spaced phone number is the phone, never the amount", () => {
  it("reads 0803 111 1222 as the number and 200 as the amount", () => {
    expect(parsePaymentRequest("airtime", "airtime 200 for 0803 111 1222 airtel")).toMatchObject({
      destination: "08031111222",
      amount: "200",
      provider: "Airtel",
    });
    expect(parsePaymentRequest("airtime", "buy 500 mtn airtime for 0803-111-1222")).toMatchObject({
      destination: "08031111222",
      amount: "500",
    });
    expect(parsePaymentRequest("data", "2GB glo data for +234 803 111 1222")).toMatchObject({
      destination: "08031111222",
      plan: "2GB",
    });
  });
  it("a spaced number with no amount leaves the amount empty", () => {
    const details = parsePaymentRequest("airtime", "airtime for 0803 111 1222 airtel");
    expect(details.destination).toBe("08031111222");
    expect(details.amount).toBeUndefined();
  });
  it("goes straight to the review for the right number", () => {
    const turn = startPayment("airtime", "airtime 200 for 0803 111 1222 airtel", "Ada");
    expect(turn.state?.field).toBe("review");
    expect(turn.state?.draft).toMatchObject({ destination: "08031111222", amount: "200" });
  });
});

describe("#11 #12 networks", () => {
  it("etisalat is 9mobile, and names are shown one way", () => {
    expect(networkName("etisalat")).toBe("9mobile");
    expect(networkName("9 mobile")).toBe("9mobile");
    expect(networkName("mtn")).toBe("MTN");
    expect(networkName("vodafone")).toBeNull();
    expect(parsePaymentRequest("airtime", "500 etisalat airtime").provider).toBe("9mobile");
    expect(parsePaymentRequest("data", "glo 1GB").provider).toBe("Glo");
  });
  it("a made-up network is asked again with the real ones, not carried to the PIN", () => {
    const start = startPayment("airtime", "Buy airtime", "Ada").state;
    if (!start) throw new Error("expected a state");
    expect(start.field).toBe("provider");
    const wrong = answerPayment(start, "vodafone", "Ada");
    expect(wrong.state?.field).toBe("provider");
    expect(wrong.state?.draft.provider).toBe("");
    expect(wrong.choices).toEqual(["MTN", "Airtel", "Glo", "9mobile"]);
    const right = answerPayment(start, "etisalat", "Ada");
    expect(right.state?.draft.provider).toBe("9mobile");
    expect(right.state?.field).toBe("destination");
  });
  it("a network the customer did not name is never taken from the server", () => {
    const intent = {
      name: "airtime" as const,
      slots: { network: "mtn", phone: "08031111222", amount: 500 },
      missing: [],
      confidence: 0.9,
    };
    const guessed = paymentFromIntent(intent, "buy 500 airtime for 08031111222", "Ada");
    if (guessed?.kind !== "payment") throw new Error("expected payment");
    expect(guessed.turn.state?.draft.provider).toBe("");
    expect(guessed.turn.state?.field).toBe("provider");
    const named = paymentFromIntent(intent, "buy 500 mtn airtime for 08031111222", "Ada");
    if (named?.kind !== "payment") throw new Error("expected payment");
    expect(named.turn.state?.draft.provider).toBe("MTN");
  });
  it("the meter type is shown one way however it was typed", () => {
    expect(
      parsePaymentRequest("electricity", "5000 abuja electric prepaid meter 45012345678").plan,
    ).toBe("Prepaid");
  });
});

describe("#7 the prepaid token gets a Copy block", () => {
  it("finds the token under the corrected label and the server's current one", () => {
    expect(receiptToken([["Token", "1234-5678-9012-3456-7890"]])).toEqual({
      label: "Meter token",
      value: "1234-5678-9012-3456-7890",
    });
    expect(
      receiptToken([
        ["Service", "electricity"],
        ["Session ID", "1234-5678-9012-3456-7890"],
      ]),
    ).toEqual({ label: "Meter token", value: "1234-5678-9012-3456-7890" });
    expect(receiptToken([["PIN", "123456789012 / SN WRN1"]])?.label).toBe("PIN");
  });
  it("a transfer's bank session is never offered as a token", () => {
    expect(receiptToken([["Session ID", "090110261230123456789012345678"]])).toBeNull();
    expect(
      receiptToken([
        ["Service", "airtime"],
        ["Session ID", "ABC"],
      ]),
    ).toBeNull();
    expect(receiptToken([["Token", " "]])).toBeNull();
  });
  it("the plain receipt and the picture both show it", () => {
    const view = source("src/components/chat/message-content.tsx");
    expect(view).toContain("const token = receiptToken(card.rows);");
    expect(view).toContain("tokenLabel={token?.label}");
    expect(view).toContain('{copied === "token" ? "Copied" : "Copy"}');
  });
});

describe("#13 the PIN sheet shows where a bill goes", () => {
  it("lists the meter address and the betting or internet ID", () => {
    const sheet = source("src/components/payment-approval.tsx");
    expect(sheet).toContain('"Address",');
    expect(sheet).toContain("DETAIL_ROWS.includes(key) || BILL_ID_ROW.test(key)");
    expect(sheet).toContain('row("Address"),');
  });
});
