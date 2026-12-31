// Fix round 3 (owner decisions, 31 Dec 2026):
//   - business-only Security: the PIN-reset line says "we send you a code", never WhatsApp
//     (app-profile-email-13)
//   - in-app privacy page: both companies are joint data controllers, and some data is
//     processed outside Nigeria with NDPA safeguards (no RC numbers, no placeholders)
//   - Activity: "bank charge absorbed by Nella" lines are never shown
import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { __resetForTests, history, isAbsorbedBankCharge } from "@/lib/api";

const src = (p: string) => readFileSync(p, "utf8");

describe("business-only Security: PIN reset wording (app-profile-email-13)", () => {
  it("says we send a code to confirm it's you, without naming WhatsApp", async () => {
    const { BusinessSecuritySettings } = await import("@/components/settings/settings-sheet");
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <BusinessSecuritySettings />
      </QueryClientProvider>,
    );
    const line = screen.getByText(/Forgot it\?/);
    expect(line).toHaveTextContent("we send you a code to confirm it’s you");
    expect(line.textContent).not.toMatch(/whatsapp/i);
  });
  it("no business Security string names WhatsApp", () => {
    const s = src("src/components/settings/settings-sheet.tsx");
    const block = s.slice(
      s.indexOf("export function BusinessSecuritySettings"),
      s.indexOf("export function BusinessSecuritySettings") + 1500,
    );
    expect(block).not.toMatch(/whatsapp/i);
  });
});

describe("in-app privacy page", () => {
  const privacy = src("src/routes/privacy.tsx");
  const plain = privacy.replace(/\s+/g, " ");
  it("names both companies as joint data controllers", () => {
    expect(plain).toMatch(
      /Lantid Creative LTD and Harrena Africa Synergy LTD are joint data controllers/,
    );
    expect(plain).not.toMatch(/We are the data controller/);
  });
  it("says some data is processed outside Nigeria, with NDPA safeguards", () => {
    expect(plain).toMatch(
      /processed outside Nigeria, for example by our email delivery and cloud services/,
    );
    expect(plain).toMatch(/safeguards that the Nigeria Data Protection Act 2023 allows/);
  });
  it("has no RC numbers or visible placeholders, and the bank is still named only once", () => {
    expect(privacy).not.toMatch(/\bRC\b|RC ?\d|\[[A-Z ]+\]|TODO|TBC|X{3,}/);
    expect(privacy.match(/VFD Microfinance/g)?.length).toBe(1);
  });
});

describe("Activity hides 'bank charge absorbed by Nella' lines", () => {
  it("matches the memo in any case and any field the server uses", () => {
    expect(isAbsorbedBankCharge({ description: "Bank charge absorbed by Nella" })).toBe(true);
    expect(isAbsorbedBankCharge({ description: "BANK CHARGE ABSORBED BY NELLA" })).toBe(true);
    expect(isAbsorbedBankCharge({ memo: "bank charge absorbed by nella · NL123" })).toBe(true);
    expect(isAbsorbedBankCharge({ narration: "Bank charge absorbed by Nella" })).toBe(true);
    expect(isAbsorbedBankCharge({ description: "Transfer to ADA OBI" })).toBe(false);
    expect(isAbsorbedBankCharge({ description: "Bank charge" })).toBe(false);
    expect(isAbsorbedBankCharge(null)).toBe(false);
  });
  it("history() drops them from the list it returns", async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            transactions: [
              {
                id: "1",
                reference: "NL1",
                type: "debit",
                amountMinor: 49,
                description: "Bank charge absorbed by Nella",
              },
              {
                id: "2",
                reference: "NL2",
                type: "debit",
                amountMinor: 500_000,
                description: "Transfer to ADA OBI",
              },
              {
                id: "3",
                reference: "NL3",
                type: "debit",
                amountMinor: 60,
                memo: "bank charge ABSORBED by nella",
              },
            ],
            total: 3,
            page: 1,
            pageSize: 30,
            totalPages: 1,
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
    );
    // A signed-in session for the call, as api-shapes.test.ts sets it (browser build storage).
    localStorage.clear();
    __resetForTests();
    localStorage.setItem(
      "nella.auth.v1",
      JSON.stringify({
        accessToken: "a1",
        refreshToken: "r1",
        expiresAt: Date.now() + 3_600_000,
        user: { phone: "2348031234567", fullName: "", tier: "2", status: "ACTIVE" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);
    try {
      const out = await history(1, 30);
      expect(out.transactions.map((t) => t.reference)).toEqual(["NL2"]);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
