import { beforeEach, describe, expect, it, vi } from "vitest";

const apiRequest = vi.fn();
vi.mock("./api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./api")>();
  return { ...actual, apiRequest: (...args: unknown[]) => apiRequest(...args) };
});

import { ApiError } from "./api";
import {
  converse,
  isOfflineError,
  moneyIntent,
  pollInbox,
  readConverse,
  readCursor,
  readSnap,
  takeNew,
  takeSignupWelcome,
  transcribe,
} from "./converse";

beforeEach(() => {
  apiRequest.mockReset();
  localStorage.clear();
  sessionStorage.clear();
});

describe("converse client", () => {
  it("posts text, language and last intent, and reads the answer", async () => {
    apiRequest.mockResolvedValue({
      reply: "Here's your balance",
      cards: [
        {
          kind: "balance",
          balanceKobo: 500000,
          accountNumber: "x",
          bankName: "VFD",
          accountName: "A",
        },
        { kind: "hologram" },
      ],
      chips: ["Send money", 4],
    });
    const result = await converse("balance", { lang: "pcm", lastIntent: "none" });
    const [path, init] = apiRequest.mock.calls[0]!;
    expect(path).toBe("/api/mobile/v1/converse");
    expect(JSON.parse(init.body)).toEqual({
      text: "balance",
      lang: "pcm",
      context: { lastIntent: "none" },
    });
    expect(result.cards.map((c) => c.kind)).toEqual(["balance"]);
    expect(result.chips).toEqual(["Send money"]);
    expect(result.intent).toBeUndefined();
  });

  it("only hands confident money intents to the payment flow", () => {
    const sure = readConverse({
      reply: "",
      intent: {
        name: "transfer",
        slots: { amount: 5000, bank: "GTB", junk: {} },
        missing: [],
        confidence: 0.9,
      },
    });
    expect(moneyIntent(sure)?.slots).toEqual({ amount: 5000, bank: "GTB" });
    expect(
      moneyIntent(readConverse({ intent: { name: "transfer", slots: {}, confidence: 0.2 } })),
    ).toBeNull();
    expect(
      moneyIntent(readConverse({ intent: { name: "card_reveal", slots: {}, confidence: 1 } })),
    ).toBeNull();
    expect(readConverse({ intent: { name: "hack", slots: {} } }).intent).toBeUndefined();
  });

  it("treats no answer as offline, and a refusal as an answer", () => {
    expect(isOfflineError(new ApiError(0, "offline", "x"))).toBe(true);
    expect(isOfflineError(new ApiError(503, "down", "x"))).toBe(true);
    expect(isOfflineError(new ApiError(400, "bad", "x"))).toBe(false);
  });

  it("uploads voice as raw audio and returns the transcript", async () => {
    apiRequest.mockResolvedValue({ transcript: " send 2k to mum " });
    const text = await transcribe(new Blob(["abc"], { type: "audio/webm;codecs=opus" }));
    expect(text).toBe("send 2k to mum");
    const [path, init] = apiRequest.mock.calls[0]!;
    expect(path).toBe("/api/mobile/v1/converse/voice");
    expect(init.headers["content-type"]).toBe("audio/webm");
  });

  it("reads only well-formed snap findings", () => {
    expect(
      readSnap({
        text: "t",
        found: { amount: "2500", accountNumber: "0123 456 789", bank: "GTB" },
      }),
    ).toEqual({
      text: "t",
      found: { amount: 2500, accountNumber: "0123456789", bank: "GTB" },
    });
    expect(readSnap({ found: { amount: -1, accountNumber: "12" } }).found).toEqual({});
  });
});

describe("inbox", () => {
  it("drops seen ids, sorts oldest first and moves the cursor to the newest item", () => {
    const cursor = { since: "2026-12-20T00:00:00.000Z", seen: ["a"] };
    const { fresh, cursor: next } = takeNew(
      [
        { id: "c", at: "2026-12-21T10:00:00.000Z", text: "C" },
        { id: "a", at: "2026-12-20T09:00:00.000Z", text: "A" },
        { id: "b", at: "2026-12-21T08:00:00.000Z", text: "B" },
      ],
      cursor,
    );
    expect(fresh.map((f) => f.id)).toEqual(["b", "c"]);
    expect(next.since).toBe("2026-12-21T10:00:00.000Z");
    expect(next.seen).toEqual(["a", "b", "c"]);
  });

  it("polls from the stored cursor and never shows an item twice", async () => {
    // Recent on purpose: the cursor never looks back more than FIRST_LOOK_BACK_MS.
    const at = new Date(Date.now() - 60_000).toISOString();
    apiRequest.mockResolvedValue({
      items: [{ id: "x1", at, text: "You received money", cards: [] }, { bad: 1 }],
    });
    expect((await pollInbox("8012345678")).map((i) => i.id)).toEqual(["x1"]);
    expect(String(apiRequest.mock.calls[0]![0])).toMatch(/^\/api\/mobile\/v1\/inbox\?since=/);
    expect(await pollInbox("8012345678")).toEqual([]);
    expect(readCursor("8012345678").since).toBe(at);
  });

  it("greets a fresh sign-up once", () => {
    sessionStorage.setItem(
      "nella.signup.welcome.v1",
      JSON.stringify({ name: "Ada Obi", at: Date.now() }),
    );
    expect(takeSignupWelcome()).toEqual({ name: "Ada Obi" });
    expect(takeSignupWelcome()).toBeNull();
  });
});
