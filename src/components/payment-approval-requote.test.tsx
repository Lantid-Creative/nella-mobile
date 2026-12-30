// A quote that ran out offers one tap for a fresh one (chat review, 29 Dec 2026).
import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { PaymentApproval } from "./payment-approval";
import type { PaymentOutcome } from "@/lib/payment-reconcile";

const receipt = {
  title: "Send money",
  amount: 5000,
  rows: [["Reference", "NLMREF1"]] as [string, string][],
};

const typePin = (pin: string) =>
  fireEvent.change(screen.getByLabelText("4-digit PIN"), { target: { value: pin } });

describe("PaymentApproval: quote again", () => {
  it("an expired quote takes no PIN and offers Quote again", () => {
    const onRequote = vi.fn();
    const onApprove = vi.fn();
    render(
      <PaymentApproval
        receipt={receipt}
        expiresAt={Date.now() - 1000}
        onClose={vi.fn()}
        onApprove={onApprove}
        onSettled={vi.fn()}
        onRequote={onRequote}
      />,
    );
    expect(
      screen.getByText(
        "This quote ran out, so nothing was sent. Tap Quote again — your details are kept.",
      ),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("4-digit PIN")).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Quote again" }));
    expect(onRequote).toHaveBeenCalledTimes(1);
    expect(onApprove).not.toHaveBeenCalled();
  });

  it("the server ending the quote offers the same button; closing instead reports the failure", async () => {
    const onRequote = vi.fn();
    const onFailed = vi.fn();
    const onClose = vi.fn();
    const outcome: PaymentOutcome = {
      state: "failed",
      message: "That approval expired after 3 minutes, so it was ended — no money moved.",
      retryable: false,
      code: "expired",
    };
    render(
      <PaymentApproval
        receipt={receipt}
        onClose={onClose}
        onApprove={() => Promise.resolve(outcome)}
        onSettled={vi.fn()}
        onRequote={onRequote}
        onFailed={onFailed}
      />,
    );
    typePin("1234");
    expect(await screen.findByRole("button", { name: "Quote again" })).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("no money moved");
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Back to chat" }));
    });
    expect(onClose).toHaveBeenCalled();
    expect(onFailed).toHaveBeenCalledWith(outcome);
    expect(onRequote).not.toHaveBeenCalled();
  });

  it("a wrong PIN keeps the same quote: no Quote again, nothing reported", async () => {
    const onFailed = vi.fn();
    render(
      <PaymentApproval
        receipt={receipt}
        onClose={vi.fn()}
        onApprove={() =>
          Promise.resolve({
            state: "failed",
            message: "Wrong PIN.",
            retryable: true,
            code: "bad_pin",
          })
        }
        onSettled={vi.fn()}
        onRequote={vi.fn()}
        onFailed={onFailed}
      />,
    );
    typePin("1234");
    expect(await screen.findByRole("alert")).toHaveTextContent("Wrong PIN.");
    expect(screen.queryByRole("button", { name: "Quote again" })).toBeNull();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Back to chat" }));
    });
    expect(onFailed).not.toHaveBeenCalled();
  });

  it("without the handler (older callers) the sheet reads as before", () => {
    render(
      <PaymentApproval
        receipt={receipt}
        expiresAt={Date.now() - 1000}
        onClose={vi.fn()}
        onApprove={vi.fn()}
        onSettled={vi.fn()}
      />,
    );
    expect(screen.queryByRole("button", { name: "Quote again" })).toBeNull();
    expect(screen.getByText(/Go back and approve again for a fresh quote/)).toBeInTheDocument();
  });
});
