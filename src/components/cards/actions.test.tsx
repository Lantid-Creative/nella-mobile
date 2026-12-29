// The tappable cards from the chat review (29 Dec 2026): actions, failures,
// the support thread's standing and the card prerequisites checklist.
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CardContext, SupportThread, VirtualCardCard } from "@/lib/cards";

vi.mock("@/lib/secure-screen", () => ({ setSecureScreen: vi.fn(() => Promise.resolve()) }));
vi.mock("@/lib/api-v2", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api-v2")>();
  return {
    ...actual,
    supportThread: vi.fn(),
    sendSupportMessage: vi.fn(),
    cardIssueQuote: vi.fn(),
    cardIssueExecute: vi.fn(),
    getCard: vi.fn(),
  };
});

import * as api from "@/lib/api-v2";
import { fallbackActions } from "@/lib/quick-actions";
import { supportStanding, supportSubtitle } from "./help";
import { CardView } from "./index";

const mocked = vi.mocked(api);

function makeCtx(overrides: Partial<CardContext> = {}): CardContext {
  return {
    say: vi.fn(),
    post: vi.fn(),
    approve: vi.fn(() => Promise.resolve({ pin: "1234" })),
    ...overrides,
  };
}

const thread: SupportThread = {
  id: "st_1",
  status: "open",
  category: "transfer",
  caseRef: "NS-10042",
  caseStatus: "open",
  awaiting: "team",
  replyByLabel: "12pm today",
  hours: {
    window: "Mon–Sat, 8am–8pm",
    replyHours: 2,
    staffed: true,
    promise: "We reply within 2 hours (Mon–Sat, 8am–8pm).",
  },
  messages: [
    { id: "1", at: "2026-12-29T09:00:00.000Z", from: "customer", text: "My transfer is missing" },
    { id: "2", at: "2026-12-29T09:00:01.000Z", from: "nella", text: "I have passed this on." },
  ],
};

beforeEach(() => vi.clearAllMocks());

describe("ActionsCard", () => {
  it("draws every fallback action as a button and sends its text as a tap", () => {
    const ctx = makeCtx();
    render(<CardView card={fallbackActions()} ctx={ctx} />);
    expect(screen.getByText("I didn’t catch that. What would you like to do?")).toBeInTheDocument();
    for (const label of [
      "Balance",
      "Send money",
      "Buy airtime",
      "Buy data",
      "Pay a bill",
      "My card",
      "Support",
    ])
      expect(screen.getByRole("button", { name: label })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Send money" }));
    expect(ctx.say).toHaveBeenCalledWith("Send money", "card");
  });

  it("opens the screen when the chat can, and falls back to the text when it cannot", () => {
    const open = vi.fn(() => true);
    const ctx = makeCtx({ open });
    const { unmount } = render(<CardView card={fallbackActions()} ctx={ctx} />);
    fireEvent.click(screen.getByRole("button", { name: "Support" }));
    expect(open).toHaveBeenCalledWith("support");
    expect(ctx.say).not.toHaveBeenCalled();
    unmount();

    const old = makeCtx();
    render(<CardView card={fallbackActions()} ctx={old} />);
    fireEvent.click(screen.getByRole("button", { name: "Support" }));
    expect(old.say).toHaveBeenCalledWith("Talk to a person", "card");
  });

  it("a how-to answer is one button to the screen", () => {
    const open = vi.fn(() => true);
    render(
      <CardView
        card={{
          kind: "actions",
          title: "Email",
          reason: "guide",
          items: [
            { label: "Open Email settings", say: "What is my email", open: "email", icon: "mail" },
          ],
        }}
        ctx={makeCtx({ open })}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Open Email settings" }));
    expect(open).toHaveBeenCalledWith("email");
  });
});

describe("FailureCard", () => {
  it("says what happened, that no money moved, and retries with one tap", () => {
    const ctx = makeCtx();
    render(
      <CardView
        card={{
          kind: "failure",
          title: "This payment did not go through",
          what: "The bank did not answer.",
          money: "not_moved",
          action: { kind: "retry", label: "Try again", say: "Approve payment" },
          reference: "NLM123",
        }}
        ctx={ctx}
      />,
    );
    expect(screen.getByText("The bank did not answer.")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("No money left your account.");
    expect(screen.getByText("Reference NLM123")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(ctx.say).toHaveBeenCalledWith("Approve payment", "card");
  });

  it("shows the case when the team already has it, with no retry", () => {
    const open = vi.fn(() => true);
    render(
      <CardView
        card={{
          kind: "failure",
          title: "Your card was not created",
          what: "The bank is still not letting me create your card.",
          money: "not_moved",
          action: { kind: "fixing", label: "We're fixing it — case NS-10042" },
          caseRef: "NS-10042",
        }}
        ctx={makeCtx({ open })}
      />,
    );
    expect(screen.getByText("We're fixing it — case NS-10042")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /try again/i })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "View case NS-10042" }));
    expect(open).toHaveBeenCalledWith("support");
  });

  it("never offers a retry while a payment is still being confirmed", () => {
    render(
      <CardView
        card={{
          kind: "failure",
          title: "We’re confirming this payment",
          what: "Your payment is being confirmed by the bank.",
          money: "checking",
          action: { kind: "none" },
        }}
        ctx={makeCtx()}
      />,
    );
    expect(screen.getByRole("status")).toHaveTextContent("Don’t send it again");
    expect(screen.queryAllByRole("button")).toHaveLength(0);
  });
});

describe("support thread", () => {
  it("states where the case stands", () => {
    expect(supportStanding(thread)).toEqual({
      tone: "received",
      text: "Received. A person will reply by 12pm today.",
    });
    expect(
      supportStanding({ ...thread, awaiting: "you", caseStatus: "waiting_on_you" })?.tone,
    ).toBe("replied");
    expect(supportStanding({ ...thread, status: "resolved" })?.tone).toBe("resolved");
    expect(supportStanding(null)).toBeNull();
    expect(supportStanding({ ...thread, messages: [] })).toBeNull();
    expect(supportSubtitle(thread)).toBe("Case NS-10042 · transfer");
    expect(supportSubtitle(null)).not.toMatch(/minutes/);
  });

  it("shows the case number, the received state and the honest reply time", () => {
    render(<CardView card={{ kind: "support", thread }} ctx={makeCtx()} />);
    expect(screen.getByText("Case NS-10042 · transfer")).toBeInTheDocument();
    expect(screen.getByText("Received. A person will reply by 12pm today.")).toBeInTheDocument();
    expect(screen.getByText(/· Received/)).toBeInTheDocument();
    expect(screen.getByText(/We reply within 2 hours \(Mon–Sat, 8am–8pm\)\./)).toBeInTheDocument();
    expect(screen.getByText(/Only our team answers in this conversation/)).toBeInTheDocument();
  });

  it("shows a staff reply as the team's, and that it is the customer's turn", () => {
    render(
      <CardView
        card={{
          kind: "support",
          thread: {
            ...thread,
            awaiting: "you",
            caseStatus: "waiting_on_you",
            messages: [
              ...thread.messages,
              {
                id: "3",
                at: "2026-12-29T10:00:00.000Z",
                from: "staff",
                text: "Please share the reference.",
              },
            ],
          },
        }}
        ctx={makeCtx()}
      />,
    );
    expect(screen.getByText("Nella team")).toBeInTheDocument();
    expect(screen.getByText("Please share the reference.")).toBeInTheDocument();
    expect(screen.getByText(/Our team replied/)).toBeInTheDocument();
    expect(screen.getByText("Your reply")).toBeInTheDocument();
    expect(screen.queryByText(/· Received/)).toBeNull();
  });
});

describe("card prerequisites", () => {
  const noCard: VirtualCardCard = {
    kind: "virtual_card",
    card: null,
    eligible: true,
    price: { feeKobo: 210_000, bankFeeKobo: 40_000, totalKobo: 250_000 },
    checks: [
      { key: "identity", label: "Identity linked at the bank", ok: true },
      {
        key: "balance",
        label: "Balance of at least ₦2,500",
        ok: false,
        hint: "Add ₦463.88 more to cover the card fee.",
        open: "account",
      },
      { key: "one_card", label: "One card per account", ok: true },
    ],
  };

  it("lists what a card needs before the approval, and holds the button until it is met", () => {
    const open = vi.fn(() => true);
    render(<CardView card={noCard} ctx={makeCtx({ open })} />);
    expect(screen.getByText("Before you approve")).toBeInTheDocument();
    expect(screen.getByText("Identity linked at the bank")).toBeInTheDocument();
    expect(screen.getByText("Add ₦463.88 more to cover the card fee.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Get my card/ })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Add money" }));
    expect(open).toHaveBeenCalledWith("account");
    expect(mocked.cardIssueQuote).not.toHaveBeenCalled();
  });

  it("everything met: the card can be asked for; an older server (no list) behaves as before", () => {
    const met = {
      ...noCard,
      checks: noCard.checks!.map((c) => ({ key: c.key, label: c.label, ok: true })),
    };
    const { unmount } = render(<CardView card={met} ctx={makeCtx()} />);
    expect(screen.getByRole("button", { name: /Get my card/ })).toBeEnabled();
    unmount();
    const { checks: _checks, ...old } = noCard;
    render(<CardView card={old} ctx={makeCtx()} />);
    expect(screen.queryByText("Before you approve")).toBeNull();
    expect(screen.getByRole("button", { name: /Get my card/ })).toBeEnabled();
  });
});
