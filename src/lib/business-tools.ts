// More of Nella for Business in the app (28 Dec 2026): bulk payouts and
// payroll, expenses, refunds, reports and the invoice book.
//
// Every call is the web dashboard's own function on /api/merchant/call
// (bizCall), so the server decides the money: it checks each payout line and
// prices its fee, counts what is still refundable under a lock on the order,
// adds up the reports. Nothing leaves the business account until the owner
// approves it with their PIN ("Waiting for your PIN"), and the second-approver
// rule (approvalPolicy) still applies. The helpers below only read what a
// person typed and lay out what the server sent.
import { bizCall, type BizProducts, type BizRole } from "./business-api";

// ----------------------------------------------------------------- shapes --

export interface BizBatchLine {
  seq: number;
  account: string;
  bank: string;
  name: string;
  amountMinor: number;
  feeMinor: number;
  note: string;
  reference: string;
  /** READY, INVALID, SENT, FAILED, HELD, UNKNOWN… */
  status: string;
  error: string | null;
}
export interface BizBatch {
  id: string;
  label: string;
  /** DRAFT, AWAITING_APPROVAL, RUNNING, DONE, CANCELLED… */
  status: string;
  totalMinor: number;
  feeMinor: number;
  lines: number;
  createdAt: string;
  items?: BizBatchLine[];
  /** Lines of a finished run that were not paid (newer servers, on the list too). */
  notPaid?: number;
  /**
   * What the run really paid: its paid lines (newer servers). totalMinor is
   * what the latest approval asked for, which shrinks to the re-sent lines.
   */
  paidMinor?: number;
}

/** What a run paid, for its list row and Reports: the server's paid total, else the asked-for total. */
export function batchPaidMinor(b: BizBatch): number {
  if (typeof b.paidMinor === "number" && Number.isFinite(b.paidMinor)) return b.paidMinor;
  return Number(b.totalMinor) || 0;
}
export interface BizBatchSubmit {
  approvalRef: string;
  message: string;
}
export interface BizSecondApproval {
  reference: string;
  amountMinor: number;
  feeMinor: number;
  to: string;
  startedBy: string;
  createdAt: string;
  expiresAt: string;
}
export interface BizExpense {
  id: string;
  spentOn: string;
  category: string;
  description: string;
  vendor: string;
  amountMinor: number;
  method: string;
  byRole: string;
  createdAt: string;
  hasReceipt?: boolean;
}
export interface BizExpenseSummary {
  totalMinor: number;
  count: number;
  byCategory: Array<{ category: string; totalMinor: number; count: number }>;
}
export interface BizRefund {
  id: string;
  code: string;
  amountMinor: number;
  toAccount: string;
  toBank: string;
  toName: string | null;
  reason: string;
  reference: string | null;
  /** AWAITING_APPROVAL, REFUNDED, FAILED */
  status: string;
  failure: string | null;
  byRole: string;
  createdAt: string;
  settledAt: string | null;
}
export interface BizRefundStarted {
  id: string;
  reference: string;
  status: string;
  amountMinor: number;
  toName: string;
  code: string;
  message: string;
}
export interface BizReport {
  days: number;
  revenueMinor: number;
  costMinor: number;
  expensesMinor: number;
  profitMinor: number;
  orders: number;
  expenseCount: number;
  stockValueMinor: number;
  deadStockCount: number;
  deadStockValueMinor: number;
  buyers: number;
  repeatBuyers: number;
  aovMinor: number;
  days_: Array<{ day: string; revenueMinor: number; expensesMinor: number }>;
  topProducts: Array<{
    name: string;
    qty: number;
    revenueMinor: number;
    costMinor: number;
    profitMinor: number;
  }>;
  channels: Array<{ channel: string; orders: number; revenueMinor: number }>;
}
export interface BizCustomer {
  id: string;
  name: string;
  phone: string;
  orders: number;
  spentMinor: number;
  lastSeen: string | null;
}
export interface BizInvoiceRow {
  id: string;
  number: string;
  customer: string;
  phone: string;
  items: Array<{ name: string; qty: number; priceMinor: number }>;
  totalMinor: number;
  amountPaidMinor: number;
  balanceMinor: number;
  /** DRAFT, SENT, OVERDUE, PART_PAID, PAID, CANCELLED */
  status: string;
  kind?: string;
  dueAt: string | null;
  createdAt: string;
}
export interface BizPayee {
  id: string;
  name: string;
  accountNo: string;
  bankCode: string;
  bankName: string;
  /** The name the bank confirmed for the account. */
  accountName: string;
  verifiedAt: string | null;
  defaultAmountMinor: number;
  note: string;
}
export interface BizStatementTotals {
  accountNo: string | null;
  from: string;
  to: string;
  inMinor: number;
  outMinor: number;
  openingMinor: number;
  closingMinor: number;
}
export interface BizPdf {
  filename: string;
  base64: string;
}

// ------------------------------------------------------------------ calls --

export const bizTools = {
  // Bulk payouts and payroll.
  batches: () => bizCall<BizBatch[]>("batchesList"),
  batch: (id: string) => bizCall<BizBatch>("batchGet", { id }),
  /** The server checks every line (account name, bank, ₦100 at least) and prices its fee. */
  batchCreate: (label: string, lines: PayLineInput[]) =>
    bizCall<BizBatch>("batchCreate", { label, lines }),
  /** Sends it to the owner: it waits under "Waiting for your PIN". */
  batchSubmit: (id: string) => bizCall<BizBatchSubmit>("batchSubmit", { id }),
  batchCancel: (id: string) => bizCall<{ ok: boolean }>("batchCancel", { id }),
  bankSlow: () => bizCall<{ slow: boolean }>("bankStatus"),
  // The second approver (maker-checker): a manager or accountant the owner named.
  secondApprovals: () => bizCall<BizSecondApproval[]>("secondApprovalsList"),
  secondApprovalDecide: (reference: string, approve: boolean) =>
    bizCall<{ message: string }>("secondApprovalsDecide", { reference, approve }),
  // Expenses.
  expenses: (month = "") => bizCall<BizExpense[]>("expensesList", month ? { month } : {}),
  expensesSummary: (month = "") =>
    bizCall<BizExpenseSummary>("expensesSummary", month ? { month } : {}),
  expenseCreate: (e: {
    amountMinor: number;
    category: string;
    description: string;
    vendor?: string;
    method: string;
    spentOn?: string;
    receipt?: string;
  }) => bizCall<BizExpense>("expensesCreate", e),
  expenseDelete: (id: string) => bizCall<{ deleted: boolean }>("expensesDelete", { id }),
  expenseReceipt: (id: string) =>
    bizCall<{ id: string; dataUrl: string }>("expensesReceipt", { id }),
  // Refunds: the same locked count as the web, then the owner's PIN.
  refunds: () => bizCall<BizRefund[]>("refundsList"),
  refund: (r: {
    orderId?: string;
    invoiceId?: string;
    amountMinor: number;
    toAccount: string;
    toBank: string;
    reason: string;
  }) => bizCall<BizRefundStarted>("refundsCreate", r),
  // Reports and statements.
  report: (days: number) => bizCall<BizReport>("reportsSummary", { days }),
  customers: () => bizCall<BizCustomer[]>("customersList"),
  /** Who paid most in the last `days` days (paid orders and paid invoices in the period). */
  topCustomers: (days: number) => bizCall<BizCustomer[]>("reportsTopCustomers", { days }),
  statement: (from: string, to: string) =>
    bizCall<BizStatementTotals>("statementGet", { from, to, page: 1 }),
  statementPdf: (from: string, to: string) => bizCall<BizPdf>("statementPdf", { from, to }),
  // The invoice book.
  invoices: () => bizCall<BizInvoiceRow[]>("invoicesList"),
  invoiceSend: (id: string) => bizCall<{ status: string }>("invoicesSend", { id }),
  invoicePaid: (id: string) => bizCall<BizInvoiceRow>("invoicesPaid", { id }),
  // Saved payroll payees: each checked with the bank once when saved (payroll-payees.ts).
  payees: () => bizCall<BizPayee[]>("payeesList"),
  payeeSave: (p: {
    id?: string;
    name: string;
    accountNo: string;
    bankCode: string;
    defaultAmountMinor: number;
  }) => bizCall<BizPayee>("payeesSave", p),
  payeeRemove: (id: string) => bizCall<{ ok: boolean }>("payeesRemove", { id }),
  /** A run from the chosen payees, each at the amount given; it still waits for the owner's PIN. */
  payPayees: (label: string, payees: Array<{ id: string; amountMinor: number }>) =>
    bizCall<BizBatch>("payeesPay", { label, payees }),
};

// ------------------------------------------------------------------ roles --
// The same table as the server's merchant-roles.ts, for the buttons only: the
// server refuses anything a role is not given there.

export type BizTool = "payroll" | "expenses" | "refunds" | "reports" | "invoices";

/** Which business tools a role sees. A sales-agent-only business has no bank account to pay from. */
export function toolsFor(role: BizRole, products?: BizProducts | string): BizTool[] {
  const books = role === "Owner" || role === "Manager" || role === "Accountant";
  const bank = products !== "agent";
  const out: BizTool[] = [];
  if (books && bank) out.push("payroll");
  if (books) out.push("expenses");
  if (books && bank) out.push("refunds");
  if (books) out.push("reports");
  out.push("invoices");
  return out;
}

/** Starting a refund: the owner or a manager (refundsCreate). */
export const mayRefund = (role: BizRole) => role === "Owner" || role === "Manager";
/** Recording an invoice as paid by hand: not a cashier (invoicesPaid). */
export const mayMarkPaid = (role: BizRole) => role !== "Cashier";

// ------------------------------------------------------------ payroll text --

export interface PayLineInput {
  account: string;
  bank: string;
  amountMinor: number;
  note: string;
}
export interface PastedLine extends PayLineInput {
  line: number;
  name: string;
  error: string;
}

/** ₦250,000 / 250 000 / 250000.00 → kobo; null when it is not an amount. */
export function koboFromCell(raw: string): number | null {
  const clean = String(raw ?? "").replace(/[₦,\s]/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(clean)) return null;
  return Math.round(Number(clean) * 100);
}

function cells(row: string): string[] {
  const sep = row.includes("\t") ? "\t" : ",";
  const out: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < row.length; i += 1) {
    const ch = row[i];
    if (quoted) {
      if (ch === '"' && row[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === sep) {
      out.push(cell);
      cell = "";
    } else cell += ch;
  }
  out.push(cell);
  return out.map((c) => c.trim());
}

/**
 * Lines pasted from a salary sheet: "account, bank, amount, name" (the order
 * the website's payroll reads without a header). A header row is skipped.
 * Nothing is guessed: a line that cannot be read says why, and the server
 * checks every line again before the owner sees a total.
 */
export function readPastedLines(raw: string): PastedLine[] {
  const rows: PastedLine[] = [];
  String(raw ?? "")
    .split(/\r?\n/)
    .forEach((text, i) => {
      if (!text.trim() || text.trim().startsWith("#")) return;
      const c = cells(text);
      const account = (c[0] ?? "").replace(/\D/g, "");
      if (i === 0 && !account && /account|acct|nuban/i.test(text)) return;
      const bank = c[1] ?? "";
      const amountMinor = koboFromCell(c[2] ?? "");
      const name = c[3] ?? "";
      let error = "";
      if (!/^\d{10}$/.test(account)) error = "The account number should be 10 digits";
      else if (!bank) error = "The bank is missing";
      else if (amountMinor === null) error = "The amount could not be read";
      else if (amountMinor < 10_000) error = "Each payment must be at least ₦100";
      rows.push({
        line: i + 1,
        account,
        bank,
        amountMinor: amountMinor ?? 0,
        name,
        note: name ? `Salary - ${name}`.slice(0, 60) : "Salary",
        error,
      });
    });
  return rows;
}

/**
 * The lines of an earlier run, to pay the same people again (invalid lines
 * are left out). Offered only once every line has settled (canRepeat).
 */
export function repeatLines(batch: BizBatch): PayLineInput[] {
  return (batch.items || [])
    .filter((l) => l.status !== "INVALID" && /^\d{10}$/.test(l.account))
    .map((l) => ({
      account: l.account,
      bank: l.bank,
      amountMinor: l.amountMinor,
      note: (l.note || (l.name ? `Salary - ${l.name}` : "Salary")).slice(0, 60),
    }));
}

/** What the server's checked lines add up to (it already priced each fee). */
export function batchTotals(b: BizBatch): {
  ready: number;
  problems: number;
  totalMinor: number;
  feeMinor: number;
} {
  let ready = 0;
  let problems = 0;
  let totalMinor = 0;
  let feeMinor = 0;
  for (const l of b.items || []) {
    if (l.status === "READY") {
      ready += 1;
      totalMinor += l.amountMinor;
      feeMinor += l.feeMinor;
    } else if (l.status === "INVALID") problems += 1;
  }
  return { ready, problems, totalMinor, feeMinor };
}

/**
 * Can this batch go to the owner (again)? Not while it is already waiting for
 * the PIN: every "send" makes another approval for the same run, so a waiting
 * run offers "Approve now" instead (batchAwaitingPin).
 */
export function batchCanSubmit(b: BizBatch): boolean {
  const items = b.items || [];
  if (b.status === "DRAFT") return items.some((l) => l.status === "READY");
  return b.status === "DONE" && items.some((l) => l.status === "HELD" || l.status === "FAILED");
}

/** Sent to the owner and not yet approved. */
export const batchAwaitingPin = (b: BizBatch) => b.status === "AWAITING_APPROVAL";

export interface BatchOutcome {
  paid: number;
  paidMinor: number;
  /** Fees on the paid lines. */
  paidFeeMinor: number;
  failed: number;
  held: number;
  /** The bank has not said yet. */
  checking: number;
  /** Being sent now. */
  paying: number;
  /** Held and failed lines together: what "approve again" would ask for at most. */
  notPaid: number;
  notPaidMinor: number;
}

/** A run that has started (or finished), counted by what happened to each line. */
export function batchOutcome(b: BizBatch): BatchOutcome {
  const o: BatchOutcome = {
    paid: 0,
    paidMinor: 0,
    paidFeeMinor: 0,
    failed: 0,
    held: 0,
    checking: 0,
    paying: 0,
    notPaid: 0,
    notPaidMinor: 0,
  };
  for (const l of b.items || []) {
    const amount = Number(l.amountMinor) || 0;
    if (l.status === "SENT") {
      o.paid += 1;
      o.paidMinor += amount;
      o.paidFeeMinor += Number(l.feeMinor) || 0;
    } else if (l.status === "FAILED" || l.status === "HELD") {
      if (l.status === "FAILED") o.failed += 1;
      else o.held += 1;
      o.notPaid += 1;
      o.notPaidMinor += amount;
    } else if (l.status === "UNKNOWN") o.checking += 1;
    else if (l.status === "PENDING" || l.status === "SENDING") o.paying += 1;
  }
  return o;
}

/** True once money has started to move for a run (its lines are no longer just "ready"). */
export const batchStarted = (b: BizBatch) => b.status === "RUNNING" || b.status === "DONE";

/** "1 paid · 1 failed · 1 held for safety · 1 checking with the bank". */
export function batchOutcomeWords(o: BatchOutcome): string {
  const parts: string[] = [];
  if (o.paid) parts.push(`${o.paid} paid`);
  if (o.paying) parts.push(`${o.paying} being paid`);
  if (o.failed) parts.push(`${o.failed} failed`);
  if (o.held) parts.push(`${o.held} held for safety`);
  if (o.checking) parts.push(`${o.checking} checking with the bank`);
  return parts.join(" · ");
}

/**
 * The status on a run's row in the list. The list carries no lines, so a
 * finished run only says "Finished" there unless its lines are known.
 */
export function batchRowWords(b: BizBatch): string {
  if (b.status !== "DONE") return batchStatusWords(b.status);
  let open = 0;
  if (b.items) {
    const o = batchOutcome(b);
    open = o.notPaid + o.checking;
  } else if (typeof b.notPaid === "number" && b.notPaid > 0) open = Math.round(b.notPaid);
  return open ? `Finished, ${open} not paid` : "Finished";
}

// ---------------------------------------------------------------- reports --

export type ReportGroup = "day" | "week" | "month";

/** Monday of the ISO week of a YYYY-MM-DD day. */
function weekOf(day: string): string {
  const d = new Date(`${day}T00:00:00Z`);
  const back = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - back);
  return d.toISOString().slice(0, 10);
}

/** The server's per-day sales and spend, by day, week (from Monday) or month. Newest first. */
export function groupDays(
  days: BizReport["days_"],
  by: ReportGroup,
): Array<{ key: string; revenueMinor: number; expensesMinor: number }> {
  const m = new Map<string, { revenueMinor: number; expensesMinor: number }>();
  for (const d of days) {
    const key = by === "day" ? d.day : by === "week" ? weekOf(d.day) : d.day.slice(0, 7);
    const cur = m.get(key) ?? { revenueMinor: 0, expensesMinor: 0 };
    cur.revenueMinor += Number(d.revenueMinor) || 0;
    cur.expensesMinor += Number(d.expensesMinor) || 0;
    m.set(key, cur);
  }
  return [...m.entries()].sort((a, b) => (a[0] < b[0] ? 1 : -1)).map(([key, v]) => ({ key, ...v }));
}

const csvCell = (v: unknown): string => {
  const s = String(v ?? "");
  // A cell a spreadsheet would run as a formula is written as text.
  const safe = /^[=+\-@]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s) ? `'${s}` : s;
  return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};
const money = (minor: number) => ((Number(minor) || 0) / 100).toFixed(2);

/** The report as a CSV to share (naira with two decimals; the server's numbers, laid out). */
export function reportCsv(
  businessName: string,
  r: BizReport,
  topCustomers: BizCustomer[] = [],
  payoutsMinor = 0,
): string {
  const rows: unknown[][] = [
    [`${businessName} report`, `last ${r.days} days`],
    [],
    ["Sales", money(r.revenueMinor)],
    ["Cost of goods", money(r.costMinor)],
    ["Expenses", money(r.expensesMinor)],
    ["Profit", money(r.profitMinor)],
    ["Orders", r.orders],
    ["Average order", money(r.aovMinor)],
    ["Bulk payouts", money(payoutsMinor)],
    [],
    ["Day", "Sales", "Expenses"],
    ...[...r.days_]
      .sort((a, b) => (a.day < b.day ? -1 : 1))
      .map((d) => [d.day, money(d.revenueMinor), money(d.expensesMinor)]),
    [],
    ["Top products", "Qty", "Sales", "Profit"],
    ...r.topProducts.map((p) => [p.name, p.qty, money(p.revenueMinor), money(p.profitMinor)]),
  ];
  if (topCustomers.length) {
    rows.push([], ["Top customers", "Orders", "Spent"]);
    for (const c of topCustomers) rows.push([c.name || c.phone, c.orders, money(c.spentMinor)]);
  }
  return rows.map((row) => row.map(csvCell).join(",")).join("\n") + "\n";
}

/** The customers who spent most (all time, as the customer list counts them). */
export function topCustomers(list: BizCustomer[], n = 5): BizCustomer[] {
  return [...list]
    .filter((c) => (Number(c.spentMinor) || 0) > 0)
    .sort((a, b) => Number(b.spentMinor) - Number(a.spentMinor))
    .slice(0, n);
}

/** Bulk payouts that ran in the last `days` days (what left in salaries and supplier runs). */
export function payoutsIn(batches: BizBatch[], days: number, now = Date.now()): number {
  const since = now - days * 86_400_000;
  return batches
    .filter((b) => b.status === "DONE" && new Date(b.createdAt).getTime() >= since)
    .reduce((s, b) => s + batchPaidMinor(b), 0);
}

// --------------------------------------------------------------- invoices --

export type InvoiceFilter = "" | "open" | "OVERDUE" | "PAID" | "DRAFT";

export function filterInvoices(list: BizInvoiceRow[], f: InvoiceFilter): BizInvoiceRow[] {
  if (!f) return list;
  if (f === "open")
    return list.filter((i) => ["SENT", "OVERDUE", "PART_PAID", "DRAFT"].includes(i.status));
  return list.filter((i) => i.status === f);
}

const INVOICE_WORDS: Record<string, string> = {
  DRAFT: "Not sent",
  SENT: "Sent",
  OVERDUE: "Overdue",
  PART_PAID: "Part paid",
  PAID: "Paid",
  CANCELLED: "Cancelled",
};
export const invoiceStatusWords = (s: string) => INVOICE_WORDS[s] ?? s;

const REFUND_WORDS: Record<string, string> = {
  AWAITING_APPROVAL: "Waiting for the owner’s PIN",
  REFUNDED: "Refunded",
  FAILED: "Did not go through",
};
export const refundStatusWords = (s: string) => REFUND_WORDS[s] ?? s;

const BATCH_WORDS: Record<string, string> = {
  DRAFT: "Checked, not sent",
  AWAITING_APPROVAL: "Waiting for the owner’s PIN",
  RUNNING: "Paying",
  DONE: "Finished",
  CANCELLED: "Cancelled",
  READY: "Ready",
  INVALID: "Cannot be paid",
  SENT: "Paid",
  FAILED: "Failed",
  HELD: "Held for safety",
  UNKNOWN: "Checking with the bank",
  PENDING: "Paying",
  SENDING: "Paying",
};
export const batchStatusWords = (s: string) =>
  BATCH_WORDS[s] ?? s.charAt(0) + s.slice(1).toLowerCase().replace(/_/g, " ");

/** "2026-12" for a Date (Lagos time), the month the expenses page shows. */
export function lagosMonth(d = new Date()): string {
  const t = new Date(d.getTime() + 60 * 60_000);
  return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, "0")}`;
}
/** The month before "2026-12". */
export function prevMonth(m: string): string {
  const [y, mo] = m.split("-").map(Number) as [number, number];
  return mo === 1 ? `${y - 1}-12` : `${y}-${String(mo - 1).padStart(2, "0")}`;
}
export function monthWords(m: string): string {
  const [y, mo] = m.split("-").map(Number) as [number, number];
  return new Date(Date.UTC(y, mo - 1, 1)).toLocaleDateString("en-GB", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

/** An order the server would refund (paid, packed or delivered: merchant-refunds.ts). */
export const refundable = (o: { status: string }) =>
  o.status === "PAID" || o.status === "FULFILLED" || o.status === "DELIVERED";
