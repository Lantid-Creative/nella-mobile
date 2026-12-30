// Fix round 2, 31 Dec 2026 — audit 2, area app-card-savings (the app side):
// lost answers on card, savings and crypto moves; the name-rule card offer;
// deleting a goal that has money; "Help & support" wording.
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CardContext, SavingsCard, VirtualCardCard } from "@/lib/cards";

vi.mock("@/lib/secure-screen", () => ({ setSecureScreen: vi.fn(() => Promise.resolve()) }));
vi.mock("@/lib/api-v2", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api-v2")>();
  return {
    ...actual,
    getCard: vi.fn(),
    cardFundQuote: vi.fn(),
    cardFundExecute: vi.fn(),
    getSavings: vi.fn(),
    savingsQuote: vi.fn(),
    savingsExecute: vi.fn(),
    deleteGoal: vi.fn(),
  };
});
vi.mock("@/lib/crypto-api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/crypto-api")>();
  return {
    ...actual,
    cryptoHome: vi.fn(),
    cryptoSendQuote: vi.fn(),
    cryptoSendExecute: vi.fn(),
    settleCryptoSend: vi.fn(),
  };
});

import { ApiError } from "@/lib/api";
import * as api from "@/lib/api-v2";
import * as crypto from "@/lib/crypto-api";
import { CryptoHomeCard } from "@/components/cards/crypto";
import { MOVE_CHECK_MS, MOVE_POLL_MS } from "@/components/cards/parts";
import { SavingsCard as SavingsCardView } from "@/components/cards/savings";
import {
  VirtualCardCard as VirtualCardView,
  appCardWords,
  resetCardIssueMemory,
} from "@/components/cards/virtual-card";

const mocked = vi.mocked(api);
const mockedCrypto = vi.mocked(crypto);

const makeCtx = (overrides: Partial<CardContext> = {}): CardContext => ({
  say: vi.fn(),
  post: vi.fn(),
  approve: vi.fn(() => Promise.resolve({ pin: "1234" })),
  ...overrides,
});

const liveCard = (balanceKobo: number): VirtualCardCard => ({
  kind: "virtual_card",
  eligible: true,
  card: {
    id: "card_1",
    last4: "4821",
    expiry: "09/29",
    brand: "Verve",
    holder: "ADA OBI",
    status: "active",
    balanceKobo,
    design: "curve:classic-blue",
    currency: "NGN",
  },
});

beforeEach(() => {
  vi.clearAllMocks();
  resetCardIssueMemory();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("app-card-savings-R5: the menu item's real name", () => {
  it('says "Help & support", never "Get help in the menu"', () => {
    expect(appCardWords('If it is urgent, reply "support".')).toBe(
      "If it is urgent, open Help & support in your menu.",
    );
    expect(
      crypto.appCryptoWords('That address was refused. Reply "support" if you need help.'),
    ).toBe("That address was refused. Open Help & support in your menu if you need help.");
  });
});

describe("app-card-savings-1: a name the card system cannot print", () => {
  it("offers Get help (Help & support), with Get my card still closed", () => {
    const open = vi.fn(() => true);
    const card: VirtualCardCard = {
      kind: "virtual_card",
      card: null,
      eligible: false,
      reason:
        "The bank's card system does not allow a hyphen or symbol in the name on your account, so it cannot create your card yet. Nothing has been charged to your wallet. Our team will fix it with the bank and let you know in the app.",
      price: { feeKobo: 60_000, bankFeeKobo: 40_000, totalKobo: 100_000 },
    };
    render(<VirtualCardView card={card} ctx={makeCtx({ open })} />);
    expect(screen.getByRole("button", { name: /Get my card/ })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Get help" }));
    expect(open).toHaveBeenCalledWith("support");
  });
});

describe("app-card-savings-2: a card fund whose answer was lost", () => {
  it("locks Fund with Checking…, re-reads the card every 5 s, and frees it when the balance moves", async () => {
    mocked.cardFundQuote.mockResolvedValue({
      reference: "F1",
      summary: "Fund your Nella card: ₦5,000.00",
      amountKobo: 500_000,
    });
    mocked.cardFundExecute.mockRejectedValue(new ApiError(0, "network", "You’re offline."));
    mocked.getCard
      .mockResolvedValueOnce(liveCard(1_250_000)) // the read straight after
      .mockResolvedValueOnce(liveCard(1_250_000)) // 5 s: not yet
      .mockResolvedValueOnce(liveCard(1_750_000)); // 10 s: it went through
    const ctx = makeCtx();
    render(<VirtualCardView card={liveCard(1_250_000)} ctx={ctx} />);
    fireEvent.click(screen.getByRole("button", { name: "Fund" }));
    fireEvent.change(await screen.findByLabelText("Amount in Naira"), {
      target: { value: "5000" },
    });
    vi.useFakeTimers();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    });
    expect(mocked.cardFundExecute).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Checking…" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Move to wallet" })).toBeDisabled();
    expect(screen.getByText(/Checking your card balance/)).toBeInTheDocument();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(MOVE_POLL_MS);
    });
    expect(screen.getByRole("button", { name: "Checking…" })).toBeDisabled();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(MOVE_POLL_MS);
    });
    expect(screen.getByRole("button", { name: "Fund" })).toBeEnabled();
    expect(screen.getByText("Your card balance has been updated.")).toBeInTheDocument();
    // The move was never sent again, and no second quote was made.
    expect(mocked.cardFundExecute).toHaveBeenCalledTimes(1);
    expect(mocked.cardFundQuote).toHaveBeenCalledTimes(1);
  });

  it("an unread balance before the move is not taken as the move landing (review fix)", async () => {
    const unread: VirtualCardCard = {
      ...liveCard(0),
      card: { ...liveCard(0).card!, balanceKnown: false },
    };
    mocked.cardFundQuote.mockResolvedValue({
      reference: "F2",
      summary: "Fund your Nella card: ₦5,000.00",
      amountKobo: 500_000,
    });
    mocked.cardFundExecute.mockRejectedValue(new ApiError(0, "network", "You’re offline."));
    // The balance can be read again, unchanged by the move: not "updated".
    mocked.getCard.mockResolvedValue(liveCard(1_250_000));
    render(<VirtualCardView card={unread} ctx={makeCtx()} />);
    fireEvent.click(screen.getByRole("button", { name: "Fund" }));
    fireEvent.change(await screen.findByLabelText("Amount in Naira"), {
      target: { value: "5000" },
    });
    vi.useFakeTimers();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(MOVE_POLL_MS * 2);
    });
    expect(screen.getByRole("button", { name: "Checking…" })).toBeDisabled();
    expect(screen.queryByText("Your card balance has been updated.")).toBeNull();
  });
});

describe("app-card-savings-2: a savings move whose answer was lost", () => {
  const savings: SavingsCard = {
    kind: "savings",
    totalKobo: 5_000_000,
    plans: [
      {
        id: "acct:NS001",
        product: "Anytime",
        kind: "anytime",
        balanceKobo: 5_000_000,
        interestKobo: 0,
      },
    ],
  };

  it("locks Add money for at most 2 minutes, then frees it with a plain line", async () => {
    mocked.savingsQuote.mockResolvedValue({ reference: "SAV1", summary: "Amount: ₦5,000.00" });
    mocked.savingsExecute.mockRejectedValue(new ApiError(504, "timeout", "Something went wrong."));
    mocked.getSavings.mockResolvedValue(savings);
    render(<SavingsCardView card={savings} ctx={makeCtx()} />);
    fireEvent.click(screen.getByRole("button", { name: "Add money" }));
    fireEvent.change(await screen.findByLabelText("Amount in Naira"), {
      target: { value: "5000" },
    });
    vi.useFakeTimers();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    });
    expect(screen.getByRole("button", { name: "Checking…" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Lock" })).toBeDisabled();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(MOVE_CHECK_MS + MOVE_POLL_MS);
    });
    expect(screen.getByRole("button", { name: "Add money" })).toBeEnabled();
    expect(screen.getByText(/checked for 2 minutes/)).toBeInTheDocument();
    expect(mocked.savingsExecute).toHaveBeenCalledTimes(1);
    expect(mocked.getSavings.mock.calls.length).toBeGreaterThanOrEqual(20);
  });
});

describe("app-card-savings-9: a goal with money can be deleted", () => {
  it("asks, naming the money that stays in savings, then deletes", async () => {
    const goal = "2f1c6c1e-7a51-4b43-9d0e-5a4d6e0c9a11";
    const card: SavingsCard = {
      kind: "savings",
      totalKobo: 10_000_000,
      plans: [
        {
          id: goal,
          product: "New laptop",
          kind: "goal",
          balanceKobo: 10_000_000,
          interestKobo: 0,
          targetKobo: 40_000_000,
        },
      ],
    };
    mocked.deleteGoal.mockResolvedValue({ ok: true, message: "Goal removed." });
    mocked.getSavings.mockResolvedValue({ ...card, plans: [] });
    render(<SavingsCardView card={card} ctx={makeCtx()} />);
    fireEvent.click(screen.getByRole("button", { name: "Delete goal New laptop" }));
    expect(
      screen.getByText("Delete this goal? ₦100,000 stays in your savings."),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Tap Withdraw, choose the goal/)).toBeNull();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    });
    expect(mocked.deleteGoal).toHaveBeenCalledWith(goal);
  });
});

describe("app-card-savings-R1: a crypto send whose answer was lost", () => {
  const approval = { pin: "1234" };

  it("asks about the SAME reference until the server says sent", async () => {
    const real = await vi.importActual<typeof import("@/lib/crypto-api")>("@/lib/crypto-api");
    let t = 0;
    const execute = vi
      .fn()
      .mockRejectedValueOnce(new ApiError(0, "network", "offline"))
      .mockResolvedValueOnce({
        ok: false,
        code: "no_pending",
        message: "That send is no longer waiting.",
      })
      .mockResolvedValueOnce({
        ok: true,
        code: "already_processed",
        status: "UNKNOWN",
        message: "This send was already approved — do not send it again.",
      })
      .mockResolvedValueOnce({
        ok: true,
        code: "already_processed",
        status: "SENT",
        message: "This send already went — it was not sent twice.",
      });
    const out = await real.settleCryptoSend("S1", approval, {
      execute,
      sleep: async (ms) => {
        t += ms;
      },
      now: () => t,
    });
    expect(out.state).toBe("done");
    expect(execute).toHaveBeenCalledTimes(4);
    for (const call of execute.mock.calls) expect(call).toEqual(["S1", approval]);
  });

  it("stops on a plain no (expired, failed), and gives up after 2 minutes without inventing an answer", async () => {
    const real = await vi.importActual<typeof import("@/lib/crypto-api")>("@/lib/crypto-api");
    let t = 0;
    const clock = { sleep: async (ms: number) => void (t += ms), now: () => t };
    const expired = vi.fn().mockResolvedValue({
      ok: false,
      code: "expired",
      message: "That send expired after 3 minutes, so nothing was sent.",
    });
    expect(
      (await real.settleCryptoSend("S2", approval, { execute: expired, ...clock })).state,
    ).toBe("failed");
    t = 0;
    const failed = vi
      .fn()
      .mockResolvedValue({ ok: false, code: "failed", status: "FAILED", message: "No." });
    expect((await real.settleCryptoSend("S3", approval, { execute: failed, ...clock })).state).toBe(
      "failed",
    );
    t = 0;
    const silent = vi.fn().mockRejectedValue(new ApiError(0, "network", "offline"));
    const end = await real.settleCryptoSend("S4", approval, { execute: silent, ...clock });
    expect(end).toEqual({ state: "unknown", message: real.SEND_STILL_UNKNOWN });
    expect(silent.mock.calls.length).toBe(real.SEND_CHECK_MS / real.SEND_CHECK_POLL_MS);
  });

  it("keeps Send locked (Checking…) while it asks, then says what the server said", async () => {
    const home: crypto.CryptoHome = {
      ok: true,
      buyOpen: true,
      sendOpen: true,
      depositOpen: false,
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
        { token: "USDT", network: "BEP20", label: "USDT", amount: 25.5, nairaKobo: 3_900_000 },
      ],
      recent: [],
      risk: "Crypto is not a bank deposit.",
    };
    const address = "0x52908400098527886E0F7030069857D2E4169EE7";
    mockedCrypto.cryptoHome.mockResolvedValue(home);
    mockedCrypto.cryptoSendQuote.mockResolvedValue({
      ok: true,
      reference: "S9",
      token: "USDT",
      summary: [{ label: "You send", value: "10 USDT" }],
      expiresIn: 180,
    });
    mockedCrypto.cryptoSendExecute.mockRejectedValue(new ApiError(0, "network", "offline"));
    let finish!: (v: crypto.SendSettled) => void;
    mockedCrypto.settleCryptoSend.mockReturnValue(new Promise((r) => (finish = r)));
    const ctx = makeCtx();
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
    expect(mockedCrypto.cryptoSendExecute).toHaveBeenCalledTimes(1);
    expect(mockedCrypto.settleCryptoSend).toHaveBeenCalledWith(
      "S9",
      { pin: "1234" },
      expect.anything(),
    );
    expect(screen.getByRole("button", { name: "Checking…" })).toBeDisabled();
    expect(screen.getByText(/Checking your last send/)).toBeInTheDocument();
    await act(async () => {
      finish({ state: "done", message: "Sent 10 USDT." });
    });
    expect(ctx.post).toHaveBeenLastCalledWith("Sent 10 USDT.");
    expect(screen.getByRole("button", { name: "Send" })).toBeEnabled();
    expect(mockedCrypto.cryptoSendExecute).toHaveBeenCalledTimes(1);
  });
});
