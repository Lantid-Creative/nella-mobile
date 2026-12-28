import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ApiError,
  BILL_CACHE_MS,
  GET_RETRY_DELAY_MS,
  __resetForTests,
  balance,
  billBillers,
  billItems,
  clearBillCache,
  executeTransfer,
  initSession,
  quoteTransfer,
} from "./api";

const USER = {
  phone: "2348031234567",
  fullName: "Ada Obi",
  tier: 1,
  status: "active",
  accountNumber: "1000000001",
  bankName: "VFD",
  onboardingComplete: true,
  kycStep: 3,
};

type Handler = (url: string, init: RequestInit) => Response | Promise<Response>;

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

let fetchMock: ReturnType<typeof vi.fn>;
function route(handler: Handler) {
  fetchMock = vi.fn((input: RequestInfo | URL, init: RequestInit = {}) =>
    Promise.resolve().then(() => handler(String(input), init)),
  );
  vi.stubGlobal("fetch", fetchMock);
}
const calls = (part: string) =>
  fetchMock.mock.calls.filter(([url]) => String(url).includes(part)).length;

beforeEach(async () => {
  localStorage.clear();
  __resetForTests();
  localStorage.setItem(
    "nella.auth.v1",
    JSON.stringify({
      accessToken: "a1",
      refreshToken: "r1",
      expiresAt: Date.now() + 10 * 60_000,
      user: USER,
    }),
  );
  await initSession();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const BILLERS = { billers: [{ id: "mtn", name: "MTN", division: "C", product: "423" }] };
const ITEMS = {
  biller: { id: "mtn", name: "MTN", division: "C", product: "423" },
  items: [{ code: "1gb", name: "1GB", amountMinor: 50000, fixed: true }],
  openAmount: false,
};

describe("bill lists are kept for the session", () => {
  it("asks the server once for the same billers and plans", async () => {
    route((url) => json(url.includes("/bills/items") ? ITEMS : BILLERS));
    const first = await billBillers("data");
    const again = await billBillers("data");
    expect(again).toEqual(first);
    expect(first[0]?.name).toBe("MTN");
    expect(calls("/bills/billers")).toBe(1);
    await billItems("mtn");
    await billItems("mtn");
    expect(calls("/bills/items")).toBe(1);
    // Another category is another list.
    await billBillers("cable");
    expect(calls("/bills/billers")).toBe(2);
  });

  it("two callers at the same moment share one request", async () => {
    route(() => json(BILLERS));
    const [a, b] = await Promise.all([billBillers("airtime"), billBillers("airtime")]);
    expect(a).toEqual(b);
    expect(calls("/bills/billers")).toBe(1);
  });

  it("asks again after ten minutes", async () => {
    route(() => json(BILLERS));
    // Starts in the past so the signed-in session is still good at the end.
    const start = Date.now() - BILL_CACHE_MS;
    const now = vi.spyOn(Date, "now");
    now.mockReturnValue(start);
    await billBillers("data");
    now.mockReturnValue(start + BILL_CACHE_MS - 1);
    await billBillers("data");
    expect(calls("/bills/billers")).toBe(1);
    now.mockReturnValue(start + BILL_CACHE_MS + 1);
    await billBillers("data");
    expect(calls("/bills/billers")).toBe(2);
    now.mockRestore();
  });

  it("never keeps a failure", async () => {
    let fail = true;
    route(() => (fail ? json({ ok: false, error: "bad", message: "No" }, 400) : json(BILLERS)));
    await expect(billBillers("data")).rejects.toBeInstanceOf(ApiError);
    fail = false;
    await expect(billBillers("data")).resolves.toHaveLength(1);
    expect(calls("/bills/billers")).toBe(2);
  });

  it("forgets everything on demand (sign-out)", async () => {
    route(() => json(BILLERS));
    await billBillers("data");
    clearBillCache();
    await billBillers("data");
    expect(calls("/bills/billers")).toBe(2);
  });
});

describe("one automatic retry, for reads only", () => {
  const BALANCE = { balanceMinor: 100, currency: "NGN", accountNumber: "1", bankName: "VFD" };

  it("retries a GET once after a server hiccup", async () => {
    vi.useFakeTimers();
    let n = 0;
    route(() => (++n === 1 ? json({}, 503) : json(BALANCE)));
    const pending = balance();
    await vi.advanceTimersByTimeAsync(GET_RETRY_DELAY_MS + 5);
    await expect(pending).resolves.toMatchObject({ balanceMinor: 100 });
    expect(calls("/balance")).toBe(2);
  });

  it("retries a GET once after a dropped connection", async () => {
    vi.useFakeTimers();
    let n = 0;
    route(() => {
      if (++n === 1) throw new TypeError("Failed to fetch");
      return json(BALANCE);
    });
    const pending = balance();
    await vi.advanceTimersByTimeAsync(GET_RETRY_DELAY_MS + 5);
    await expect(pending).resolves.toMatchObject({ balanceMinor: 100 });
    expect(calls("/balance")).toBe(2);
  });

  it("gives up after that one retry", async () => {
    vi.useFakeTimers();
    route(() => json({}, 503));
    const pending = balance().catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(GET_RETRY_DELAY_MS * 4);
    expect(await pending).toBeInstanceOf(ApiError);
    expect(calls("/balance")).toBe(2);
  });

  it("does not retry an answer the server meant (4xx)", async () => {
    vi.useFakeTimers();
    route(() => json({ ok: false, error: "nope", message: "No" }, 400));
    const pending = balance().catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(GET_RETRY_DELAY_MS * 4);
    expect(await pending).toBeInstanceOf(ApiError);
    expect(calls("/balance")).toBe(1);
  });

  it("NEVER sends a quote or a payment twice", async () => {
    vi.useFakeTimers();
    route(() => json({}, 503));
    const quote = quoteTransfer({
      amountMinor: 100000,
      toAccount: "0123456789",
      toBank: "058",
    }).catch((e: unknown) => e);
    const pay = executeTransfer("1234", "ref-1").catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(GET_RETRY_DELAY_MS * 6);
    await quote;
    await pay;
    const posts = fetchMock.mock.calls.filter(
      ([, init]) => ((init as RequestInit | undefined)?.method ?? "GET").toUpperCase() === "POST",
    );
    const urls = posts.map(([url]) => String(url));
    expect(new Set(urls).size).toBe(urls.length);
    expect(posts.length).toBe(2);
  });

  it("NEVER resends a payment whose connection dropped", async () => {
    vi.useFakeTimers();
    route(() => {
      throw new TypeError("Failed to fetch");
    });
    const pay = executeTransfer("1234", "ref-2").catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(GET_RETRY_DELAY_MS * 6);
    await pay;
    expect(fetchMock.mock.calls.length).toBe(1);
  });
});
