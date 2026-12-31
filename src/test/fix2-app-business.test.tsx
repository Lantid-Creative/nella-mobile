// Fix round 2, area app-business (audit 2, 30 Dec 2026). The app side of:
//   1   an unknown bank answer is "Still being sent", never a red "Not approved"
//   2   a linked business's owner seat is told where its approvals wait (no "approve it here")
//   3   a waiting run with no live approval offers "Send for approval again"
//   4   "Pay the same people again" only once every line has settled
//   5   Today keeps its approvals and gets Try again when the overview fails
//   6   one failed business load has Try again (and one more try by itself)
//   7   switching sides replaces history (back leaves the app)
//   8   a plan payment to Nella names no bank
//   11  the saved-person sheet: one save per tap sequence, a tap outside keeps what was typed
//   12  a failed last sign-in step empties the confirm boxes
//   13  an unsent invoice's details are locked; "Change details" cancels it first
//   14  a run's row and Reports use what it really paid
//   15  the resend timer reads 1:00, not 0:60
//   16  "Approve now" on the withdrawal and refund results
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { readFileSync } from "node:fs";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const apiRequest = vi.fn();
vi.mock("@/lib/api", async (orig) => ({
  ...(await orig<typeof import("@/lib/api")>()),
  apiRequest: (...args: unknown[]) => apiRequest(...args),
}));
const bizMock = vi.hoisted(() => ({
  create: vi.fn(),
  send: vi.fn(),
  cancel: vi.fn(),
}));
vi.mock("@/lib/business-api", async (orig) => {
  const real = await orig<typeof import("@/lib/business-api")>();
  return {
    ...real,
    biz: {
      ...real.biz,
      createPaymentInvoice: (...a: unknown[]) => bizMock.create(...a),
      sendInvoice: (...a: unknown[]) => bizMock.send(...a),
      cancelInvoice: (...a: unknown[]) => bizMock.cancel(...a),
    },
  };
});

const { ApiError } = await import("@/lib/api");
const { BusinessSignedOut } = await import("@/lib/business-api");
const {
  ApproveNow,
  ApprovePinSheet,
  Approvals,
  LinkedOwnerContext,
  RequestPaymentSheet,
  approvalPayeeWords,
  approveAnswer,
  linkedApprovalWords,
} = await import("@/components/business/business-money");
const { canRepeat } = await import("@/components/business/business-tools");
const { batchPaidMinor, payoutsIn } = await import("@/lib/business-tools");
const { meRetry } = await import("@/components/business/business-workspace");
const { linkedOwnerPhone } = await import("@/components/business/business-gate");
const { countdownWords, bankErrorView } = await import("@/lib/business-setup");

type BizApproval = import("@/lib/business-api").BizApproval;
type BizBatch = import("@/lib/business-tools").BizBatch;

const src = (p: string) => readFileSync(p, "utf8");
const approval = (over: Partial<BizApproval> = {}): BizApproval => ({
  reference: "NLAPPROVE2",
  business: "Mama Put",
  amountMinor: 5_000_000,
  feeMinor: 0,
  toName: "CHIDI OKONKWO",
  toBank: "GTBank",
  toAccountLast4: "6789",
  bulk: false,
  note: "",
  startedBy: "",
  ...over,
});
const withClient = (ui: ReactNode) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={client}>{ui}</QueryClientProvider>;
};
const typePin = (value: string) =>
  fireEvent.change(screen.getByLabelText("Your 4-digit Nella PIN"), { target: { value } });
const line = (status: string, amountMinor = 100_000) => ({
  seq: Math.random(),
  account: "0111110000",
  bank: "GTBank",
  name: "ADA OBI",
  amountMinor,
  feeMinor: 0,
  note: "",
  reference: "NL1",
  status,
  error: null,
});
const run = (status: string, lines: string[], over: Partial<BizBatch> = {}): BizBatch =>
  ({
    id: "b1",
    label: "December salaries",
    status,
    totalMinor: 300_000,
    feeMinor: 0,
    lines: lines.length,
    createdAt: new Date().toISOString(),
    items: lines.map((s) => line(s)),
    ...over,
  }) as BizBatch;

/** A run as the list sends it: no lines. */
const listRow = (over: Partial<BizBatch>): BizBatch => {
  const { items: _items, ...row } = run("DONE", [], over);
  return row;
};

beforeEach(() => {
  apiRequest.mockReset();
  bizMock.create.mockReset();
  bizMock.send.mockReset();
  bizMock.cancel.mockReset();
});

describe("an approve answer (app-business-1)", () => {
  it("unconfirmed and a lost claim are settled, a clear refusal stays a refusal", () => {
    expect(approveAnswer({ ok: false, code: "unconfirmed", message: "x" })).toEqual({
      kind: "settle",
    });
    // Lost the claim: another phone is sending it (RUNNING), or it went (APPROVED).
    for (const status of ["RUNNING", "APPROVED"])
      expect(approveAnswer({ ok: false, code: "no_pending", status, message: "x" })).toEqual({
        kind: "settle",
      });
    for (const status of ["FAILED", "CANCELLED", "EXPIRED", undefined])
      expect(
        approveAnswer({
          ok: false,
          code: "no_pending",
          ...(status ? { status } : {}),
          message: "No",
        }),
      ).toEqual({ kind: "refused", message: "No" });
    expect(approveAnswer({ ok: false, retryable: true, message: "Wrong PIN." })).toEqual({
      kind: "retry",
      message: "Wrong PIN.",
    });
    expect(approveAnswer({ ok: false, message: "That business account is not yours." })).toEqual({
      kind: "refused",
      message: "That business account is not yours.",
    });
  });

  it("the PIN sheet says 'Still being sent', not 'Not approved', for an unconfirmed answer", async () => {
    apiRequest.mockImplementation(async (path: string) => {
      if (path.endsWith("/business/approve"))
        return {
          ok: false,
          code: "unconfirmed",
          retryable: false,
          message: "We could not confirm",
        };
      if (path.endsWith("/business/approval-status")) return { ok: true, status: "RUNNING" };
      throw new Error(`unexpected ${path}`);
    });
    render(withClient(<ApprovePinSheet approval={approval()} onDone={() => {}} />));
    typePin("1234");
    expect(await screen.findByText("Still being sent")).toBeInTheDocument();
    expect(screen.queryByText("Not approved")).toBeNull();
    expect(screen.getByRole("button", { name: "Check again" })).toBeInTheDocument();
  });

  it("an unconfirmed answer that has since gone through says Done", async () => {
    apiRequest.mockImplementation(async (path: string) =>
      path.endsWith("/business/approve")
        ? { ok: false, code: "unconfirmed", message: "x" }
        : { ok: true, status: "APPROVED" },
    );
    render(withClient(<ApprovePinSheet approval={approval()} onDone={() => {}} />));
    typePin("1234");
    expect(await screen.findByText("Done")).toBeInTheDocument();
  });
});

describe("a linked business's owner seat (app-business-2)", () => {
  it("names the number its approvals wait for, never WhatsApp, and lists nothing here", async () => {
    render(
      withClient(
        <LinkedOwnerContext.Provider value="2348011110000">
          <Approvals businessId="biz1" />
        </LinkedOwnerContext.Provider>,
      ),
    );
    const note = screen.getByRole("status");
    expect(note).toHaveTextContent("the number ending 0000");
    expect(note.textContent).not.toMatch(/whatsapp/i);
    expect(apiRequest).not.toHaveBeenCalled();
  });
  it("the gate marks only a linked Owner seat", () => {
    const open = {
      token: "t",
      expiresAt: 0,
      business: { id: "b1", name: "B" },
      role: "Owner" as const,
    };
    const home = (seat: Record<string, unknown>) =>
      ({ seats: [{ businessId: "b1", name: "B", role: "Owner", ...seat }] }) as never;
    expect(linkedOwnerPhone(home({ linked: true, phone: "2348011110000" }), open)).toBe(
      "2348011110000",
    );
    expect(linkedOwnerPhone(home({ linked: false, phone: "2348011110000" }), open)).toBeNull();
    expect(
      linkedOwnerPhone(home({ linked: true, phone: "2348011110000", role: "Manager" }), open),
    ).toBeNull();
    expect(linkedApprovalWords("08011110000")).toMatch(/ending 0000\. Sign in to Nella/);
  });
});

describe("payroll runs (app-business-3, 4, 14)", () => {
  it("a waiting run with no live approval offers 'Send for approval again'", () => {
    const s = src("src/components/business/business-tools.tsx");
    expect(s).toMatch(/approvals\.isSuccess \? \(/);
    expect(s).toMatch(/Send for approval again/);
    expect(s).toMatch(/It was turned down or ran out of time, or your second approver/);
  });
  it("'Pay the same people again' waits until every line has settled", () => {
    expect(canRepeat(run("DONE", ["SENT", "FAILED", "HELD", "UNKNOWN"]))).toBe(false);
    expect(canRepeat(run("DONE", ["SENT", "UNKNOWN"]))).toBe(false);
    expect(canRepeat(run("DONE", ["SENT", "SENT", "INVALID"]))).toBe(true);
    expect(canRepeat(run("CANCELLED", ["READY"]))).toBe(true);
    expect(canRepeat(run("RUNNING", ["SENT"]))).toBe(false);
  });
  it("a run's row and Reports use what it paid, not what its last approval asked for", () => {
    const resent = listRow({ totalMinor: 50_000, paidMinor: 250_000 });
    expect(batchPaidMinor(resent)).toBe(250_000);
    expect(payoutsIn([resent], 30)).toBe(250_000);
    // An older server without paidMinor: as before.
    expect(batchPaidMinor(listRow({ totalMinor: 80_000 }))).toBe(80_000);
  });
});

describe("Today and the business load (app-business-5, 6)", () => {
  it("one more try for a failed load, never for a signed-out session", () => {
    expect(meRetry(0, new Error("network"))).toBe(true);
    expect(meRetry(1, new Error("network"))).toBe(false);
    expect(meRetry(0, new BusinessSignedOut("gone"))).toBe(false);
  });
  it("Today keeps its approvals above a failed overview, with Try again", () => {
    const s = src("src/components/business/business-workspace.tsx");
    expect(s).not.toMatch(/if \(q\.error\) return <BizError/);
    expect(s).toMatch(/queryFn: biz\.overview,[\s\S]{0,160}retry: 1/);
    expect(s).toMatch(/onRetry=\{\(\) => void q\.refetch\(\)\}/);
    expect(s).toMatch(/onRetry=\{\(\) => void me\.refetch\(\)\}/);
    expect(s).toMatch(/APP_RESUME_EVENT/);
  });
});

describe("switching sides (app-business-7)", () => {
  it("both side switches replace history", () => {
    const chat = src("src/routes/chat.tsx");
    expect(chat).not.toMatch(/navigate\(\{ to: "\/business" \}\)/);
    const business = src("src/routes/business.tsx");
    expect(business).toMatch(/navigate\(\{ to: "\/chat", replace: true \}\)/);
  });
});

describe("a plan payment to Nella (app-business-8)", () => {
  it("names no bank: '₦15,000 to Nella for your Starter plan, 1 month'", () => {
    const plan = approval({
      toName: "Nella",
      toBank: "",
      toAccountLast4: "",
      note: "Nella Starter plan, 1 month",
    });
    expect(approvalPayeeWords(plan)).toBe("Nella for your Starter plan, 1 month");
    expect(approvalPayeeWords(approval())).toBe("CHIDI OKONKWO (GTBank ··6789)");
  });
});

describe("small fixes (app-business-11, 12, 15, R1)", () => {
  it("the saved-person sheet saves once per tap sequence and keeps typed details", () => {
    const s = src("src/components/business/business-tools.tsx");
    const sheet = s.slice(s.indexOf("function PayeeSheet"), s.indexOf("interface DraftLine"));
    expect(sheet).toMatch(/useSingleFlight\(\(\) =>\s*bizTools\.payeeSave/);
    expect(sheet).toMatch(/<FormSheet dirty=\{dirty \|\| save\.isPending\}>/);
    expect(sheet).not.toMatch(/<DialogContent/);
  });
  it("a failed last sign-in step empties the confirm boxes", () => {
    const s = src("src/components/business-signin-flow.tsx");
    expect(s).toMatch(/if \(\(p\.step \?\? step\) === "pinConfirm"\) setPinConfirm\(""\);/);
  });
  it("the resend timer reads 1:00", () => {
    expect(countdownWords(60)).toBe("1:00");
    expect(countdownWords(9)).toBe("0:09");
    for (const f of [
      "src/components/business-signin-flow.tsx",
      "src/components/account-switcher.tsx",
    ]) {
      expect(src(f)).not.toMatch(/Send again in 0:\{/);
    }
  });
  it("a linked business without the owner PIN is explained when the bank account is refused", () => {
    const v = bankErrorView(new ApiError(409, "owner_pin_needed", ""));
    expect(v.message).toMatch(/Open it from the business’s own number/);
    expect(v.action).toBe("retry");
  });
});

describe("request payment (app-business-13)", () => {
  it("after a failed send the details are locked; 'Change details' cancels the invoice first", async () => {
    bizMock.create.mockResolvedValue({ id: "inv1", number: "INV-001", totalMinor: 500_000 });
    bizMock.send.mockRejectedValue(new ApiError(500, "server_error", "Something went wrong."));
    bizMock.cancel.mockResolvedValue({});
    render(withClient(<RequestPaymentSheet open onClose={() => {}} />));
    fireEvent.change(screen.getByLabelText("Customer’s name"), { target: { value: "Ada Obi" } });
    fireEvent.change(screen.getByLabelText("Their WhatsApp number"), {
      target: { value: "0801 111 0000" },
    });
    fireEvent.change(screen.getByLabelText("What it is for"), { target: { value: "Jollof" } });
    fireEvent.change(screen.getByLabelText("Amount (₦)"), { target: { value: "5000" } });
    fireEvent.click(screen.getByRole("button", { name: "Send on WhatsApp" }));
    expect(await screen.findByRole("button", { name: "Change details" })).toBeInTheDocument();
    expect(screen.getByLabelText("Amount (₦)")).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Change details" }));
    await waitFor(() => expect(bizMock.cancel).toHaveBeenCalledWith("inv1"));
    await waitFor(() => expect(screen.getByLabelText("Amount (₦)")).not.toBeDisabled());
    expect(screen.getByRole("button", { name: "Send on WhatsApp" })).toBeInTheDocument();
    expect(bizMock.create).toHaveBeenCalledTimes(1);
  });
  it("a cashier (who may not cancel an invoice) gets no 'Change details', only 'Send again'", async () => {
    bizMock.create.mockReset();
    bizMock.send.mockReset();
    bizMock.cancel.mockReset();
    bizMock.create.mockResolvedValue({ id: "inv2", number: "INV-002", totalMinor: 500_000 });
    bizMock.send.mockRejectedValue(new ApiError(500, "server_error", "Something went wrong."));
    render(withClient(<RequestPaymentSheet open onClose={() => {}} role="Cashier" />));
    fireEvent.change(screen.getByLabelText("Customer’s name"), { target: { value: "Ada Obi" } });
    fireEvent.change(screen.getByLabelText("Their WhatsApp number"), {
      target: { value: "0801 111 0000" },
    });
    fireEvent.change(screen.getByLabelText("What it is for"), { target: { value: "Jollof" } });
    fireEvent.change(screen.getByLabelText("Amount (₦)"), { target: { value: "5000" } });
    fireEvent.click(screen.getByRole("button", { name: "Send on WhatsApp" }));
    expect(await screen.findByRole("button", { name: "Send again" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Change details" })).toBeNull();
    expect(
      screen.getByText(/ask the owner or a manager to cancel invoice INV-002/),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Amount (₦)")).toBeDisabled();
    expect(bizMock.cancel).not.toHaveBeenCalled();
  });
  it("the workspace passes the role to the sheet", () => {
    expect(src("src/components/business/business-workspace.tsx")).toMatch(
      /<RequestPaymentSheet[^\n]*role=\{role\}/,
    );
  });
});

describe("Approve now on a result (app-business-16)", () => {
  it("opens the PIN sheet for the approval the request returned", async () => {
    apiRequest.mockResolvedValue({ ok: true, approvals: [approval({ reference: "NLW9" })] });
    render(withClient(<ApproveNow businessId="biz1" reference="NLW9" fallback="Fallback words" />));
    // The busy placeholder shows while the list loads; the real button once it has.
    await screen.findByText(/Approve it with your PIN now/);
    fireEvent.click(screen.getByRole("button", { name: "Approve now" }));
    expect(await screen.findByText("Approve with your PIN")).toBeInTheDocument();
  });
  it("falls back to the words when the approval is not in this owner's list", async () => {
    apiRequest.mockResolvedValue({ ok: true, approvals: [] });
    render(withClient(<ApproveNow businessId="biz1" reference="NLW9" fallback="Fallback words" />));
    expect(await screen.findByText("Fallback words")).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole("button", { name: "Approve now" })).toBeNull());
  });
  it("the withdrawal and refund results use it", () => {
    expect(src("src/components/business/business-money.tsx")).toMatch(
      /<ApproveNow\s+businessId=\{businessId\}\s+reference=\{req\.data\.reference\}/,
    );
    expect(src("src/components/business/business-tools.tsx")).toMatch(
      /<ApproveNow\s+businessId=\{businessId\}\s+reference=\{start\.data\.reference\}/,
    );
  });
});
