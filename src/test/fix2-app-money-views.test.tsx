// Audit 2 (30 Dec 2026), area app-money-views: alerts in chat (hidden
// balance, dropped alerts, double printing), the Spending fallback, payees
// removed elsewhere, budget categories, category drill-down, declining a
// request, and Keep before Remove.
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";

const apiRequest = vi.fn();
vi.mock("@/lib/api", async (orig) => ({
  ...(await orig<typeof import("@/lib/api")>()),
  apiRequest: (...args: unknown[]) => apiRequest(...args),
}));

const { foldEarlier, pollInbox, takeNew } = await import("@/lib/converse");
const { inboxBubble, insightText, maskBalanceText, maskInboxBalances } =
  await import("@/lib/inbox-text");
const { PAYEES_CHANGED, announcePayeesChanged } = await import("@/lib/payee-events");
const { BudgetsCard, CATEGORIES, CATEGORY_DRILLDOWN, SpendingCard, budgetChoices, unusedChoices } =
  await import("@/components/cards/spending");
const { categoryPayments } = await import("@/lib/api-v2");
const { RequestsPanel } = await import("@/components/requests-panel");
const { normalizeCard } = await import("@/lib/card-normalize");

const PHONE = "8011110000";
const ctx = { say: vi.fn(), post: vi.fn(), approve: vi.fn(), open: vi.fn(() => true) } as never;

beforeEach(() => {
  apiRequest.mockReset();
  localStorage.clear();
});

describe("app-money-views-4: hide balance also hides it in alerts", () => {
  it("masks 'New balance: ₦…' in inbox bubbles only while hidden, keeping other messages as they are", () => {
    expect(maskBalanceText("You received ₦200,000.00 from ADA.\nNew balance: ₦247,583.05.")).toBe(
      "You received ₦200,000.00 from ADA.\nNew balance: ₦ ••••.",
    );
    const msgs = [
      { id: "inbox-1", role: "nella", text: "New balance: ₦247,583.05.", source: "inbox", at: 1 },
      { id: "m2", role: "nella", text: "Hello", at: 2 },
    ] as never[];
    expect(maskInboxBalances(msgs, false)).toBe(msgs);
    const masked = maskInboxBalances(msgs, true) as Array<{ text: string }>;
    expect(masked[0]!.text).toBe("New balance: ₦ ••••.");
    expect(masked[1]).toBe(msgs[1]);
    const chat = readFileSync("src/routes/chat.tsx", "utf8");
    expect(chat).toContain("maskInboxBalances(msgs, balanceHidden)");
    expect(chat).toContain("msgs={shownMsgs}");
  });
});

describe("app-money-views-6/R3: the card carries the facts, not a second copy", () => {
  it("an insight bubble that repeats the card is dropped; a credit alert keeps one line", () => {
    const card = {
      kind: "insight" as const,
      title: "Your day at a glance",
      lines: ["₦6.30 came in."],
    };
    expect(inboxBubble({ text: insightText(card), cards: [card as never] })).toBeUndefined();
    expect(inboxBubble({ text: "Good morning", cards: [card as never] })).toBe("Good morning");
    const receipt = { kind: "receipt", receipt: {} } as never;
    expect(
      inboxBubble({
        text: "💰 You received ₦200,000.00 from *ADA* (Ref 1234).\nNew balance: ₦247,583.05.",
        cards: [receipt],
      }),
    ).toBe("💰 You received ₦200,000.00 from *ADA* (Ref 1234).");
    expect(inboxBubble({ text: "Support replied:\nline two" })).toBe("Support replied:\nline two");
    expect(readFileSync("src/routes/chat.tsx", "utf8")).toContain("text: inboxBubble(item)");
  });
});

describe("app-money-views-5: alerts are never dropped after time away", () => {
  const item = (i: number) => ({
    id: `c${i}`,
    at: new Date(Date.UTC(2026, 11, 30, 8, i)).toISOString(),
    text: `💰 You received ₦${i},000.00\nNew balance: ₦1.00`,
  });

  it("15 new alerts: the newest come as they are, the older ones in one folded row", () => {
    const items = Array.from({ length: 15 }, (_, i) => item(i));
    const { fresh, cursor } = takeNew(items, { since: "2026-12-29T00:00:00.000Z", seen: [] });
    expect(fresh).toHaveLength(10);
    expect(fresh[0]!.text.split("\n")[0]).toBe("6 earlier alerts:");
    expect(fresh[0]!.text).toContain("• 💰 You received ₦0,000.00");
    expect(fresh[0]!.text).not.toContain("New balance");
    expect(fresh.slice(1).map((f) => f.id)).toEqual(items.slice(6).map((i) => i.id));
    expect(cursor.seen).toHaveLength(15);
    expect(foldEarlier(items.slice(0, 3))).toHaveLength(3);
  });

  it("a long time away folds into one short message, the rest counted (review)", () => {
    const items = Array.from({ length: 60 }, (_, i) => item(i));
    const [folded, ...rest] = foldEarlier(items);
    expect(rest).toHaveLength(9);
    const lines = folded!.text.split("\n");
    expect(lines[0]).toBe("51 earlier alerts:");
    expect(lines[1]).toBe("• 36 older alerts");
    expect(lines).toHaveLength(17);
  });

  it("keeps reading while the server says more are waiting", async () => {
    const recent = (min: number) => new Date(Date.now() - (60 - min) * 60_000).toISOString();
    apiRequest
      .mockResolvedValueOnce({
        items: [{ id: "a", at: recent(1), text: "A" }],
        more: true,
        next: recent(1),
      })
      .mockResolvedValueOnce({ items: [{ id: "b", at: recent(2), text: "B" }], more: false });
    const got = await pollInbox(PHONE);
    expect(got.map((i) => i.id)).toEqual(["a", "b"]);
    expect(apiRequest).toHaveBeenCalledTimes(2);
  });
});

describe("app-money-views-7: no made-up totals when Spending fails", () => {
  it("the panel no longer sums raw history lines", () => {
    const src = readFileSync("src/components/nella-services.tsx", "utf8");
    expect(src).not.toContain("Your last ${n} payment");
    expect(src).toContain('TryAgain className="mt-2" onRetry={() => setAttempt((n) => n + 1)}');
  });
});

describe("app-money-views-8: a payee removed elsewhere leaves the chat", () => {
  it("removing or renaming announces it, and the chat re-reads its payees", () => {
    const seen = vi.fn();
    window.addEventListener(PAYEES_CHANGED, seen);
    announcePayeesChanged();
    expect(seen).toHaveBeenCalledTimes(1);
    window.removeEventListener(PAYEES_CHANGED, seen);
    expect(readFileSync("src/components/nella-services.tsx", "utf8")).toContain(
      "announcePayeesChanged();",
    );
    const transfers = readFileSync("src/components/cards/transfers.tsx", "utf8");
    expect(transfers.match(/announcePayeesChanged\(\);/g)).toHaveLength(2);
    expect(readFileSync("src/routes/chat.tsx", "utf8")).toContain(
      "window.addEventListener(PAYEES_CHANGED, changed);",
    );
  });
});

describe("app-money-views-2: budget categories are the server's", () => {
  it("the fallback list is the server's labels; no Entertainment, Rent or Bills", () => {
    expect(CATEGORIES).toContain("Home & bills");
    expect(CATEGORIES).toContain("Family & gifts");
    for (const gone of ["Entertainment", "Rent", "Bills", "Family", "Savings"])
      expect(CATEGORIES).not.toContain(gone);
  });

  it("the picker uses the card's categories and hides ones already set, by key", () => {
    const card = normalizeCard(
      {
        kind: "budgets",
        items: [{ key: "home", category: "Home & bills", limitKobo: 3_000_000, spentKobo: 0 }],
        categories: [
          { key: "food", label: "Food" },
          { key: "home", label: "Home & bills" },
          { key: "family", label: "Family & gifts" },
        ],
      },
      "budgets",
    ) as import("@/lib/cards").BudgetsCard;
    expect(card.items[0]!.key).toBe("home");
    expect(unusedChoices(budgetChoices(card), card.items).map((c) => c.key)).toEqual([
      "food",
      "family",
    ]);
    // An older server: the fallback labels, matched by label.
    expect(
      unusedChoices(budgetChoices({}), [
        { category: "Home & bills", limitKobo: 1, spentKobo: 0 },
      ]).map((c) => c.label),
    ).not.toContain("Home & bills");
  });

  it("saving sends the key and shows the server's own words", async () => {
    apiRequest.mockImplementation(async (path: string) => {
      if (String(path).endsWith("/budgets") && apiRequest.mock.calls.length === 1)
        return {
          ok: true,
          message: "Home & bills budget set: ₦150,000 a month. So far this month: ₦0.",
        };
      return {
        card: { kind: "budgets", items: [], categories: [{ key: "home", label: "Home & bills" }] },
      };
    });
    render(
      <BudgetsCard
        card={{ kind: "budgets", items: [], categories: [{ key: "home", label: "Home & bills" }] }}
        ctx={ctx}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Add budget" }));
    fireEvent.click(screen.getByRole("radio", { name: "Home & bills" }));
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "150000" } });
    fireEvent.click(screen.getByRole("button", { name: "Save limit" }));
    expect(await screen.findByText("Home & bills budget set: ₦150,000 a month.")).toBeTruthy();
    const [, init] = apiRequest.mock.calls[0]! as [string, RequestInit];
    expect(JSON.parse(String(init.body))).toMatchObject({ category: "home", limitNaira: 150000 });
  });
});

describe("app-money-views-9: a category's payments open again", () => {
  it("asks the server's category filter and lists what it sends", async () => {
    expect(CATEGORY_DRILLDOWN).toBe(true);
    apiRequest.mockResolvedValue({
      transactions: [],
      card: {
        kind: "receipts",
        title: "Food · This week",
        items: [
          {
            reference: "NL1",
            at: "2026-12-30T10:00:00.000Z",
            direction: "out",
            amountKobo: 500_000,
            counterparty: "Mama Put",
            status: "success",
            kind: "transfer",
          },
        ],
      },
    });
    render(
      <SpendingCard
        card={
          {
            kind: "spending",
            period: "week",
            label: "This week",
            totalOutKobo: 500_000,
            totalInKobo: 0,
            categories: [{ name: "Food", amountKobo: 500_000, count: 1 }],
            topRecipients: [],
          } as never
        }
        ctx={ctx}
      />,
    );
    fireEvent.click(screen.getByText("Food").closest("button")!);
    expect(await screen.findByText("Mama Put")).toBeTruthy();
    expect(String(apiRequest.mock.calls[0]![0])).toMatch(/\/history\?category=Food&period=week/);
  });

  it("a server without the filter is an error, never 'No payments left'", async () => {
    apiRequest.mockResolvedValue({ transactions: [], total: 0 });
    await expect(categoryPayments("Food", "month")).rejects.toThrow(/couldn’t load/);
  });
});

describe("app-money-views-10: a request sent to me can be declined", () => {
  it("Decline asks first (Keep first), then posts and the request leaves the list", async () => {
    apiRequest.mockImplementation(async (path: string) => {
      if (String(path).endsWith("/requests/decline")) return { ok: true, message: "Declined." };
      return {
        requests: [],
        incoming: [
          {
            id: "7",
            code: "ABCD2345",
            amountKobo: 500_000,
            note: "cake",
            link: "https://usenella.com/r/ABCD2345",
            status: "open",
            createdAt: "2026-12-30T10:00:00.000Z",
            payerName: "Ada",
          },
        ],
      };
    });
    render(<RequestsPanel />);
    const first = await screen.findByRole("button", { name: "Decline the request from Ada" });
    fireEvent.click(first);
    const buttons = screen.getAllByRole("button").map((b) => b.textContent);
    expect(buttons.indexOf("Keep")).toBeLessThan(buttons.lastIndexOf("Decline"));
    fireEvent.click(screen.getByRole("button", { name: "Decline the request from Ada" }));
    await waitFor(() => expect(screen.queryByText(/Ada asked for/)).toBeNull());
    const call = apiRequest.mock.calls.find((c) => String(c[0]).endsWith("/requests/decline"))!;
    expect(JSON.parse(String((call[1] as RequestInit).body))).toEqual({ id: "7" });
  });

  it("the requester sees Declined", () => {
    const src = readFileSync("src/components/requests-panel.tsx", "utf8");
    expect(src).toContain('? "Declined"');
  });
});

describe("app-money-views-12: Keep comes first everywhere", () => {
  it("Saved payees and request cancel put Keep before Remove", () => {
    const t = readFileSync("src/components/cards/transfers.tsx", "utf8");
    const block = t.slice(t.indexOf("from saved payees?"));
    expect(block.indexOf("Keep")).toBeLessThan(block.indexOf("Remove"));
    const r = readFileSync("src/components/requests-panel.tsx", "utf8");
    const cancel = r.slice(r.indexOf("Cancel it? The link stops working."));
    expect(cancel.indexOf("Keep")).toBeLessThan(cancel.indexOf("Yes, cancel"));
  });
});
