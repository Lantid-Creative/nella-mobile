import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  __resetForTests,
  ApiError,
  beneficiaries,
  currentUser,
  history,
  initSession,
  nameEnquiry,
  quoteTransfer,
  readPublicUser,
  receipt,
} from "./api";
import { snap, transcribe } from "./converse";

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}
const route = (handler: (url: string) => Response) =>
  vi.stubGlobal(
    "fetch",
    vi.fn((input: RequestInfo | URL) => Promise.resolve(handler(String(input)))),
  );

beforeEach(() => {
  localStorage.clear();
  __resetForTests();
  localStorage.setItem(
    "nella.auth.v1",
    JSON.stringify({
      accessToken: "a1",
      refreshToken: "r1",
      expiresAt: Date.now() + 3_600_000,
      // What an older build saved: no kycStep/bankName, tier as text, empty name.
      user: { phone: "2348012345678", fullName: "", tier: "2", status: "ACTIVE" },
    }),
  );
});
afterEach(() => vi.unstubAllGlobals());

describe("api.ts against the server's real shapes", () => {
  it("fills a stored user from an older app version", async () => {
    await initSession();
    expect(currentUser()).toEqual({
      phone: "2348012345678",
      fullName: null,
      tier: 2,
      status: "ACTIVE",
      accountNumber: null,
      bankName: "VFD Microfinance Bank",
      onboardingComplete: false,
      kycStep: 0,
      // An older server or build never said: a personal account, business count unknown.
      hasPersonal: true,
      businesses: null,
      // No email on file until /me says so.
      email: null,
      emailVerified: false,
    });
    expect(readPublicUser(null).phone).toBe("");
  });

  it("reads saved recipients from accountNo (the server's field)", async () => {
    route(() =>
      json({
        ok: true,
        beneficiaries: [
          { accountNo: "0123456789", bank: "GTBank", name: "", kind: "transfer" },
          { bank: "x" },
        ],
      }),
    );
    expect(await beneficiaries()).toEqual([
      { name: "Saved recipient", account: "0123456789", bank: "GTBank" },
    ]);
  });

  it("history tolerates missing fields", async () => {
    route(() =>
      json({ ok: true, transactions: [{ id: "9", type: "credit", amountMinor: "150000" }, null] }),
    );
    const page = await history(1, 30);
    expect(page.transactions).toEqual([
      {
        id: "9",
        reference: "9",
        type: "credit",
        amountMinor: 150000,
        currency: "NGN",
        description: "Credit",
        createdAt: "",
      },
    ]);
    expect(page.totalPages).toBe(1);
  });

  it("a receipt with no rows still draws", async () => {
    route(() => json({ ok: true, receipt: { title: "Bill", amountMinor: 50000 } }));
    expect(await receipt("NL1")).toEqual({
      title: "Bill",
      amount: 500,
      amountMinor: 50000,
      rows: [],
    });
  });

  it("never shows the server's internal word 'rails' as a refusal", async () => {
    route((url) =>
      url.includes("name-enquiry")
        ? json({ ok: false, message: "rails" })
        : json({ ok: false, code: "own_number", reason: "rails" }),
    );
    const who = await nameEnquiry("1111111111", "GTBank");
    expect(who.ok).toBe(false);
    expect(!who.ok && who.message).not.toBe("rails");
    const quote = await quoteTransfer({ amountMinor: 100000, toAccount: "1", toBank: "x" });
    expect(quote).toMatchObject({ ok: false, shortByMinor: null, maxSendableMinor: null });
    expect(!quote.ok && quote.reason).not.toBe("rails");
  });

  it("voice and snap reading failures (HTTP 200 ok:false) surface the server's words", async () => {
    route((url) =>
      url.includes("voice")
        ? json({
            ok: false,
            code: "no_speech",
            message: "I could not hear speech in that voice note.",
          })
        : json({ ok: false, code: "unreadable", message: "I could not read that photo." }),
    );
    await expect(transcribe(new Blob(["a"], { type: "audio/webm" }))).rejects.toMatchObject({
      code: "no_speech",
      message: "I could not hear speech in that voice note.",
    });
    const error = await snap(new Blob(["a"], { type: "image/jpeg" })).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).message).toBe("I could not read that photo.");
  });
});
