import { beforeEach, describe, expect, it, vi } from "vitest";

const apiRequest = vi.fn();
const payRequest = vi.fn();
vi.mock("./api", async (orig) => ({
  ...(await orig<typeof import("./api")>()),
  apiRequest: (...args: unknown[]) => apiRequest(...args),
}));
vi.mock("./api-v2", () => ({ payRequest: (...args: unknown[]) => payRequest(...args) }));

const { groupRequests, parseRequestCode, paymentsPanelFor, startPayRequest } =
  await import("./money-requests");

describe("parseRequestCode", () => {
  it("reads Nella links, app links and typed codes", () => {
    expect(parseRequestCode("https://usenella.com/r/ABCD2345")).toBe("ABCD2345");
    expect(parseRequestCode("https://www.usenella.com/r/abcd2345/")).toBe("ABCD2345");
    expect(parseRequestCode("creative.lantid.nella://r/ABCD2345")).toBe("ABCD2345");
    expect(parseRequestCode("creative.lantid.nella://pay?code=ABCD2345")).toBe("ABCD2345");
    expect(parseRequestCode(" abcd-2345 ")).toBe("ABCD2345");
  });
  it("refuses other sites, other paths and look-alike characters", () => {
    expect(parseRequestCode("https://evil.example/r/ABCD2345")).toBeNull();
    expect(parseRequestCode("http://usenella.com/r/ABCD2345")).toBeNull();
    expect(parseRequestCode("https://usenella.com/pay/ABCD2345")).toBeNull();
    expect(parseRequestCode("ABCD0O1I")).toBeNull();
    expect(parseRequestCode("creative.lantid.nella://chat?do=send")).toBeNull();
  });
});

describe("groupRequests", () => {
  const base = { link: "", note: "dinner", createdAt: "2026-12-28T10:00:00Z" };
  it("treats a split as one, part-paid until everyone pays", () => {
    const groups = groupRequests([
      { ...base, id: "1", code: "AAAAAAAA", amountKobo: 1000, status: "paid", splitId: "s" },
      { ...base, id: "2", code: "BBBBBBBB", amountKobo: 1000, status: "open", splitId: "s" },
      { ...base, id: "3", code: "CCCCCCCC", amountKobo: 500, status: "cancelled" },
    ]);
    expect(groups).toHaveLength(2);
    expect(groups[0]).toMatchObject({ state: "part_paid", totalKobo: 2000, paidKobo: 1000 });
    expect(groups[1]).toMatchObject({ state: "cancelled" });
  });
});

describe("paymentsPanelFor", () => {
  it("opens the screens for their words", () => {
    expect(paymentsPanelFor("My requests")).toBe("requests");
    expect(paymentsPanelFor("Recurring top-ups")).toBe("topups");
    expect(paymentsPanelFor("top up my MTN ₦1,000 every Monday")).toBe("topups");
    expect(paymentsPanelFor("renew my 2GB data monthly")).toBe("topups");
  });
  it("leaves everything else to the chat", () => {
    expect(paymentsPanelFor("send 5000 to Mama every month")).toBeNull();
    expect(paymentsPanelFor("buy airtime 500")).toBeNull();
    expect(paymentsPanelFor("pay DSTV monthly")).toBeNull();
  });
});

describe("startPayRequest", () => {
  const posts: Array<{ text: string; cards?: unknown[] }> = [];
  const ctx = {
    post: (text: string, cards?: unknown[]) =>
      void posts.push({ text, ...(cards ? { cards } : {}) }),
    approve: vi.fn(),
  };
  beforeEach(() => {
    posts.length = 0;
    apiRequest.mockReset();
    payRequest.mockReset();
    ctx.approve.mockReset();
  });
  const preview = {
    ok: true,
    payable: true,
    request: {
      code: "ABCD2345",
      amountKobo: 500_000,
      note: "cake",
      requesterName: "Ada Obi",
      status: "open",
      expiresAt: "",
      addressedToMe: false,
    },
  };

  it("shows who is asking on the approval sheet, pays, and posts the receipt", async () => {
    apiRequest.mockResolvedValueOnce(preview);
    ctx.approve.mockResolvedValueOnce({ pin: "1234" });
    payRequest.mockResolvedValueOnce({ ok: true, message: "Sent.", reference: "NLREF1" });
    await startPayRequest("https://usenella.com/r/ABCD2345", ctx);
    expect(apiRequest).toHaveBeenCalledWith("/api/mobile/v1/requests?code=ABCD2345");
    const asked = ctx.approve.mock.calls[0]![0] as {
      purpose: string;
      reference: string;
      amountKobo: number;
      lines: Array<{ value: string }>;
    };
    expect(asked).toMatchObject({
      purpose: "request_pay",
      reference: "ABCD2345",
      amountKobo: 500_000,
    });
    expect(asked.lines.map((l) => l.value)).toContain("Ada Obi");
    expect(payRequest).toHaveBeenCalledWith("ABCD2345", { pin: "1234" });
    expect(posts[0]!.text).toMatch(/Paid ₦5,000 to Ada Obi/);
    expect(posts[0]!.cards).toHaveLength(1);
  });

  it("asks again after a wrong PIN; cancelling pays nothing", async () => {
    apiRequest.mockResolvedValueOnce(preview);
    ctx.approve.mockResolvedValueOnce({ pin: "0000" }).mockResolvedValueOnce(null);
    payRequest.mockResolvedValueOnce({
      ok: false,
      retryable: true,
      message: "Wrong PIN. 2 tries left.",
    });
    await startPayRequest("ABCD2345", ctx);
    expect(ctx.approve).toHaveBeenCalledTimes(2);
    expect(payRequest).toHaveBeenCalledTimes(1);
    expect(posts).toHaveLength(0);
  });

  it("says why a request can't be paid, before any PIN", async () => {
    apiRequest.mockResolvedValueOnce({
      ok: true,
      payable: false,
      code: "own_request",
      message: "That's your own request.",
    });
    await startPayRequest("ABCD2345", ctx);
    expect(ctx.approve).not.toHaveBeenCalled();
    expect(posts[0]!.text).toMatch(/your own request/);
  });
});
