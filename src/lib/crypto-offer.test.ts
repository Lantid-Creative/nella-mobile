import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  phone: "2348030008888",
  open: true,
  calls: [] as Array<{ path: string; body?: string }>,
}));

vi.mock("./api", () => ({
  currentUser: () => ({ phone: h.phone }),
  apiRequest: vi.fn(async (path: string, init?: { body?: string }) => {
    h.calls.push({ path, ...(init?.body ? { body: init.body } : {}) });
    if (path.endsWith("/crypto/home"))
      return h.open
        ? { ok: true, buyOpen: true, depositOpen: false }
        : { ok: false, code: "not_open", message: "No." };
    if (path.endsWith("/crypto/verify"))
      return JSON.parse(init?.body ?? "{}").nin === "12345678901"
        ? { ok: true, message: "You are verified for crypto." }
        : {
            ok: false,
            code: "nin_rejected",
            message: "That NIN does not match your Nella account.",
          };
    return {};
  }),
}));

import {
  CRYPTO_CHIP,
  cryptoChoice,
  cryptoOfferedNow,
  cryptoVerifyNin,
  knownCryptoOffer,
  resetCryptoOffer,
} from "./crypto-api";

beforeEach(() => {
  resetCryptoOffer();
  h.phone = "2348030008888";
  h.open = true;
  h.calls = [];
});

describe("whether crypto is offered", () => {
  it("asks the server once, and the chip and profile item follow its answer", async () => {
    expect(knownCryptoOffer()).toBeNull();
    expect(await cryptoOfferedNow()).toBe(true);
    expect(cryptoChoice()).toEqual([CRYPTO_CHIP]);
    expect(await cryptoOfferedNow()).toBe(true);
    expect(h.calls.filter((c) => c.path.endsWith("/crypto/home"))).toHaveLength(1);
  });
  it("closed means no chip and no profile item", async () => {
    h.open = false;
    expect(await cryptoOfferedNow()).toBe(false);
    expect(cryptoChoice()).toEqual([]);
  });
  it("another account never reuses the last one's answer", async () => {
    expect(await cryptoOfferedNow()).toBe(true);
    h.phone = "2348030009999";
    h.open = false;
    expect(knownCryptoOffer()).toBeNull();
    expect(await cryptoOfferedNow()).toBe(false);
  });
});

describe("the in-app NIN check", () => {
  it("sends the NIN to the server once and returns its words", async () => {
    expect(await cryptoVerifyNin("12345678901")).toEqual({
      ok: true,
      message: "You are verified for crypto.",
    });
    const bad = await cryptoVerifyNin("10987654321");
    expect(bad).toMatchObject({ ok: false, code: "nin_rejected" });
    expect(h.calls.filter((c) => c.path.endsWith("/crypto/verify"))).toHaveLength(2);
  });
});
