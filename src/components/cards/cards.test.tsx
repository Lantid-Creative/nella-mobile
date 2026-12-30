import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Card, CardContext, SavingsCard, VirtualCardCard } from "@/lib/cards";

vi.mock("@/lib/secure-screen", () => ({ setSecureScreen: vi.fn(() => Promise.resolve()) }));
vi.mock("@/lib/api-v2", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api-v2")>();
  return {
    ...actual,
    revealCard: vi.fn(),
    getCard: vi.fn(),
    freezeCard: vi.fn(),
    getSavings: vi.fn(),
    savingsQuote: vi.fn(),
    savingsExecute: vi.fn(),
    cancelRequest: vi.fn(),
  };
});

import * as api from "@/lib/api-v2";
import { setSecureScreen } from "@/lib/secure-screen";
import { CardView } from "./index";
import { encodeQr } from "./qr";

const mocked = vi.mocked(api);

function makeCtx(overrides: Partial<CardContext> = {}): CardContext {
  return {
    say: vi.fn(),
    post: vi.fn(),
    approve: vi.fn(() => Promise.resolve({ pin: "1234" })),
    ...overrides,
  };
}

const virtualCard: VirtualCardCard = {
  kind: "virtual_card",
  eligible: true,
  card: {
    id: "card_1",
    last4: "4242",
    expiry: "09/29",
    brand: "Mastercard",
    holder: "ADA OBI",
    status: "active",
    balanceKobo: 1_250_000,
    design: "midnight",
    currency: "NGN",
  },
};

beforeEach(() => {
  vi.clearAllMocks();
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText: vi.fn(() => Promise.resolve()) },
  });
});
afterEach(() => {
  vi.useRealTimers();
});

describe("CardView", () => {
  it("dispatches on kind and draws nothing for unknown kinds", () => {
    const ctx = makeCtx();
    const { container, rerender } = render(
      <CardView
        card={{
          kind: "balance",
          balanceKobo: 500_000,
          accountNumber: "1000000001",
          bankName: "VFD Microfinance Bank",
          accountName: "Ada Obi",
        }}
        ctx={ctx}
      />,
    );
    expect(screen.getByText("Available balance")).toBeInTheDocument();
    expect(screen.getByText("₦5,000")).toBeInTheDocument();

    rerender(
      <CardView
        card={{
          kind: "insight",
          title: "Good morning",
          lines: ["₦2,000 came in"],
          chips: ["Show it"],
        }}
        ctx={ctx}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Show it" }));
    expect(ctx.say).toHaveBeenCalledWith("Show it");

    rerender(<CardView card={{ kind: "mystery" } as unknown as Card} ctx={ctx} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("asks the chat to report a problem with a receipt", () => {
    const ctx = makeCtx();
    render(
      <CardView
        card={{
          kind: "receipt",
          receipt: {
            reference: "NLM123",
            at: "2026-12-20T10:00:00Z",
            direction: "out",
            amountKobo: 250_000,
            counterparty: "Chidi Okeke",
            bankName: "GTBank",
            status: "success",
            kind: "transfer",
          },
        }}
        ctx={ctx}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /report a problem/i }));
    expect(ctx.say).toHaveBeenCalledWith("report a problem with NLM123");
    fireEvent.click(screen.getByRole("button", { name: /send again/i }));
    expect(ctx.say).toHaveBeenCalledWith("send ₦2,500 to Chidi Okeke");
  });
});

describe("VirtualCardCard", () => {
  it("reveals details after approval, blocks screenshots, then hides after the timer", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: false });
    mocked.revealCard.mockResolvedValue({
      pan: "5399123412344242",
      cvv: "321",
      expiry: "09/29",
      holder: "ADA OBI",
      hideAfterSec: 60,
    });
    const ctx = makeCtx();
    render(<CardView card={virtualCard} ctx={ctx} />);

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Show details" }));
    });
    expect(ctx.approve).toHaveBeenCalledWith(
      expect.objectContaining({ purpose: "card_reveal", reference: "card_1" }),
    );
    expect(mocked.revealCard).toHaveBeenCalledWith({ pin: "1234" });
    expect(setSecureScreen).toHaveBeenCalledWith(true);
    expect(screen.getByRole("button", { name: "Copy card number" })).toHaveTextContent(
      "5399 1234 1234 4242",
    );
    // CVV and PIN are on the back, as on the WhatsApp card: one tap turns it.
    fireEvent.click(screen.getByRole("button", { name: "Flip the card" }));
    expect(screen.getByRole("button", { name: "Copy cvv" })).toHaveTextContent("321");
    // The secret never goes into the thread.
    expect(ctx.post).not.toHaveBeenCalled();

    await act(async () => {
      vi.advanceTimersByTime(30_000);
    });
    expect(screen.getByText("30")).toBeInTheDocument();

    await act(async () => {
      vi.advanceTimersByTime(31_000);
    });
    expect(screen.queryByText("5399 1234 1234 4242")).not.toBeInTheDocument();
    // Screenshot protection stays on (it is the app default); never lifted here.
    expect(setSecureScreen).not.toHaveBeenCalledWith(false);
    expect(screen.getByRole("button", { name: "Show details" })).toBeInTheDocument();
  });

  it("does nothing secret when approval is cancelled", async () => {
    const ctx = makeCtx({ approve: vi.fn(() => Promise.resolve(null)) });
    render(<CardView card={virtualCard} ctx={ctx} />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Show details" }));
    });
    expect(mocked.revealCard).not.toHaveBeenCalled();
    expect(setSecureScreen).not.toHaveBeenCalledWith(true);
  });

  it("freezes without approval and shows the frozen state only after the server agrees", async () => {
    let resolve!: (v: { ok: boolean; status: "frozen" }) => void;
    mocked.freezeCard.mockReturnValue(new Promise((r) => (resolve = r)));
    const ctx = makeCtx();
    render(<CardView card={virtualCard} ctx={ctx} />);
    fireEvent.click(screen.getByRole("button", { name: "Freeze" }));
    expect(screen.queryByText("Frozen")).not.toBeInTheDocument();
    await act(async () => resolve({ ok: true, status: "frozen" }));
    expect(screen.getByText("Frozen")).toBeInTheDocument();
    expect(ctx.approve).not.toHaveBeenCalled();
  });

  it("shows the price and eligibility when there is no card", () => {
    render(
      <CardView
        card={{
          kind: "virtual_card",
          card: null,
          eligible: false,
          reason: "Fund your wallet with ₦1,000 first.",
          price: { feeKobo: 60_000, bankFeeKobo: 40_000, totalKobo: 100_000 },
        }}
        ctx={makeCtx()}
      />,
    );
    // Owner rule: the card costs ₦1,000, shown as ONE line, never split into fees.
    expect(screen.queryByText("₦600")).not.toBeInTheDocument();
    expect(screen.queryByText("₦400")).not.toBeInTheDocument();
    expect(screen.queryByText(/bank fee/i)).not.toBeInTheDocument();
    expect(screen.getByText("₦1,000")).toBeInTheDocument();
    expect(screen.getByText("Fund your wallet with ₦1,000 first.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /get my card/i })).toBeDisabled();
  });
});

describe("SavingsCard", () => {
  const savings: SavingsCard = {
    kind: "savings",
    totalKobo: 15_000_000,
    plans: [
      {
        id: "p1",
        product: "Anytime",
        kind: "anytime",
        balanceKobo: 5_000_000,
        interestKobo: 12_000,
      },
      {
        id: "g1",
        product: "New laptop",
        kind: "goal",
        balanceKobo: 10_000_000,
        interestKobo: 0,
        targetKobo: 40_000_000,
      },
    ],
    autosave: { amountKobo: 200_000, frequency: "weekly", active: true },
  };

  it("draws plans with goal progress", () => {
    render(<CardView card={savings} ctx={makeCtx()} />);
    expect(screen.getByText("₦150,000")).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "25% of goal" })).toBeInTheDocument();
    expect(screen.getByText(/Autosave ₦2,000 weekly/)).toBeInTheDocument();
  });

  it("adds money through a quote, approval and execute, and only then posts", async () => {
    mocked.savingsQuote.mockResolvedValue({
      reference: "SAV1",
      summary: "Add ₦5,000 to Anytime",
      totalKobo: 500_000,
    });
    mocked.savingsExecute.mockResolvedValue({ ok: true, message: "₦5,000 added to savings." });
    mocked.getSavings.mockResolvedValue({ ...savings, totalKobo: 15_500_000 });
    const ctx = makeCtx();
    render(<CardView card={savings} ctx={ctx} />);
    fireEvent.click(screen.getByRole("button", { name: "Add money" }));
    fireEvent.change(await screen.findByLabelText("Amount in Naira"), {
      target: { value: "5000" },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    });
    expect(mocked.savingsQuote).toHaveBeenCalledWith({ action: "deposit", amountNaira: 5000 });
    expect(ctx.approve).toHaveBeenCalledWith(
      expect.objectContaining({ purpose: "savings", reference: "SAV1", amountKobo: 500_000 }),
    );
    expect(mocked.savingsExecute).toHaveBeenCalledWith("SAV1", { pin: "1234" });
    await waitFor(() => expect(ctx.post).toHaveBeenCalledWith("₦5,000 added to savings."));
    await waitFor(() => expect(screen.getByText("₦155,000")).toBeInTheDocument());
  });

  it("shows a refusal in the sheet and never asks for approval", async () => {
    mocked.savingsQuote.mockResolvedValue({
      ok: false,
      message: "Your wallet is short by ₦2,000.",
    });
    const ctx = makeCtx();
    render(<CardView card={savings} ctx={ctx} />);
    fireEvent.click(screen.getByRole("button", { name: "Add money" }));
    fireEvent.change(await screen.findByLabelText("Amount in Naira"), {
      target: { value: "5000" },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    });
    expect(screen.getByText("Your wallet is short by ₦2,000.")).toBeInTheDocument();
    expect(ctx.approve).not.toHaveBeenCalled();
  });
});

describe("RequestCard", () => {
  const request = {
    id: "r1",
    code: "AB12",
    amountKobo: 1_000_000,
    note: "Owambe aso-ebi",
    link: "https://usenella.com/r/AB12",
    status: "open" as const,
    createdAt: "2026-12-20T10:00:00Z",
  };

  it("shares the link, shows a QR code and cancels", async () => {
    const share = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, "share", { configurable: true, value: share });
    mocked.cancelRequest.mockResolvedValue({ ok: true });
    render(<CardView card={{ kind: "payment_request", requests: [request] }} ctx={makeCtx()} />);
    expect(screen.getByText("₦10,000")).toBeInTheDocument();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Share link" }));
    });
    expect(share).toHaveBeenCalledWith(
      expect.objectContaining({ url: "https://usenella.com/r/AB12" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Show QR code" }));
    expect(screen.getByRole("img", { name: /QR code to pay ₦10,000/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(mocked.cancelRequest).not.toHaveBeenCalled();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Yes, cancel" }));
    });
    expect(mocked.cancelRequest).toHaveBeenCalledWith("r1");
    expect(screen.getByText("cancelled")).toBeInTheDocument();
    Reflect.deleteProperty(navigator, "share");
  });

  it("shows who paid in a split", () => {
    render(
      <CardView
        card={{
          kind: "payment_request",
          split: { totalKobo: 3_000_000, people: 3 },
          requests: [
            { ...request, id: "a", payerName: "Tunde", status: "paid", amountKobo: 1_000_000 },
            { ...request, id: "b", payerName: "Ngozi", amountKobo: 1_000_000 },
            { ...request, id: "c", payerPhone: "08012345678", amountKobo: 1_000_000 },
          ],
        }}
        ctx={makeCtx()}
      />,
    );
    expect(screen.getByText("1 of 3 paid")).toBeInTheDocument();
    expect(screen.getByText("Tunde")).toBeInTheDocument();
    expect(screen.getByText("paid")).toBeInTheDocument();
  });
});

describe("encodeQr", () => {
  it("builds a version 1 grid with finder patterns for short text", () => {
    const grid = encodeQr("NELLA");
    expect(grid).toHaveLength(21);
    // Finder corners: dark ring, light gap, dark centre.
    for (const [x, y] of [
      [0, 0],
      [20, 0],
      [0, 20],
    ] as const) {
      expect(grid[y]![x]).toBe(true);
    }
    expect(grid[1]![1]).toBe(false);
    expect(grid[3]![3]).toBe(true);
    // Timing pattern alternates.
    expect(grid[6]!.slice(8, 13)).toEqual([true, false, true, false, true]);
  });

  it("grows for longer text", () => {
    expect(encodeQr("https://usenella.com/r/AB12CD34EF").length).toBeGreaterThan(21);
  });
});
