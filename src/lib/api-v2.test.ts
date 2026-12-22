import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { __resetForTests, ApiError } from "./api";
import {
  billBillersV2,
  cardFundQuote,
  cardTransactions,
  getCard,
  getSavings,
  insightToday,
  isRefusal,
  revealCard,
  savingsExecute,
  savingsQuote,
  searchHistory,
  statement,
  statementPdf,
  terminateCard,
} from "./api-v2";

const USER = {
  phone: "2348012345678",
  fullName: "Ada Obi",
  tier: 1,
  status: "active",
  accountNumber: "1000000001",
  bankName: "VFD",
  onboardingComplete: true,
  kycStep: 3,
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

let fetchMock: ReturnType<typeof vi.fn>;
function route(handler: (url: string, init: RequestInit) => Response) {
  fetchMock = vi.fn((input: RequestInfo | URL, init: RequestInit = {}) =>
    Promise.resolve(handler(String(input), init)),
  );
  vi.stubGlobal("fetch", fetchMock);
}
const lastCall = () => {
  const [url, init] = fetchMock.mock.calls.at(-1) as [string, RequestInit];
  return {
    url,
    method: init.method ?? "GET",
    body: init.body ? (JSON.parse(String(init.body)) as unknown) : undefined,
    headers: init.headers as Record<string, string>,
  };
};

beforeEach(() => {
  localStorage.clear();
  __resetForTests();
  localStorage.setItem(
    "nella.auth.v1",
    JSON.stringify({
      accessToken: "a1",
      refreshToken: "r1",
      expiresAt: Date.now() + 3_600_000,
      user: USER,
    }),
  );
});
afterEach(() => vi.unstubAllGlobals());

describe("api-v2", () => {
  it("adds the kind to card data and sends the session", async () => {
    route(() =>
      json({
        card: null,
        eligible: true,
        price: { feeKobo: 60000, bankFeeKobo: 40000, totalKobo: 100000 },
      }),
    );
    const card = await getCard();
    expect(card.kind).toBe("virtual_card");
    expect(card.card).toBeNull();
    const call = lastCall();
    expect(call.url).toMatch(/\/api\/mobile\/v1\/card$/);
    expect(call.headers["authorization"]).toBe("Bearer a1");
  });

  it("encodes history search and statement ranges", async () => {
    route((url) =>
      url.includes("/history")
        ? json({ items: [{ reference: "R1" }], nextCursor: "c2" })
        : json({
            from: "2026-12-01",
            to: "2026-12-21",
            openingKobo: 0,
            closingKobo: 5,
            totalInKobo: 5,
            totalOutKobo: 0,
            count: 1,
          }),
    );
    const page = await searchHistory("card spend at netflix", "c1");
    expect(page.items).toHaveLength(1);
    expect(lastCall().url).toContain("/history?q=card%20spend%20at%20netflix&cursor=c1");
    const s = await statement("2026-12-01", "2026-12-21");
    expect(s.kind).toBe("statement");
    expect(lastCall().url).toContain("/statement?from=2026-12-01&to=2026-12-21");
  });

  it("posts quotes and executes with the approval and reference", async () => {
    route((url) =>
      url.includes("/quote")
        ? json({ reference: "Q1", summary: "Fund ₦5,000" })
        : json({ ok: true, message: "Done" }),
    );
    const q = await cardFundQuote(5000);
    expect(isRefusal(q)).toBe(false);
    expect(lastCall()).toMatchObject({ method: "POST", body: { amountNaira: 5000 } });

    await savingsQuote({ action: "lock", amountNaira: 20000, days: 90 });
    expect(lastCall().body).toEqual({ action: "lock", amountNaira: 20000, days: 90 });

    const res = await savingsExecute("Q1", {
      biometric: { keyId: "k", challenge: "c", proof: "p" },
    });
    expect(res.ok).toBe(true);
    expect(lastCall().body).toEqual({
      reference: "Q1",
      approval: { biometric: { keyId: "k", challenge: "c", proof: "p" } },
    });

    await terminateCard({ pin: "1234" });
    expect(lastCall().body).toEqual({ confirm: true, approval: { pin: "1234" } });
  });

  it("returns business refusals as values and transport errors as ApiError", async () => {
    route((url) =>
      url.includes("/card/reveal")
        ? json({ ok: false, code: "rate_limited", message: "Try again in an hour." })
        : json({ error: { code: "not_found", message: "No card." } }, 404),
    );
    const res = await revealCard({ pin: "1234" });
    expect(isRefusal(res) && res.code).toBe("rate_limited");
    await expect(cardTransactions("netflix")).rejects.toBeInstanceOf(ApiError);
    expect(lastCall().url).toContain("/card/transactions?q=netflix");
  });

  it("tolerates missing lists and wrapped insights", async () => {
    route((url) => {
      if (url.includes("/savings")) return json({ totalKobo: 0 });
      if (url.includes("/insights")) return json({ card: { title: "Morning", lines: ["Hi"] } });
      return json({});
    });
    expect((await getSavings()).plans).toEqual([]);
    expect(await insightToday()).toEqual({ kind: "insight", title: "Morning", lines: ["Hi"] });
    expect(await billBillersV2("betting")).toEqual([]);
    expect(lastCall().url).toContain("/bills/billers?category=betting");
  });

  it("downloads the statement PDF as a blob", async () => {
    route(() => json({}));
    const blob = await statementPdf("2026-12-01", "2026-12-21");
    expect(blob).toBeInstanceOf(Blob);
  });
});

describe("api-v2 against the server's real shapes", () => {
  it("unwraps {ok, card} for spending, budgets, limits, referrals and statement", async () => {
    const { spending, budgets, limits, referrals } = await import("./api-v2");
    route((url) => {
      if (url.includes("/spending"))
        return json({
          ok: true,
          card: {
            kind: "spending",
            period: "week",
            label: "This week",
            totalOutKobo: 500,
            totalInKobo: 0,
            categories: [{ name: "Food", amountKobo: 500, count: 1 }],
            topRecipients: [],
          },
        });
      if (url.includes("/budgets"))
        return json({
          ok: true,
          card: { kind: "budgets", items: [{ category: "Food", limitKobo: 1000, spentKobo: 500 }] },
        });
      if (url.includes("/limits"))
        return json({
          ok: true,
          card: { kind: "limits", tier: "Tier 1", perTransferKobo: 3000000 },
        });
      if (url.includes("/referrals"))
        return json({
          ok: true,
          card: {
            kind: "referral",
            code: "ADA",
            shareLink: "x",
            invited: 1,
            qualified: 0,
            balanceKobo: 0,
            minWithdrawKobo: 500000,
            rewardKobo: 0,
          },
        });
      return json({
        ok: true,
        card: {
          kind: "statement",
          from: "2026-11-01",
          to: "2026-11-30",
          openingKobo: 1,
          closingKobo: 2,
          totalInKobo: 3,
          totalOutKobo: 4,
          count: 5,
        },
      });
    });
    expect((await spending("week")).categories).toHaveLength(1);
    expect((await budgets()).items).toEqual([
      { category: "Food", limitKobo: 1000, spentKobo: 500 },
    ]);
    expect((await limits()).perTransferKobo).toBe(3000000);
    expect((await referrals()).code).toBe("ADA");
    expect(await statement("2026-11-01", "2026-11-30")).toMatchObject({
      kind: "statement",
      count: 5,
    });
  });

  it("reads history search from the receipts card", async () => {
    route(() =>
      json({
        ok: true,
        transactions: [],
        total: 1,
        card: {
          kind: "receipts",
          title: "Found: food",
          items: [
            {
              reference: "NL1",
              at: "2026-12-01T00:00:00Z",
              direction: "out",
              amountKobo: 500,
              counterparty: "Mama Put",
              status: "success",
            },
          ],
        },
      }),
    );
    const page = await searchHistory("food");
    expect(page.title).toBe("Found: food");
    expect(page.items).toHaveLength(1);
  });

  it("turns the server's card design styles into pickable designs", async () => {
    const { cardDesigns } = await import("./api-v2");
    route(() =>
      json({
        ok: true,
        styles: [
          {
            id: "curve",
            name: "Curve",
            variants: [
              { id: "midnight", name: "Midnight" },
              { id: "sunset", name: "Sunset" },
            ],
          },
        ],
        current: { style: "curve", variant: "midnight", key: "curve:midnight" },
      }),
    );
    expect(await cardDesigns()).toEqual([
      { style: "curve:midnight", name: "Midnight" },
      { style: "curve:sunset", name: "Sunset" },
    ]);
  });

  it("maps the server's savings products (category, durationDays, rates, kobo)", async () => {
    const { savingsProducts } = await import("./api-v2");
    route(() =>
      json({
        ok: true,
        products: [
          { id: "NS001", name: "Anytime", category: "flexible", minimumKobo: 10000 },
          {
            id: "NS090",
            name: "Locked 90 days",
            category: "locked",
            minimumKobo: 500000,
            durationDays: 90,
            rates: [{ upToKobo: null, ratePct: 10 }],
          },
        ],
      }),
    );
    expect(await savingsProducts()).toEqual([
      { id: "NS001", name: "Anytime", kind: "anytime", minNaira: 100 },
      {
        id: "NS090",
        name: "Locked 90 days",
        kind: "locked",
        ratePct: 10,
        days: 90,
        minNaira: 5000,
      },
    ]);
  });

  it("reports the money swept back when a card is closed, and the frozen status", async () => {
    const { freezeCard } = await import("./api-v2");
    route((url) =>
      url.includes("/terminate")
        ? json({ ok: true, state: "done", message: "Closed", sweptKobo: 1250000, card: {} })
        : json({
            ok: true,
            changed: true,
            message: "Frozen",
            card: { kind: "virtual_card", card: { status: "frozen" } },
          }),
    );
    expect(await terminateCard({ pin: "1234" })).toEqual({
      ok: true,
      message: "Closed",
      refundedKobo: 1250000,
    });
    expect(await freezeCard(true)).toMatchObject({ ok: true, status: "frozen" });
  });
});
