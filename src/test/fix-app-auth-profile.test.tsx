// Fix round, 30 Dec 2026 (area: app-auth-profile). One test per behaviour the
// audit found broken: the date-of-birth refusal that showed no reason, codes
// burnt by going back, WhatsApp instructions shown to people using the app,
// the forgot-PIN ending that did not say whether the PIN changed, and the
// profile/settings dead ends.
import { readFileSync } from "node:fs";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/api";

const completeSignup = vi.fn();
vi.mock("@/lib/signup", async (original) => {
  const actual = await original<typeof import("@/lib/signup")>();
  return {
    ...actual,
    loadSignupProgress: () =>
      Promise.resolve({
        phone: "08011110007",
        step: "nin",
        token: "t".repeat(32),
        tokenExpiresAt: Date.now() + 15 * 60_000,
        smsAvailable: false,
        lostAnswers: false,
      }),
    saveSignupProgress: () => Promise.resolve(),
    clearSignupProgress: () => Promise.resolve(),
    completeSignup: (...a: unknown[]) => completeSignup(...a),
  };
});

const pinResetComplete = vi.fn();
vi.mock("@/lib/account-safety", async (original) => ({
  ...(await original<typeof import("@/lib/account-safety")>()),
  pinResetStart: () => Promise.resolve(),
  pinResetVerify: () => Promise.resolve("reset-token"),
  pinResetComplete: (...a: unknown[]) => pinResetComplete(...a),
}));

import { DigitBoxes, DobFields } from "@/components/auth-fields";
import { SignupFlow } from "@/components/signup-flow";
import { ForgotPinFlow } from "@/components/forgot-pin-flow";
import { upgradeMissing } from "@/components/upgrade-sheet";
import { SheetSkeleton } from "@/components/chat/sheet-skeleton";
import { AUTH_PHRASES } from "@/lib/auth-phrases";
import { clearSignInHold, loadSignInHold, saveSignInHold } from "@/lib/signin-code";

const signup = await vi.importActual<typeof import("@/lib/signup")>("@/lib/signup");
const src = (path: string) => readFileSync(path, "utf8");
/** The field with this label (the step's <form> is labelled by the same heading). */
const field = (label: string) =>
  screen.getAllByLabelText(label).find((el) => /^(INPUT|TEXTAREA)$/.test(el.tagName))!;
const type = (label: string, value: string) =>
  fireEvent.change(field(label), { target: { value } });
const shown = (label: string) => waitFor(() => expect(field(label)).toBeTruthy());
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));

beforeEach(() => {
  completeSignup.mockReset();
  pinResetComplete.mockReset();
  sessionStorage.clear();
});
afterEach(cleanup);

describe("date of birth boxes", () => {
  it("does not report on mount, so a refusal shown beside them is not cleared", () => {
    const onChange = vi.fn();
    render(<DobFields value="1990-03-07" onChange={onChange} />);
    expect(onChange).not.toHaveBeenCalled();
    type("Year of birth", "1991");
    expect(onChange).toHaveBeenLastCalledWith("1991-03-07");
  });

  it("takes 1/1/1990 the way it is typed", () => {
    const onChange = vi.fn();
    render(<DobFields value="" onChange={onChange} />);
    type("Day of birth", "1/");
    expect(document.activeElement).toBe(screen.getByLabelText("Month of birth"));
    type("Month of birth", "1/");
    expect(document.activeElement).toBe(screen.getByLabelText("Year of birth"));
    type("Year of birth", "1990");
    expect(onChange).toHaveBeenLastCalledWith("1990-01-01");
  });

  it("fills all three boxes from a whole pasted date", () => {
    const onChange = vi.fn();
    render(<DobFields value="" onChange={onChange} />);
    type("Day of birth", "7/3/1994");
    expect(onChange).toHaveBeenLastCalledWith("1994-03-07");
  });
});

describe("digit boxes", () => {
  it("keep the keyboard while a check runs: not disabled, typing ignored", () => {
    const onChange = vi.fn();
    render(<DigitBoxes label="PIN" length={4} value="" onChange={onChange} disabled keepFocus />);
    const input = screen.getByLabelText("PIN") as HTMLInputElement;
    expect(input.disabled).toBe(false);
    expect(input.getAttribute("aria-disabled")).toBe("true");
    fireEvent.change(input, { target: { value: "12" } });
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe("sign-up", () => {
  const toLastStep = async () => {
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
  };

  it("shows the bank's reason on the date screen when the date of birth is refused", async () => {
    completeSignup.mockRejectedValue(
      new signup.SignupError("not_opened", signup.signupProblem("dob_mismatch").message, "dob"),
    );
    await toLastStep();
    press("Open my account");
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toMatch(/doesn't match your NIN record/);
    // On the date screen, with the date still filled in and the reason still there.
    expect((screen.getByLabelText("Day of birth") as HTMLInputElement).value).toBe("07");
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.getByRole("alert").textContent).toMatch(/doesn't match your NIN record/);
    // Changing the date clears it.
    type("Year of birth", "1991");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("shows the under-18 refusal on the date screen too", async () => {
    completeSignup.mockRejectedValue(
      new signup.SignupError("under_age", signup.signupProblem("under_age").message, "dob"),
    );
    await toLastStep();
    press("Open my account");
    expect((await screen.findByRole("alert")).textContent).toMatch(/18 or older/);
    expect(screen.getByLabelText("Day of birth")).toBeTruthy();
  });

  it("asks before back at the NIN step throws the confirmed number away", async () => {
    render(<SignupFlow onCancel={() => {}} onDone={() => {}} onUseSignIn={() => {}} />);
    await shown("NIN");
    press("Back");
    expect(screen.getByText("Use a different number?")).toBeTruthy();
    expect(screen.getByLabelText("NIN")).toBeTruthy();
    press("Stay here");
    expect(screen.queryByText("Use a different number?")).toBeNull();
    press("Back");
    press("Change number");
    expect(screen.getByLabelText("Phone number")).toBeTruthy();
  });
});

describe("sign-up wording", () => {
  it("uses the server's own wait for a rate limit, and never tells an app user to use WhatsApp", () => {
    const hour = "Too many codes asked for this number. Wait an hour and try again.";
    expect(signup.toSignupError(new ApiError(429, "rate_limited", hour)).message).toBe(hour);
    for (const code of ["nin_limit", "bvn_in_use", "signup_closed", "invalid_code", "otp_invalid"])
      expect(signup.signupProblem(code).message).not.toMatch(/WhatsApp/);
    // SMS failing stays on the screen it was asked from (no code exists to type).
    expect(signup.signupProblem("sms_unavailable").step).toBeNull();
    expect(signup.signupProblem("sms_unavailable").message).not.toMatch(/WhatsApp/);
  });

  it("replaces bank refusals written for the WhatsApp chat", () => {
    expect(signup.appWords('Send your 11-digit NIN here again. (Or reply "support")')).toBe("");
    expect(signup.appWords("Your account is being opened. Give it a moment.")).toMatch(/moment/);
    const shown = signup.signupProblem("not_opened", 'Reply "support" and we will help.').message;
    expect(shown).not.toMatch(/reply/i);
    expect(shown).toMatch(/try again/i);
    expect(signup.OPENING_TIMEOUT).toMatch(/may still be opening/);
    expect(signup.OPENING_TIMEOUT).not.toMatch(/connection/);
  });

  it("has every new line in all five languages, Hausa without hooked letters", () => {
    for (const t of Object.values(AUTH_PHRASES)) {
      expect(t.common.changeNumberAsk && t.login.noPin && t.signup.openingSlow).toBeTruthy();
      expect(t.forgot.maybeChanged && t.forgot.logInNew && t.forgot.tryNewPin).toBeTruthy();
      expect(t.common.codeNeeded).not.toMatch(/WhatsApp/);
      expect(t.login.noPin).not.toMatch(/WhatsApp/);
      expect("openOnWhatsApp" in t.login).toBe(false);
    }
    expect(JSON.stringify(AUTH_PHRASES.ha)).not.toMatch(/[ɓɗƙƴƁƊƘƳ]/);
  });
});

describe("server contract (signup S3)", () => {
  const answer = (body: unknown, status = 200) => {
    const fetchMock = vi.fn((_url: RequestInfo | URL, _init?: RequestInit) =>
      Promise.resolve(
        new Response(JSON.stringify(body), {
          status,
          headers: { "content-type": "application/json" },
        }),
      ),
    );
    vi.stubGlobal("fetch", fetchMock);
    return fetchMock;
  };
  const details = {
    signupToken: "t".repeat(32),
    nin: "12345678901",
    dob: "1990-03-07",
    bvn: "22345678901",
    address: "12 Adeola Odeku Street, Lagos",
    pin: "1357",
  };
  afterEach(() => vi.unstubAllGlobals());

  it("waits about 55 s for the bank, and says so while waiting", () => {
    expect(signup.COMPLETE_TIMEOUT_MS).toBe(55_000);
    expect(src("src/lib/signup.ts")).toMatch(/COMPLETE_TIMEOUT_MS,\s*\)\.catch/);
    expect(AUTH_PHRASES.en.signup.openingSlow).toMatch(/up to a minute/);
  });

  it.each(["bank_pending", "bank_busy", "with_team", "account_on_other_number", "in_progress"])(
    "shows the server's sentence for %s and stays on the last step",
    async (code) => {
      const message = `Server words for ${code}. Try again in 3 minutes.`;
      answer({ ok: false, code, message, retryAfterSeconds: 180 });
      const err = await signup.completeSignup(details).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(signup.SignupError);
      expect((err as InstanceType<typeof signup.SignupError>).message).toBe(message);
      expect((err as InstanceType<typeof signup.SignupError>).step).toBeNull();
    },
  );

  it("tells a wrong code (type it again, tries left) from a code that is finished", async () => {
    answer({ ok: false, code: "invalid_code", channel: "sms", triesLeft: 3 });
    const wrong = (await signup
      .verifySignup("08011110007", "123456")
      .catch((e: unknown) => e)) as Error;
    expect(wrong.message).toMatch(/type it again\. 3 tries left/);
    expect(wrong.message).not.toMatch(/WhatsApp/);
    answer({ ok: false, code: "code_expired", message: "x" });
    const over = (await signup
      .verifySignup("08011110007", "123456")
      .catch((e: unknown) => e)) as Error;
    expect(over.message).toMatch(/Send the code again/);
  });

  it("keeps the server's wait for a rate limit answered as a refusal", async () => {
    const message = "Too many codes for this number. Try again in 42 minutes.";
    answer({ ok: false, code: "rate_limited", message, retryAfterSeconds: 2520 });
    const err = (await signup.startSignup("08011110007").catch((e: unknown) => e)) as Error;
    expect(err.message).toBe(message);
  });

  it("log-in screen: a reused code is said to still work, resend only from the button", () => {
    const auth = src("src/routes/auth.tsx");
    expect(auth).toContain("void login(heldPin.current, true)");
    expect(auth).toContain("signInWithPin(normalized, value, { resend: fresh })");
    expect(auth).toContain("t.login.codeStillWorks");
    for (const t of Object.values(AUTH_PHRASES))
      expect(t.login.codeStillWorks && t.forgot.wasReset).toBeTruthy();
  });
});

describe("forgot PIN", () => {
  const toLastStep = async (onUseSignIn = vi.fn()) => {
    render(
      <ForgotPinFlow
        initialPhone="08011110007"
        onCancel={() => {}}
        onDone={() => {}}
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
    return onUseSignIn;
  };

  it("says the PIN may already be changed when the last call gets no answer, and offers log in", async () => {
    pinResetComplete.mockRejectedValue(
      new ApiError(0, "timeout", "Nella took too long to answer."),
    );
    const onUseSignIn = await toLastStep();
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toMatch(/may already be changed/);
    press("Log in with my new PIN");
    expect(onUseSignIn).toHaveBeenCalledWith("08011110007", expect.stringMatching(/new PIN/));
  });

  it("treats already_reset as success: straight to log in, saying the PIN was reset", async () => {
    pinResetComplete.mockRejectedValue(new ApiError(409, "already_reset", "Already used."));
    // Same PIN as the first try (audit 2, app-auth-9): the app tries the sign-in
    // first; here it gets no answer, so it falls back to the log-in screen.
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.reject(new TypeError("offline"))),
    );
    const onUseSignIn = await toLastStep();
    await waitFor(
      () =>
        expect(onUseSignIn).toHaveBeenCalledWith(
          "08011110007",
          "Your PIN was reset. Log in with your new PIN.",
        ),
      { timeout: 5000 },
    );
    vi.unstubAllGlobals();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("keeps a plain refusal as it is (wrong NIN goes back to the NIN)", async () => {
    pinResetComplete.mockRejectedValue(
      new ApiError(422, "mismatch", "That NIN does not match your account."),
    );
    await toLastStep();
    expect((await screen.findByRole("alert")).textContent).toMatch(/NIN does not match/);
    expect(screen.getByLabelText("NIN")).toBeTruthy();
    expect(screen.queryByText("Log in with my new PIN")).toBeNull();
  });

  it("asks before back at the NIN step throws the confirmed number away", async () => {
    render(<ForgotPinFlow initialPhone="08011110007" onCancel={() => {}} onDone={() => {}} />);
    press("Send my code");
    await shown("Enter the 6-digit code");
    type("Enter the 6-digit code", "123456");
    await shown("NIN");
    press("Back");
    expect(screen.getByText("Use a different number?")).toBeTruthy();
    expect(screen.getByLabelText("NIN")).toBeTruthy();
  });
});

describe("new-phone code step", () => {
  const hold = {
    phone: "08011110007",
    loginToken: "h".repeat(43),
    expiresAt: Date.now() + 9 * 60_000,
    channel: "whatsapp" as const,
  };

  it("survives a reload for the code's lifetime, with the token only (never a PIN)", async () => {
    await saveSignInHold({ ...hold, pin: "1357", code: "123456" } as typeof hold);
    const raw = sessionStorage.getItem("nella.signin.hold.v1") ?? "";
    expect(Object.keys(JSON.parse(raw) as object).sort()).toEqual(
      ["channel", "expiresAt", "loginToken", "phone", "resendAt"].sort(),
    );
    expect(raw).not.toContain("1357");
    expect(await loadSignInHold()).toEqual({ ...hold, resendAt: 0 });
  });

  it("is dropped once the code has run out, or was cleared", async () => {
    await saveSignInHold(hold);
    expect(await loadSignInHold(hold.expiresAt + 1)).toBeNull();
    expect(sessionStorage.getItem("nella.signin.hold.v1")).toBeNull();
    await saveSignInHold(hold);
    await clearSignInHold();
    expect(await loadSignInHold()).toBeNull();
  });

  it("is registered with the back stack on the log-in screen", () => {
    const auth = src("src/routes/auth.tsx");
    expect(auth).toContain('useBackHandler(Boolean(challenge) && mode === "signin"');
    expect(auth).toContain("loadSignInHold()");
  });
});

describe("app users are never sent to WhatsApp", () => {
  it("log-in screen: Help is the in-app page, no WhatsApp account opening or PIN setting", () => {
    const auth = src("src/routes/auth.tsx");
    expect(auth).not.toMatch(/Set my PIN on WhatsApp|open an account\.|I need help logging in/);
    expect(auth).not.toContain("openOnWhatsApp");
    expect(auth).not.toContain('autoComplete="current-password"');
  });

  it("Help page: in-app support and in-app PIN reset, with the menu's own names", () => {
    const help = src("src/routes/support.tsx");
    expect(help).not.toMatch(/wa\.me|Message us on WhatsApp|We reply on WhatsApp|fastest way/);
    expect(help).toContain("Help &amp; support");
    expect(help).toContain("Security, PIN &amp; app lock");
    expect(help).toContain("Forgot PIN?");
  });

  it("Privacy page agrees with the app", () => {
    const privacy = src("src/routes/privacy.tsx");
    expect(privacy).not.toContain("logging out removes it");
    expect(privacy).not.toContain("we do not use it for advertising");
    expect(privacy).not.toContain("message us on WhatsApp");
    expect(privacy).toContain("Delete my account");
    expect(privacy).toContain("News and offers");
    expect(src("src/routes/terms.tsx")).not.toContain("may be held for your");
  });
});

describe("cold start", () => {
  it("fetches only the screen that will be shown, and holds no splash on purpose", () => {
    const splash = src("src/routes/index.tsx");
    expect(splash).not.toContain('preloadRoute({ to: "/business" })');
    expect(splash).not.toContain('preloadRoute({ to: "/chat" })');
    expect(splash).not.toMatch(/setTimeout\(go|450/);
    expect(splash.indexOf("initSession()")).toBeLessThan(splash.indexOf("preloadRoute"));
  });
});

describe("profile and settings", () => {
  it("Raise my limit says what is still missing", () => {
    const base = { address: "", proof: false, needsBvn: false, bvn: "", uploading: false };
    expect(upgradeMissing({ ...base, address: "12 Awo", proof: true })).toMatch(
      /full home address/,
    );
    expect(upgradeMissing({ ...base, address: "12 Awolowo Road, Ikoyi" })).toMatch(/proof/);
    expect(upgradeMissing({ ...base, needsBvn: true })).toMatch(/BVN/);
    expect(upgradeMissing({ ...base, address: "12 Awolowo Road, Ikoyi", proof: true })).toBe("");
  });

  it("lazy sheets show a sheet-shaped placeholder instead of nothing", () => {
    render(<SheetSkeleton label="Opening settings" />);
    expect(screen.getByRole("status", { name: "Opening settings" })).toBeTruthy();
    const chat = src("src/routes/chat.tsx");
    expect(chat).toContain('<SheetSkeleton label="Opening settings" />');
    expect(chat).toContain('<SheetSkeleton label="Opening your profile" />');
    const profile = src("src/components/chat/profile-sheet.tsx");
    expect(profile).toContain("active:bg-accent");
    expect(profile).toContain("scrollIntoView");
    expect(profile).toContain('label="Privacy & terms"');
  });

  it("uses the menu's level names on Raise my limit, and never dead-ends Delete my account", () => {
    const upgrade = src("src/components/upgrade-sheet.tsx");
    expect(upgrade).not.toContain("status.tier}");
    expect(upgrade).not.toContain("status.next.tier}");
    const del = src("src/components/settings/delete-account.tsx");
    expect(del.match(/Check again/g)?.length).toBeGreaterThanOrEqual(2);
    const settings = src("src/components/settings/settings-sheet.tsx");
    expect(settings).toContain("failed === row.key && error");
    expect(settings).not.toContain("window.setTimeout(onChanged, 1200)");
  });
});
