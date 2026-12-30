// Audit 2, area app-profile-email (31 Dec 2026): the app half. Every server
// call is mocked; nothing is sent. Synthetic phones only.
//   1  a failed send no longer says "Enter the code we sent"
//   2  opening the code step asks the server to reuse a live code
//   4  a code inserted by the keyboard replaces typed digits
//   5  the code field keeps focus while a check or send is in flight
//   6  hardware back on the code step goes back a step
//   7  a one-time in-app "Confirm your email" prompt (no WhatsApp)
//   9  Settings back returns to the profile; Privacy remembers the profile
//   10 a frozen account sees why its limit can't change, not the form
//   11 the referral card reads "To withdraw" and "Withdrawn ✓"
//   12 the ambassador application shows the server's own line
//   13 "Send a new code" is hidden during the first send
//   R1 a paste with no clean code fills nothing and says so
//   R2 no regex lookbehind in codeFromText (iOS before 16.4)
//   R5 "VFD Microfinance Bank" only in the legal "Who we are" sections
import { readFileSync } from "node:fs";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  resend: vi.fn(),
  verify: vi.fn(),
  emailState: { email: "ada@example.com" as string | null, verified: false, available: true },
  user: { phone: "2348011110000", status: "ACTIVE" } as Record<string, unknown>,
  apiRequest: vi.fn(),
  upgradeStatus: vi.fn(),
  withdraw: vi.fn(),
  referrals: vi.fn(),
}));

vi.mock("@/lib/customer-email", async (original) => {
  const actual = await original<typeof import("@/lib/customer-email")>();
  return {
    ...actual,
    useEmailState: () => h.emailState,
    resendEmailCode: (...a: unknown[]) => h.resend(...a),
    verifyEmail: (...a: unknown[]) => h.verify(...a),
  };
});
vi.mock("@/lib/api", async (original) => {
  const actual = await original<typeof import("@/lib/api")>();
  return {
    ...actual,
    currentUser: () => h.user,
    apiRequest: (...a: unknown[]) => h.apiRequest(...a),
  };
});
vi.mock("@/lib/account-safety", async (original) => {
  const actual = await original<typeof import("@/lib/account-safety")>();
  return { ...actual, upgradeStatus: () => h.upgradeStatus() };
});
vi.mock("@/lib/api-v2", async (original) => {
  const actual = await original<typeof import("@/lib/api-v2")>();
  return {
    ...actual,
    withdrawReferral: () => h.withdraw(),
    referrals: () => h.referrals(),
  };
});

import { DigitBoxes, codeFromText } from "@/components/auth-fields";
import { EmailFlow } from "@/components/settings/email-flow";
import { ConfirmEmailPrompt, emailPromptSeen } from "@/components/chat/profile-sheet";
import { UpgradeSheet, FROZEN_UPGRADE_WORDS } from "@/components/upgrade-sheet";
import { ReferralsPanel } from "@/components/referrals-panel";
import { markProfileReturn, takeProfileReturn } from "@/lib/profile-return";
import { runBackHandlers } from "@/lib/back-stack";

afterEach(() => {
  cleanup();
  h.resend.mockReset();
  h.verify.mockReset();
  h.apiRequest.mockReset();
  h.upgradeStatus.mockReset();
  h.withdraw.mockReset();
  h.referrals.mockReset();
  h.emailState = { email: "ada@example.com", verified: false, available: true };
  h.user = { phone: "2348011110000", status: "ACTIVE" };
  window.localStorage.clear();
});

describe("R1 / R2: codeFromText", () => {
  it("takes a clean or split code, and nothing from a date", () => {
    expect(codeFromText("482913", 6)).toBe("482913");
    expect(codeFromText("Your code: 482 913", 6)).toBe("482913");
    expect(codeFromText("482-913", 6)).toBe("482913");
    expect(codeFromText("4 8 2 9 1 3", 6)).toBe("482913");
    expect(codeFromText("30 Dec 2026, code 482 913", 6)).toBe("482913");
    expect(codeFromText("30 Dec 2026", 6)).toBe("");
    expect(codeFromText("hello", 6)).toBe("");
    expect(codeFromText("1234", 4)).toBe("1234");
  });

  it("has no regex lookbehind (iOS before 16.4 can't run it)", () => {
    const src = readFileSync("src/components/auth-fields.tsx", "utf8");
    expect(src).not.toMatch(/\(\?<[!=]/);
  });
});

describe("R1 / 4: DigitBoxes", () => {
  it("a paste with no clean code fills nothing and reports it", () => {
    const onChange = vi.fn();
    const onNoCode = vi.fn();
    render(<DigitBoxes label="Code" length={6} value="" onChange={onChange} onNoCode={onNoCode} />);
    fireEvent.paste(screen.getByLabelText("Code"), {
      clipboardData: { getData: () => "30 Dec 2026, thanks" },
    });
    expect(onChange).not.toHaveBeenCalled();
    expect(onNoCode).toHaveBeenCalledTimes(1);
  });

  it("a code inserted in one go replaces the digits already typed", () => {
    const onChange = vi.fn();
    render(<DigitBoxes label="Code" length={6} value="12" onChange={onChange} />);
    fireEvent.input(screen.getByLabelText("Code"), {
      target: { value: "12482913" },
      data: "482913",
    });
    expect(onChange).toHaveBeenLastCalledWith("482913");
  });

  it("one typed digit still adds to the others", () => {
    const onChange = vi.fn();
    render(<DigitBoxes label="Code" length={6} value="12" onChange={onChange} />);
    fireEvent.input(screen.getByLabelText("Code"), { target: { value: "123" }, data: "3" });
    expect(onChange).toHaveBeenLastCalledWith("123");
  });
});

describe("1 / 2 / 5 / 6 / 13: EmailFlow", () => {
  it("a failed first send shows Try again, not the boxes or 'we sent'", async () => {
    h.resend.mockResolvedValueOnce({
      ok: false,
      code: "rate_limited",
      message: "You've asked for 3 codes this hour.",
    });
    render(<EmailFlow />);
    fireEvent.click(screen.getByRole("button", { name: "Send me a code" }));
    expect(await screen.findByText("We couldn’t send a code yet")).toBeTruthy();
    expect(screen.queryByText(/Enter the 6-digit code we sent/)).toBeNull();
    expect(screen.queryByRole("button", { name: /Paste code/ })).toBeNull();
    expect(screen.queryByLabelText("6-digit email code")).toBeNull();
    expect(screen.getByText(/3 codes this hour/)).toBeTruthy();
    h.resend.mockResolvedValueOnce({ ok: true, expiresIn: 600 });
    fireEvent.click(screen.getByRole("button", { name: /Try again/ }));
    expect(await screen.findByText(/Enter the 6-digit code we sent/)).toBeTruthy();
    expect(h.resend).toHaveBeenLastCalledWith({ reuse: true });
  });

  it("opening asks for reuse; a reused code opens on the boxes with no new email", async () => {
    h.resend.mockResolvedValue({
      ok: true,
      expiresIn: 420,
      reused: true,
      resendIn: 0,
      sentAt: new Date().toISOString(),
    });
    render(<EmailFlow />);
    fireEvent.click(screen.getByRole("button", { name: "Send me a code" }));
    expect(await screen.findByText(/We already emailed you a code/)).toBeTruthy();
    expect(h.resend).toHaveBeenCalledWith({ reuse: true });
    expect(screen.getByLabelText("6-digit email code")).toBeTruthy();
    // "Send a new code" is an explicit ask: no reuse flag.
    fireEvent.click(screen.getByRole("button", { name: /Send a new code/ }));
    await waitFor(() => expect(h.resend).toHaveBeenLastCalledWith({}));
  });

  it("'Send a new code' is hidden during the first send", async () => {
    let finish: (v: unknown) => void = () => {};
    h.resend.mockReturnValue(new Promise((r) => (finish = r)));
    render(<EmailFlow />);
    fireEvent.click(screen.getByRole("button", { name: "Send me a code" }));
    expect(await screen.findByText(/Sending a 6-digit code to/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Send a new code/ })).toBeNull();
    await act(async () => finish({ ok: true, expiresIn: 600 }));
    expect(await screen.findByText(/Code sent/)).toBeTruthy();
  });

  it("the code field stays enabled (focusable) while a code is checked", async () => {
    h.resend.mockResolvedValue({ ok: true, expiresIn: 600 });
    let finish: (v: unknown) => void = () => {};
    h.verify.mockReturnValue(new Promise((r) => (finish = r)));
    render(<EmailFlow />);
    fireEvent.click(screen.getByRole("button", { name: "Send me a code" }));
    const field = (await screen.findByLabelText("6-digit email code")) as HTMLInputElement;
    await screen.findByText(/Code sent/);
    fireEvent.change(field, { target: { value: "111111" } });
    await waitFor(() => expect(h.verify).toHaveBeenCalled());
    expect(field.disabled).toBe(false);
    expect(field.getAttribute("aria-disabled")).toBe("true");
    await act(async () => finish({ ok: false, code: "invalid_code", message: "wrong" }));
    expect(await screen.findByText(/That code isn’t right/)).toBeTruthy();
  });

  it("hardware back on the code step goes back to the email, not out", async () => {
    h.resend.mockResolvedValue({ ok: true, expiresIn: 600 });
    render(<EmailFlow />);
    fireEvent.click(screen.getByRole("button", { name: "Send me a code" }));
    await screen.findByText(/Code sent/);
    act(() => {
      expect(runBackHandlers()).toBe(true);
    });
    expect(await screen.findByRole("button", { name: "Send me a code" })).toBeTruthy();
  });

  it("a pasted text with no code tells the customer", async () => {
    h.resend.mockResolvedValue({ ok: true, expiresIn: 600 });
    render(<EmailFlow />);
    fireEvent.click(screen.getByRole("button", { name: "Send me a code" }));
    const field = await screen.findByLabelText("6-digit email code");
    await screen.findByText(/Code sent/);
    fireEvent.paste(field, { clipboardData: { getData: () => "30 Dec 2026" } });
    expect(await screen.findByText(/No 6-digit code in what you copied/)).toBeTruthy();
    expect(h.verify).not.toHaveBeenCalled();
  });
});

describe("7: one-time confirm-your-email prompt", () => {
  it("shows for an unconfirmed email, opens Email, and is retired once answered", () => {
    const onConfirm = vi.fn();
    render(<ConfirmEmailPrompt phone="2348011110000" onConfirm={onConfirm} />);
    expect(screen.getByText(/Confirm ad\*\*\*@example\.com to get your monthly wrap/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Confirm email" }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(emailPromptSeen("2348011110000")).toBe(true);
    cleanup();
    render(<ConfirmEmailPrompt phone="2348011110000" onConfirm={onConfirm} />);
    expect(screen.queryByText(/monthly wrap/)).toBeNull();
  });

  it("Not now retires it too; a confirmed email never shows it", () => {
    render(<ConfirmEmailPrompt phone="2348011110000" onConfirm={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "Not now" }));
    expect(screen.queryByText(/monthly wrap/)).toBeNull();
    cleanup();
    window.localStorage.clear();
    h.emailState = { email: "ada@example.com", verified: true, available: true };
    render(<ConfirmEmailPrompt phone="2348011110000" onConfirm={() => {}} />);
    expect(screen.queryByText(/monthly wrap/)).toBeNull();
  });
});

describe("9: back to the profile", () => {
  it("the Privacy return is taken once and lapses", () => {
    expect(takeProfileReturn()).toBe(false);
    markProfileReturn(1_000);
    expect(takeProfileReturn(2_000)).toBe(true);
    expect(takeProfileReturn(3_000)).toBe(false);
    markProfileReturn(1_000);
    expect(takeProfileReturn(1_000 + 11 * 60_000)).toBe(false);
  });

  it("Settings registers hardware back to the profile, and the chat wires Privacy", () => {
    const settings = readFileSync("src/components/settings/settings-sheet.tsx", "utf8");
    expect(settings).toMatch(/useBackHandler\(!!onBack/);
    const chat = readFileSync("src/routes/chat.tsx", "utf8");
    expect(chat).toMatch(/onPrivacy=\{\(\) =>\s*leaveSheets\(/);
    expect(chat).toMatch(/takeProfileReturn\(\)/);
  });
});

describe("10: a frozen account's Raise my limit", () => {
  const status = {
    tier: "Tier 1",
    perTransferKobo: 3_000_000,
    top: false,
    next: {
      tier: "Tier 2",
      perTransferKobo: 10_000_000,
      needs: [{ key: "proof_of_address", label: "Proof of address", hint: "", optional: false }],
    },
    pending: null,
    last: null,
    business: false,
  };

  it("shows why and the way to support, never the form", async () => {
    h.user = { phone: "2348011110000", status: "FROZEN" };
    h.upgradeStatus.mockResolvedValue(status);
    const onSupport = vi.fn();
    render(<UpgradeSheet onClose={() => {}} onSupport={onSupport} />);
    expect(await screen.findByText(FROZEN_UPGRADE_WORDS)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Send for review/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Talk to support" }));
    expect(onSupport).toHaveBeenCalledTimes(1);
  });

  it("an active account still gets the form", async () => {
    h.upgradeStatus.mockResolvedValue(status);
    render(<UpgradeSheet onClose={() => {}} />);
    expect(await screen.findByRole("button", { name: /Send for review/ })).toBeTruthy();
    expect(screen.queryByText(FROZEN_UPGRADE_WORDS)).toBeNull();
  });
});

describe("11 / 12: referrals", () => {
  it("'To withdraw' and 'Withdrawn ✓' after a withdrawal", async () => {
    h.referrals.mockResolvedValue({
      kind: "referral",
      code: "NELLA1",
      shareLink: "https://usenella.com/r/NELLA1",
      invited: 3,
      qualified: 2,
      balanceKobo: 200_000,
      minWithdrawKobo: 100_000,
      rewardKobo: 100_000,
    });
    h.withdraw.mockResolvedValue({ ok: true, message: "₦2,000 moved to your wallet." });
    h.apiRequest.mockResolvedValue({ status: "closed" });
    render(<ReferralsPanel />);
    expect(await screen.findByText("To withdraw")).toBeTruthy();
    expect(screen.queryByText("Earned")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Withdraw ₦2,000/ }));
    expect(await screen.findByText("Withdrawn ✓")).toBeTruthy();
    expect(screen.queryByText(/more until you can withdraw/)).toBeNull();
    // Review: no dead "Withdraw ₦0" button beside it.
    expect(screen.queryByRole("button", { name: /Withdraw ₦0/ })).toBeNull();
  });

  it("the ambassador application shows the server's message", async () => {
    h.referrals.mockRejectedValue(new Error("offline"));
    h.apiRequest.mockImplementation(async (path: string) =>
      path.endsWith("/apply")
        ? { message: "Thanks! We review within 3 days." }
        : { status: "none", eligible: true, reason: "" },
    );
    render(<ReferralsPanel />);
    fireEvent.click(await screen.findByRole("button", { name: /Apply to be an ambassador/ }));
    fireEvent.change(screen.getByPlaceholderText(/UNILAG/), { target: { value: "My office" } });
    fireEvent.change(screen.getByPlaceholderText(/Tell us who/), {
      target: { value: "I will bring my whole team to Nella." },
    });
    fireEvent.click(screen.getByRole("button", { name: /Send application/ }));
    expect(await screen.findByText(/We review within 3 days/)).toBeTruthy();
  });
});

describe("R5: the bank's name in the legal pages", () => {
  it("appears only in each 'Who we are' section", () => {
    const privacy = readFileSync("src/routes/privacy.tsx", "utf8");
    const terms = readFileSync("src/routes/terms.tsx", "utf8");
    const shell = readFileSync("src/components/legal-page.tsx", "utf8");
    expect(privacy.match(/VFD Microfinance/g)?.length).toBe(1);
    expect(terms.match(/VFD Microfinance/g)?.length).toBe(1);
    expect(shell).not.toMatch(/VFD/);
    const who = privacy.slice(privacy.indexOf("Who we are"), privacy.indexOf("What we collect"));
    expect(who).toMatch(/VFD Microfinance/);
  });
});
