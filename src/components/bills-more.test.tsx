import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const calls = vi.hoisted(() => ({
  categories: ["airtime", "data", "electricity", "cable", "betting", "education"] as string[],
  billers: {} as Record<
    string,
    Array<{ id: string; name: string; division: string; product: string }>
  >,
  items: {} as Record<
    string,
    Array<{ code: string; name: string; amountMinor: number; fixed: boolean }>
  >,
  quote: vi.fn(),
  validate: vi.fn(),
}));

vi.mock("@/lib/api", async (orig) => ({
  ...(await orig<typeof import("@/lib/api")>()),
  billItems: vi.fn(async (id: string) => ({
    biller: { id, name: id, division: "", product: "" },
    items: calls.items[id] ?? [],
    openAmount: false,
  })),
  quoteBill: calls.quote,
}));
vi.mock("@/lib/api-v2", async (orig) => ({
  ...(await orig<typeof import("@/lib/api-v2")>()),
  billCategoriesV2: vi.fn(async () => calls.categories),
  billBillersV2: vi.fn(async (c: string) => calls.billers[c] ?? []),
  validateBillV2: calls.validate,
}));

import { BillsMorePanel } from "./bills-more";
import { __resetBillsExtraForTests, extraBillAsk, setBillPrefill } from "@/lib/bills-extra";

beforeEach(() => {
  __resetBillsExtraForTests();
  calls.quote.mockReset();
  calls.validate.mockReset();
  calls.categories = ["airtime", "data", "electricity", "cable", "betting", "education"];
  calls.billers = {
    betting: [
      { id: "sporty", name: "SportyBet", division: "C", product: "P" },
      { id: "bet9ja", name: "Bet9ja", division: "C", product: "P" },
    ],
    education: [{ id: "waec", name: "WAEC", division: "C", product: "P" }],
  };
  calls.items = {
    sporty: [{ code: "SB", name: "Wallet funding", amountMinor: 0, fixed: false }],
    waec: [{ code: "WR", name: "Result checker", amountMinor: 350_000, fixed: true }],
  };
});

describe("BillsMorePanel", () => {
  it("funds a betting wallet: ID checked, name shown, then the approval sheet", async () => {
    setBillPrefill(extraBillAsk("fund my SportyBet 5k"));
    calls.validate.mockResolvedValue({ ok: true, name: "ADA OBI" });
    calls.quote.mockResolvedValue({
      ok: true,
      reference: "NB1",
      billerName: "SportyBet",
      itemName: "Wallet funding",
      customerId: "12345678",
      customerName: "ADA OBI",
      amountMinor: 500_000,
      convenienceMinor: 3_000,
      totalMinor: 503_000,
      expiresIn: 180,
    });
    const onQuoted = vi.fn();
    render(<BillsMorePanel phone="2348031234567" onQuoted={onQuoted} />);
    expect(await screen.findByText(/verified adults \(18\+\)/)).toBeTruthy();
    fireEvent.change(await screen.findByLabelText(/SportyBet user ID/), {
      target: { value: "1234 5678" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Continue/ }));
    expect(await screen.findByText("ADA OBI")).toBeTruthy();
    expect(calls.validate).toHaveBeenCalledWith({
      billerId: "sporty",
      paymentItem: "SB",
      customerId: "12345678",
    });
    expect((screen.getByLabelText(/Amount/) as HTMLInputElement).value).toBe("5000");
    fireEvent.click(screen.getByRole("button", { name: /Review and approve/ }));
    await waitFor(() => expect(onQuoted).toHaveBeenCalled());
    expect(calls.quote).toHaveBeenCalledWith(
      expect.objectContaining({ billerId: "sporty", customerId: "12345678", amountMinor: 500_000 }),
    );
    expect(onQuoted.mock.calls[0]![0].receipt.title).toBe("Betting wallet funding");
    expect(document.body.textContent).not.toMatch(/whatsapp|bonus|odds|jackpot/i);
  });

  it("stops on a wrong ID and on the server's refusal, and never opens the sheet", async () => {
    setBillPrefill(extraBillAsk("fund my sportybet"));
    calls.validate.mockResolvedValueOnce({
      ok: false,
      message: "Invalid user ID — check the number and try again.",
    });
    const onQuoted = vi.fn();
    render(<BillsMorePanel phone="2348031234567" onQuoted={onQuoted} />);
    fireEvent.change(await screen.findByLabelText(/SportyBet user ID/), {
      target: { value: "bad1" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Continue/ }));
    expect(await screen.findByRole("alert")).toHaveProperty(
      "textContent",
      "Invalid user ID — check the number and try again.",
    );
    calls.validate.mockResolvedValueOnce({ ok: true, name: "ADA OBI" });
    calls.quote.mockResolvedValueOnce({
      ok: false,
      message:
        "Betting is only for verified adults. Tap Get help in the app if your details are wrong.",
    });
    fireEvent.change(screen.getByLabelText(/SportyBet user ID/), { target: { value: "12345678" } });
    fireEvent.click(screen.getByRole("button", { name: /Continue/ }));
    fireEvent.change(await screen.findByLabelText(/Amount/), { target: { value: "1000" } });
    fireEvent.click(screen.getByRole("button", { name: /Review and approve/ }));
    expect(await screen.findByText(/only for verified adults/)).toBeTruthy();
    expect(onQuoted).not.toHaveBeenCalled();
  });

  it("buys a WAEC PIN for the customer's own number at the catalogue price", async () => {
    setBillPrefill(extraBillAsk("buy waec pin"));
    calls.quote.mockResolvedValue({
      ok: true,
      reference: "NB2",
      billerName: "WAEC",
      itemName: "Result checker",
      customerId: "08031234567",
      amountMinor: 350_000,
      convenienceMinor: 0,
      totalMinor: 350_000,
      expiresIn: 180,
    });
    const onQuoted = vi.fn();
    render(<BillsMorePanel phone="2348031234567" onQuoted={onQuoted} />);
    const id = (await screen.findByLabelText(
      /Phone number to link the PIN to/,
    )) as HTMLInputElement;
    expect(id.value).toBe("08031234567");
    fireEvent.click(screen.getByRole("button", { name: /Continue/ }));
    expect(await screen.findByText("₦3,500.00")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Review and approve/ }));
    await waitFor(() => expect(onQuoted).toHaveBeenCalled());
    expect(calls.validate).not.toHaveBeenCalled();
    expect(calls.quote.mock.calls[0]![0]).not.toHaveProperty("amountMinor");
  });

  it("says plainly when a category or a named provider is not offered", async () => {
    setBillPrefill(extraBillAsk("renew my smile internet"));
    const { unmount } = render(<BillsMorePanel phone="2348031234567" onQuoted={vi.fn()} />);
    expect(await screen.findByText(/Internet is not available on Nella yet/)).toBeTruthy();
    unmount();
    setBillPrefill(extraBillAsk("fund my merrybet"));
    render(<BillsMorePanel phone="2348031234567" onQuoted={vi.fn()} />);
    expect(await screen.findByText(/merrybet is not available on Nella yet/)).toBeTruthy();
    expect(screen.getByRole("button", { name: /SportyBet/ })).toBeTruthy();
  });
});
