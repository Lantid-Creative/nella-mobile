import { describe, expect, it } from "vitest";
import {
  batchCanSubmit,
  batchTotals,
  filterInvoices,
  groupDays,
  koboFromCell,
  mayMarkPaid,
  mayRefund,
  payoutsIn,
  prevMonth,
  readPastedLines,
  refundable,
  repeatLines,
  reportCsv,
  toolsFor,
  topCustomers,
  type BizBatch,
  type BizInvoiceRow,
  type BizReport,
} from "./business-tools";

describe("business tools by role (the server's merchant-roles.ts)", () => {
  it("the owner, a manager and the accountant see every tool", () => {
    for (const r of ["Owner", "Manager", "Accountant"] as const)
      expect(toolsFor(r, "both")).toEqual([
        "payroll",
        "expenses",
        "refunds",
        "reports",
        "invoices",
      ]);
  });
  it("a cashier only sees the invoice book", () => {
    expect(toolsFor("Cashier", "both")).toEqual(["invoices"]);
  });
  it("a sales-agent-only business has no account to pay or refund from", () => {
    const t = toolsFor("Owner", "agent");
    expect(t).not.toContain("payroll");
    expect(t).not.toContain("refunds");
    expect(t).toContain("reports");
  });
  it("refunds: owner and manager; marking paid: never a cashier", () => {
    expect(mayRefund("Owner")).toBe(true);
    expect(mayRefund("Manager")).toBe(true);
    expect(mayRefund("Accountant")).toBe(false);
    expect(mayRefund("Cashier")).toBe(false);
    expect(mayMarkPaid("Cashier")).toBe(false);
    expect(mayMarkPaid("Accountant")).toBe(true);
  });
  it("only paid, packed or delivered orders can be refunded", () => {
    expect(refundable({ status: "PAID" })).toBe(true);
    expect(refundable({ status: "DELIVERED" })).toBe(true);
    expect(refundable({ status: "PENDING" })).toBe(false);
    expect(refundable({ status: "CANCELLED" })).toBe(false);
  });
});

describe("payroll lines pasted from a sheet", () => {
  it("reads account, bank, amount, name and skips a header", () => {
    const rows = readPastedLines(
      'account, bank, amount, name\n0123456789, GTBank, "150,000", Ada Obi\n2234567890\tOpay\t80000.50\tBola',
    );
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      account: "0123456789",
      bank: "GTBank",
      amountMinor: 15_000_000,
      note: "Salary - Ada Obi",
      error: "",
    });
    expect(rows[1]!.amountMinor).toBe(8_000_050);
  });
  it("never guesses: a bad line says why", () => {
    const rows = readPastedLines(
      "12345, GTBank, 100\n0123456789, , 100\n0123456789, GTBank, lots\n0123456789, GTBank, 50",
    );
    expect(rows.map((r) => r.error)).toEqual([
      "The account number should be 10 digits",
      "The bank is missing",
      "The amount could not be read",
      "Each payment must be at least ₦100",
    ]);
  });
  it("reads naira amounts", () => {
    expect(koboFromCell("₦250,000")).toBe(25_000_000);
    expect(koboFromCell("1.5")).toBe(150);
    expect(koboFromCell("1.555")).toBeNull();
  });
});

const batch = (over: Partial<BizBatch> = {}): BizBatch => ({
  id: "b1",
  label: "Dec salaries",
  status: "DRAFT",
  totalMinor: 0,
  feeMinor: 0,
  lines: 3,
  createdAt: "2026-12-20T10:00:00Z",
  items: [
    {
      seq: 1,
      account: "0123456789",
      bank: "GTBank",
      name: "ADA OBI",
      amountMinor: 1_000_000,
      feeMinor: 1_075,
      note: "Salary - Ada",
      reference: "r1",
      status: "READY",
      error: null,
    },
    {
      seq: 2,
      account: "2234567890",
      bank: "Opay",
      name: "BOLA",
      amountMinor: 500_000,
      feeMinor: 1_075,
      note: "",
      reference: "r2",
      status: "READY",
      error: null,
    },
    {
      seq: 3,
      account: "12",
      bank: "GTBank",
      name: "",
      amountMinor: 0,
      feeMinor: 0,
      note: "",
      reference: "r3",
      status: "INVALID",
      error: "Account number must be 10 digits",
    },
  ],
  ...over,
});

describe("a checked run", () => {
  it("adds up what the server priced, invalid lines left out", () => {
    expect(batchTotals(batch())).toEqual({
      ready: 2,
      problems: 1,
      totalMinor: 1_500_000,
      feeMinor: 2_150,
    });
  });
  it("can be sent while it has a ready line, or again after held or failed lines", () => {
    expect(batchCanSubmit(batch())).toBe(true);
    expect(batchCanSubmit(batch({ status: "CANCELLED" }))).toBe(false);
    expect(batchCanSubmit(batch({ status: "DONE" }))).toBe(false);
    const done = batch({ status: "DONE" });
    done.items![0]!.status = "FAILED";
    expect(batchCanSubmit(done)).toBe(true);
  });
  it("pays the same people again without the lines that could not be paid", () => {
    const lines = repeatLines(batch({ status: "DONE" }));
    expect(lines).toHaveLength(2);
    expect(lines[1]).toEqual({
      account: "2234567890",
      bank: "Opay",
      amountMinor: 500_000,
      note: "Salary - BOLA",
    });
  });
  it("counts finished runs in the period as payouts", () => {
    const now = Date.parse("2026-12-28T12:00:00Z");
    const list = [
      batch({ status: "DONE", totalMinor: 100, createdAt: "2026-12-27T00:00:00Z" }),
      batch({ status: "DONE", totalMinor: 999, createdAt: "2026-10-01T00:00:00Z" }),
      batch({ status: "CANCELLED", totalMinor: 5, createdAt: "2026-12-27T00:00:00Z" }),
    ];
    expect(payoutsIn(list, 7, now)).toBe(100);
  });
});

const report: BizReport = {
  days: 30,
  revenueMinor: 1_000_000,
  costMinor: 400_000,
  expensesMinor: 100_000,
  profitMinor: 500_000,
  orders: 4,
  expenseCount: 1,
  stockValueMinor: 0,
  deadStockCount: 0,
  deadStockValueMinor: 0,
  buyers: 3,
  repeatBuyers: 1,
  aovMinor: 250_000,
  days_: [
    { day: "2026-12-21", revenueMinor: 100_000, expensesMinor: 0 }, // Monday
    { day: "2026-12-27", revenueMinor: 200_000, expensesMinor: 100_000 }, // Sunday, same week
    { day: "2026-12-28", revenueMinor: 700_000, expensesMinor: 0 }, // next Monday
    { day: "2026-11-30", revenueMinor: 5, expensesMinor: 0 },
  ],
  topProducts: [
    { name: "=Rice, 50kg", qty: 2, revenueMinor: 1_000, costMinor: 500, profitMinor: 500 },
  ],
  channels: [],
};

describe("reports", () => {
  it("groups the server's days by week (from Monday) and month, newest first", () => {
    expect(groupDays(report.days_, "week").map((w) => [w.key, w.revenueMinor])).toEqual([
      ["2026-12-28", 700_000],
      ["2026-12-21", 300_000],
      ["2026-11-30", 5],
    ]);
    expect(groupDays(report.days_, "month").map((m) => m.key)).toEqual(["2026-12", "2026-11"]);
  });
  it("lays the report out as a CSV a spreadsheet will not run as a formula", () => {
    const csv = reportCsv("Ada's Shop", report, [], 250_000);
    expect(csv).toContain("Profit,5000.00");
    expect(csv).toContain("Bulk payouts,2500.00");
    expect(csv).toContain(`"'=Rice, 50kg",2,10.00,5.00`);
  });
  it("top customers by what they spent", () => {
    const c = (id: string, spentMinor: number) => ({
      id,
      name: id,
      phone: id,
      orders: 1,
      spentMinor,
      lastSeen: null,
    });
    expect(topCustomers([c("a", 5), c("b", 0), c("c", 50)]).map((x) => x.id)).toEqual(["c", "a"]);
  });
});

describe("invoices and months", () => {
  const inv = (status: string): BizInvoiceRow => ({
    id: status,
    number: status,
    customer: "",
    phone: "",
    items: [],
    totalMinor: 0,
    amountPaidMinor: 0,
    balanceMinor: 0,
    status,
    dueAt: null,
    createdAt: "",
  });
  it("unpaid means sent, overdue, part paid or not yet sent", () => {
    const all = ["DRAFT", "SENT", "OVERDUE", "PART_PAID", "PAID", "CANCELLED"].map(inv);
    expect(filterInvoices(all, "open").map((i) => i.status)).toEqual([
      "DRAFT",
      "SENT",
      "OVERDUE",
      "PART_PAID",
    ]);
    expect(filterInvoices(all, "PAID")).toHaveLength(1);
    expect(filterInvoices(all, "")).toHaveLength(6);
  });
  it("the month before", () => {
    expect(prevMonth("2026-01")).toBe("2025-12");
    expect(prevMonth("2026-12")).toBe("2026-11");
  });
});
