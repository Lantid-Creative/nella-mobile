// Fix round, area app-money-business (audits: app-money-views, app-business).
// Business money safety (busy buttons, the PIN sheet, unknown outcomes),
// dead waits when paying a request, one hide-balance setting, failed loads
// shown as errors, and the payroll run summary.
import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { readFileSync } from "node:fs";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const apiRequest = vi.fn();
vi.mock("@/lib/api", async (orig) => ({
  ...(await orig<typeof import("@/lib/api")>()),
  apiRequest: (...args: unknown[]) => apiRequest(...args),
  banks: async () => [{ code: "058", name: "GTBank" }],
}));
vi.mock("@/lib/native", async (orig) => ({
  ...(await orig<typeof import("@/lib/native")>()),
  isNativeShell: () => true,
}));
let urlListener: ((e: { url: string }) => void) | null = null;
vi.mock("@capacitor/app", () => ({
  App: {
    addListener: vi.fn(async (_name: string, fn: (e: { url: string }) => void) => {
      urlListener = fn;
      return { remove: vi.fn() };
    }),
    getLaunchUrl: vi.fn(async () => null),
  },
}));

const { ApiError } = await import("@/lib/api");
const { BizButton, BizError, useSingleFlight } = await import("@/components/business/business-ui");
const {
  ApprovePinSheet,
  Approvals,
  approvalOutcomeUnknown,
  approvalPayeeWords,
  unknownApprovalWords,
} = await import("@/components/business/business-money");
const { runApproval } = await import("@/components/business/business-tools");
const {
  APPROVE_TIMEOUT_MS,
  approvalOutcomeFromStatus,
  approveBusinessPayment,
  businessApprovalOutcome,
} = await import("@/lib/business-api");
const { batchAwaitingPin, batchCanSubmit, batchOutcome, batchOutcomeWords, batchRowWords } =
  await import("@/lib/business-tools");
const { BALANCE_STALE_EVENT, REQUEST_UNCONFIRMED, startPayRequest } =
  await import("@/lib/money-requests");
const { balanceEye, isBalanceHidden, resetBalanceViewForTests, setBalanceHidden } =
  await import("@/lib/balance-view");
const { BalanceCard } = await import("@/components/cards/balance");
const { RequestsPanel } = await import("@/components/requests-panel");
const { TopupsPanel } = await import("@/components/topups-panel");
const { SpendingCard, CATEGORY_DRILLDOWN } = await import("@/components/cards/spending");
const { StatementDownload } = await import("@/components/statement-download");
const { BusySheet } = await import("@/components/load-state");
const { __resetRequestLinksForTests, holdRequestLink, initRequestLinks } =
  await import("@/lib/deep-links");

type BizApproval = import("@/lib/business-api").BizApproval;
type BizBatch = import("@/lib/business-tools").BizBatch;

const approval = (over: Partial<BizApproval> = {}): BizApproval => ({
  reference: "NLAPPROVE1",
  business: "Mama Put",
  amountMinor: 5_000_000,
  feeMinor: 2_500,
  toName: "CHIDI OKONKWO",
  toBank: "GTBank",
  toAccountLast4: "6789",
  bulk: false,
  note: "",
  startedBy: "Ada",
  ...over,
});

const withClient = (ui: ReactNode) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={client}>{ui}</QueryClientProvider>;
};

const typePin = (value: string) =>
  fireEvent.change(screen.getByLabelText("Your 4-digit Nella PIN"), { target: { value } });

beforeEach(() => {
  apiRequest.mockReset();
  localStorage.clear();
  resetBalanceViewForTests();
});

describe("business busy buttons (app-business #1)", () => {
  it("a busy button is disabled even when the caller passes disabled={false}", () => {
    const onClick = vi.fn();
    render(
      <BizButton busy disabled={false} onClick={onClick}>
        Check and continue
      </BizButton>,
    );
    const button = screen.getByRole("button", { name: "Check and continue" });
    expect(button).toBeDisabled();
    fireEvent.click(button);
    expect(onClick).not.toHaveBeenCalled();
  });

  it("a second call while the first is out is the same request, not another", async () => {
    let release: (v: string) => void = () => {};
    const send = vi.fn(
      () =>
        new Promise<string>((resolve) => {
          release = resolve;
        }),
    );
    const { result } = renderHook(() => useSingleFlight(send));
    const a = result.current();
    const b = result.current();
    const c = result.current();
    expect(send).toHaveBeenCalledTimes(1);
    release("one");
    expect(await Promise.all([a, b, c])).toEqual(["one", "one", "one"]);
    // Once it has answered, the next tap is a new request.
    void result.current();
    expect(send).toHaveBeenCalledTimes(2);
  });

  it("every business money action is sent through the single-flight guard", () => {
    const money = readFileSync("src/components/business/business-money.tsx", "utf8");
    const tools = readFileSync("src/components/business/business-tools.tsx", "utf8");
    expect(money).toContain("useSingleFlight(() => biz.withdraw(");
    expect(money).toContain("useSingleFlight(async () => {");
    expect(tools).toContain("useSingleFlight(() => bizTools.payPayees(");
    expect(tools).toContain("useSingleFlight(() => bizTools.batchCreate(");
    expect(tools).toContain("useSingleFlight(() => bizTools.batchSubmit(");
    expect(tools).toContain("useSingleFlight(() =>\n    bizTools.refund({");
    expect(tools).toContain("useSingleFlight((id: string) => bizTools.invoiceSend(id))");
  });

  it("a failed list offers Try again", () => {
    const retry = vi.fn();
    render(<BizError text="Something went wrong." onRetry={retry} />);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(retry).toHaveBeenCalled();
  });
});

describe("the business PIN sheet (app-business #2, #3, #5)", () => {
  it("approve uses the long payment time limit", async () => {
    apiRequest.mockResolvedValueOnce({ ok: true, message: "Sent." });
    await approveBusinessPayment("NLAPPROVE1", "1234");
    const [path, init] = apiRequest.mock.calls[0] as [string, { timeoutMs?: number }];
    expect(path).toBe("/api/mobile/v1/business/approve");
    expect(init.timeoutMs).toBe(APPROVE_TIMEOUT_MS);
    expect(APPROVE_TIMEOUT_MS).toBe(45_000);
  });

  it("stays on Done until it is dismissed, and reports a change", async () => {
    apiRequest.mockResolvedValueOnce({ ok: true, message: "₦50,000 sent to CHIDI OKONKWO." });
    const onDone = vi.fn();
    render(<ApprovePinSheet approval={approval()} onDone={onDone} />);
    typePin("1234");
    expect(await screen.findByText("Done")).toBeTruthy();
    expect(screen.getByText("₦50,000 sent to CHIDI OKONKWO.")).toBeTruthy();
    expect(onDone).not.toHaveBeenCalled();
    fireEvent.click(screen.getAllByRole("button", { name: "Close" })[0]!);
    expect(onDone).toHaveBeenCalledWith(true);
  });

  it("looking and closing reports no change (nothing is refetched)", () => {
    const onDone = vi.fn();
    render(<ApprovePinSheet approval={approval()} onDone={onDone} />);
    fireEvent.click(screen.getByRole("button", { name: "Not now" }));
    expect(onDone).toHaveBeenCalledWith(false);
  });

  it("cannot be closed, and sends once, while the payment is in flight", async () => {
    let answer: (v: unknown) => void = () => {};
    apiRequest.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    );
    const onDone = vi.fn();
    render(<ApprovePinSheet approval={approval()} onDone={onDone} />);
    typePin("1234");
    await screen.findByText("Sending. Keep this open…");
    fireEvent.keyDown(document, { key: "Escape" });
    fireEvent.click(screen.getByRole("button", { name: "Not now" }));
    fireEvent.click(screen.getByRole("button", { name: "Approve" }));
    expect(onDone).not.toHaveBeenCalled();
    expect(apiRequest).toHaveBeenCalledTimes(1);
    await act(async () => answer({ ok: true, message: "Sent." }));
    expect(await screen.findByText("Done")).toBeTruthy();
  });

  it("a server fault is never 'try again': it checks and says not to resend", async () => {
    apiRequest.mockImplementation(async (path: string) => {
      if (path.endsWith("/business/approve"))
        throw new ApiError(500, "server_error", "Something went wrong. Please try again.");
      if (path.endsWith("/business/approval-status")) return { ok: true, status: "FAILED" };
      throw new Error(`unexpected ${path}`);
    });
    render(<ApprovePinSheet approval={approval()} onDone={vi.fn()} />);
    typePin("1234");
    expect(await screen.findByText("Could not confirm")).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toContain("Do not send it again");
    expect(screen.queryByText(/Please try again/)).toBeNull();
    // No PIN boxes left to type a second approval into.
    expect(screen.queryByLabelText("Your 4-digit Nella PIN")).toBeNull();
    expect(screen.getByRole("button", { name: "Check again" })).toBeTruthy();
  });

  it("a lost answer whose approval is still waiting says nothing was sent", async () => {
    apiRequest.mockImplementation(async (path: string) => {
      if (path.endsWith("/business/approve"))
        throw new ApiError(0, "timeout", "Nella took too long to answer. Check your connection.");
      if (path.endsWith("/business/approval-status")) return { ok: true, status: "WAITING" };
      throw new Error(`unexpected ${path}`);
    });
    render(<ApprovePinSheet approval={approval()} onDone={vi.fn()} />);
    typePin("1234");
    expect(await screen.findByText(/nothing was sent/)).toBeTruthy();
    expect(screen.getByLabelText("Your 4-digit Nella PIN")).toBeTruthy();
  });

  it("a lost answer that did go through shows Done, not an error", async () => {
    apiRequest.mockImplementation(async (path: string) => {
      if (path.endsWith("/business/approve")) throw new ApiError(0, "offline", "You’re offline.");
      return { ok: true, status: "APPROVED" };
    });
    render(<ApprovePinSheet approval={approval()} onDone={vi.fn()} />);
    typePin("1234");
    expect(await screen.findByText("Done")).toBeTruthy();
    expect(screen.getByText(/It was not sent twice/)).toBeTruthy();
  });

  it("an older server (no status action) falls back to the waiting list", async () => {
    apiRequest.mockImplementation(async (path: string) => {
      if (path.endsWith("/business/approval-status"))
        throw new ApiError(404, "not_found", "Unknown action.");
      if (path.endsWith("/business/approvals")) return { approvals: [approval()] };
      throw new Error(`unexpected ${path}`);
    });
    expect(await businessApprovalOutcome("NLAPPROVE1")).toBe("waiting");
    expect(await businessApprovalOutcome("NLOTHER")).toBe("unknown");
  });

  it("reads the server's statuses, and never reads FAILED as 'not sent'", () => {
    expect(approvalOutcomeFromStatus("WAITING")).toBe("waiting");
    expect(approvalOutcomeFromStatus("APPROVED")).toBe("sent");
    expect(approvalOutcomeFromStatus("RUNNING")).toBe("running");
    expect(approvalOutcomeFromStatus("CANCELLED")).toBe("closed");
    expect(approvalOutcomeFromStatus("FAILED")).toBe("unknown");
    expect(approvalOutcomeFromStatus(null)).toBe("unknown");
    expect(unknownApprovalWords("unknown")).toContain("Do not send it again");
    expect(unknownApprovalWords("running")).toContain("Do not approve it again");
    expect(approvalOutcomeUnknown(new ApiError(500, "server_error", "x"))).toBe(true);
    expect(approvalOutcomeUnknown(new ApiError(0, "timeout", "x"))).toBe(true);
    expect(approvalOutcomeUnknown(new ApiError(403, "code_needed", "x"))).toBe(false);
  });

  it("after a wrong PIN the boxes are enabled and focused again", async () => {
    apiRequest.mockResolvedValueOnce({
      ok: false,
      retryable: true,
      message: "Wrong PIN. 4 tries left.",
    });
    render(<ApprovePinSheet approval={approval()} onDone={vi.fn()} />);
    typePin("0000");
    expect(await screen.findByText("Wrong PIN. 4 tries left.")).toBeTruthy();
    const input = screen.getByLabelText("Your 4-digit Nella PIN");
    await waitFor(() => expect(document.activeElement).toBe(input));
    expect(input).not.toBeDisabled();
  });

  it("a refusal for good leaves no live PIN boxes", async () => {
    apiRequest.mockResolvedValueOnce({
      ok: false,
      code: "no_pending",
      message: "This approval is no longer waiting.",
    });
    render(<ApprovePinSheet approval={approval()} onDone={vi.fn()} />);
    typePin("1234");
    expect(await screen.findByText("This approval is no longer waiting.")).toBeTruthy();
    expect(screen.queryByLabelText("Your 4-digit Nella PIN")).toBeNull();
  });

  it("stays mounted when the waiting list refreshes to empty mid-payment", async () => {
    let answer: (v: unknown) => void = () => {};
    let listed = [approval()];
    apiRequest.mockImplementation((path: string) => {
      if (path.endsWith("/business/approvals")) return Promise.resolve({ approvals: listed });
      if (path.endsWith("/business/approve"))
        return new Promise((resolve) => {
          answer = resolve;
        });
      return Promise.reject(new Error(`unexpected ${path}`));
    });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <Approvals businessId="b1" />
      </QueryClientProvider>,
    );
    fireEvent.click(await screen.findByRole("button", { name: "Approve" }));
    await screen.findByLabelText("Your 4-digit Nella PIN");
    typePin("1234");
    await screen.findByText("Sending. Keep this open…");
    // The server now lists nothing (the approval is RUNNING, not WAITING).
    listed = [];
    await act(async () => {
      await client.refetchQueries({ queryKey: ["biz", "b1", "approvals"] });
    });
    await waitFor(() => expect(screen.queryByText("Waiting for your PIN")).toBeNull());
    expect(screen.getByText("Sending. Keep this open…")).toBeTruthy();
    await act(async () => answer({ ok: true, message: "Sent." }));
    expect(await screen.findByText("Done")).toBeTruthy();
    expect(screen.getByText("Sent.")).toBeTruthy();
  });

  it("the Approve card shows it was pressed before the sheet mounts", async () => {
    apiRequest.mockResolvedValue({ approvals: [approval()] });
    render(withClient(<Approvals businessId="b1" />));
    const button = await screen.findByRole("button", { name: "Approve" });
    fireEvent.click(button);
    expect(button).toHaveAttribute("aria-busy", "true");
    expect(await screen.findByLabelText("Your 4-digit Nella PIN")).toBeTruthy();
  });

  it("a payroll approval names the people, not 'the payee'", () => {
    expect(
      approvalPayeeWords(
        approval({ bulk: true, toBank: "12 people", toName: "December salaries" }),
      ),
    ).toBe("12 people, December salaries");
    expect(approvalPayeeWords(approval())).toBe("CHIDI OKONKWO (GTBank ··6789)");
  });
});

describe("payroll runs (app-business #6, #7)", () => {
  const line = (seq: number, status: string, amountMinor: number) => ({
    seq,
    account: `01234567${seq}0`,
    bank: "GTBank",
    name: `P${seq}`,
    amountMinor,
    feeMinor: 2_500,
    note: "Salary",
    reference: `R${seq}`,
    status,
    error: null,
  });
  const run = (status: string, statuses: string[]): BizBatch => ({
    id: "b1",
    label: "December salaries",
    status,
    totalMinor: 30_000_000,
    feeMinor: 5_000,
    lines: statuses.length,
    createdAt: "2026-12-28T10:00:00Z",
    items: statuses.map((s, i) => line(i + 1, s, 15_000_000)),
  });

  it("a finished run is summed by outcome, never '0 to pay ₦0'", () => {
    const done = run("DONE", ["SENT", "FAILED", "HELD", "UNKNOWN"]);
    const o = batchOutcome(done);
    expect(o).toMatchObject({
      paid: 1,
      paidMinor: 15_000_000,
      failed: 1,
      held: 1,
      checking: 1,
      notPaid: 2,
      notPaidMinor: 30_000_000,
    });
    expect(batchOutcomeWords(o)).toBe(
      "1 paid · 1 failed · 1 held for safety · 1 checking with the bank",
    );
    expect(batchRowWords(done)).toBe("Finished, 3 not paid");
    expect(batchRowWords(run("DONE", ["SENT", "SENT"]))).toBe("Finished");
    // The list has no lines: a newer server's count is used when it is there.
    const row = { ...done };
    delete row.items;
    expect(batchRowWords(row)).toBe("Finished");
    expect(batchRowWords({ ...row, notPaid: 2 })).toBe("Finished, 2 not paid");
  });

  it("a waiting run is approved, never sent for approval again", () => {
    const waiting = run("AWAITING_APPROVAL", ["READY", "READY"]);
    expect(batchCanSubmit(waiting)).toBe(false);
    expect(batchAwaitingPin(waiting)).toBe(true);
    expect(batchCanSubmit(run("DRAFT", ["READY"]))).toBe(true);
    expect(batchCanSubmit(run("DONE", ["SENT", "HELD"]))).toBe(true);
    const tools = readFileSync("src/components/business/business-tools.tsx", "utf8");
    expect(tools).toContain("Approve now");
    expect(tools).toContain("batchCanSubmit(b) && !submit.data && !waiting");
  });

  it("finds the run's own approval: the reference just returned, else the newest match", () => {
    const b = run("AWAITING_APPROVAL", ["READY", "READY"]);
    const old = approval({
      reference: "OLD",
      bulk: true,
      toName: "December salaries",
      amountMinor: 30_000_000,
    });
    const fresh = { ...old, reference: "NEW" };
    const other = approval({ reference: "W1" });
    expect(runApproval([old, other, fresh], b)?.reference).toBe("NEW");
    expect(runApproval([old, other, fresh], b, "OLD")?.reference).toBe("OLD");
    expect(runApproval([other], b)).toBeNull();
  });

  it("a typed run is not thrown away without asking", () => {
    const tools = readFileSync("src/components/business/business-tools.tsx", "utf8");
    expect(tools).toContain("Discard this run?");
    expect(tools).toContain("Keep editing");
  });
});

describe("paying a request (app-money #1, #2, #4)", () => {
  const preview = {
    ok: true,
    payable: true,
    request: {
      code: "ABCD2345",
      amountKobo: 500_000,
      note: "suya",
      requesterName: "Tunde Bako",
      status: "open",
      expiresAt: "",
      addressedToMe: true,
    },
  };
  type Ask = {
    working?: string;
    instant?: boolean;
    run?: (a: { pin: string }) => Promise<{ again: string } | undefined>;
  };

  it("shows progress from the tap, and the sheet says Paying… until the answer", async () => {
    const steps: Array<string | null> = [];
    const posts: string[] = [];
    const stale = vi.fn();
    window.addEventListener(BALANCE_STALE_EVENT, stale);
    apiRequest.mockImplementation(async (path: string) => {
      if (path.includes("/requests?code=")) {
        // The lookup is in flight: the customer already sees a sheet.
        expect(steps).toEqual(["Opening the request…"]);
        return preview;
      }
      if (path.endsWith("/requests/pay")) return { ok: true, message: "Sent.", reference: "NLR1" };
      throw new Error(`unexpected ${path}`);
    });
    const approve = vi.fn(async (ask: Ask) => {
      expect(ask.working).toBe("Paying ₦5,000 to Tunde Bako…");
      expect(ask.instant).toBe(true);
      expect(await ask.run!({ pin: "1234" })).toBeUndefined();
      return { pin: "1234" };
    });
    await startPayRequest(
      "ABCD2345",
      { post: (t: string) => void posts.push(t), approve: approve as never },
      (t) => steps.push(t),
    );
    expect(steps).toEqual(["Opening the request…", null]);
    expect(posts[0]).toMatch(/^Paid ₦5,000 to Tunde Bako/);
    // Paid once: by the sheet's own send, not again afterwards.
    expect(
      apiRequest.mock.calls.filter((c) => String(c[0]).endsWith("/requests/pay")),
    ).toHaveLength(1);
    expect(stale).toHaveBeenCalled();
    window.removeEventListener(BALANCE_STALE_EVENT, stale);
  });

  it("a wrong PIN is asked again in the same sheet, as an error, not a 'Note' row", async () => {
    apiRequest.mockImplementation(async (path: string) => {
      if (path.includes("/requests?code=")) return preview;
      return { ok: false, retryable: true, message: "That PIN isn’t right. 2 tries left." };
    });
    const approve = vi.fn(async (ask: Ask & { lines: Array<{ label: string }> }) => {
      expect(ask.lines.map((l) => l.label)).not.toContain("Note");
      expect(await ask.run!({ pin: "0000" })).toEqual({
        again: "That PIN isn’t right. 2 tries left.",
      });
      return null;
    });
    const posts: string[] = [];
    await startPayRequest("ABCD2345", {
      post: (t: string) => void posts.push(t),
      approve: approve as never,
    });
    expect(approve).toHaveBeenCalledTimes(1);
    expect(posts).toEqual([]);
  });

  it("a lost answer is 'not confirmed', is not sent again, and refreshes the balance", async () => {
    const stale = vi.fn();
    window.addEventListener(BALANCE_STALE_EVENT, stale);
    apiRequest.mockImplementation(async (path: string) => {
      if (path.includes("/requests?code=")) return preview;
      throw new ApiError(0, "timeout", "Nella took too long to answer.");
    });
    const approve = vi.fn(async (ask: Ask) => {
      await ask.run!({ pin: "1234" });
      return { pin: "1234" };
    });
    const posts: string[] = [];
    await startPayRequest("ABCD2345", {
      post: (t: string) => void posts.push(t),
      approve: approve as never,
    });
    expect(posts).toEqual([REQUEST_UNCONFIRMED]);
    expect(
      apiRequest.mock.calls.filter((c) => String(c[0]).endsWith("/requests/pay")),
    ).toHaveLength(1);
    expect(stale).toHaveBeenCalled();
    window.removeEventListener(BALANCE_STALE_EVENT, stale);
  });

  it("the progress sheet answers the tap and cannot be dismissed", () => {
    render(<BusySheet text="Opening the request…" />);
    expect(screen.getByRole("status").textContent).toBe("Opening the request…");
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("chat shows it for every way a request is opened, and refreshes the balance", () => {
    const chat = readFileSync("src/routes/chat.tsx", "utf8");
    expect(chat.match(/startPayRequest\([^)]*, ctx, setRequestOpening\)/g)?.length).toBe(3);
    expect(chat).toContain(
      "{requestOpening && !cardApproval && <BusySheet text={requestOpening} />}",
    );
    expect(chat).toContain("window.addEventListener(BALANCE_STALE_EVENT, stale);");
    const help = readFileSync("src/components/cards/help.tsx", "utf8");
    const at = help.indexOf("await withdrawReferral()");
    expect(help.slice(at, at + 420)).toContain("balanceChanged();");
  });
});

describe("one hide-balance setting (app-money #5)", () => {
  const card = {
    kind: "balance" as const,
    balanceKobo: 12_345_600,
    savingsKobo: 500_000,
    accountName: "ADA OBI",
    accountNumber: "1012345678",
    bankName: "Nella",
  };
  const ctx = { say: vi.fn(), post: vi.fn(), approve: vi.fn() };

  it("hidden in the header means masked on the balance card too", () => {
    setBalanceHidden(true);
    expect(isBalanceHidden()).toBe(true);
    expect(localStorage.getItem("nella.balance.hidden")).toBe("1");
    render(<BalanceCard card={card as never} ctx={ctx as never} />);
    expect(screen.queryByText(/123,456/)).toBeNull();
    expect(screen.getByText("Savings hidden")).toBeTruthy();
    // The card's eye writes the same setting, and both follow it at once.
    fireEvent.click(screen.getByRole("button", { name: "Show balance" }));
    expect(isBalanceHidden()).toBe(false);
    expect(screen.getByText(/123,456/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Hide balance" })).toBeTruthy();
  });

  it("one icon rule: an open eye while shown, a crossed eye while hidden", () => {
    expect(balanceEye(false)).toEqual({ icon: "eye", label: "Hide balance" });
    expect(balanceEye(true)).toEqual({ icon: "eye-off", label: "Show balance" });
    const chat = readFileSync("src/routes/chat.tsx", "utf8");
    expect(chat).toContain("const [balanceHidden, setBalanceHidden] = useBalanceHidden();");
    expect(chat).not.toContain('localStorage.getItem("nella.balance.hidden")');
  });
});

describe("failed loads are errors with Try again (app-money #7, #8)", () => {
  it("payment requests: no 'No one has asked you' when the load failed", async () => {
    apiRequest.mockRejectedValue(new ApiError(500, "server_error", "Something went wrong."));
    render(<RequestsPanel />);
    expect(await screen.findByRole("button", { name: "Try again" })).toBeTruthy();
    expect(screen.queryByText(/No one has asked you for money/)).toBeNull();
    // Try again loads it.
    apiRequest.mockResolvedValue({ requests: [], incoming: [] });
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(/No one has asked you for money/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
  });

  it("recurring top-ups: no 'No recurring top-ups yet' when the load failed", async () => {
    apiRequest.mockRejectedValue(new ApiError(500, "server_error", "Something went wrong."));
    render(<TopupsPanel user={{ phone: "2348011110007" } as never} />);
    expect(await screen.findByRole("button", { name: "Try again" })).toBeTruthy();
    expect(screen.queryByText(/No recurring top-ups yet/)).toBeNull();
    expect(screen.getAllByText("Something went wrong.")).toHaveLength(1);
  });

  it("a recurring top-up being approved blocks back and tells the sheet to stay", () => {
    const topups = readFileSync("src/components/topups-panel.tsx", "utf8");
    expect(topups).toContain("useBackHandler(true, () => {\n    if (!busy) onBack();\n  });");
    expect(topups).toContain("onBusy?.(busy);");
    const services = readFileSync("src/components/nella-services.tsx", "utf8");
    expect(services).toContain("if (!locked.current) onChange(next);");
    expect(services).toContain("<TopupsPanel user={user} onBusy={onBusy} />");
    expect(services).toContain("<RequestsPanel onAskNella={onAsk} />");
  });
});

describe("spending and statements (app-money #6, #10, #12)", () => {
  // Audit 2 (app-money-views-9): the server now lists a category's payments
  // (GET /history?category=), so the rows open again; fix2-app-money-views
  // covers the drill-down. The "Open Activity" pointer stays for an empty card.
  it.skip("category rows are not tappable while the server cannot list a category", () => {
    expect(CATEGORY_DRILLDOWN).toBe(false);
    const open = vi.fn(() => true);
    render(
      <SpendingCard
        card={
          {
            kind: "spending",
            period: "week",
            label: "This week",
            totalOutKobo: 1_200_000,
            totalInKobo: 2_000_000,
            categories: [{ name: "Food", amountKobo: 1_200_000, count: 12 }],
            topRecipients: [],
          } as never
        }
        ctx={{ say: vi.fn(), post: vi.fn(), approve: vi.fn(), open } as never}
      />,
    );
    expect(screen.getByText("Food")).toBeTruthy();
    expect(screen.getByText("Food").closest("button")).toBeNull();
    expect(screen.queryByText(/No payments left/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Open Activity" }));
    expect(open).toHaveBeenCalledWith("activity");
  });

  it("removing a budget asks first", () => {
    const spending = readFileSync("src/components/cards/spending.tsx", "utf8");
    expect(spending).toContain("Remove the {b.category} budget?");
    expect(spending).toContain("setRemoving(b.category);");
  });

  it("says why Download is grey when From is after To", () => {
    render(<StatementDownload />);
    fireEvent.click(screen.getByRole("radio", { name: "Pick dates" }));
    fireEvent.change(screen.getByLabelText("From"), { target: { value: "2026-12-20" } });
    fireEvent.change(screen.getByLabelText("To"), { target: { value: "2026-12-01" } });
    expect(screen.getByRole("alert").textContent).toContain("The From date is after the To date");
    expect(screen.getByRole("button", { name: /Download PDF/ })).toBeDisabled();
  });
});

describe("a request link tapped on the sign-in screen (app-money #14)", () => {
  it("is kept and opened when the chat mounts", async () => {
    __resetRequestLinksForTests();
    urlListener = null;
    holdRequestLink("https://usenella.com/r/HAPPY234");
    holdRequestLink("creative.lantid.nella://chat?do=send");
    const codes: string[] = [];
    const stop = initRequestLinks((c) => codes.push(c));
    await waitFor(() => expect(codes).toEqual(["HAPPY234"]));
    // With the chat listening, nothing is held: a link opens once.
    holdRequestLink("https://usenella.com/r/ABCD2345");
    stop();
    const again: string[] = [];
    const stop2 = initRequestLinks((c) => again.push(c));
    await new Promise((r) => setTimeout(r, 20));
    expect(again).toEqual([]);
    stop2();
  });
});
