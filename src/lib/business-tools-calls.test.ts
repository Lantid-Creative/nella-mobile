import { beforeEach, describe, expect, it, vi } from "vitest";

const calls: Array<[string, unknown]> = [];
vi.mock("./business-api", () => ({
  bizCall: async (fn: string, args?: unknown) => {
    calls.push([fn, args]);
    return fn === "payeesList" ? [] : { id: "b1" };
  },
}));

import { bizTools } from "./business-tools";

describe("saved payees and the period's top customers call the dashboard's own functions", () => {
  beforeEach(() => {
    calls.length = 0;
  });
  it("saves, removes and pays saved payees", async () => {
    await bizTools.payeeSave({
      name: "Ada",
      accountNo: "0123451111",
      bankCode: "058",
      defaultAmountMinor: 0,
    });
    await bizTools.payeeRemove("p1");
    await bizTools.payPayees("Dec", [{ id: "p1", amountMinor: 10_000 }]);
    expect(calls.map((c) => c[0])).toEqual(["payeesSave", "payeesRemove", "payeesPay"]);
    expect(calls[2]![1]).toEqual({ label: "Dec", payees: [{ id: "p1", amountMinor: 10_000 }] });
  });
  it("asks for top customers for the chosen days", async () => {
    await bizTools.topCustomers(7);
    expect(calls).toEqual([["reportsTopCustomers", { days: 7 }]]);
  });
});
