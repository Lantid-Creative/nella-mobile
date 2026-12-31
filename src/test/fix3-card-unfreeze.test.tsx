// Fix round 3 (owner decisions, 31 Dec 2026): unfreezing a card needs the PIN.
// Freezing stays instant; the PIN goes as `pin` to /card/freeze; a wrong PIN
// is asked again in the approval sheet, a locked PIN closes it and says why,
// and a double tap sends one request.
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Approval, CardContext, VirtualCardCard } from "@/lib/cards";

const apiRequest = vi.fn();
vi.mock("@/lib/api", async (orig) => ({
  ...(await orig<typeof import("@/lib/api")>()),
  apiRequest: (...args: unknown[]) => apiRequest(...args),
}));
vi.mock("@/lib/secure-screen", () => ({ setSecureScreen: vi.fn(() => Promise.resolve()) }));

const { ApiError } = await import("@/lib/api");
const { VirtualCardCard: VirtualCardView, unfreezeWithPin } =
  await import("@/components/cards/virtual-card");
const { biometricAllowed } = await import("@/lib/biometric-approval");

const card = (status: "active" | "frozen"): VirtualCardCard => ({
  kind: "virtual_card",
  eligible: true,
  card: {
    id: "card_1",
    last4: "4821",
    expiry: "09/29",
    brand: "Verve",
    holder: "ADA OBI",
    status,
    balanceKobo: 1_250_000,
    design: "curve:classic-blue",
    currency: "NGN",
  },
});

/** A chat whose approval sheet sends the approval itself (`run`), entering the given PINs in turn. */
function sheetCtx(pins: (string | null)[]) {
  const notes: string[] = [];
  const requests: Parameters<CardContext["approve"]>[0][] = [];
  const approve: CardContext["approve"] = async (request) => {
    requests.push(request);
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
  const ctx: CardContext = { say: vi.fn(), post: vi.fn(), approve: vi.fn(approve) };
  return { ctx, notes, requests };
}

const freezeCalls = () =>
  apiRequest.mock.calls.filter(([path]) => String(path).endsWith("/card/freeze"));
const bodyOf = (i: number) => JSON.parse(String(freezeCalls()[i]?.[1]?.body ?? "{}"));
const unfrozen = {
  ok: true,
  changed: true,
  card: { kind: "virtual_card", card: { status: "active" } },
};

beforeEach(() => {
  apiRequest.mockReset();
});

describe("unfreezing a card needs the PIN", () => {
  it("asks for the PIN (PIN only), then sends it as `pin` to the unfreeze endpoint", async () => {
    apiRequest.mockResolvedValue(unfrozen);
    const { ctx, requests } = sheetCtx(["1234"]);
    render(<VirtualCardView card={card("frozen")} ctx={ctx} />);
    fireEvent.click(screen.getByRole("button", { name: /Unfreeze/ }));
    expect(await screen.findByText("Card unfrozen")).toBeInTheDocument();
    expect(requests[0]).toMatchObject({
      purpose: "card_unfreeze",
      reference: "card_1",
      pinOnly: true,
      title: "Unfreeze your card",
    });
    expect(freezeCalls()).toHaveLength(1);
    expect(bodyOf(0)).toEqual({ frozen: false, pin: "1234" });
    expect(screen.getByRole("button", { name: /^Freeze/ })).toBeInTheDocument();
  });

  it("freezing asks for nothing and sends no PIN", async () => {
    apiRequest.mockResolvedValue({
      ok: true,
      card: { kind: "virtual_card", card: { status: "frozen" } },
    });
    const { ctx } = sheetCtx(["1234"]);
    render(<VirtualCardView card={card("active")} ctx={ctx} />);
    fireEvent.click(screen.getByRole("button", { name: /^Freeze/ }));
    expect(await screen.findByText("Card frozen")).toBeInTheDocument();
    expect(ctx.approve).not.toHaveBeenCalled();
    expect(bodyOf(0)).toEqual({ frozen: true });
  });

  it("a wrong PIN is asked again in the sheet with the server's words and the tries left", async () => {
    apiRequest
      .mockResolvedValueOnce({ ok: false, code: "wrong_pin", message: "Wrong PIN.", triesLeft: 2 })
      .mockResolvedValueOnce(unfrozen);
    const { ctx, notes } = sheetCtx(["0000", "1234"]);
    const outcome = await unfreezeWithPin(ctx, card("frozen").card!);
    expect(notes).toEqual(["Wrong PIN. 2 tries left."]);
    expect(outcome).toEqual({ state: "done", status: "active" });
    expect(freezeCalls()).toHaveLength(2);
    expect(bodyOf(1)).toEqual({ frozen: false, pin: "1234" });
  });

  it("a server that already counts tries in its words is not repeated", async () => {
    apiRequest
      .mockResolvedValueOnce({
        ok: false,
        code: "wrong_pin",
        message: "Wrong PIN. 1 try left before your PIN is locked.",
        triesLeft: 1,
      })
      .mockResolvedValueOnce(unfrozen);
    const { ctx, notes } = sheetCtx(["0000", "1234"]);
    await unfreezeWithPin(ctx, card("frozen").card!);
    expect(notes).toEqual(["Wrong PIN. 1 try left before your PIN is locked."]);
  });

  it("a 400 pin_required (thrown) is asked again, never sent without a PIN", async () => {
    apiRequest
      .mockRejectedValueOnce(new ApiError(400, "pin_required", "Enter your PIN to unfreeze."))
      .mockResolvedValueOnce(unfrozen);
    const { ctx, notes } = sheetCtx(["1234", "1234"]);
    expect(await unfreezeWithPin(ctx, card("frozen").card!)).toEqual({
      state: "done",
      status: "active",
    });
    expect(notes).toEqual(["Enter your PIN to unfreeze."]);
  });

  it("a locked PIN closes the sheet and says why; the card stays frozen", async () => {
    apiRequest.mockResolvedValue({
      ok: false,
      code: "locked",
      message: "Too many wrong PINs. Try again after 14:30.",
    });
    const { ctx, notes } = sheetCtx(["0000", "1111"]);
    render(<VirtualCardView card={card("frozen")} ctx={ctx} />);
    fireEvent.click(screen.getByRole("button", { name: /Unfreeze/ }));
    expect(
      await screen.findByText("Too many wrong PINs. Try again after 14:30."),
    ).toBeInTheDocument();
    // Only one PIN was sent: a lock is not asked again.
    expect(freezeCalls()).toHaveLength(1);
    expect(notes).toEqual([]);
    expect(screen.getByRole("button", { name: /Unfreeze/ })).toBeInTheDocument();
  });

  it("cancelling the sheet sends nothing", async () => {
    const { ctx } = sheetCtx([null]);
    render(<VirtualCardView card={card("frozen")} ctx={ctx} />);
    fireEvent.click(screen.getByRole("button", { name: /Unfreeze/ }));
    await waitFor(() => expect(ctx.approve).toHaveBeenCalledTimes(1));
    expect(freezeCalls()).toHaveLength(0);
    expect(screen.queryByText("Card unfrozen")).toBeNull();
  });

  it("a double tap opens one sheet and sends one request", async () => {
    let release: (v: unknown) => void = () => {};
    apiRequest.mockImplementation(() => new Promise((r) => (release = r)));
    const { ctx } = sheetCtx(["1234"]);
    render(<VirtualCardView card={card("frozen")} ctx={ctx} />);
    const button = screen.getByRole("button", { name: /Unfreeze/ });
    fireEvent.click(button);
    fireEvent.click(button);
    await waitFor(() => expect(freezeCalls()).toHaveLength(1));
    release(unfrozen);
    expect(await screen.findByText("Card unfrozen")).toBeInTheDocument();
    expect(ctx.approve).toHaveBeenCalledTimes(1);
    expect(freezeCalls()).toHaveLength(1);
  });

  it("a double tap on Freeze sends one request", async () => {
    let release: (v: unknown) => void = () => {};
    apiRequest.mockImplementation(() => new Promise((r) => (release = r)));
    const { ctx } = sheetCtx([]);
    render(<VirtualCardView card={card("active")} ctx={ctx} />);
    const button = screen.getByRole("button", { name: /^Freeze/ });
    fireEvent.click(button);
    fireEvent.click(button);
    release({ ok: true, card: { kind: "virtual_card", card: { status: "frozen" } } });
    expect(await screen.findByText("Card frozen")).toBeInTheDocument();
    expect(freezeCalls()).toHaveLength(1);
  });

  it("a lost answer says it couldn't confirm and reads the card again", async () => {
    apiRequest.mockImplementation(async (path: string) => {
      if (String(path).endsWith("/card/freeze")) throw new ApiError(0, "network", "offline");
      return card("active");
    });
    const { ctx } = sheetCtx(["1234"]);
    render(<VirtualCardView card={card("frozen")} ctx={ctx} />);
    fireEvent.click(screen.getByRole("button", { name: /Unfreeze/ }));
    expect(
      await screen.findByText(/couldn’t confirm that your card was unfrozen/),
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(apiRequest.mock.calls.some(([p]) => String(p).endsWith("/card"))).toBe(true),
    );
  });

  it("biometrics are never offered for an unfreeze (the server checks the PIN)", () => {
    expect(biometricAllowed("card_unfreeze")).toBe(false);
    expect(biometricAllowed("card_unfreeze", 100)).toBe(false);
  });
});
