// Fix round 2 (audit 2, 30 Dec 2026) — area app-chat-transfers. One test per
// behaviour changed. Phones and accounts are synthetic.
import { act, fireEvent, render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { loadChat, paidLine, persistableMessages, saveChat, type ChatMsg } from "@/lib/chat-store";
import { UNKNOWN_MESSAGE, type PaymentOutcome } from "@/lib/payment-reconcile";
import { outcomeFailure } from "@/lib/quick-actions";
import { samePaymentStep, type PaymentConversation } from "@/lib/chat-payments";
import type { PaymentDraft } from "@/lib/app-provisions";
import { PaymentApproval } from "@/components/payment-approval";
import { PhotoReview } from "@/components/chat/photo-review";
import { FailureCard } from "@/components/cards/actions";
import { KeepDigits } from "@/components/chat/message-content";

const chat = () => readFileSync("src/routes/chat.tsx", "utf8");

const receipt = {
  title: "Send money",
  amount: 25000,
  rows: [
    ["Recipient account", "0111100007"],
    ["Bank", "GTBank"],
    ["Account name", "CHIDI OKONKWO"],
    ["Fee", "₦10.00"],
    ["Total", "₦25,010.00"],
    ["Reference", "NLQTFIXTWO1"],
  ] as [string, string][],
};
const typePin = (pin: string) =>
  fireEvent.change(screen.getByLabelText("4-digit PIN"), { target: { value: pin } });
const failedWith =
  (code: string | undefined, message: string, retryable = false) =>
  () =>
    Promise.resolve({
      state: "failed" as const,
      message,
      retryable,
      ...(code ? { code } : {}),
    });

describe("app-chat-transfers-2: a finished payment survives a restart as one plain line", () => {
  const PHONE = "8011110000";
  const sent: ChatMsg[] = [
    { id: "u1", role: "user", text: "Send 25000 to 0111100007 GTBank", at: 1 },
    {
      id: "n1",
      role: "nella",
      text: "✅ Sent ₦25,000.00 to CHIDI OKONKWO",
      ephemeral: true,
      at: 2,
    },
    {
      id: "n2",
      role: "nella",
      text: "Here's your receipt.",
      at: 2,
      paid: { reference: "NLQTFIXTWO1" },
      card: {
        kind: "receipt",
        title: "Send money",
        amount: 25000,
        rows: receipt.rows,
        reference: "NLQTFIXTWO1",
      },
    },
  ];

  it("keeps 'Payment sent. Ref …' with no amount, name or account number", () => {
    const kept = persistableMessages(sent);
    expect(kept).toHaveLength(2);
    expect(kept[1]).toEqual({
      id: "n2",
      role: "nella",
      text: "Payment sent. Ref NLQTFIXTWO1",
      paid: { reference: "NLQTFIXTWO1" },
      at: 2,
    });
    const saved = JSON.stringify(kept);
    expect(saved).not.toContain("25,000");
    expect(saved).not.toContain("CHIDI");
    expect(saved).not.toContain("0111100007");
  });

  it("reads back after a restart, and a scheduled one says scheduled", () => {
    saveChat(PHONE, [
      ...sent,
      {
        id: "n3",
        role: "nella",
        text: "Scheduled ₦5,000.00",
        ephemeral: true,
        at: 3,
        paid: { reference: "NLQTFIXTWO2", scheduled: true },
      },
    ]);
    const back = loadChat(PHONE);
    expect(back.map((m) => m.text)).toEqual([
      "Send 25000 to ••••••0007 GTBank",
      "Payment sent. Ref NLQTFIXTWO1",
      "Payment scheduled. Ref NLQTFIXTWO2",
    ]);
    expect(back[1]?.paid).toEqual({ reference: "NLQTFIXTWO1" });
    expect(paidLine({ reference: "X1Y2", scheduled: true })).toBe("Payment scheduled. Ref X1Y2");
  });

  it("a stored reference that is not a reference is refused on read", () => {
    localStorage.setItem(
      `nella.chat.v2.${PHONE}`,
      JSON.stringify([
        { id: "z", role: "nella", text: "x", at: 1, paid: { reference: "<script>" } },
      ]),
    );
    expect(loadChat(PHONE)).toEqual([]);
  });

  it("the chat marks the receipt and the settled-later reply, and 'Show receipt' redraws it locally", () => {
    const src = chat();
    expect(src).toContain("...(paidRef ? { paid: paidRef } : {}),");
    expect(src).toContain("if (m.paid && !m.paid.scheduled && !m.card) {");
    expect(src).toContain("void fetchReceipt(reference)");
    const thread = readFileSync("src/components/chat/chat-thread.tsx", "utf8");
    expect(thread).toContain('"Show receipt"');
  });

  it("'Show receipt' is only on the restored line, never beside a live receipt (review fix)", () => {
    const thread = readFileSync("src/components/chat/chat-thread.tsx", "utf8");
    expect(thread).toContain("m.text === paidLine(m.paid)");
    // The live settled-later reply keeps the server's words, so it never matches.
    expect(paidLine({ reference: "NLQTFIXTWO1" })).not.toBe("Your payment went through.");
  });
});

describe("app-chat-transfers-3: 'Forgot PIN?' only after a PIN problem", () => {
  it.each(["wrong_pin", "locked", "no_pin"])("offered for %s", async (code) => {
    render(
      <PaymentApproval
        receipt={receipt}
        onClose={vi.fn()}
        onApprove={failedWith(code, "That PIN didn’t work.", code === "wrong_pin")}
        onSettled={vi.fn()}
        onForgotPin={vi.fn()}
      />,
    );
    typePin("1234");
    expect(await screen.findByRole("button", { name: "Forgot PIN?" })).toBeInTheDocument();
  });

  it("not offered after the bank refused the transfer", async () => {
    render(
      <PaymentApproval
        receipt={receipt}
        onClose={vi.fn()}
        onApprove={failedWith(
          undefined,
          "The bank could not complete this transfer. No money left your account.",
        )}
        onSettled={vi.fn()}
        onForgotPin={vi.fn()}
      />,
    );
    typePin("1234");
    expect(await screen.findByRole("alert")).toHaveTextContent("The bank could not complete");
    expect(screen.queryByRole("button", { name: "Forgot PIN?" })).toBeNull();
  });
});

describe("app-chat-transfers-4: a locked PIN offers the reset, not another try", () => {
  const locked: PaymentOutcome = {
    state: "failed",
    message: "Your PIN is locked after 3 wrong tries. No money left your account.",
    retryable: false,
    code: "locked",
  };

  it("the card's action is Reset PIN, opening Security & PIN", () => {
    const card = outcomeFailure(
      locked as Exclude<PaymentOutcome, { state: "done" }>,
      "NLQTFIXTWO1",
      true,
    );
    expect(card.action).toEqual({
      kind: "open",
      label: "Reset PIN",
      open: "security",
      say: "Reset my PIN",
    });
    expect(card.what).not.toMatch(/No money left/);
  });

  it("a wrong PIN still offers Try again", () => {
    const card = outcomeFailure(
      { state: "failed", message: "Wrong PIN.", retryable: false, code: "wrong_pin" },
      "NLQTFIXTWO1",
      true,
    );
    expect(card.action).toMatchObject({ kind: "retry", label: "Try again" });
  });

  it("the chat drops Approve payment from the chips after a lock", () => {
    const src = chat();
    expect(src).toContain('if (outcome.state !== "failed" || outcome.code !== "locked") return;');
    expect(src).toContain("setChatChoices((choices) => choices.filter((c) => c !== RETRY_SAY));");
    expect(src.match(/dropApproveWhenLocked\(outcome\);/g)?.length).toBe(2);
  });
});

describe("app-chat-transfers-5: a side question keeps Approve and Edit when the name lands meanwhile", () => {
  const draft: PaymentDraft = {
    service: "transfer",
    provider: "GTBank",
    destination: "0111100007",
    amount: "25000",
    narration: "",
    plan: "",
  };
  const held: PaymentConversation = { draft, field: "review" };

  it("the name check's new object is still the same payment", () => {
    const named: PaymentConversation = {
      field: "review",
      draft: { ...draft, recipientName: "CHIDI OKONKWO", recipientKey: "0111100007|gtbank" },
    };
    expect(samePaymentStep(held, named)).toBe(true);
  });

  it("another amount, account, bank or step is not", () => {
    expect(samePaymentStep(held, { ...held, draft: { ...draft, amount: "500" } })).toBe(false);
    expect(samePaymentStep(held, { ...held, draft: { ...draft, destination: "0222200008" } })).toBe(
      false,
    );
    expect(samePaymentStep(held, { ...held, draft: { ...draft, provider: "Access Bank" } })).toBe(
      false,
    );
    expect(samePaymentStep(held, { ...held, field: "amount" })).toBe(false);
    expect(samePaymentStep(held, null)).toBe(false);
  });
});

describe("app-chat-transfers-6: who and how much stay beside the PIN", () => {
  it("one line above the PIN boxes", () => {
    render(
      <PaymentApproval
        receipt={receipt}
        onClose={vi.fn()}
        onApprove={vi.fn()}
        onSettled={vi.fn()}
      />,
    );
    const line = screen.getByTestId("pin-summary");
    expect(line).toHaveTextContent("₦25,010.00 to CHIDI OKONKWO · GTBank");
    expect(line.className).toContain("truncate");
    const pin = screen.getByLabelText("4-digit PIN");
    expect(line.compareDocumentPosition(pin) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

describe("app-chat-transfers-7: Discard during a photo read drops the answer", () => {
  it("Discard and Escape work while Nella is reading", () => {
    const onDiscard = vi.fn();
    render(
      <PhotoReview url="blob:x" busy onSend={vi.fn()} onRetake={vi.fn()} onDiscard={onDiscard} />,
    );
    const discard = screen.getByRole("button", { name: "Discard photo" });
    expect(discard).toBeEnabled();
    fireEvent.click(discard);
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(onDiscard).toHaveBeenCalledTimes(2);
  });

  it("the chat drops a late answer after Discard", () => {
    const src = chat();
    expect(src).toContain("const run = ++snapRun.current;");
    expect(src).toContain(
      "const result = await snap(image, caption);\n      if (dropped()) return;",
    );
    const discard = src.slice(
      src.indexOf("onDiscard={() => {"),
      src.indexOf("onDiscard={() => {") + 300,
    );
    expect(discard).toContain("snapRun.current += 1;");
    expect(discard).not.toContain("if (snapBusy) return;");
  });
});

describe("app-chat-transfers-8: biometrics: 'Sending your payment…' once the prompt is passed", () => {
  it("switches from waiting to sending", async () => {
    let finish: (o: PaymentOutcome) => void = () => {};
    let sending: (() => void) | undefined;
    render(
      <PaymentApproval
        receipt={receipt}
        biometric={{ kind: "fingerprint" }}
        onClose={vi.fn()}
        onApprove={vi.fn()}
        onSettled={vi.fn()}
        onApproveBiometric={(_checking, onSending) => {
          sending = onSending;
          return new Promise((resolve) => {
            finish = resolve;
          });
        }}
      />,
    );
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Approve with/ }));
    });
    expect(screen.getByRole("button", { name: /Waiting for your/ })).toBeInTheDocument();
    await act(async () => sending?.());
    expect(screen.getByRole("button", { name: "Sending your payment…" })).toBeInTheDocument();
    expect(screen.queryByText(/Waiting for your/)).toBeNull();
    await act(async () => finish({ state: "done", message: "Sent" }));
    expect(chat()).toContain("onSending?.();");
  });
});

describe("app-chat-transfers-R1: a late quote answer never lands under a newer payment", () => {
  it("every answer in prepareApproval checks left() first", () => {
    const src = chat();
    const body = src.slice(
      src.indexOf("const left = () => prepareRun.current !== run;"),
      src.indexOf("const dropApproveWhenLocked"),
    );
    expect(body).toMatch(/if \(left\(\)\) return;\s+if \(!who\.ok\)/);
    expect(body).toMatch(/if \(left\(\)\) return;\s+if \(!q\.ok\) \{\s+if \(nella/);
    expect(body).toMatch(/catch \(error\) \{\s+if \(left\(\)\) return;/);
  });
});

describe("app-chat-transfers-R3: the funding prompt labels the bank", () => {
  it("names it as the bank for transfers in", () => {
    expect(chat()).toContain("Bank for transfers in: {user.bankName}");
  });
});

describe("app-chat-transfers-9: 'Getting your receipt…' has its own line", () => {
  it("is not laid over the card", () => {
    const src = readFileSync("src/components/chat/receipt-image.tsx", "utf8");
    expect(src).not.toContain("absolute right-4 top-4");
    expect(src).toContain("Getting your receipt…");
  });
});

describe("app-chat-transfers-10: an expired quote says it once, with no fixed duration", () => {
  it("one sentence, no PIN boxes, no Confirm", () => {
    render(
      <PaymentApproval
        receipt={receipt}
        expiresAt={Date.now() - 1000}
        onClose={vi.fn()}
        onApprove={vi.fn()}
        onSettled={vi.fn()}
        onRequote={vi.fn()}
      />,
    );
    expect(screen.getAllByText(/ran out|expired/)).toHaveLength(1);
    expect(screen.queryByText(/3 minutes/)).toBeNull();
    expect(screen.queryByRole("button", { name: "Confirm payment" })).toBeNull();
    expect(screen.getByText("Enter your 4-digit PIN").closest(".hidden")).toBeTruthy();
  });

  it("without Quote again it still says so once", () => {
    render(
      <PaymentApproval
        receipt={receipt}
        expiresAt={Date.now() - 1000}
        onClose={vi.fn()}
        onApprove={vi.fn()}
        onSettled={vi.fn()}
      />,
    );
    expect(screen.getAllByText(/ran out/)).toHaveLength(1);
    expect(screen.queryByText(/3 minutes/)).toBeNull();
  });
});

describe("app-chat-transfers-11: 'Don't send it again' once, and no network blame", () => {
  it("the message does not blame the network", () => {
    expect(UNKNOWN_MESSAGE).not.toMatch(/can’t be reached|offline/);
    expect(UNKNOWN_MESSAGE).toMatch(/couldn’t confirm/);
  });

  it("the card says it once", () => {
    const card = outcomeFailure(
      { state: "unknown", message: UNKNOWN_MESSAGE },
      "NLQTFIXTWO1",
      false,
    );
    const { container } = render(<FailureCard card={card} ctx={{ say: vi.fn() } as never} />);
    expect(container.textContent?.match(/send it again/gi)).toHaveLength(1);
  });
});

describe("app-chat-transfers-12: no 'Prepare again' under a fresh receipt", () => {
  it("is hidden after a success until another payment starts", () => {
    const src = chat();
    expect(src).toContain("{!payment && !typing && lastPrepared && !unsettled && !justPaid && (");
    expect(src).toContain("setJustPaid(true);");
    expect(src).toContain("if (payment) setJustPaid(false);");
  });
});

describe("app-chat-transfers-13: late payees rewrite the question to match the chips", () => {
  it("offerPayees swaps askAccount for whoTo", () => {
    const src = chat();
    const offer = src.slice(
      src.indexOf("const offerPayees = () => {"),
      src.indexOf("const showTurn = ("),
    );
    expect(offer).toContain("last?.text?.endsWith(words.askAccount)");
    expect(offer).toContain("words.whoTo");
  });
});

describe("app-chat-transfers-R2: no live-looking X while sending", () => {
  it("the close button goes while the payment is in flight", async () => {
    render(
      <PaymentApproval
        receipt={receipt}
        onClose={vi.fn()}
        onApprove={() => new Promise(() => {})}
        onSettled={vi.fn()}
      />,
    );
    expect(screen.getAllByRole("button", { name: /close/i }).length).toBeGreaterThan(0);
    await act(async () => typePin("1234"));
    expect(screen.queryByRole("button", { name: /^close$/i })).toBeNull();
  });
});

describe("app-chat-transfers-R4: account numbers are not split on the receipt", () => {
  it("digit runs stay on one line", () => {
    const { container } = render(<KeepDigits text="CHIDI OKONKWO (0111100007)" />);
    const span = container.querySelector("span.whitespace-nowrap");
    expect(span?.textContent).toBe("0111100007");
    expect(readFileSync("src/components/chat/message-content.tsx", "utf8")).toContain(
      "min-w-0 break-words text-right",
    );
  });
});
