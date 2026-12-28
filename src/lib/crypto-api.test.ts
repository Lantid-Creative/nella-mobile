import { describe, expect, it } from "vitest";
import { normalizeCard } from "./card-normalize";
import { paymentService } from "./chat-payments";
import { extraBillAsk } from "./bills-extra";
import { panelForMessage } from "./app-provisions";
import {
  addressNetworkHint,
  looksLikeBep20,
  parseTokens,
  readCryptoHome,
  readCryptoQuote,
  secondsLeft,
} from "./crypto-api";

const ADDR = "0x5b2a54f648324D2af0e2f14e6c2F8f1B70e13648";

describe("crypto home reading", () => {
  it("keeps only what can be drawn, and refusals keep the server's words", () => {
    const home = readCryptoHome({
      ok: true,
      buyOpen: true,
      sendOpen: false,
      depositOpen: true,
      needsVerify: false,
      pairs: [{ pair: "USDT/BEP20", token: "USDT", network: "BEP20" }, { nope: 1 }],
      trade: {
        token: "USDT",
        network: "BEP20",
        buyRate: 1535.5,
        sellRate: 1495,
        buyMinTokens: 10.1,
      },
      holdings: [
        { token: "USDT", network: "BEP20", amount: 25.5, nairaKobo: 3_812_250 },
        { token: "X" },
      ],
      recent: [
        { kind: "send", reference: "NLS1", status: "success", link: "https://evil.example/tx" },
        { kind: "weird", reference: "N2" },
      ],
      risk: "Not covered by NDIC.",
    });
    if (!home.ok) throw new Error(home.message);
    expect(home.pairs).toHaveLength(1);
    expect(home.holdings).toEqual([
      { token: "USDT", network: "BEP20", label: "USDT", amount: 25.5, nairaKobo: 3_812_250 },
    ]);
    expect(home.recent).toHaveLength(1);
    expect(home.recent[0]?.link).toBeUndefined();
    expect(home.trade?.sellRate).toBe(1495);
    expect(readCryptoHome({ ok: false, code: "not_open", message: "Not yet." })).toEqual({
      ok: false,
      code: "not_open",
      message: "Not yet.",
    });
  });

  it("a quote needs a reference; its rows and numbers survive", () => {
    const q = readCryptoQuote(
      {
        ok: true,
        reference: "NLBUY1",
        token: "USDT",
        summary: [{ label: "Total you pay", value: "₦30,710.75" }],
        totalKobo: 3_071_075,
        estTokens: 20,
        expiresIn: 180,
        testSuggestion: "Send a small test first.",
      },
      "fallback",
    );
    expect(q).toMatchObject({ ok: true, totalKobo: 3_071_075, estTokens: 20, expiresIn: 180 });
    expect(readCryptoQuote({ ok: true }, "fallback")).toEqual({ ok: false, message: "fallback" });
  });
});

describe("local send checks (the server checks again)", () => {
  it("spots other networks' addresses", () => {
    expect(addressNetworkHint(ADDR)).toBeNull();
    expect(addressNetworkHint("TQn9Y2khEsLJW1ChVWFMSMeRDow5KcbLSE")).toBe("TRON (TRC20)");
    expect(addressNetworkHint("bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq")).toBe("Bitcoin");
    expect(looksLikeBep20(ADDR)).toBe(true);
    expect(looksLikeBep20("0x123")).toBe(false);
  });
  it("token amounts and the countdown", () => {
    expect(parseTokens("12.5")).toBe(12.5);
    expect(parseTokens("1,000")).toBe(1000);
    expect(parseTokens("0")).toBeNull();
    expect(parseTokens("1.1234567")).toBeNull();
    expect(secondsLeft(0, 180, 60_000)).toBe(120);
    expect(secondsLeft(0, 180, 200_000)).toBe(0);
  });
});

describe("the chat card and words", () => {
  it("a crypto card with home keeps its opening ask, dropping junk", () => {
    const card = normalizeCard({
      kind: "crypto",
      home: { action: "buy", nairaKobo: 2_000_000, address: "nope", tokens: -1 },
    });
    expect(card).toEqual({ kind: "crypto", home: { action: "buy", nairaKobo: 2_000_000 } });
    expect(normalizeCard({ kind: "crypto", home: { action: "send", address: ADDR } })).toEqual({
      kind: "crypto",
      home: { action: "send", address: ADDR },
    });
    expect(normalizeCard({ kind: "crypto", pairs: [] })).toEqual({ kind: "crypto", pairs: [] });
  });
  it("crypto words go to Nella, not the local payment or bill flows", () => {
    for (const t of ["buy usdt 20k", "sell my usdt", "buy 20 usdt", "My crypto", "Crypto"]) {
      expect([t, paymentService(t)]).toEqual([t, null]);
      expect([t, extraBillAsk(t)]).toEqual([t, null]);
      expect([t, panelForMessage(t)]).toEqual([t, null]);
    }
  });
});
