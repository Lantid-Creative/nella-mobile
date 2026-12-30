import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { PaymentApproval } from "./payment-approval";
import type { PaymentOutcome } from "@/lib/payment-reconcile";

const receipt = {
  title: "Send money",
  amount: 5000,
  rows: [["Reference", "NLMREF1"]] as [string, string][],
};

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

function typePin(pin: string) {
  fireEvent.change(screen.getByLabelText("4-digit PIN"), { target: { value: pin } });
}

describe("PaymentApproval", () => {
  it("shows the checking state when the answer is lost, and hands over the outcome", async () => {
    const answer = deferred<PaymentOutcome>();
    let checking: () => void = () => {};
    const onSettled = vi.fn();
    render(
      <PaymentApproval
        receipt={receipt}
        onClose={vi.fn()}
        onApprove={(_pin, onChecking) => {
          checking = onChecking;
          return answer.promise;
        }}
        onSettled={onSettled}
      />,
    );
    typePin("1234");
    expect(await screen.findByText("Sending your payment…")).toBeTruthy();
    act(() => checking());
    expect(screen.getByText(/couldn’t confirm your payment yet — checking/)).toBeTruthy();
    await act(async () => answer.resolve({ state: "processing", message: "being confirmed" }));
    expect(onSettled).toHaveBeenCalledWith({ state: "processing", message: "being confirmed" });
  });

  it("does not close while a payment is in flight, even when the app is hidden", async () => {
    const answer = deferred<PaymentOutcome>();
    const onClose = vi.fn();
    render(
      <PaymentApproval
        receipt={receipt}
        onClose={onClose}
        onApprove={() => answer.promise}
        onSettled={vi.fn()}
      />,
    );
    typePin("1234");
    Object.defineProperty(document, "hidden", { configurable: true, value: true });
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
      window.dispatchEvent(new Event("pagehide"));
    });
    expect(onClose).not.toHaveBeenCalled();
    await act(async () => answer.resolve({ state: "done", message: "Sent" }));
    Object.defineProperty(document, "hidden", { configurable: true, value: false });
  });

  it("a wrong PIN keeps the sheet for another try; a final refusal locks it", async () => {
    const onApprove = vi
      .fn()
      .mockResolvedValueOnce({ state: "failed", message: "Wrong PIN", retryable: true })
      .mockResolvedValueOnce({ state: "failed", message: "Approval ended", retryable: false });
    render(
      <PaymentApproval
        receipt={receipt}
        onClose={vi.fn()}
        onApprove={onApprove}
        onSettled={vi.fn()}
      />,
    );
    typePin("1111");
    expect(await screen.findByText("Wrong PIN")).toBeTruthy();
    expect((screen.getByLabelText("4-digit PIN") as HTMLInputElement).disabled).toBe(false);
    typePin("2222");
    expect(await screen.findByText("Approval ended")).toBeTruthy();
    expect((screen.getByLabelText("4-digit PIN") as HTMLInputElement).disabled).toBe(true);
  });

  it("an expired quote takes no PIN", () => {
    const onApprove = vi.fn();
    render(
      <PaymentApproval
        receipt={receipt}
        expiresAt={Date.now() - 1}
        onClose={vi.fn()}
        onApprove={onApprove}
        onSettled={vi.fn()}
      />,
    );
    // fix2 app-chat-transfers-10: one sentence, no fixed duration.
    expect(screen.getByText(/quote ran out, so nothing was sent/)).toBeTruthy();
    expect((screen.getByLabelText("4-digit PIN") as HTMLInputElement).disabled).toBe(true);
  });
});

describe("PaymentApproval with biometrics", () => {
  it("leads with the phone's biometric and keeps the quote for a PIN when the server asks", async () => {
    const onApproveBiometric = vi.fn().mockResolvedValue({ state: "pin_required", message: "" });
    const onApprove = vi.fn().mockResolvedValue({ state: "done", message: "Sent" });
    const onSettled = vi.fn();
    render(
      <PaymentApproval
        receipt={receipt}
        biometric={{ kind: "face" }}
        onApproveBiometric={onApproveBiometric}
        onClose={vi.fn()}
        onApprove={onApprove}
        onSettled={onSettled}
      />,
    );
    expect(screen.queryByLabelText("4-digit PIN")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Approve with face/ }));
    expect(await screen.findByText(/needs your PIN/)).toBeTruthy();
    typePin("1234");
    await act(async () => {});
    expect(onApprove).toHaveBeenCalledWith("1234", expect.any(Function));
    expect(onSettled).toHaveBeenCalledWith({ state: "done", message: "Sent" });
  });

  it("“Use PIN instead” switches to the PIN pad without sending anything", () => {
    const onApproveBiometric = vi.fn();
    render(
      <PaymentApproval
        receipt={receipt}
        biometric={{ kind: "fingerprint" }}
        onApproveBiometric={onApproveBiometric}
        onClose={vi.fn()}
        onApprove={vi.fn()}
        onSettled={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Use PIN instead" }));
    expect(screen.getByLabelText("4-digit PIN")).toBeTruthy();
    expect(onApproveBiometric).not.toHaveBeenCalled();
  });

  it("settles a biometric payment like a PIN one", async () => {
    const onSettled = vi.fn();
    render(
      <PaymentApproval
        receipt={receipt}
        biometric={{ kind: "fingerprint" }}
        onApproveBiometric={vi.fn().mockResolvedValue({ state: "done", message: "Sent" })}
        onClose={vi.fn()}
        onApprove={vi.fn()}
        onSettled={onSettled}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /Approve with fingerprint/ }));
    await act(async () => {});
    expect(onSettled).toHaveBeenCalledWith({ state: "done", message: "Sent" });
  });
});
