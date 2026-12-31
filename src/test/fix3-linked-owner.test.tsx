// Fix round 3 (owner decision, 31 Dec 2026; audit 2 app-business-2): a business
// linked into this login (its Owner seat on another number, trusted on this
// phone) has its approvals listed for this login, and the signed-in login's
// own PIN approves them. The app no longer says "sign in with that number",
// never sends anyone to WhatsApp, and opening the bank account is no longer
// blocked on the other number's PIN.
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { readFileSync } from "node:fs";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const apiRequest = vi.fn();
vi.mock("@/lib/api", async (orig) => ({
  ...(await orig<typeof import("@/lib/api")>()),
  apiRequest: (...args: unknown[]) => apiRequest(...args),
}));

const { ApiError } = await import("@/lib/api");
const businessMoney = await import("@/components/business/business-money");
const { Approvals, ApproveNow } = businessMoney;
const { bankErrorView } = await import("@/lib/business-setup");

const src = (p: string) => readFileSync(p, "utf8");
const withClient = (ui: ReactNode) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={client}>{ui}</QueryClientProvider>;
};
const linkedApproval = {
  reference: "NLAPPROVELINK",
  business: "Mama Put (linked)",
  amountMinor: 2_500_000,
  feeMinor: 0,
  toName: "CHIDI OKONKWO",
  toBank: "GTBank",
  toAccountLast4: "6789",
  bulk: false,
  note: "",
  startedBy: "",
};

beforeEach(() => {
  apiRequest.mockReset();
  apiRequest.mockImplementation(async (path: string) => {
    if (path.endsWith("/business/approvals")) return { approvals: [linkedApproval] };
    if (path.endsWith("/business/approve")) return { ok: true, message: "Approved and sent." };
    throw new Error(`unexpected ${path}`);
  });
});

describe("a linked business's Owner seat approves here with the signed-in PIN", () => {
  it("lists the linked business's approvals under 'Waiting for your PIN'", async () => {
    render(withClient(<Approvals businessId="biz-linked" />));
    expect(await screen.findByText("Waiting for your PIN")).toBeInTheDocument();
    expect(screen.getByText("CHIDI OKONKWO")).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/number ending|whatsapp/i);
  });

  it("approving sends the signed-in login's PIN with the reference, nothing else", async () => {
    render(withClient(<Approvals businessId="biz-linked" />));
    fireEvent.click(await screen.findByRole("button", { name: /^Approve$/ }));
    fireEvent.change(await screen.findByLabelText("Your 4-digit Nella PIN"), {
      target: { value: "1234" },
    });
    await waitFor(() =>
      expect(apiRequest.mock.calls.some(([p]) => String(p).endsWith("/business/approve"))).toBe(
        true,
      ),
    );
    const call = apiRequest.mock.calls.find(([p]) => String(p).endsWith("/business/approve"));
    expect(JSON.parse(String(call?.[1]?.body))).toEqual({
      reference: "NLAPPROVELINK",
      pin: "1234",
    });
  });

  it("'Approve now' after a withdrawal opens the PIN sheet here, never 'sign in with that number'", async () => {
    render(
      withClient(<ApproveNow businessId="biz-linked" reference="NLAPPROVELINK" fallback="x" />),
    );
    expect(await screen.findByRole("button", { name: /Approve now/ })).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/number ending|sign in to nella with/i);
  });

  it("the 'owner's PIN on another number' wording and block are gone from the app", () => {
    expect(businessMoney).not.toHaveProperty("LinkedOwnerContext");
    expect(businessMoney).not.toHaveProperty("linkedApprovalWords");
    for (const f of [
      "src/components/business/business-money.tsx",
      "src/components/business/business-tools.tsx",
      "src/components/business/business-workspace.tsx",
      "src/components/business/business-gate.tsx",
    ]) {
      const s = src(f);
      expect(s).not.toMatch(/LinkedOwnerContext|linkedApprovalWords|linkedOwnerPhone/);
      expect(s).not.toMatch(/wait for the PIN of the Nella account on the number ending/);
    }
  });

  it("an older server's owner_pin_needed refusal says 'approved here with your own PIN' and goes to our team", () => {
    const v = bankErrorView(
      new ApiError(
        409,
        "owner_pin_needed",
        "Mama Put is on the number ending 0000, which has no Nella PIN yet. Open it from the business's own number, or add a personal account on that number first.",
      ),
    );
    expect(v.message).toMatch(/approved here with your own Nella PIN/);
    expect(v.message).not.toMatch(/own number|ending 0000|whatsapp/i);
    expect(v.action).toBe("support");
  });
});
