import { describe, expect, it } from "vitest";
import type { MobileBillItem } from "./api";
import type { PaymentDraft } from "./app-provisions";
import { pickBillItem, planChoiceLabel, planTokens } from "./bill-items";

const item = (name: string, amountMinor = 0, fixed = true, code = name): MobileBillItem => ({
  code,
  name,
  amountMinor,
  fixed,
});
const data = (plan: string): PaymentDraft => ({
  service: "data",
  provider: "MTN",
  destination: "08012345678",
  plan,
  amount: "",
  narration: "",
});

const MTN = [
  item("MTN 1GB Daily", 35_000),
  item("MTN 11GB Monthly", 350_000),
  item("MTN 21GB Monthly", 600_000),
  item("MTN 1GB Weekly", 50_000),
  item("MTN 2GB Weekly", 90_000),
];

describe("planTokens", () => {
  it("joins sizes and normalises periods", () => {
    expect(planTokens("MTN 1.5 GB Weekly (7 days)")).toEqual(["mtn", "1.5gb", "weekly", "weekly"]);
  });
});

describe("pickBillItem", () => {
  it("never lets 1GB match 11GB or 21GB", () => {
    const pick = pickBillItem(MTN, data("1GB"));
    expect(pick.kind).toBe("choose");
    if (pick.kind === "choose")
      expect(pick.items.map((i) => i.name)).toEqual(["MTN 1GB Daily", "MTN 1GB Weekly"]);
  });

  it("size and period pick one plan", () => {
    expect(pickBillItem(MTN, data("1gb weekly"))).toEqual({ kind: "item", item: MTN[3] });
    expect(pickBillItem(MTN, data("1GB · 1 day"))).toEqual({ kind: "item", item: MTN[0] });
    expect(pickBillItem(MTN, data("11gb"))).toEqual({ kind: "item", item: MTN[1] });
  });

  it("an exact name wins", () => {
    expect(pickBillItem(MTN, data("MTN 2GB Weekly"))).toEqual({ kind: "item", item: MTN[4] });
  });

  it("no match offers the server's plans instead of guessing", () => {
    const pick = pickBillItem(MTN, data("500MB"));
    expect(pick.kind).toBe("choose");
    if (pick.kind === "choose") expect(pick.items).toHaveLength(MTN.length);
  });

  it("airtime takes the open-amount item", () => {
    const items = [item("MTN VTU", 0, false, "MTN_VTU")];
    expect(pickBillItem(items, { ...data(""), service: "airtime" })).toEqual({
      kind: "item",
      item: items[0],
    });
  });

  it("electricity picks prepaid or postpaid", () => {
    const items = [item("Ikeja Prepaid", 0, false), item("Ikeja Postpaid", 0, false)];
    const draft = { ...data("Postpaid"), service: "electricity" as const };
    expect(pickBillItem(items, draft)).toEqual({ kind: "item", item: items[1] });
  });

  it("labels fixed plans with their price", () => {
    expect(planChoiceLabel(MTN[1]!)).toBe("MTN 11GB Monthly · ₦3,500");
    expect(planChoiceLabel(item("Top up", 0, false))).toBe("Top up");
  });
});
