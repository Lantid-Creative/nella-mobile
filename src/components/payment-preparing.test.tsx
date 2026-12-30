import { act, fireEvent, render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { PaymentApproval, PaymentPreparing, PREPARING_SLOW_MS } from "./payment-approval";

describe("PaymentPreparing", () => {
  it("answers the Approve tap at once, and asks for no PIN before the quote", () => {
    render(<PaymentPreparing title="Send money" amount={25000} />);
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(screen.getByRole("status").textContent).toContain("Confirming the details");
    expect(screen.getByText("₦25,000.00")).toBeTruthy();
    expect(document.querySelector("input")).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("cannot be dismissed while the quote is on its way", () => {
    render(<PaymentPreparing title="Buy airtime" amount={500} />);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.getByRole("dialog")).toBeTruthy();
  });

  it("offers a way back to chat once the bank is slow", () => {
    vi.useFakeTimers();
    const onLeave = vi.fn();
    render(<PaymentPreparing title="Send money" amount={25000} onLeave={onLeave} />);
    expect(screen.queryByRole("button")).toBeNull();
    act(() => {
      vi.advanceTimersByTime(PREPARING_SLOW_MS + 10);
    });
    expect(screen.getByRole("status").textContent).toContain("Nothing has been sent");
    fireEvent.click(screen.getByRole("button", { name: "Back to chat" }));
    expect(onLeave).toHaveBeenCalled();
    vi.useRealTimers();
  });

  it("the PIN sheet that replaces it appears in place", () => {
    render(
      <PaymentApproval
        instant
        receipt={{ title: "Send money", amount: 5000, rows: [["Reference", "NLMREF1"]] }}
        onClose={vi.fn()}
        onApprove={vi.fn()}
        onSettled={vi.fn()}
      />,
    );
    expect(screen.getByRole("dialog").className).toContain("nella-instant");
    expect(document.querySelector(".nella-instant-overlay")).toBeTruthy();
    expect(screen.getByLabelText("4-digit PIN")).toBeTruthy();
  });

  it("chat shows it from the tap until the quote is back", () => {
    const chat = readFileSync("src/routes/chat.tsx", "utf8");
    const start = chat.indexOf("preparing.current = true;");
    expect(chat.slice(start, start + 260)).toContain("setPreparingPay({");
    expect(chat).toMatch(/preparing\.current = false;\s+setPreparingPay\(null\);/);
    // One bank name check per recipient: Approve reuses the one already flying.
    expect(chat).toContain("flying.answer.catch(");
    // A try the customer left never opens a PIN sheet later.
    expect(chat.match(/if \(left\(\)\) return;/g)?.length ?? 0).toBeGreaterThanOrEqual(2);
    expect(chat).toContain("{preparingPay && !approval && (");
  });
});
