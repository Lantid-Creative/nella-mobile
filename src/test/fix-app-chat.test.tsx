// Fix round, Dec 2026 — area app-chat (audit reports app-chat-core and
// app-transfers, plus app-speed #2 and #3). One test per behaviour changed.
import { act, fireEvent, render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/api";
import {
  asksNewPayment,
  instantPrompt,
  isApproveAsk,
  isPaymentProblem,
  isQuestion,
  payeeNamed,
  plainWords,
  sameAsInstant,
} from "@/lib/chat-intents";
import { settingsShortcut } from "@/lib/settings-shortcuts";
import { extraBillAsk } from "@/lib/bills-extra";
import { paymentPreview, scheduleSentence, type PaymentDraft } from "@/lib/app-provisions";
import {
  UNFINISHED_NOTE,
  loadChat,
  markUnfinishedPayment,
  persistableMessages,
  saveChat,
  takeUnfinishedPayment,
  type ChatMsg,
} from "@/lib/chat-store";
import { NOT_SENT_FAULT, NOT_SENT_OFFLINE, isOfflineError, isServerFault } from "@/lib/converse";
import {
  CONFIRM_POLL_MS,
  interpretExecute,
  readPending,
  watchPending,
  writePending,
} from "@/lib/payment-reconcile";
import { outcomeFailure } from "@/lib/quick-actions";
import { answerPayment, type PaymentConversation } from "@/lib/chat-payments";
import { paymentSteps } from "@/lib/chat-ux";
import { HOLD_HINT } from "@/components/composer/composer-machine";
import { PaymentPreviewCard } from "@/components/payment-preview-card";
import { PaymentApproval } from "@/components/payment-approval";
import { PhotoReview } from "@/components/chat/photo-review";

const chat = () => readFileSync("src/routes/chat.tsx", "utf8");

const transfer = (over: Partial<PaymentDraft> = {}): PaymentDraft => ({
  service: "transfer",
  provider: "GTBank",
  destination: "0111100007",
  amount: "5000",
  narration: "",
  plan: "",
  ...over,
});

describe("app-chat-core #1: ordinary requests are not swallowed as payment problems", () => {
  it.each([
    "I no get airtime, buy 500 airtime for me",
    "I have no data, buy 1gb for me",
    "abeg send 2k give my brother, e never get money",
  ])("%j asks for a new payment", (text) => {
    expect(asksNewPayment(text)).toBe(true);
    expect(isPaymentProblem(text)).toBe(false);
  });

  it("a complaint is still a complaint", () => {
    expect(isPaymentProblem("I sent 5000 to my sister but she never got it")).toBe(true);
    expect(isPaymentProblem("transfer failed but I was debited")).toBe(true);
    expect(asksNewPayment("no token after paying for electricity")).toBe(false);
  });

  it("the phone's own apology is for offline only; online the server answers", () => {
    const src = chat();
    const at = src.indexOf("if (isPaymentProblem(t)) {\n      if (navigator.onLine) {");
    expect(at).toBeGreaterThan(0);
    expect(src.slice(at, at + 160)).toContain("void askNella(t, msgId, via);");
    // …and a complaint never becomes a new payment, whatever the server made of it.
    expect(src).toContain('if (plan?.kind === "payment" && isPaymentProblem(t)) {');
  });
});

describe("app-chat-core #5: shortcuts need the whole line", () => {
  it.each([
    "lock my money for 6 months",
    "I want to lock my money in savings",
    "delete the account of chidi",
    "please freeze my account because someone stole my phone yesterday and is using it",
    "can you close the account I opened for my son",
  ])("%j opens no screen", (text) => {
    expect(settingsShortcut(text)).toBeNull();
  });

  it.each([
    ["Freeze my account", "freeze"],
    ["please freeze my account now", "freeze"],
    ["I want to block my wallet", "freeze"],
    ["freeze my money", "freeze"],
    ["abeg delete my account", "delete_account"],
    ["I want to close my Nella account.", "delete_account"],
  ])("%j → %s", (text, want) => {
    expect(settingsShortcut(text)).toBe(want);
  });

  it("a question about internet banking is not an internet subscription", () => {
    expect(extraBillAsk("how do i get internet banking")).toBeNull();
    expect(extraBillAsk("get internet banking")).toBeNull();
    expect(extraBillAsk("how do I buy a waec pin")).toBeNull();
    expect(extraBillAsk("buy waec pin")?.category).toBe("education");
    expect(extraBillAsk("renew my smile internet")?.category).toBe("internet");
  });
});

describe("app-chat-core #6 and app-transfers #5: typing at the review", () => {
  it.each(["send", "Send now", "transfer it", "send it now", "yes", "go ahead", "proceed", "ok"])(
    "%j means Approve",
    (text) => {
      expect(isApproveAsk(text)).toBe(true);
    },
  );

  it.each(["Send money", "send 5000 to 0111100007", "send to mum", "change amount", "no", "1234"])(
    "%j does not",
    (text) => {
      expect(isApproveAsk(text)).toBe(false);
    },
  );

  it("tells a question from an answer", () => {
    expect(isQuestion("what is the fee?")).toBe(true);
    expect(isQuestion("how long will it take")).toBe(true);
    expect(isQuestion("5000")).toBe(false);
    expect(isQuestion("GTBank")).toBe(false);
  });

  it("the chat opens the sheet for those words, and support at review", () => {
    const src = chat();
    expect(src).toContain("(isApproveAsk(t) ||");
    expect(src).toContain(
      'if ((!payment || payment.field === "review") && !queuedId && isSupportAsk(t)) {',
    );
    expect(src).toContain("reviewQuestion ? { aside: true } : {}");
  });

  it("a narration is taken as typed, before any other rule", () => {
    const src = chat();
    const routeAt = src.indexOf("const route = (t: string, msgId: string");
    const narrationAt = src.indexOf('if (current?.field === "narration") {', routeAt);
    expect(narrationAt).toBeGreaterThan(routeAt);
    expect(narrationAt).toBeLessThan(src.indexOf("if (isPaymentProblem(t)) {", routeAt));
    expect(narrationAt).toBeLessThan(src.indexOf("const extraBill =", routeAt));
    const state: PaymentConversation = { draft: transfer(), field: "narration", editing: true };
    for (const reason of ["airtime money", "Family support", "business", "refund for shoes"]) {
      const turn = answerPayment(state, reason, "Ada Obi");
      expect(turn.state?.draft.narration).toBe(reason);
      expect(turn.state?.field).toBe("review");
    }
  });
});

describe("app-chat-core #4: a side question keeps the payment's buttons", () => {
  it("the answer puts the step's own choices back", () => {
    const src = chat();
    expect(src).toContain("const heldChoices = chatChoicesRef.current;");
    // fix2 app-chat-transfers-5: the same payment by its step and details, not by object.
    expect(src).toContain("const stillHeld = samePaymentStep(heldPayment, paymentRef.current);");
    expect(src).toContain("setChatChoices(stillHeld ? keptChoices : []);");
  });
});

describe("app-transfers #1: scheduled and repeating transfers", () => {
  const at = new Date(Date.now() + 2 * 86_400_000).toISOString();

  it("the review says when and how often", () => {
    expect(scheduleSentence({ scheduleAt: at })).toMatch(
      /scheduled payment: it goes out on .+, not now/,
    );
    expect(scheduleSentence({ scheduleAt: at, repeat: "monthly" })).toMatch(
      /repeating payment: first on .+, then every month/,
    );
    expect(scheduleSentence({})).toBeNull();
    render(
      <PaymentPreviewCard
        receipt={paymentPreview(transfer({ scheduleAt: at, repeat: "weekly" }), "Ada Obi")}
        onEdit={vi.fn()}
      />,
    );
    expect(screen.getByText("When")).toBeTruthy();
    expect(screen.getByText("Every week")).toBeTruthy();
    // The schedule is information: no pencil on it.
    expect(screen.queryByRole("button", { name: "Edit when" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Edit repeats" })).toBeNull();
  });

  it("the server's scheduled answer is not a payment that moved", () => {
    expect(interpretExecute({ ok: true, message: "Scheduled.", scheduled: true })).toEqual({
      state: "done",
      message: "Scheduled.",
      scheduled: true,
    });
    expect(
      interpretExecute({ ok: true, code: "already_processed", status: "SCHEDULED", message: "x" }),
    ).toMatchObject({ state: "done", scheduled: true });
    // An ordinary payment is unchanged.
    expect(interpretExecute({ ok: true, message: "Sent." })).toEqual({
      state: "done",
      message: "Sent.",
    });
  });

  it("no receipt after a scheduled approval, and no raw asterisks", () => {
    const src = chat();
    const at2 = src.indexOf("if (outcome.scheduled || paid?.scheduled) {");
    expect(at2).toBeGreaterThan(0);
    // fix2 app-chat-transfers-2: the branch also leaves the saved "Payment scheduled" line.
    const branch = src.slice(at2, src.indexOf("return;", at2) + 7);
    expect(branch).toContain("return;");
    expect(branch).not.toContain("receipt");
    // An older server without the field: the draft's own schedule decides.
    expect(src).toContain("...(draft.scheduleAt ? { scheduled: true } : {}),");
    expect(plainWords("Scheduled: ₦5,000.00 to ADA OBI for *rent*. Ref: NLM-1")).toBe(
      "Scheduled: ₦5,000.00 to ADA OBI for rent. Ref: NLM-1",
    );
    expect(plainWords("_Nothing_ has moved, 2 * 3 = 6")).toBe("Nothing has moved, 2 * 3 = 6");
  });
});

describe("app-transfers #2: Nella to Nella shows the phone being paid", () => {
  it("with its own pencil, and words that wrap between words", () => {
    const onEdit = vi.fn();
    const { container } = render(
      <PaymentPreviewCard
        receipt={paymentPreview(
          transfer({ provider: "Nella", destination: "08011110007" }),
          "Ada Obi",
        )}
        onEdit={onEdit}
      />,
    );
    expect(screen.getByText("Recipient phone")).toBeTruthy();
    expect(screen.getByText("08011110007")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Edit recipient phone" }));
    expect(onEdit).toHaveBeenCalledWith("destination");
    expect(container.querySelector("dd .break-all")).toBeNull();
  });
});

describe("app-transfers #3: the account name is not stuck on Checking", () => {
  it("a confirmed name is remembered for the session and a silent bank is asked again", () => {
    const src = chat();
    expect(src).toContain("if (who.ok) recipientNames.current.set(key, who.name);");
    expect(src).toContain(
      "const knownName = nameKey ? recipientNames.current.get(nameKey) : undefined;",
    );
    expect(src).toContain("const NAME_RECHECK_MS = [4000, 8000];");
    expect(src).toContain("nameCheckRef.current(live.draft, attempt + 1);");
    expect(src).toContain('showAccountName("Checked when you approve");');
    // The cache is read before the "already asked" guard that caused the bug.
    const effect = src.indexOf("const known = recipientNames.current.get(key);");
    expect(effect).toBeLessThan(src.indexOf("if (checkedRecipient.current === key) return;"));
  });
});

describe("app-transfers #4 and minors: the approval sheet", () => {
  const receipt = {
    title: "Send money",
    amount: 5000,
    rows: [["Reference", "NLMREF1"]] as [string, string][],
  };
  const typePin = (pin: string) =>
    fireEvent.change(screen.getByLabelText("4-digit PIN"), { target: { value: pin } });

  it("shows the duplicate warning inside the sheet, above the PIN", () => {
    render(
      <PaymentApproval
        receipt={receipt}
        warning="You sent ₦5,000.00 to ADA OBI 2 minutes ago."
        onClose={vi.fn()}
        onApprove={vi.fn()}
        onSettled={vi.fn()}
      />,
    );
    const warning = screen.getByRole("alert");
    expect(warning).toHaveTextContent("You sent ₦5,000.00 to ADA OBI 2 minutes ago.");
    const pin = screen.getByLabelText("4-digit PIN");
    expect(warning.compareDocumentPosition(pin) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(chat()).not.toContain("say(q.duplicateWarn)");
  });

  it("a wrong PIN offers Forgot PIN, and keeps the same quote", async () => {
    const onForgotPin = vi.fn();
    render(
      <PaymentApproval
        receipt={receipt}
        onClose={vi.fn()}
        onApprove={() =>
          Promise.resolve({
            state: "failed" as const,
            message: "Wrong PIN. Tap Forgot PIN if you’re not sure.",
            retryable: true,
            code: "wrong_pin",
          })
        }
        onSettled={vi.fn()}
        onForgotPin={onForgotPin}
      />,
    );
    expect(screen.queryByRole("button", { name: "Forgot PIN?" })).toBeNull();
    typePin("1234");
    fireEvent.click(await screen.findByRole("button", { name: "Forgot PIN?" }));
    expect(onForgotPin).toHaveBeenCalled();
    // The PIN pad is still there for another try.
    expect(screen.getByRole("button", { name: "Confirm payment" })).toBeTruthy();
  });

  it("a payment that failed for good asks for no more PINs", async () => {
    render(
      <PaymentApproval
        receipt={receipt}
        expiresAt={Date.now() + 120_000}
        onClose={vi.fn()}
        onApprove={() =>
          Promise.resolve({
            state: "failed" as const,
            message: "The bank declined this transfer. No money left your account.",
            retryable: false,
          })
        }
        onSettled={vi.fn()}
      />,
    );
    typePin("1234");
    expect(await screen.findByRole("alert")).toHaveTextContent("The bank declined");
    expect(screen.queryByRole("button", { name: "Confirm payment" })).toBeNull();
    expect(screen.queryByText(/This quote holds for/)).toBeNull();
    expect(screen.queryByText("Enter your 4-digit PIN")?.closest(".hidden")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Back to chat" })).toBeTruthy();
  });

  it("the failure card says no money left only once", () => {
    const card = outcomeFailure(
      {
        state: "failed",
        message: "Your PIN is locked. No money left your account.",
        retryable: false,
      },
      "NLMREF1",
      true,
    );
    expect(card.what).toBe("Your PIN is locked.");
    expect(card.money).toBe("not_moved");
  });
});

describe("app-transfers #6: a payment being confirmed is re-checked while the app is open", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
  });
  afterEach(() => vi.useRealTimers());

  const phone = "2348011110007";
  const pendingReceipt = { title: "Send money", amount: 5000, rows: [["Status", "PENDING"]] };
  const sentReceipt = { title: "Send money", amount: 5000, rows: [["Status", "SENT"]] };

  it("asks about the same reference until it settles, then stops", async () => {
    writePending({ kind: "transfer", reference: "NLMREF7", phone, startedAt: Date.now() });
    const receipt = vi
      .fn()
      .mockResolvedValueOnce(pendingReceipt)
      .mockResolvedValueOnce(pendingReceipt)
      .mockResolvedValue(sentReceipt);
    const execute = vi.fn();
    const onSettled = vi.fn();
    watchPending(phone, onSettled, { deps: { receipt: receipt as never, execute } });
    await vi.advanceTimersByTimeAsync(CONFIRM_POLL_MS[0]!);
    await vi.advanceTimersByTimeAsync(CONFIRM_POLL_MS[1]!);
    expect(onSettled).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(CONFIRM_POLL_MS[2]!);
    expect(onSettled).toHaveBeenCalledTimes(1);
    expect(onSettled.mock.calls[0]![0]).toMatchObject({
      record: { reference: "NLMREF7" },
      outcome: { state: "done" },
    });
    expect(receipt).toHaveBeenCalledTimes(3);
    expect(receipt).toHaveBeenCalledWith("NLMREF7");
    // Never an execute and never a new quote: only the receipt is read.
    expect(execute).not.toHaveBeenCalled();
    expect(readPending()).toBeNull();
    await vi.advanceTimersByTimeAsync(20 * 60_000);
    expect(receipt).toHaveBeenCalledTimes(3);
  });

  it("is bounded, and checks at once when the phone is back online", async () => {
    writePending({ kind: "transfer", reference: "NLMREF8", phone, startedAt: Date.now() });
    const receipt = vi.fn().mockResolvedValue(pendingReceipt);
    const onSettled = vi.fn();
    const watch = watchPending(phone, onSettled, {
      deps: { receipt: receipt as never, now: () => 0 },
      delays: [1000, 1000],
    });
    await watch.checkNow();
    expect(receipt).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(receipt).toHaveBeenCalledTimes(3);
    expect(onSettled).not.toHaveBeenCalled();
    watch.stop();
    await watch.checkNow();
    expect(receipt).toHaveBeenCalledTimes(3);
    expect(CONFIRM_POLL_MS.length).toBeLessThanOrEqual(14);
  });

  it("the chat starts the watch after an unconfirmed payment and on `online`", () => {
    const src = chat();
    expect(src).toContain(
      'if (outcome.state === "processing" || outcome.state === "unknown") watchPendingRef.current();',
    );
    expect(src).toContain('window.addEventListener("online", online);');
    expect(src).toContain("const online = () => void pendingWatch.current?.checkNow();");
    // "Prepare again" is not offered beside "don't send it again".
    expect(src).toContain("{!payment && !typing && lastPrepared && !unsettled && !justPaid && (");
  });
});

describe("app-chat-core #7: after a restart", () => {
  beforeEach(() => localStorage.clear());

  it("keeps what a failure said about the money, and the not-sent mark", () => {
    const msgs: ChatMsg[] = [
      { id: "u", role: "user", text: "send 2500 to 0111100007 gtbank", failed: true, at: 1 },
      {
        id: "n",
        role: "nella",
        text: "Your transfer did not go through.",
        cards: [
          {
            kind: "failure",
            title: "Your transfer did not go through",
            what: "The bank declined ₦2,500.00.",
            money: "refunded",
            action: { kind: "open", label: "Get help", open: "support", say: "Talk to a person" },
            reference: "NLMREF9",
          },
        ],
        at: 2,
      },
      {
        id: "c",
        role: "nella",
        ephemeral: true,
        cards: [
          {
            kind: "failure",
            title: "We’re confirming this payment",
            what: "Don’t send it again.",
            money: "checking",
            action: { kind: "open", label: "See", open: "activity", say: "Activity" },
          },
        ],
        at: 3,
      },
    ];
    saveChat("8011110007", msgs);
    const loaded = loadChat("8011110007");
    expect(loaded).toHaveLength(2);
    expect(loaded[0]).toMatchObject({ failed: true, text: "send 2500 to ••••••0007 gtbank" });
    expect(loaded[1]?.text).toBe(
      "Your transfer did not go through. The bank declined ₦•••. The money is back in your account. Ref NLMREF9",
    );
    expect(loaded[1]).not.toHaveProperty("cards");
    // A payment still being confirmed is checked again at launch, not written down.
    expect(persistableMessages([msgs[2]!])).toEqual([]);
  });

  it("an unfinished payment is said to be unfinished, once", () => {
    expect(takeUnfinishedPayment("8011110007")).toBe(false);
    markUnfinishedPayment("8011110007", true);
    expect(takeUnfinishedPayment("8011110007")).toBe(true);
    expect(takeUnfinishedPayment("8011110007")).toBe(false);
    markUnfinishedPayment("8011110007", true);
    markUnfinishedPayment("8011110007", false);
    expect(takeUnfinishedPayment("8011110007")).toBe(false);
    expect(UNFINISHED_NOTE).toContain("nothing was sent");
    const src = chat();
    // A payment whose PIN went and whose answer was lost is "still being
    // confirmed", never "nothing was sent" (review2 app-money-flows-1).
    expect(src).toContain(
      "if (takeUnfinishedPayment(u.phone) && readPending()?.phone !== u.phone)",
    );
    expect(src).toContain("if (phone) markUnfinishedPayment(phone, paymentOpen);");
  });
});

describe("app-chat-core #8: a server error is not 'You're offline'", () => {
  it("tells a server fault from no connection", () => {
    expect(isServerFault(new ApiError(500, "server", "x"), true)).toBe(true);
    expect(isServerFault(new ApiError(0, "timeout", "x"), true)).toBe(true);
    expect(isServerFault(new ApiError(0, "offline", "x"), true)).toBe(false);
    expect(isServerFault(new ApiError(500, "server", "x"), false)).toBe(false);
    expect(isServerFault(new ApiError(400, "bad", "x"), true)).toBe(false);
    // Still "no answer from Nella" for the local fallback.
    expect(isOfflineError(new ApiError(500, "server", "x"))).toBe(true);
    expect(NOT_SENT_FAULT).not.toMatch(/offline/i);
    expect(NOT_SENT_OFFLINE).toMatch(/offline/i);
    expect(chat()).toContain("setNotice(fault ? NOT_SENT_FAULT : NOT_SENT_OFFLINE);");
  });
});

describe("app-chat-core #3 and #17: Snap", () => {
  it("says why a photo failed inside the photo review, and locks Retake while reading", () => {
    const props = { url: "blob:x", onSend: vi.fn(), onRetake: vi.fn(), onDiscard: vi.fn() };
    const { rerender } = render(
      <PhotoReview {...props} busy={false} error="I couldn’t read that photo." />,
    );
    expect(screen.getByRole("alert")).toHaveTextContent("I couldn’t read that photo.");
    expect(screen.getByRole("alert")).toHaveTextContent("Nothing was sent");
    rerender(<PhotoReview {...props} busy error="" />);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByRole("button", { name: /Retake/ })).toBeDisabled();
    const src = chat();
    expect(src).toContain("error={snapError}");
    expect(src).not.toMatch(/setNotice\(\s*isOfflineError\(error\)\s*\? "Couldn’t send the photo/);
  });
});

describe("app-speed #2 and #3", () => {
  it("the receipt card is drawn at once from the approved details", () => {
    const src = chat();
    const at = src.indexOf("const receiptId = uid();");
    expect(at).toBeGreaterThan(0);
    const block = src.slice(at, at + 1200);
    // Card first (its picture starts loading with it), server rows patched in after.
    expect(block.indexOf('kind: "receipt"')).toBeLessThan(
      block.indexOf("void fetchReceipt(reference)"),
    );
    expect(block).toContain("patch(receiptId,");
    expect(src).toContain("if (done) reportOutcome(outcome, done.reference, done);");
  });

  it("menu lines show their first question at once, and the server still decides", () => {
    expect(instantPrompt("Send money")).toBe("transfer");
    expect(instantPrompt(" pay a bill ")).toBe("services");
    expect(instantPrompt("All money services")).toBe("services");
    expect(instantPrompt("send money to mum")).toBeNull();
    expect(instantPrompt("Buy airtime")).toBeNull();

    const empty = { kind: "payment", service: "transfer", filled: false } as const;
    expect(sameAsInstant("transfer", empty, [])).toBe(true);
    // The server knows more (a payee, a refusal, another flow): its answer wins.
    expect(sameAsInstant("transfer", { ...empty, filled: true }, [])).toBe(false);
    expect(sameAsInstant("transfer", null, [])).toBe(false);
    expect(sameAsInstant("transfer", { kind: "services" }, [])).toBe(false);
    expect(sameAsInstant("services", { kind: "services" }, [])).toBe(true);
    expect(sameAsInstant("services", null, ["actions"])).toBe(true);
    expect(sameAsInstant("services", null, ["failure"])).toBe(false);
    expect(sameAsInstant("services", { ...empty, service: "airtime" }, [])).toBe(false);

    const src = chat();
    // The line is still sent to /converse, in the background.
    expect(src).toContain("void askNella(t, msgId, via, { instant: { kind, state } });");
    expect(src).toContain(
      "if (opts.instant && !settleInstant(opts.instant, msgId, result, plan)) return;",
    );
    expect(src).toContain("if (!prompt || paymentRef.current !== shown.state) return false;");
    expect(readFileSync("AGENTS.md", "utf8")).toContain("Everything still goes to `/converse`");
  });
});

describe("minors", () => {
  it("a double-tapped chip is one message; clear chat clears the chips", () => {
    const src = chat();
    expect(src).toContain(
      "if (lastTap.current.text === t && now - lastTap.current.at < 700) return;",
    );
    const clear = src.indexOf("onClearChat={() => {");
    expect(src.slice(clear, clear + 700)).toContain("setSuggestions([]);");
    expect(src.slice(clear, clear + 700)).toContain("lastIntent.current = undefined;");
  });

  it("the step bar does not skip a number", () => {
    const steps = paymentSteps({ draft: transfer(), field: "review" });
    expect(steps.map((s) => s.key)).toEqual(["destination", "provider", "amount", "review"]);
    expect(steps.findIndex((s) => s.current) + 1).toBe(steps.length);
  });

  it("a phone keyboard's Enter is not drawn as Send, and the mic hint says what release does", () => {
    const composer = readFileSync("src/components/composer/composer.tsx", "utf8");
    expect(composer).toContain('enterKeyHint={touchKeyboard() ? "enter" : "send"}');
    expect(composer).toContain('onSend(text, "voice");');
    expect(HOLD_HINT).not.toMatch(/release to send/i);
  });

  it("'mama' typed at 'Who are you sending to?' finds the one saved payee", () => {
    const payees = [
      { name: "Mama Ngozi", account: "0111100007", bank: "Access Bank" },
      { name: "Chidi Okonkwo", account: "0222200008", bank: "GTBank" },
      { name: "Chidi Eze", account: "0333300009", bank: "UBA" },
    ];
    expect(payeeNamed(payees, "mama")?.account).toBe("0111100007");
    expect(payeeNamed(payees, " Mama  Ngozi ")?.account).toBe("0111100007");
    expect(payeeNamed(payees, "chidi")).toBeUndefined();
    expect(payeeNamed(payees, "cancel")).toBeUndefined();
    expect(payeeNamed(payees, "0111100007")).toBeUndefined();
  });

  it("Change number: a Nella phone is taken on a bank transfer, an account number is refused on a Nella one", () => {
    const bank: PaymentConversation = { draft: transfer(), field: "destination", editing: true };
    const toNella = answerPayment(bank, "08011110007", "Ada Obi");
    expect(toNella.state?.draft).toMatchObject({ provider: "Nella", destination: "08011110007" });
    expect(toNella.state?.field).toBe("review");

    const wallet: PaymentConversation = {
      draft: transfer({ provider: "OPay" }),
      field: "destination",
      editing: true,
    };
    expect(answerPayment(wallet, "08011110007", "Ada Obi").state?.draft).toMatchObject({
      provider: "OPay",
      destination: "8011110007",
    });

    const nella: PaymentConversation = {
      draft: transfer({ provider: "Nella", destination: "08011110007" }),
      field: "destination",
      editing: true,
    };
    const refused = answerPayment(nella, "0222200008", "Ada Obi");
    expect(refused.state?.field).toBe("destination");
    expect(refused.state?.draft.destination).toBe("08011110007");
  });

  it("the bank pencil says 'Change bank'", () => {
    const src = chat();
    expect(src).not.toContain('send(`Change ${field === "destination" ? "number" : field}`)');
    expect(src).toContain("threadRef.current.send(`Change ${word}`);");
  });
});
