// Review 3, 31 Dec 2026 — a crypto send whose answer was lost locks Send on
// every crypto card in the chat, not only the one that sent it (review3 app-2).
// Coins sent cannot come back: "my crypto" or "send 10 usdt to 0x…" asked
// again draws a new card, and its Send must not start a second send.
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CardContext } from "@/lib/cards";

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
let signedIn: { phone: string } | null = { phone: "8011110001" };
vi.mock("@/lib/api", async (original) => ({
  ...(await original<typeof import("@/lib/api")>()),
  currentUser: () => signedIn,
}));

import { ApiError } from "@/lib/api";
import * as crypto from "@/lib/crypto-api";
import { CryptoHomeCard } from "@/components/cards/crypto";
import { __resetLostMovesForTests, holdLostMove } from "@/components/cards/parts";

const mockedCrypto = vi.mocked(crypto);
const ADDRESS = "0x52908400098527886E0F7030069857D2E4169EE7";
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
const makeCtx = (): CardContext => ({
  say: vi.fn(),
  post: vi.fn(),
  approve: vi.fn(() => Promise.resolve({ pin: "1234" })),
});

beforeEach(() => {
  vi.clearAllMocks();
  __resetLostMovesForTests();
  signedIn = { phone: "8011110001" };
  mockedCrypto.cryptoHome.mockResolvedValue(home);
  mockedCrypto.cryptoSendQuote.mockResolvedValue({
    ok: true,
    reference: "S9",
    token: "USDT",
    summary: [{ label: "You send", value: "10 USDT" }],
    expiresIn: 180,
  });
});
afterEach(() => {
  vi.useRealTimers();
});

describe("a lost crypto send locks Send on every crypto card (review3 app-2)", () => {
  it("a card drawn by asking again keeps Send on Checking… and never opens the send sheet", async () => {
    mockedCrypto.cryptoSendExecute.mockRejectedValue(new ApiError(0, "network", "offline"));
    let finish!: (v: crypto.SendSettled) => void;
    mockedCrypto.settleCryptoSend.mockReturnValue(new Promise((r) => (finish = r)));
    const first = render(
      <CryptoHomeCard
        card={{ kind: "crypto", home: { action: "send", address: ADDRESS, tokens: 10 } }}
        ctx={makeCtx()}
      />,
    );
    fireEvent.click(await screen.findByRole("checkbox"));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Review send" }));
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Approve send" }));
    });
    expect(within(first.container).getByRole("button", { name: "Checking…" })).toBeDisabled();

    // "send 10 usdt to 0x…" again: a new card, which would open its send sheet.
    const second = render(
      <CryptoHomeCard
        card={{ kind: "crypto", home: { action: "send", address: ADDRESS, tokens: 10 } }}
        ctx={makeCtx()}
      />,
    );
    const locked = await within(second.container).findByRole("button", { name: "Checking…" });
    expect(locked).toBeDisabled();
    expect(within(second.container).getByText(/Checking your last send/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Review send" })).toBeNull();
    expect(mockedCrypto.cryptoSendQuote).toHaveBeenCalledTimes(1);

    await act(async () => {
      finish({ state: "failed", message: "That send didn’t go through." });
    });
    expect(within(first.container).getByRole("button", { name: "Send" })).toBeEnabled();
    expect(within(second.container).getByRole("button", { name: "Send" })).toBeEnabled();
    expect(mockedCrypto.cryptoSendExecute).toHaveBeenCalledTimes(1);
  });

  it("refuses an Approve send already on screen when another card's send is being checked", async () => {
    const ctx = makeCtx();
    render(
      <CryptoHomeCard
        card={{ kind: "crypto", home: { action: "send", address: ADDRESS, tokens: 10 } }}
        ctx={ctx}
      />,
    );
    fireEvent.click(await screen.findByRole("checkbox"));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Review send" }));
    });
    // Another card loses its send's answer while this review is open.
    act(() => {
      holdLostMove("crypto-send", 60_000);
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Approve send" }));
    });
    // The review sheet is a portal, outside the card.
    expect(screen.getByText(/still checking your last send/)).toBeInTheDocument();
    expect(ctx.approve).not.toHaveBeenCalled();
    expect(mockedCrypto.cryptoSendExecute).not.toHaveBeenCalled();
  });

  it("is this account's lock only, and lifts on its own when its time runs out", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    holdLostMove("crypto-send", 60_000);
    signedIn = { phone: "8099990000" };
    const other = render(<CryptoHomeCard card={{ kind: "crypto", home: {} }} ctx={makeCtx()} />);
    expect(await within(other.container).findByRole("button", { name: "Send" })).toBeEnabled();
    other.unmount();
    signedIn = { phone: "8011110001" };
    const mine = render(<CryptoHomeCard card={{ kind: "crypto", home: {} }} ctx={makeCtx()} />);
    expect(await within(mine.container).findByRole("button", { name: "Checking…" })).toBeDisabled();
    await act(async () => {
      vi.advanceTimersByTime(60_001);
    });
    expect(within(mine.container).getByRole("button", { name: "Send" })).toBeEnabled();
  });
});
