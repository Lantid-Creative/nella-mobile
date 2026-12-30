// Fix round 2, 31 Dec 2026 (audit 2, area wa-onboarding-support, item R1).
// The bank kept a sign-up waiting: the server answers with retryAfterSeconds,
// and "Open my account" now waits that long with a countdown, so quick taps
// no longer hand the sign-up to the team within seconds.
// Synthetic phones only (08011110000 style).
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const completeSignup = vi.fn();
vi.mock("@/lib/signup", async (original) => {
  const actual = await original<typeof import("@/lib/signup")>();
  return {
    ...actual,
    loadSignupProgress: () =>
      Promise.resolve({
        phone: "08011110000",
        step: "nin",
        token: "t".repeat(32),
        tokenExpiresAt: Date.now() + 15 * 60_000,
        smsAvailable: false,
        channel: "whatsapp",
        lostAnswers: false,
      }),
    saveSignupProgress: () => Promise.resolve(),
    clearSignupProgress: () => Promise.resolve(),
    completeSignup: (...a: unknown[]) => completeSignup(...a),
  };
});

import { SignupFlow } from "@/components/signup-flow";

const signup = await vi.importActual<typeof import("@/lib/signup")>("@/lib/signup");
const field = (label: string) =>
  screen.getAllByLabelText(label).find((el) => /^(INPUT|TEXTAREA)$/.test(el.tagName))!;
const type = (label: string, value: string) =>
  fireEvent.change(field(label), { target: { value } });
const shown = (label: string) => waitFor(() => expect(field(label)).toBeTruthy());
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));

const toLastStep = async () => {
  render(<SignupFlow onCancel={() => {}} onDone={() => {}} onUseSignIn={() => {}} />);
  await shown("NIN");
  type("NIN", "71111111766");
  press("Continue");
  type("Day of birth", "17");
  type("Month of birth", "05");
  type("Year of birth", "1990");
  press("Continue");
  type("BVN", "22222222299");
  press("Continue");
  type("What's your home address?", "12 Allen Avenue, Ikeja, Lagos");
  press("Continue");
  type("Create a 4-digit PIN", "4826");
  type("Confirm your PIN", "4826");
};

beforeEach(() => {
  completeSignup.mockReset();
  sessionStorage.clear();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("the bank's wait (wa-onboarding-support-R1)", () => {
  it("keeps Open my account disabled with a countdown for retryAfterSeconds", async () => {
    const err = new signup.SignupError("bank_pending", "The bank is still opening your account.");
    err.retryAfterSeconds = 180;
    completeSignup.mockRejectedValue(err);
    await toLastStep();
    press("Open my account");
    await screen.findByRole("alert");
    const button = await screen.findByRole("button", { name: /Open my account \(\d:\d\d\)/ });
    expect((button as HTMLButtonElement).disabled).toBe(true);
    // A tap on the disabled button (or Enter in the form) sends nothing.
    fireEvent.click(button);
    fireEvent.submit(button.closest("form")!);
    expect(completeSignup).toHaveBeenCalledTimes(1);
  });

  it("works again at once when the server gave no wait", async () => {
    completeSignup.mockRejectedValue(new signup.SignupError("not_opened", "Check your details."));
    await toLastStep();
    press("Open my account");
    await screen.findByRole("alert");
    const button = screen.getByRole("button", { name: "Open my account" }) as HTMLButtonElement;
    expect(button.disabled).toBe(false);
  });

  it("reads retryAfterSeconds from the server's refusal", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() =>
        Promise.resolve(
          new Response(
            JSON.stringify({
              ok: false,
              code: "with_team",
              message: "Tap Open my account again in an hour.",
              retryAfterSeconds: 3600,
            }),
            { status: 200, headers: { "content-type": "application/json" } },
          ),
        ),
      ),
    );
    const err = (await signup
      .completeSignup({
        signupToken: "t".repeat(32),
        nin: "71111111766",
        dob: "1990-05-17",
        bvn: "22222222299",
        address: "12 Allen Avenue, Ikeja, Lagos",
        pin: "4826",
      })
      .catch((e: unknown) => e)) as InstanceType<typeof signup.SignupError>;
    expect(err.code).toBe("with_team");
    expect(err.retryAfterSeconds).toBe(3600);
  });

  it("pure helpers: the wait, the clock and how long the token lives", () => {
    expect(signup.retryWait(180)).toBe(180);
    expect(signup.retryWait(12.2)).toBe(13);
    expect(signup.retryWait("180")).toBe(0);
    expect(signup.retryWait(-5)).toBe(0);
    expect(signup.retryWait(99_999)).toBe(7200);
    expect(signup.waitClock(180)).toBe("3:00");
    expect(signup.waitClock(59)).toBe("0:59");
    expect(signup.waitClock(3600)).toBe("1:00:00");
    expect(signup.tokenLifeAfter("with_team")).toBe(90 * 60_000);
    expect(signup.tokenLifeAfter("bank_busy")).toBe(20 * 60_000);
    expect(signup.tokenLifeAfter("not_opened")).toBe(0);
  });
});
