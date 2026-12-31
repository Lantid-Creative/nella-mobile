// Fix round 2, 30 Dec 2026 (audit 2, area app-auth). One test per item:
// sign-up words for an unreachable WhatsApp and for an account on another
// number, the sign-in capabilities, screenshots blocked, forgot PIN resumed
// and its Help link, the resend after a reload, the SMS channel kept, the
// out-of-tries code, translated labels and lock screen, the bank's name on
// the account-ready screen, and the forgot-PIN retry with the same PIN.
// Synthetic phones only (08011110000 style).
import { readFileSync } from "node:fs";
import type { ReactNode } from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-router", async (original) => ({
  ...(await original<typeof import("@tanstack/react-router")>()),
  Link: ({ to, children, className }: { to: string; children: ReactNode; className?: string }) => (
    <a href={to} className={className}>
      {children}
    </a>
  ),
}));

const progress = vi.hoisted(() => ({ value: null as unknown }));
const completeSignup = vi.fn();
const startSignup = vi.fn();
vi.mock("@/lib/signup", async (original) => {
  const actual = await original<typeof import("@/lib/signup")>();
  return {
    ...actual,
    loadSignupProgress: () => Promise.resolve(progress.value),
    saveSignupProgress: () => Promise.resolve(),
    clearSignupProgress: () => Promise.resolve(),
    completeSignup: (...a: unknown[]) => completeSignup(...a),
    startSignup: (...a: unknown[]) => startSignup(...a),
  };
});

const pinResetComplete = vi.fn();
const pinResetStart = vi.fn();
vi.mock("@/lib/account-safety", async (original) => ({
  ...(await original<typeof import("@/lib/account-safety")>()),
  pinResetStart: (...a: unknown[]) => pinResetStart(...a),
  pinResetVerify: () => Promise.resolve("r".repeat(43)),
  pinResetComplete: (...a: unknown[]) => pinResetComplete(...a),
}));

const signIn = vi.fn();
vi.mock("@/lib/api", async (original) => ({
  ...(await original<typeof import("@/lib/api")>()),
  signIn: (...a: unknown[]) => signIn(...a),
  adoptSession: () => Promise.resolve(),
}));

import { ApiError } from "@/lib/api";
import { DobFields, PhoneField } from "@/components/auth-fields";
import { SignupFlow } from "@/components/signup-flow";
import { ForgotPinFlow } from "@/components/forgot-pin-flow";
import { AUTH_PHRASES } from "@/lib/auth-phrases";
import { LOCK_PHRASES, lockPhrases } from "@/lib/lock-phrases";
import { loadSignInHold, saveSignInHold } from "@/lib/signin-code";
import {
  clearPinResetProgress,
  loadPinResetProgress,
  savePinResetProgress,
} from "@/lib/pin-reset-progress";

const signup = await vi.importActual<typeof import("@/lib/signup")>("@/lib/signup");
const src = (path: string) => readFileSync(path, "utf8");
const field = (label: string) =>
  screen.getAllByLabelText(label).find((el) => /^(INPUT|TEXTAREA)$/.test(el.tagName))!;
const type = (label: string, value: string) =>
  fireEvent.change(field(label), { target: { value } });
const shown = (label: string) => waitFor(() => expect(field(label)).toBeTruthy());
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const PHONE = "08011110000";
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

beforeEach(() => {
  progress.value = null;
  completeSignup.mockReset();
  startSignup.mockReset();
  pinResetComplete.mockReset();
  pinResetStart.mockReset().mockResolvedValue(undefined);
  signIn.mockReset();
  sessionStorage.clear();
  localStorage.clear();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("app-auth-1 / R2: WhatsApp can't be reached at sign-up", () => {
  it("says so in the app's words, by SMS offer, never 'the bank couldn't open'", async () => {
    for (const sms of [true, false]) {
      vi.stubGlobal(
        "fetch",
        vi.fn(() =>
          Promise.resolve(
            json({
              ok: false,
              code: "unreachable",
              message:
                "We couldn't reach this number on WhatsApp. Check the number is on WhatsApp.",
              sms,
            }),
          ),
        ),
      );
      const err = await signup.startSignup(PHONE).catch((e: unknown) => e);
      expect(err).toMatchObject({ code: "unreachable", step: "phone", smsAvailable: sms });
      const message = (err as Error).message;
      expect(message).toBe(sms ? signup.UNREACHABLE_SMS : signup.UNREACHABLE_NO_SMS);
      expect(message).not.toMatch(/bank/i);
      expect(message.includes("Send by SMS")).toBe(sms);
    }
  });

  it("shows Get help (in-app Help, not WhatsApp) under the words", async () => {
    startSignup.mockRejectedValue(
      new signup.SignupError("unreachable", signup.UNREACHABLE_NO_SMS, "phone", false),
    );
    render(<SignupFlow onCancel={() => {}} onDone={() => {}} onUseSignIn={() => {}} />);
    type("Phone number", "0801 111 0000");
    press("Send my code");
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain(signup.UNREACHABLE_NO_SMS);
    expect(alert.querySelector('a[href="/support"]')?.textContent).toMatch(/Get help/);
    expect(screen.queryByRole("button", { name: /SMS/ })).toBeNull();
  });
});

describe("app-auth-2: the account is on another number", () => {
  const toLastStep = async (onUseSignIn = vi.fn()) => {
    progress.value = {
      phone: PHONE,
      step: "nin",
      token: "t".repeat(32),
      tokenExpiresAt: Date.now() + 15 * 60_000,
      smsAvailable: false,
      channel: "whatsapp",
      lostAnswers: false,
    };
    render(<SignupFlow onCancel={() => {}} onDone={() => {}} onUseSignIn={onUseSignIn} />);
    await shown("NIN");
    type("NIN", "12345678901");
    press("Continue");
    type("Day of birth", "07");
    type("Month of birth", "03");
    type("Year of birth", "1990");
    press("Continue");
    type("BVN", "22345678901");
    press("Continue");
    type("What's your home address?", "12 Adeola Odeku Street, Lagos");
    press("Continue");
    type("Create a 4-digit PIN", "1357");
    type("Confirm your PIN", "1357");
    return onUseSignIn;
  };

  it("has its own app sentence (the server's names WhatsApp)", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() =>
        Promise.resolve(
          json({
            ok: false,
            code: "account_on_other_number",
            message:
              "These details already have a Nella account on another phone number. We have asked the other number to confirm on WhatsApp.",
          }),
        ),
      ),
    );
    const err = await signup
      .completeSignup({
        signupToken: "t".repeat(32),
        nin: "12345678901",
        dob: "1990-03-07",
        bvn: "22345678901",
        address: "12 Adeola Odeku Street, Lagos",
        pin: "1357",
      })
      .catch((e: unknown) => e);
    expect(err).toMatchObject({ code: "account_on_other_number", step: null });
    expect((err as Error).message).toMatch(
      /another phone number. If that is you, log in with that number/,
    );
    expect((err as Error).message).not.toMatch(/couldn't open/);
  });

  it("offers Log in instead with an EMPTY phone field and never sends the same details again", async () => {
    completeSignup.mockRejectedValue(
      new signup.SignupError(
        "account_on_other_number",
        signup.signupProblem("account_on_other_number").message,
        null,
      ),
    );
    const onUseSignIn = await toLastStep();
    press("Open my account");
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toMatch(/another phone number/);
    const open = screen.getByRole("button", { name: /Open my account/ }) as HTMLButtonElement;
    expect(open.disabled).toBe(true);
    fireEvent.submit(open.closest("form")!);
    expect(completeSignup).toHaveBeenCalledTimes(1);
    press("Log in instead");
    expect(onUseSignIn).toHaveBeenCalledWith("");
  });
});

describe("app-auth-3: every app login says it can show the code step", () => {
  it("signIn() (used after a PIN reset) sends the same capabilities as signInWithPin", () => {
    const api = src("src/lib/api.ts");
    const body = api.slice(api.indexOf("export async function signIn("));
    expect(body.slice(0, 900)).toContain('capabilities: ["signin_code", "signin_code_reuse"]');
  });
});

describe("app-auth-4: screenshots blocked everywhere", () => {
  it("the master switches are on in the web layer and in MainActivity", () => {
    expect(src("src/lib/secure-screen.ts")).toContain("export const SCREENSHOTS_BLOCKED = true;");
    expect(src("android/app/src/main/java/creative/lantid/nella/MainActivity.java")).toContain(
      "private static final boolean SCREENSHOTS_BLOCKED = true;",
    );
  });
});

describe("app-auth-5: forgot PIN comes back after a trip to WhatsApp", () => {
  it("keeps only the number, step, token and resend time; never NIN, BVN or PIN", async () => {
    const now = Date.now();
    await savePinResetProgress({
      phone: PHONE,
      step: "nin",
      token: "r".repeat(43),
      expiresAt: now + 15 * 60_000,
      resendAt: 0,
      nin: "11111111111",
      bvn: "22222222222",
      pin: "1357",
    } as unknown as Parameters<typeof savePinResetProgress>[0]);
    const raw = sessionStorage.getItem("nella.pinreset.progress.v1") ?? "";
    expect(Object.keys(JSON.parse(raw) as object).sort()).toEqual(
      ["expiresAt", "phone", "resendAt", "step", "token"].sort(),
    );
    for (const secret of ["11111111111", "22222222222", "1357"]) expect(raw).not.toContain(secret);
    expect(await loadPinResetProgress(now)).toMatchObject({ phone: PHONE, step: "nin" });
    // A token about to run out is not worth showing.
    expect(await loadPinResetProgress(now + 14.5 * 60_000)).toBeNull();
    await clearPinResetProgress();
    expect(await loadPinResetProgress(now)).toBeNull();
  });

  it("the reset screen resumes at the code step without sending another code", async () => {
    await savePinResetProgress({
      phone: PHONE,
      step: "code",
      token: "",
      expiresAt: Date.now() + 8 * 60_000,
      resendAt: Date.now() + 40_000,
    });
    render(<ForgotPinFlow onCancel={() => {}} onDone={() => {}} onUseSignIn={() => {}} />);
    await shown("Enter the 6-digit code");
    expect(screen.getByText(/Send again in 0:/)).toBeTruthy();
    expect(pinResetStart).not.toHaveBeenCalled();
    // And the log-in screen opens the reset when one is waiting.
    expect(src("src/routes/auth.tsx")).toContain('setMode((m) => (m === "signin" ? "forgot" : m))');
  });
});

describe("app-auth-6: Send the code again after a reload", () => {
  it("asks for a NEW code with the next PIN, and the 60 s wait survives a reload", async () => {
    const auth = src("src/routes/auth.tsx");
    expect(auth).toContain("wantResend.current = true;");
    expect(auth).toContain("const fresh = resend || wantResend.current;");
    expect(auth).toContain("setResendAt(hold.resendAt ?? 0)");
    const now = Date.now();
    const hold = {
      phone: PHONE,
      loginToken: "h".repeat(43),
      expiresAt: now + 9 * 60_000,
      channel: "whatsapp" as const,
    };
    await saveSignInHold({ ...hold, resendAt: now + 30_000 });
    expect((await loadSignInHold(now))?.resendAt).toBe(now + 30_000);
    // A stored wait longer than 60 s is not trusted.
    await saveSignInHold({ ...hold, resendAt: now + 10 * 60_000 });
    expect((await loadSignInHold(now))?.resendAt).toBe(0);
  });
});

describe("app-auth-7: sign-up resumed after an SMS code", () => {
  it("still says SMS (not WhatsApp), and /auth opens in sign-up mode", async () => {
    progress.value = {
      phone: PHONE,
      step: "otp",
      token: "",
      tokenExpiresAt: 0,
      smsAvailable: true,
      channel: "sms",
      lostAnswers: false,
    };
    render(<SignupFlow onCancel={() => {}} onDone={() => {}} onUseSignIn={() => {}} />);
    await screen.findByText(AUTH_PHRASES.en.common.smsSent);
    expect(screen.queryByText(/on WhatsApp\./)).toBeNull();
    expect(src("src/routes/auth.tsx")).toContain('setMode((m) => (m === "signin" ? "signup" : m))');
  });

  it("the saved progress carries the channel", async () => {
    const real = await vi.importActual<typeof import("@/lib/signup")>("@/lib/signup");
    await real.saveSignupProgress({
      phone: PHONE,
      step: "otp",
      token: "",
      tokenExpiresAt: 0,
      smsAvailable: true,
      channel: "sms",
    });
    expect((await real.loadSignupProgress())?.channel).toBe("sms");
  });
});

describe("app-auth-8 / R3: forgot PIN points at a Help that is there", () => {
  it.each([
    [
      "not_verifiable",
      "We need your NIN and BVN on file. Tap Help below and our team will reset it with you.",
    ],
    [
      "unreachable",
      "We could not send a code to this number on WhatsApp. If it still does not work, tap Help below.",
    ],
  ])("%s shows an in-app Help link on the error card", async (code, message) => {
    pinResetStart.mockRejectedValue(new ApiError(422, code, message));
    render(<ForgotPinFlow initialPhone={PHONE} onCancel={() => {}} onDone={() => {}} />);
    press("Send my code");
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Help below");
    expect(alert.querySelector('a[href="/support"]')?.textContent).toMatch(/Help/);
    expect(alert.querySelector('a[href*="wa.me"]')).toBeNull();
  });
});

describe("app-auth-9 / R1: a lost answer on the last reset step", () => {
  const toLastStep = async (onUseSignIn = vi.fn(), onDone = vi.fn()) => {
    render(
      <ForgotPinFlow
        initialPhone={PHONE}
        onCancel={() => {}}
        onDone={onDone}
        onUseSignIn={onUseSignIn}
      />,
    );
    press("Send my code");
    await shown("Enter the 6-digit code");
    type("Enter the 6-digit code", "123456");
    await shown("NIN");
    type("NIN", "12345678901");
    press("Continue");
    type("BVN", "22345678901");
    press("Continue");
    type("Choose a new 4-digit PIN", "1357");
    type("Confirm your new PIN", "1357");
    return { onUseSignIn, onDone };
  };

  it("Try again resends the SAME PIN, and already_reset then signs in with it", async () => {
    pinResetComplete
      .mockRejectedValueOnce(new ApiError(0, "timeout", "Nella took too long to answer."))
      .mockRejectedValueOnce(new ApiError(409, "already_reset", "Already reset."));
    signIn.mockResolvedValue({ user: { phone: "2348011110000" } });
    const { onDone, onUseSignIn } = await toLastStep();
    await screen.findByText(/may already be changed/);
    press(AUTH_PHRASES.en.forgot.tryAgain);
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(pinResetComplete).toHaveBeenCalledTimes(2);
    expect(pinResetComplete.mock.calls[1]![0]).toMatchObject({ newPin: "1357" });
    expect(signIn).toHaveBeenCalledWith(PHONE, "1357");
    expect(onUseSignIn).not.toHaveBeenCalled();
  });

  it("a DIFFERENT PIN after the lost answer is told to log in with the first one, no sign-in try", async () => {
    pinResetComplete
      .mockRejectedValueOnce(new ApiError(0, "timeout", "Nella took too long to answer."))
      .mockRejectedValueOnce(new ApiError(409, "already_reset", "Already reset."));
    const { onUseSignIn } = await toLastStep();
    await screen.findByText(/may already be changed/);
    type("Choose a new 4-digit PIN", "2468");
    type("Confirm your new PIN", "2468");
    await waitFor(() =>
      expect(onUseSignIn).toHaveBeenCalledWith(PHONE, AUTH_PHRASES.en.forgot.wasResetFirstPin),
    );
    // A sign-in with the wrong PIN would count toward the PIN lock.
    expect(signIn).not.toHaveBeenCalled();
  });

  it("a clear refusal first: the NEXT PIN is the one Try again resends and signs in with (review)", async () => {
    pinResetComplete
      .mockRejectedValueOnce(new ApiError(422, "weak_pin", "Choose a harder PIN."))
      .mockRejectedValueOnce(new ApiError(0, "timeout", "Nella took too long to answer."))
      .mockRejectedValueOnce(new ApiError(409, "already_reset", "Already reset."));
    signIn.mockResolvedValue({ user: { phone: "2348011110000" } });
    const { onDone } = await toLastStep();
    await screen.findByText(/harder PIN/);
    type("Choose a new 4-digit PIN", "2468");
    type("Confirm your new PIN", "2468");
    await screen.findByText(/may already be changed/);
    press(AUTH_PHRASES.en.forgot.tryAgain);
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(pinResetComplete.mock.calls[2]![0]).toMatchObject({ newPin: "2468" });
    expect(signIn).toHaveBeenCalledWith(PHONE, "2468");
  });
});

describe("app-auth-10: the 5th wrong sign-in code", () => {
  it("code_tries goes back to the PIN and drops the spent hold", () => {
    expect(src("src/routes/auth.tsx")).toMatch(
      /err\.code === "code_expired" \|\| err\.code === "code_tries"\)\)\s*leaveCodeStep\(true\)/,
    );
  });
});

describe("app-auth-11: translated labels and lock screen", () => {
  it("date-of-birth boxes and the phone field take the screen's words", () => {
    render(
      <>
        <DobFields value="" onChange={() => {}} words={AUTH_PHRASES.ha.common} />
        <PhoneField value="" onChange={() => {}} label={AUTH_PHRASES.ha.login.phone} />
      </>,
    );
    expect(screen.getByText("Rana")).toBeTruthy();
    expect(screen.getByText("Shekara")).toBeTruthy();
    expect(screen.queryByText("Day")).toBeNull();
    expect(screen.getByLabelText("Lambar waya")).toBeTruthy();
  });

  it("the lock screen speaks the account's language, with every phrase in every language", () => {
    localStorage.setItem("nella.lang.v1.2348011110000", "ha");
    expect(lockPhrases("2348011110000").title).toBe("An kulle Nella");
    localStorage.clear();
    expect(lockPhrases("2348011110000").title).toBe("Nella is locked");
    const keys = Object.keys(LOCK_PHRASES.en).sort();
    for (const words of Object.values(LOCK_PHRASES)) {
      expect(Object.keys(words).sort()).toEqual(keys);
      for (const w of Object.values(words)) {
        expect(w).toBeTruthy();
        // Biometrics/screen lock wording, never fingerprint only.
        expect(w).not.toMatch(/fingerprint/i);
      }
    }
    // Hausa: no hooked letters.
    expect(JSON.stringify(LOCK_PHRASES.ha)).not.toMatch(/[ɓɗƙƴƁƊƘƳ]/);
    for (const t of Object.values(AUTH_PHRASES)) {
      expect(t.common.day && t.common.month && t.common.year && t.common.pinLabel).toBeTruthy();
      expect(t.forgot.tryAgain && t.forgot.wasResetFirstPin).toBeTruthy();
    }
    const lock = src("src/components/app-lock.tsx");
    expect(lock).not.toContain(">\n        Not now");
    expect(lock).not.toContain('"Nella is locked"');
    expect(src("src/routes/auth.tsx")).toContain("label={t.common.pinLabel}");
  });
});

describe("app-auth-13: the account-ready screen", () => {
  it("names the bank only as the bank for transfers in", async () => {
    progress.value = {
      phone: PHONE,
      step: "nin",
      token: "t".repeat(32),
      tokenExpiresAt: Date.now() + 15 * 60_000,
      smsAvailable: false,
      channel: "whatsapp",
      lostAnswers: false,
    };
    completeSignup.mockResolvedValue({
      accessToken: "a",
      refreshToken: "r",
      expiresIn: 900,
      user: {
        phone: "2348011110000",
        fullName: "Ada Obi",
        accountNumber: "1001700000",
        bankName: "VFD Microfinance Bank",
      },
    });
    render(<SignupFlow onCancel={() => {}} onDone={() => {}} onUseSignIn={() => {}} />);
    await shown("NIN");
    type("NIN", "12345678901");
    press("Continue");
    type("Day of birth", "07");
    type("Month of birth", "03");
    type("Year of birth", "1990");
    press("Continue");
    type("BVN", "22345678901");
    press("Continue");
    type("What's your home address?", "12 Adeola Odeku Street, Lagos");
    press("Continue");
    type("Create a 4-digit PIN", "1357");
    type("Confirm your PIN", "1357");
    press("Open my account");
    await screen.findByText("1001700000");
    expect(screen.getByText("Bank (for transfers in): VFD Microfinance Bank")).toBeTruthy();
  });
});
