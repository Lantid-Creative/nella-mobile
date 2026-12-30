// 30 Dec 2026: the owner's first try at confirming an email sent nothing
// ("Enter my code" opened the boxes and said "we sent" without asking the
// server), and a copied code would not paste (maxLength cut the paste before
// the digits were picked out).
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const resend = vi.fn();
const emailState = { email: "ada@example.com", verified: false, available: true };
vi.mock("@/lib/customer-email", async (original) => {
  const actual = await original<typeof import("@/lib/customer-email")>();
  return {
    ...actual,
    useEmailState: () => emailState,
    resendEmailCode: (...a: unknown[]) => resend(...a),
    verifyEmail: () => Promise.resolve({ ok: true, email: "ada@example.com" }),
  };
});

import { DigitBoxes, codeFromText } from "@/components/auth-fields";
import { EmailFlow } from "@/components/settings/email-flow";

afterEach(() => {
  cleanup();
  resend.mockReset();
});

describe("codeFromText", () => {
  it("finds the code in whatever was copied", () => {
    expect(codeFromText("403922", 6)).toBe("403922");
    expect(codeFromText(" 403922\n", 6)).toBe("403922");
    expect(codeFromText("403922 is your Nella email code", 6)).toBe("403922");
    expect(codeFromText("Code: 403 922", 6)).toBe("403922");
    expect(codeFromText("Ref 12345678, code 403922", 6)).toBe("403922");
    expect(codeFromText("no digits", 6)).toBe("");
  });
});

describe("DigitBoxes paste", () => {
  it("takes the digits out of a longer paste instead of cutting it short", () => {
    const onChange = vi.fn();
    render(<DigitBoxes label="Code" length={6} value="" onChange={onChange} />);
    const input = screen.getByLabelText("Code");
    expect(input.getAttribute("maxlength")).toBeNull();
    fireEvent.paste(input, {
      clipboardData: { getData: () => "403922 is your Nella email code" },
    });
    expect(onChange).toHaveBeenCalledWith("403922");
  });
});

describe("EmailFlow", () => {
  it("an unconfirmed email's button sends a code before asking for it", async () => {
    resend.mockResolvedValue({ ok: true, expiresIn: 600 });
    render(<EmailFlow />);
    fireEvent.click(screen.getByRole("button", { name: "Send me a code" }));
    await waitFor(() => expect(resend).toHaveBeenCalledTimes(1));
    expect(await screen.findByText(/Code sent/)).toBeTruthy();
    expect(screen.getByRole("button", { name: /Paste code/ })).toBeTruthy();
  });

  it("opened on the code step (from a receipt), it sends a code once", async () => {
    resend.mockResolvedValue({ ok: true, expiresIn: 600 });
    render(<EmailFlow start="code" />);
    await waitFor(() => expect(resend).toHaveBeenCalledTimes(1));
    expect(await screen.findByText(/Code sent/)).toBeTruthy();
  });
});
