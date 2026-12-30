// Fix round, 30 Dec 2026 (audits app-card and app-savings-crypto): the card,
// savings and crypto cards and the approval sheet they share.
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Approval, CardContext, SavingsCard, VirtualCardCard } from "@/lib/cards";

vi.mock("@/lib/secure-screen", () => ({ setSecureScreen: vi.fn(() => Promise.resolve()) }));
vi.mock("@/lib/api-v2", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api-v2")>();
  return {
    ...actual,
    getCard: vi.fn(),
    cardIssueQuote: vi.fn(),
    cardIssueExecute: vi.fn(),
    cardFundQuote: vi.fn(),
    cardFundExecute: vi.fn(),
    getSavings: vi.fn(),
    savingsQuote: vi.fn(),
    savingsExecute: vi.fn(),
    savingsProducts: vi.fn(),
    deleteGoal: vi.fn(),
  };
});
vi.mock("@/lib/crypto-api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/crypto-api")>();
  return { ...actual, cryptoHome: vi.fn(), cryptoBuyQuote: vi.fn(), cryptoSendQuote: vi.fn() };
});

import { ApiError } from "@/lib/api";
import * as api from "@/lib/api-v2";
import * as crypto from "@/lib/crypto-api";
import { normalizeCard, readCardIssueState, withAccountAsk } from "@/lib/card-normalize";
import { ApprovalSheet, type ApprovalRequest } from "@/components/chat/approval-sheet";
import { CryptoHomeCard } from "@/components/cards/crypto";
import { approveAndExecute, quoteLines } from "@/components/cards/parts";
import { SavingsCard as SavingsCardView, savingsTarget } from "@/components/cards/savings";
import {
  ISSUE_CONFIRM_MS,
  ISSUE_POLL_MS,
  VirtualCardCard as VirtualCardView,
  appCardWords,
  groupDesigns,
  issueFailureCard,
  resetCardIssueMemory,
} from "@/components/cards/virtual-card";

const mocked = vi.mocked(api);
const mockedCrypto = vi.mocked(crypto);

function makeCtx(overrides: Partial<CardContext> = {}): CardContext {
  return {
    say: vi.fn(),
    post: vi.fn(),
    approve: vi.fn(() => Promise.resolve({ pin: "1234" })),
    ...overrides,
  };
}

/** A chat whose approval sheet sends the approval itself (`run`), entering the given PINs in turn. */
function sheetCtx(pins: (string | null)[]): CardContext & { notes: string[] } {
  const notes: string[] = [];
  const approve: CardContext["approve"] = async (request) => {
    for (const pin of pins) {
      if (pin === null) return null;
      const approval: Approval = { pin };
      if (!request.run) return approval;
      const verdict = await request.run(approval);
      if (!verdict) return approval;
      notes.push(verdict.again);
    }
    return null;
  };
  return { say: vi.fn(), post: vi.fn(), approve: vi.fn(approve), notes };
}

const noCard: VirtualCardCard = {
  kind: "virtual_card",
  card: null,
  eligible: true,
  price: { feeKobo: 60_000, bankFeeKobo: 40_000, totalKobo: 100_000 },
};
const liveCard: VirtualCardCard = {
  kind: "virtual_card",
  eligible: true,
  card: {
    id: "card_1",
    last4: "4821",
    expiry: "09/29",
    brand: "Verve",
    holder: "ADA OBI",
    status: "active",
    balanceKobo: 1_250_000,
    design: "curve:classic-blue",
    currency: "NGN",
  },
};

beforeEach(() => {
  vi.clearAllMocks();
  resetCardIssueMemory();
});
afterEach(() => {
  vi.useRealTimers();
});

// ---------------------------------------------------------------------------

describe('savings: the plan a quote names (BLOCKER: "That savings plan does not exist")', () => {
  it("sends the product code for an account plan and goalId for a goal, never the card's id", () => {
    expect(savingsTarget({ id: "acct:NS001", kind: "anytime" })).toEqual({ product: "NS001" });
    expect(savingsTarget({ id: "acct:NL003", kind: "anytime" })).toEqual({ product: "NL003" });
    const goal = "2f1c6c1e-7a51-4b43-9d0e-5a4d6e0c9a11";
    expect(savingsTarget({ id: goal, kind: "goal" })).toEqual({ goalId: goal });
    expect(savingsTarget(undefined)).toEqual({});
  });

  const goal = "2f1c6c1e-7a51-4b43-9d0e-5a4d6e0c9a11";
  const savings: SavingsCard = {
    kind: "savings",
    totalKobo: 6_000_000,
    plans: [
      {
        id: "acct:NS001",
        product: "Anytime",
        kind: "anytime",
        balanceKobo: 5_000_000,
        interestKobo: 0,
      },
      {
        id: goal,
        product: "New laptop",
        kind: "goal",
        balanceKobo: 1_000_000,
        interestKobo: 0,
        targetKobo: 40_000_000,
      },
      { id: "empty-goal", product: "New phone", kind: "goal", balanceKobo: 0, interestKobo: 0 },
    ],
  };

  it("withdraw asks for a quote with the real product code", async () => {
    mocked.savingsQuote.mockResolvedValue({ ok: false, message: "Stop here." });
    render(<SavingsCardView card={savings} ctx={makeCtx()} />);
    fireEvent.click(screen.getByRole("button", { name: "Withdraw" }));
    fireEvent.change(await screen.findByLabelText("Amount in Naira"), {
      target: { value: "5000" },
    });
    // A goal with nothing in it is not offered to withdraw from.
    expect(screen.queryByRole("radio", { name: /New phone/ })).toBeNull();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    });
    expect(mocked.savingsQuote).toHaveBeenCalledWith({
      action: "withdraw",
      amountNaira: 5000,
      product: "NS001",
    });
  });

  it("adding money to a goal sends goalId", async () => {
    mocked.savingsQuote.mockResolvedValue({ ok: false, message: "Stop here." });
    render(<SavingsCardView card={savings} ctx={makeCtx()} />);
    fireEvent.click(screen.getByRole("button", { name: "Add money" }));
    fireEvent.change(await screen.findByLabelText("Amount in Naira"), {
      target: { value: "2000" },
    });
    fireEvent.click(screen.getByRole("radio", { name: /New laptop/ }));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    });
    expect(mocked.savingsQuote).toHaveBeenCalledWith({
      action: "deposit",
      amountNaira: 2000,
      goalId: goal,
    });
  });

  it("a cancelled approval comes back to the amount sheet with the amount kept", async () => {
    mocked.savingsQuote.mockResolvedValue({
      reference: "SAV9",
      summary: "Save ₦5,000.00 to Anytime",
    });
    const ctx = makeCtx({ approve: vi.fn(() => Promise.resolve(null)) });
    render(<SavingsCardView card={savings} ctx={ctx} />);
    fireEvent.click(screen.getByRole("button", { name: "Add money" }));
    fireEvent.change(await screen.findByLabelText("Amount in Naira"), {
      target: { value: "5000" },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    });
    expect(ctx.approve).toHaveBeenCalledWith(
      expect.objectContaining({ reference: "SAV9", instant: true, working: "Saving your money…" }),
    );
    expect(mocked.savingsExecute).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Amount in Naira")).toHaveValue("5000");
    // Never "Waiting for your approval…" on the card.
    expect(screen.queryByText(/Waiting for your approval/)).toBeNull();
  });

  it("deleting a goal asks first, and one tap sends one delete", async () => {
    let done!: (v: { ok: boolean }) => void;
    mocked.deleteGoal.mockReturnValue(new Promise((r) => (done = r)));
    mocked.getSavings.mockResolvedValue({ ...savings, plans: savings.plans.slice(0, 2) });
    render(<SavingsCardView card={savings} ctx={makeCtx()} />);
    fireEvent.click(screen.getByRole("button", { name: "Delete goal New phone" }));
    expect(mocked.deleteGoal).not.toHaveBeenCalled();
    expect(screen.getByText("Delete this goal for good?")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(mocked.deleteGoal).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Delete goal New phone" })).toBeDisabled();
    await act(async () => done({ ok: true }));
    expect(mocked.deleteGoal).toHaveBeenCalledWith("empty-goal");
  });

  it("the lock periods offered when the list cannot load are the server's (no 30 days)", async () => {
    mocked.savingsProducts.mockRejectedValue(new Error("offline"));
    render(<SavingsCardView card={savings} ctx={makeCtx()} />);
    fireEvent.click(screen.getByRole("button", { name: "Lock" }));
    expect(await screen.findByRole("radio", { name: "270 days" })).toBeInTheDocument();
    expect(screen.queryByRole("radio", { name: "30 days" })).toBeNull();
  });
});

// ---------------------------------------------------------------------------

describe("approveAndExecute", () => {
  const quote = {
    reference: "REF1",
    summary: "Fund your Nella card: ₦5,000.00",
    amountKobo: 500_000,
  };

  it("a wrong PIN is asked again in the same sheet for the SAME reference", async () => {
    const execute = vi
      .fn()
      .mockResolvedValueOnce({
        ok: false,
        code: "wrong_pin",
        message: "That PIN is not correct. 4 tries left.",
      })
      .mockResolvedValueOnce({ ok: true, message: "Done." });
    const ctx = sheetCtx(["0000", "1234"]);
    const outcome = await approveAndExecute({
      ctx,
      quote,
      purpose: "card_fund",
      title: "Fund card",
      execute,
      working: "Funding your card…",
    });
    expect(outcome).toEqual({ state: "done", message: "Done." });
    // One sheet, two tries, one reference; never a fresh quote.
    expect(ctx.approve).toHaveBeenCalledTimes(1);
    expect(execute).toHaveBeenNthCalledWith(1, "REF1", { pin: "0000" });
    expect(execute).toHaveBeenNthCalledWith(2, "REF1", { pin: "1234" });
    expect(ctx.notes).toEqual(["That PIN is not correct. 4 tries left."]);
  });

  it("cancel after a wrong PIN is a cancel, not a failure", async () => {
    const execute = vi.fn().mockResolvedValue({ ok: false, code: "wrong_pin", message: "Wrong." });
    const outcome = await approveAndExecute({
      ctx: sheetCtx(["0000", null]),
      quote,
      purpose: "savings",
      title: "Add to savings",
      execute,
    });
    expect(outcome).toEqual({ state: "cancelled" });
    expect(execute).toHaveBeenCalledTimes(1);
  });

  it("a lost answer or a server fault is unknown, never failed, and is sent once", async () => {
    for (const status of [0, 502]) {
      const execute = vi.fn().mockRejectedValue(new ApiError(status, "x", "Something went wrong."));
      const outcome = await approveAndExecute({
        ctx: sheetCtx(["1234"]),
        quote,
        purpose: "card_fund",
        title: "Fund card",
        execute,
        what: "the ₦5,000 for your card",
      });
      expect(outcome.state).toBe("unknown");
      expect(outcome).toMatchObject({
        message: expect.stringContaining("the ₦5,000 for your card"),
      });
      expect(execute).toHaveBeenCalledTimes(1);
    }
  });

  it('the server saying "still running" is unknown too', async () => {
    for (const res of [
      { ok: false, code: "issue_in_progress", message: "Your card is still being made." },
      {
        ok: false,
        code: "unknown",
        status: "UNKNOWN",
        message: "No clear answer from our partner.",
      },
      { ok: false, code: "already_processed", status: "PROCESSING", message: "Still confirming." },
    ]) {
      const outcome = await approveAndExecute({
        ctx: sheetCtx(["1234"]),
        quote,
        purpose: "card_issue",
        title: "x",
        execute: vi.fn().mockResolvedValue(res),
      });
      expect(outcome).toEqual({ state: "unknown", message: res.message, answered: true });
    }
  });

  it("biometric over the limit falls back to the PIN for the same reference", async () => {
    const execute = vi
      .fn()
      .mockResolvedValueOnce({
        ok: false,
        code: "pin_required",
        message: "Use your PIN for this one.",
      })
      .mockResolvedValueOnce({ ok: true, message: "Done." });
    const bio: Approval = { biometric: { keyId: "k", challenge: "c", proof: "p" } };
    const asked: (boolean | undefined)[] = [];
    const approve: CardContext["approve"] = async (request) => {
      const first = await request.run!(bio);
      asked.push(first?.pinOnly);
      await request.run!({ pin: "1234" });
      return { pin: "1234" };
    };
    const outcome = await approveAndExecute({
      ctx: makeCtx({ approve }),
      quote,
      purpose: "card_fund",
      title: "Fund card",
      execute,
    });
    expect(asked).toEqual([true]);
    expect(outcome.state).toBe("done");
  });

  it("a chat that only hands back the approval (no run) still executes once", async () => {
    const execute = vi.fn().mockResolvedValue({ ok: true, message: "Done." });
    const outcome = await approveAndExecute({
      ctx: makeCtx(),
      quote,
      purpose: "card_fund",
      title: "Fund card",
      execute,
    });
    expect(outcome.state).toBe("done");
    expect(execute).toHaveBeenCalledTimes(1);
  });
});

describe("quoteLines", () => {
  it("turns the server's lines into rows and keeps sentences as sentences", () => {
    expect(
      quoteLines({
        reference: "L1",
        amountKobo: 2_000_000,
        summary:
          "Lock ₦20,000.00 for 90 days\nRate: 3.00% per year\nMatures on 29 Mar 2027. It cannot be withdrawn before then.",
      }),
    ).toEqual([
      { label: "", value: "Lock ₦20,000.00 for 90 days" },
      { label: "Rate", value: "3.00% per year" },
      { label: "", value: "Matures on 29 Mar 2027. It cannot be withdrawn before then." },
    ]);
  });
  it("adds the total once, and an amount only when the words do not state it", () => {
    expect(
      quoteLines({
        reference: "C1",
        summary: "Virtual card creation fee: ₦1,000.00",
        totalKobo: 100_000,
      }),
    ).toEqual([
      { label: "Virtual card creation fee", value: "₦1,000.00" },
      { label: "Total", value: "₦1,000" },
    ]);
    expect(
      quoteLines({ reference: "S1", summary: "From your Nella wallet.", amountKobo: 500_000 })[0],
    ).toEqual({
      label: "Amount",
      value: "₦5,000",
    });
  });
});

// ---------------------------------------------------------------------------

describe("ApprovalSheet", () => {
  const base: ApprovalRequest = {
    purpose: "transfer",
    reference: "SEND1",
    title: "Send USDT",
    lines: [
      { label: "You send", value: "10 USDT" },
      { label: "To", value: "0x52908400098527886E0F7030069857D2E4169EE7" },
    ],
    pinOnly: true,
  };
  const typePin = (pin: string) =>
    fireEvent.change(screen.getByLabelText("4-digit PIN"), { target: { value: pin } });

  it("keeps a long wallet address inside the sheet (it wraps; rows can shrink)", () => {
    render(
      <ApprovalSheet request={base} phone="2348011110007" biometric={null} onResult={vi.fn()} />,
    );
    const to = screen.getByText("0x52908400098527886E0F7030069857D2E4169EE7");
    expect(to.className).toContain("break-all");
    expect(to.className).toContain("min-w-0");
    expect(to.closest("dl")?.className).toContain("min-w-0");
  });

  it("appears in place when it takes over from an open sheet", () => {
    render(
      <ApprovalSheet
        request={{ ...base, instant: true }}
        phone="2348011110007"
        biometric={null}
        onResult={vi.fn()}
      />,
    );
    expect(screen.getByRole("dialog").className).toContain("nella-instant");
    expect(document.querySelector(".nella-instant-overlay")).toBeTruthy();
  });

  it("stays open while the payment is in flight, shows the progress and cannot be cancelled", async () => {
    let answer!: (v: undefined) => void;
    const run = vi.fn(() => new Promise<undefined>((r) => (answer = r)));
    const onResult = vi.fn();
    render(
      <ApprovalSheet
        request={{ ...base, run, working: "Sending your USDT…" }}
        phone="2348011110007"
        biometric={null}
        onResult={onResult}
      />,
    );
    typePin("1234");
    expect(await screen.findByText("Sending your USDT…")).toBeInTheDocument();
    expect(run).toHaveBeenCalledWith({ pin: "1234" });
    expect(onResult).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "Cancel" })).toBeNull();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onResult).not.toHaveBeenCalled();
    await act(async () => answer(undefined));
    expect(onResult).toHaveBeenCalledTimes(1);
    expect(onResult).toHaveBeenCalledWith({ pin: "1234" });
  });

  it("a wrong PIN is said in the sheet and the PIN is asked again; nothing is handed back", async () => {
    const run = vi
      .fn()
      .mockResolvedValueOnce({ again: "Wrong PIN. You have 2 tries left." })
      .mockResolvedValueOnce(undefined);
    const onResult = vi.fn();
    render(
      <ApprovalSheet
        request={{ ...base, run }}
        phone="2348011110007"
        biometric={null}
        onResult={onResult}
      />,
    );
    typePin("0000");
    expect(await screen.findByRole("alert")).toHaveTextContent("Wrong PIN. You have 2 tries left.");
    expect(onResult).not.toHaveBeenCalled();
    expect(screen.getByLabelText("4-digit PIN")).toHaveValue("");
    typePin("1234");
    await waitFor(() => expect(onResult).toHaveBeenCalledWith({ pin: "1234" }));
    expect(run).toHaveBeenCalledTimes(2);
  });

  it("without run it hands the approval back at once, as before", () => {
    const onResult = vi.fn();
    render(
      <ApprovalSheet request={base} phone="2348011110007" biometric={null} onResult={onResult} />,
    );
    typePin("1234");
    expect(onResult).toHaveBeenCalledWith({ pin: "1234" });
  });
});

// ---------------------------------------------------------------------------

describe("virtual card: a creation that did not plainly finish", () => {
  const issueQuote = {
    reference: "NLC1",
    summary: "Virtual card creation fee: ₦1,000.00",
    totalKobo: 100_000,
  };

  it("after a lost answer the button is gone, the card is re-read, and it appears without a second approval", async () => {
    vi.useFakeTimers();
    mocked.cardIssueQuote.mockResolvedValue(issueQuote);
    mocked.cardIssueExecute.mockRejectedValue(new ApiError(0, "network", "You’re offline."));
    mocked.getCard.mockResolvedValueOnce(noCard).mockResolvedValueOnce(liveCard);
    const ctx = makeCtx();
    render(<VirtualCardView card={noCard} ctx={ctx} />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Get my card/ }));
    });
    expect(mocked.cardIssueExecute).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("button", { name: /Get my card/ })).toBeNull();
    expect(screen.getByText(/Your card is being confirmed/)).toBeInTheDocument();
    expect(screen.getByText(/don’t try again/)).toBeInTheDocument();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(ISSUE_POLL_MS);
    });
    expect(mocked.getCard).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("button", { name: /Get my card/ })).toBeNull();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(ISSUE_POLL_MS);
    });
    expect(screen.getByText("Your Nella card")).toBeInTheDocument();
    expect(screen.getByText("Your card has been made.")).toBeInTheDocument();
    // Never a second quote or approval.
    expect(mocked.cardIssueQuote).toHaveBeenCalledTimes(1);
    expect(ctx.approve).toHaveBeenCalledTimes(1);
  });

  it("the lock outlives the card: a second copy of the offer is locked too, and the re-reading is bounded", async () => {
    vi.useFakeTimers();
    mocked.cardIssueQuote.mockResolvedValue(issueQuote);
    mocked.cardIssueExecute.mockRejectedValue(
      new ApiError(504, "timeout", "Something went wrong."),
    );
    mocked.getCard.mockResolvedValue(noCard);
    const first = render(<VirtualCardView card={noCard} ctx={makeCtx()} />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Get my card/ }));
    });
    first.unmount();
    render(<VirtualCardView card={noCard} ctx={makeCtx()} />);
    expect(screen.queryByRole("button", { name: /Get my card/ })).toBeNull();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(ISSUE_CONFIRM_MS + ISSUE_POLL_MS);
    });
    const calls = mocked.getCard.mock.calls.length;
    expect(calls).toBeGreaterThan(5);
    expect(calls).toBeLessThanOrEqual(ISSUE_CONFIRM_MS / ISSUE_POLL_MS + 2);
    // Only now may they try again, told what to check first.
    expect(screen.getByRole("button", { name: /Get my card/ })).toBeEnabled();
    expect(screen.getByText(/no new card has appeared/)).toBeInTheDocument();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(ISSUE_POLL_MS * 4);
    });
    expect(mocked.getCard.mock.calls.length).toBe(calls);
  });

  it("the server's states replace the button, with the case line", () => {
    for (const state of ["creating", "confirming", "with_team"] as const) {
      const { unmount } = render(
        <VirtualCardView
          card={{
            ...noCard,
            eligible: false,
            reason: "Our team is fixing it.",
            issue: { state, message: "Our team is fixing it.", caseRef: "NS-10042" },
            checks: [{ key: "one_card", label: "One card per account", ok: true }],
          }}
          ctx={makeCtx()}
        />,
      );
      expect(screen.queryByRole("button", { name: /Get my card/ })).toBeNull();
      expect(screen.getByText("Our team is fixing it.")).toBeInTheDocument();
      expect(screen.getByText("Case NS-10042")).toBeInTheDocument();
      // No row of green ticks inviting another go.
      expect(screen.queryByText("Before you approve")).toBeNull();
      unmount();
    }
  });

  it("an unfinished card says where it stands and has no Close, Fund or Show details", () => {
    const open = vi.fn(() => true);
    render(
      <VirtualCardView
        card={{
          ...liveCard,
          card: { ...liveCard.card!, status: "pending", balanceKobo: 0 },
          issue: {
            state: "finishing",
            message: "Our team is finishing your card.",
            caseRef: "NS-10043",
          },
        }}
        ctx={makeCtx({ open })}
      />,
    );
    expect(screen.getByText("Being finished…")).toBeInTheDocument();
    expect(screen.getByText("Our team is finishing your card.")).toBeInTheDocument();
    expect(screen.getByText("Case NS-10043")).toBeInTheDocument();
    for (const name of ["Close card", "Fund", "Move to wallet", "Show details", "Freeze"])
      expect(screen.queryByRole("button", { name })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "View case" }));
    expect(open).toHaveBeenCalledWith("support");
  });

  it('"you already have a card" shows the card, not a Try again card', async () => {
    mocked.cardIssueQuote.mockResolvedValue(issueQuote);
    mocked.cardIssueExecute.mockResolvedValue({
      ok: false,
      code: "has_card",
      message: "You already have a Nella virtual card — one card per account.",
      failure: {
        kind: "failure",
        title: "Your card was not created",
        what: "You already have a Nella virtual card — one card per account.",
        money: "not_moved",
        action: { kind: "retry", label: "Try again", say: "Get a virtual card" },
      },
    } as never);
    mocked.getCard.mockResolvedValue(liveCard);
    const ctx = makeCtx();
    render(<VirtualCardView card={noCard} ctx={ctx} />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Get my card/ }));
    });
    await waitFor(() => expect(screen.getByText("Your Nella card")).toBeInTheDocument());
    expect(ctx.post).not.toHaveBeenCalled();
  });

  it("a half-made card's failure card gets a title that matches, and no Try again", () => {
    const fixed = issueFailureCard({
      kind: "failure",
      title: "Your card was not created",
      what: 'Your card was created at the bank, but I could not finish setting it up. Reply "support" if you need help.',
      money: "not_moved",
      action: { kind: "retry", label: "Try again", say: "Get a virtual card" },
    });
    expect(fixed.title).toBe("Your card is almost ready");
    expect(fixed.action.kind).toBe("open");
    expect(fixed.what).not.toMatch(/reply/i);
  });

  it("a balance the bank could not give is not shown as ₦0, and money can still move back", () => {
    render(
      <VirtualCardView
        card={{ ...liveCard, card: { ...liveCard.card!, balanceKobo: 0, balanceKnown: false } }}
        ctx={makeCtx()}
      />,
    );
    expect(screen.getByText("Unavailable just now")).toBeInTheDocument();
    expect(screen.queryByText("₦0")).toBeNull();
    expect(screen.getByRole("button", { name: "Move to wallet" })).toBeEnabled();
  });

  it("a frozen card can still move its money back, and says so", () => {
    render(
      <VirtualCardView
        card={{ ...liveCard, card: { ...liveCard.card!, status: "frozen" } }}
        ctx={makeCtx()}
      />,
    );
    expect(screen.getByRole("button", { name: "Move to wallet" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Fund" })).toBeDisabled();
    expect(screen.getByText(/still move its money back to your wallet/)).toBeInTheDocument();
  });

  it('"fund my card 5000": the amount is already in the sheet; a refusal keeps it there', async () => {
    mocked.cardFundQuote.mockResolvedValue({
      reference: "F1",
      summary: "Fund your Nella card: ₦5,000.00",
      amountKobo: 500_000,
    });
    mocked.cardFundExecute.mockResolvedValue({
      ok: false,
      message: "The bank refused that. Nothing moved.",
    });
    mocked.getCard.mockResolvedValue(liveCard);
    const ctx = makeCtx();
    const asked = withAccountAsk(liveCard, "card_fund", 5000).card;
    render(<VirtualCardView card={asked} ctx={ctx} />);
    fireEvent.click(screen.getByRole("button", { name: "Fund" }));
    const field = await screen.findByLabelText("Amount in Naira");
    expect(field).toHaveValue("5,000");
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    });
    expect(ctx.approve).toHaveBeenCalledWith(
      expect.objectContaining({ reference: "F1", working: "Funding your card…", instant: true }),
    );
    expect(await screen.findByText("The bank refused that. Nothing moved.")).toBeInTheDocument();
    expect(screen.getByLabelText("Amount in Naira")).toHaveValue("5,000");
    expect(ctx.post).not.toHaveBeenCalled();
  });
});

describe("card words and readers", () => {
  it("says WhatsApp-only instructions the app's way", () => {
    expect(appCardWords('That card is blocked. Say "unblock my card" first.')).toBe(
      "This card is frozen. Unfreeze it first, then move the money.",
    );
    expect(appCardWords('Please try again in a moment — if it is urgent, reply "support".')).toBe(
      "Please try again in a moment — if it is urgent, open Help & support in your menu.",
    );
  });

  it("reads the server's issue states, and an unknown one as the safe one", () => {
    expect(readCardIssueState({ state: "with_team", message: "m", caseRef: "NS-1" })).toEqual({
      state: "with_team",
      message: "m",
      caseRef: "NS-1",
    });
    expect(readCardIssueState({ state: "something_new" })?.state).toBe("confirming");
    expect(readCardIssueState({})).toBeUndefined();
    const card = normalizeCard({
      kind: "virtual_card",
      eligible: true,
      card: { id: "c", last4: "1", status: "active", balanceKobo: 0, balanceKnown: false },
      issue: { state: "finishing" },
    });
    expect(card).toMatchObject({ issue: { state: "finishing" }, card: { balanceKnown: false } });
    // Today's server (no such fields) reads as before.
    const old = normalizeCard({
      kind: "virtual_card",
      eligible: true,
      card: { id: "c", balanceKobo: 5 },
    });
    expect(old).not.toHaveProperty("issue");
    expect((old as VirtualCardCard).card).not.toHaveProperty("balanceKnown");
  });

  it("withAccountAsk carries the amount and corrects a hint that would be wrong", () => {
    expect(withAccountAsk(liveCard, "card_fund", 5000).card.ask).toEqual({
      action: "fund",
      amountNaira: 5000,
    });
    expect(withAccountAsk(liveCard, "card_fund", null).card).toBe(liveCard);
    expect(withAccountAsk(liveCard, "card_issue", null).hint).toMatch(/already have a Nella card/);
    expect(withAccountAsk(noCard, "card_fund", 5000).hint).toMatch(/don’t have a Nella card yet/);
    expect(withAccountAsk(noCard, "card_issue", null).hint).toBeUndefined();
  });

  it('groups designs under their style so two "Classic Blue" are told apart', () => {
    const groups = groupDesigns([
      { style: "curve:classic-blue", name: "Classic Blue" },
      { style: "minimal:classic-blue", name: "Classic Blue" },
      { style: "curve:christmas", name: "Christmas Edition" },
    ]);
    expect(groups.map((g) => [g.name, g.items.length])).toEqual([
      ["Premium Curve", 2],
      ["Minimal Signature", 1],
    ]);
  });
});

// ---------------------------------------------------------------------------

describe("crypto", () => {
  it("words, amounts and the deposit minimum", () => {
    expect(
      crypto.appCryptoWords(
        'The minimum purchase is 2 USDT (about ₦3,225). Say e.g. "buy 2 usdt".',
      ),
    ).toBe("The minimum purchase is 2 USDT (about ₦3,225).");
    expect(
      crypto.appCryptoWords('That address was refused. Reply "support" if you need help.'),
    ).toBe("That address was refused. Open Help & support in your menu if you need help.");
    expect(crypto.withToken("1 USDT", "USDT")).toBe("1 USDT");
    expect(crypto.withToken("1", "USDT")).toBe("1 USDT");
    // Never shown as more than is held.
    expect(crypto.tokenText(12.34567891, "USDT")).toBe("12.345678 USDT");
    expect(crypto.tokenText(25.5, "USDT")).toBe("25.5 USDT");
    expect(crypto.shortAddress("0x52908400098527886E0F7030069857D2E4169EE7")).toBe("0x5290…9EE7");
  });

  const home: crypto.CryptoHome = {
    ok: true,
    buyOpen: true,
    sendOpen: true,
    depositOpen: true,
    needsVerify: false,
    pairs: [],
    trade: {
      token: "USDT",
      network: "BEP20",
      networkLabel: "BNB Smart Chain (BEP20)",
      buyRate: 1612.5,
      buyRateSource: "recent",
      sellRate: 1540.25,
      buyMinTokens: 2,
      buyMinKobo: 322_500,
      sellMinTokens: 1,
    },
    holdings: [
      { token: "USDT", network: "BEP20", label: "USDT", amount: 12.34567891, nairaKobo: 1_900_000 },
    ],
    recent: [],
    risk: "Crypto is not a bank deposit.",
  };
  const quoteOf = (reference: string, expiresIn: number): crypto.CryptoQuote => ({
    ok: true,
    reference,
    token: "USDT",
    summary: [{ label: "Total you pay", value: "₦20,000.00" }],
    expiresIn,
    totalKobo: 2_000_000,
  });

  it('"Get a new price" prices the SAME ask again; it never empties the form', async () => {
    mockedCrypto.cryptoHome.mockResolvedValue(home);
    mockedCrypto.cryptoBuyQuote
      .mockResolvedValueOnce(quoteOf("B1", 0))
      .mockResolvedValueOnce(quoteOf("B2", 180));
    render(
      <CryptoHomeCard
        card={{ kind: "crypto", home: { action: "buy", nairaKobo: 2_000_000 } }}
        ctx={makeCtx()}
      />,
    );
    const see = await screen.findByRole("button", { name: "See the price" });
    await act(async () => {
      fireEvent.click(see);
    });
    expect(mockedCrypto.cryptoBuyQuote).toHaveBeenLastCalledWith({ amountKobo: 2_000_000 });
    expect(screen.getByText("This price has expired.")).toBeInTheDocument();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Get a new price" }));
    });
    expect(mockedCrypto.cryptoBuyQuote).toHaveBeenCalledTimes(2);
    expect(mockedCrypto.cryptoBuyQuote).toHaveBeenLastCalledWith({ amountKobo: 2_000_000 });
    expect(screen.getByRole("button", { name: "Approve purchase" })).toBeInTheDocument();
    // Back to the form: the amount is still there.
    fireEvent.click(screen.getByRole("button", { name: "Change the details" }));
    expect(screen.getByRole("button", { name: "See the price" })).toBeEnabled();
    expect(screen.getByDisplayValue("20000")).toBeInTheDocument();
  });

  it("a cancelled PIN comes back to the review of the send, with the address kept", async () => {
    const address = "0x52908400098527886E0F7030069857D2E4169EE7";
    mockedCrypto.cryptoHome.mockResolvedValue(home);
    mockedCrypto.cryptoSendQuote.mockResolvedValue({
      ...quoteOf("S1", 180),
      summary: [
        { label: "You send", value: "10 USDT" },
        { label: "To", value: address },
      ],
    });
    const ctx = makeCtx({ approve: vi.fn(() => Promise.resolve(null)) });
    render(
      <CryptoHomeCard
        card={{ kind: "crypto", home: { action: "send", address, tokens: 10 } }}
        ctx={ctx}
      />,
    );
    fireEvent.click(await screen.findByRole("checkbox"));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Review send" }));
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Approve send" }));
    });
    expect(ctx.approve).toHaveBeenCalledWith(
      expect.objectContaining({ reference: "S1", pinOnly: true, instant: true }),
    );
    // Still on the review; the form behind it has the address, amount and tick.
    expect(screen.getByRole("button", { name: "Approve send" })).toBeEnabled();
    fireEvent.click(screen.getByRole("button", { name: "Change the details" }));
    expect(screen.getByDisplayValue(address)).toBeInTheDocument();
    expect(screen.getByDisplayValue("10")).toBeInTheDocument();
    expect(screen.getByRole("checkbox")).toBeChecked();
  });

  it("a balance that could not be read is not shown as 0", async () => {
    mockedCrypto.cryptoHome.mockResolvedValue({
      ...home,
      holdings: [],
      holdingsError: "Your crypto balance could not be read just now. Pull to refresh in a minute.",
    });
    render(<CryptoHomeCard card={{ kind: "crypto", home: {} }} ctx={makeCtx()} />);
    expect(await screen.findByText("— USDT")).toBeInTheDocument();
    expect(screen.queryByText("0 USDT")).toBeNull();
    expect(screen.getByText(/Tap the refresh button above in a minute/)).toBeInTheDocument();
  });
});
