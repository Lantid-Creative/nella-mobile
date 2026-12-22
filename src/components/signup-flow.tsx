// Opening a Nella account in the app (Dec 2026, app v2).
//
// One question per screen, in Nella's voice, with progress dots: phone →
// WhatsApp code → NIN → date of birth → BVN → address → PIN → confirm PIN →
// referral (optional) → account ready → chat. Everything typed lives in this
// component's memory only; nothing is written to the device, and the server
// judges every rule (see src/lib/signup.ts).
import { useEffect, useState, type FormEvent } from "react";
import { ArrowLeft, ArrowRight, Check, Copy, LockKeyhole, RotateCw } from "lucide-react";
import { adoptSession } from "@/lib/api";
import { formatPhone } from "@/lib/mobile-ux";
import {
  OTP_LENGTH,
  RESEND_AFTER_SEC,
  SIGNUP_WELCOME_KEY,
  cleanAddress,
  cleanReferral,
  completeSignup,
  dobProblem,
  elevenDigits,
  startSignup,
  toSignupError,
  verifySignup,
  weakPinMessage,
  weakPinReason,
  type SignupSession,
  type SignupStep,
} from "@/lib/signup";
import { Button } from "@/components/ui/button";
import { useBackHandler } from "@/hooks/use-back-handler";
import { externalClick } from "@/lib/open-external";
import { PRIVACY_URL, TERMS_URL } from "@/lib/store-links";
import { NellaMascot } from "@/components/nella-mascot";
import { DigitBoxes, DobFields, PhoneField } from "@/components/auth-fields";
import { rememberAccount } from "@/lib/remembered-account";
import { cn } from "@/lib/utils";
import nellaLogoLight from "@/assets/nella-footer-logo.png";

const ORDER: SignupStep[] = [
  "phone",
  "otp",
  "nin",
  "dob",
  "bvn",
  "address",
  "pin",
  "pinConfirm",
  "referral",
];

/** Where each step sits, so the header can say "About you · 4 of 9". */
const SECTIONS: { name: string; steps: SignupStep[] }[] = [
  { name: "Your number", steps: ["phone", "otp"] },
  { name: "About you", steps: ["nin", "dob", "bvn", "address"] },
  { name: "Your PIN", steps: ["pin", "pinConfirm"] },
  { name: "Finish", steps: ["referral"] },
];

interface Props {
  onCancel: () => void;
  onDone: () => void;
  onUseSignIn: (phone: string) => void;
}

const field =
  "h-14 w-full min-w-0 rounded-2xl border border-input bg-card px-4 text-lg font-semibold outline-none transition-shadow focus:border-primary focus:ring-4 focus:ring-primary/10";

export function SignupFlow({ onCancel, onDone, onUseSignIn }: Props) {
  const [step, setStep] = useState<SignupStep>("phone");
  const [phone, setPhone] = useState("");
  const [normalized, setNormalized] = useState("");
  const [code, setCode] = useState("");
  const [token, setToken] = useState("");
  const [nin, setNin] = useState("");
  const [dob, setDob] = useState("");
  const [bvn, setBvn] = useState("");
  const [address, setAddress] = useState("");
  const [pin, setPin] = useState("");
  const [pinConfirm, setPinConfirm] = useState("");
  const [referral, setReferral] = useState("");
  const [error, setError] = useState("");
  const [errorCode, setErrorCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [resendAt, setResendAt] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const [opened, setOpened] = useState<SignupSession | null>(null);

  const index = ORDER.indexOf(step);

  // Resend countdown.
  useEffect(() => {
    if (step !== "otp") return;
    const id = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(id);
  }, [step]);
  const resendIn = Math.max(0, Math.ceil((resendAt - now) / 1000));

  const go = (next: SignupStep) => {
    setError("");
    setErrorCode("");
    setStep(next);
  };

  const fail = (err: unknown) => {
    const e = toSignupError(err);
    setErrorCode(e.code);
    if (e.step && e.step !== step) {
      setStep(e.step);
      if (e.step === "pin") {
        setPin("");
        setPinConfirm("");
      }
      if (e.step === "phone") {
        setCode("");
        setToken("");
      }
    }
    if (e.step === "otp") setCode("");
    setError(e.message);
  };

  const back = () => {
    if (busy) return;
    if (index <= 0) {
      onCancel();
      return;
    }
    const prev = ORDER[index - 1]!;
    // A verified code cannot be re-entered; going back from NIN restarts the phone check.
    if (step === "nin") {
      setCode("");
      setToken("");
      go("phone");
      return;
    }
    if (step === "pinConfirm") setPinConfirm("");
    go(prev);
  };

  // Android back: the previous step (back to log in from the first), or into
  // the chat once the account is open; never out of the app mid-sign-up.
  useBackHandler(true, () => {
    if (opened) onDone();
    else back();
  });

  const sendCode = async () => {
    setBusy(true);
    setError("");
    try {
      const res = await startSignup(phone);
      setNormalized(res.phone);
      setResendAt(Date.now() + RESEND_AFTER_SEC * 1000);
      setNow(Date.now());
      setCode("");
      go("otp");
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };

  const checkCode = async (value: string) => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const res = await verifySignup(normalized, value);
      setToken(res.signupToken);
      go("nin");
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };

  const finish = async (withReferral: string) => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const session = await completeSignup({
        signupToken: token,
        nin,
        dob,
        bvn,
        address,
        pin,
        ...(withReferral ? { referral: withReferral } : {}),
      });
      await adoptSession(session);
      rememberAccount(normalized, session.user.fullName);
      // The PIN, NIN and BVN leave memory as soon as the account exists.
      setPin("");
      setPinConfirm("");
      setNin("");
      setBvn("");
      try {
        sessionStorage.setItem(
          SIGNUP_WELCOME_KEY,
          JSON.stringify({ name: firstName(session.user.fullName), at: Date.now() }),
        );
      } catch {
        /* the chat just won't say the special hello */
      }
      setOpened(session);
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setError("");
    switch (step) {
      case "phone":
        void sendCode();
        return;
      case "otp":
        if (code.length === OTP_LENGTH) void checkCode(code);
        else setError(`Enter the ${OTP_LENGTH}-digit code from WhatsApp.`);
        return;
      case "nin":
        if (elevenDigits(nin)) go("dob");
        else setError("Your NIN is 11 digits. You'll find it on your NIN slip or in the NIMC app.");
        return;
      case "dob": {
        const problem = dobProblem(dob);
        if (problem) setError(problem);
        else go("bvn");
        return;
      }
      case "bvn":
        if (elevenDigits(bvn)) go("address");
        else setError("Your BVN is 11 digits. Dial *565*0# on the line you registered it with.");
        return;
      case "address":
        if (cleanAddress(address)) go("pin");
        else setError("Add a little more — house number, street and town.");
        return;
      case "pin": {
        const weak = weakPinReason(pin, dob);
        if (weak) {
          setError(weakPinMessage(weak));
          setPin("");
        } else go("pinConfirm");
        return;
      }
      case "pinConfirm":
        if (pinConfirm === pin) go("referral");
        else {
          setPinConfirm("");
          setError("Those two PINs don't match. Type the same 4 digits again.");
        }
        return;
      case "referral": {
        const value = cleanReferral(referral);
        if (value === null) setError("Referral codes are 3 to 20 letters or digits.");
        else void finish(value ?? "");
        return;
      }
    }
  };

  if (opened) {
    return <AccountReady session={opened} onDone={onDone} />;
  }

  const copy = STEP_COPY[step];
  const ready = (() => {
    switch (step) {
      case "phone":
        return phone.replace(/\D/g, "").length >= 10;
      case "otp":
        return code.length === OTP_LENGTH;
      case "nin":
        return nin.length === 11;
      case "dob":
        return Boolean(dob);
      case "bvn":
        return bvn.length === 11;
      case "address":
        return address.trim().length >= 10;
      case "pin":
        return pin.length === 4;
      case "pinConfirm":
        return pinConfirm.length === 4;
      case "referral":
        return true;
    }
  })();

  const section = SECTIONS.find((x) => x.steps.includes(step)) ?? SECTIONS[0]!;
  return (
    <div className="flex flex-1 flex-col">
      <header className="splash-surface px-4 pb-4 pt-[max(0.75rem,env(safe-area-inset-top))] text-white">
        <div className="mx-auto flex h-12 w-full max-w-sm items-center justify-between">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={index === 0 ? "Back to log in" : "Back"}
            className="h-11 w-11 rounded-full text-white hover:bg-white/10 hover:text-white"
            onClick={back}
            disabled={busy}
          >
            <ArrowLeft className="size-5!" />
          </Button>
          <img src={nellaLogoLight} alt="Nella" width={697} height={178} className="h-6 w-auto" />
          <span className="w-11" />
        </div>
        <div className="mx-auto mt-2 w-full max-w-sm px-2">
          <div className="flex items-baseline justify-between text-xs font-semibold">
            <span className="text-white">{section.name}</span>
            <span className="tabular-nums text-white/60">
              Step {index + 1} of {ORDER.length}
            </span>
          </div>
          <SectionProgress current={index} />
        </div>
      </header>

      <form
        key={step}
        onSubmit={submit}
        className="step-enter mx-auto flex w-full max-w-sm flex-1 flex-col px-6 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-6"
        noValidate
        aria-labelledby="signup-question"
      >
        <div className="flex items-end gap-3">
          <NellaMascot small className="h-11 w-11" />
          <p className="rounded-2xl rounded-bl-md bg-secondary px-4 py-2.5 text-sm font-medium leading-relaxed text-secondary-foreground">
            {typeof copy.say === "function"
              ? copy.say(`+234 ${formatPhone(normalized || phone)}`)
              : copy.say}
          </p>
        </div>
        <h1
          id="signup-question"
          className="mt-5 text-[26px] font-extrabold leading-tight tracking-tight"
        >
          {copy.ask}
        </h1>
        {copy.why && (
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{copy.why}</p>
        )}

        <div className="mt-6">
          {step === "phone" && (
            <PhoneField
              value={phone}
              autoFocus
              onChange={(v) => {
                setPhone(v);
                setError("");
              }}
            />
          )}

          {step === "otp" && (
            <>
              <DigitBoxes
                label="6-digit code"
                length={OTP_LENGTH}
                value={code}
                autoComplete="one-time-code"
                disabled={busy}
                onChange={(v) => {
                  setCode(v);
                  setError("");
                  if (v.length === OTP_LENGTH) void checkCode(v);
                }}
              />
              <div className="mt-4 flex items-center justify-between text-sm">
                <button
                  type="button"
                  className="font-semibold text-muted-foreground underline-offset-4 hover:underline"
                  onClick={() => go("phone")}
                  disabled={busy}
                >
                  Wrong number?
                </button>
                {resendIn > 0 ? (
                  <span className="tabular-nums text-muted-foreground" aria-live="polite">
                    Send again in 0:{String(resendIn).padStart(2, "0")}
                  </span>
                ) : (
                  <button
                    type="button"
                    className="flex items-center gap-1.5 font-bold text-primary"
                    onClick={() => void sendCode()}
                    disabled={busy}
                  >
                    <RotateCw className="h-4 w-4" /> Send the code again
                  </button>
                )}
              </div>
            </>
          )}

          {step === "nin" && (
            <ElevenDigits label="NIN" value={nin} onChange={(v) => (setNin(v), setError(""))} />
          )}

          {step === "dob" && (
            <DobFields
              value={dob}
              onChange={(v) => {
                setDob(v);
                setError("");
              }}
            />
          )}

          {step === "bvn" && (
            <ElevenDigits label="BVN" value={bvn} onChange={(v) => (setBvn(v), setError(""))} />
          )}

          {step === "address" && (
            <textarea
              aria-label="Home address"
              className={cn(field, "h-28 resize-none py-3 text-base font-medium leading-relaxed")}
              autoComplete="street-address"
              autoCapitalize="words"
              autoFocus
              maxLength={200}
              placeholder="12 Adeola Odeku Street, Victoria Island, Lagos"
              value={address}
              onChange={(e) => {
                setAddress(e.target.value);
                setError("");
              }}
            />
          )}

          {step === "pin" && (
            <DigitBoxes
              label="New 4-digit PIN"
              length={4}
              secret
              value={pin}
              onChange={(v) => {
                setPin(v);
                setError("");
                if (v.length === 4) {
                  const weak = weakPinReason(v, dob);
                  if (weak) {
                    setError(weakPinMessage(weak));
                    setPin("");
                  } else go("pinConfirm");
                }
              }}
            />
          )}

          {step === "pinConfirm" && (
            <DigitBoxes
              label="Confirm your PIN"
              length={4}
              secret
              value={pinConfirm}
              onChange={(v) => {
                setPinConfirm(v);
                setError("");
                if (v.length === 4) {
                  if (v === pin) go("referral");
                  else {
                    setPinConfirm("");
                    setError("Those two PINs don't match. Type the same 4 digits again.");
                  }
                }
              }}
            />
          )}

          {step === "referral" && (
            <input
              aria-label="Referral code (optional)"
              className={cn(field, "uppercase tracking-widest")}
              autoCapitalize="characters"
              autoComplete="off"
              autoFocus
              maxLength={20}
              placeholder="Optional"
              value={referral}
              onChange={(e) => {
                setReferral(e.target.value);
                setError("");
              }}
            />
          )}
        </div>

        {error && (
          <div
            role="alert"
            className="mt-4 rounded-2xl bg-destructive/10 p-3 text-sm leading-relaxed text-destructive"
          >
            {error}
            {(errorCode === "account_exists" || errorCode === "phone_taken") && (
              <button
                type="button"
                className="mt-2 block font-bold underline underline-offset-4"
                onClick={() => onUseSignIn(phone)}
              >
                Log in instead
              </button>
            )}
          </div>
        )}

        <div className="mt-auto pt-6">
          {step === "pin" || step === "pinConfirm" ? (
            <p className="flex items-center justify-center gap-1.5 text-xs font-semibold text-muted-foreground">
              <LockKeyhole className="h-3.5 w-3.5" /> Nella never asks for your PIN in chat
            </p>
          ) : (
            <Button
              type="submit"
              disabled={busy || !ready}
              className="h-14 w-full rounded-2xl text-base font-bold shadow-glow"
            >
              {busy ? copy.busy : copy.cta}
              {!busy && <ArrowRight />}
            </Button>
          )}
          {step === "referral" && (
            <Button
              type="button"
              variant="ghost"
              disabled={busy}
              className="mt-2 h-12 w-full rounded-2xl font-semibold text-muted-foreground"
              onClick={() => {
                setReferral("");
                void finish("");
              }}
            >
              Skip — I don't have one
            </Button>
          )}
          {step === "phone" && (
            <p className="mt-4 text-center text-xs leading-relaxed text-muted-foreground">
              By continuing you agree to Nella's{" "}
              {/* Opened over the app (in-app browser) so the answers typed so far stay put. */}
              <a href={TERMS_URL} onClick={externalClick} className="font-semibold text-primary">
                Terms
              </a>{" "}
              and{" "}
              <a href={PRIVACY_URL} onClick={externalClick} className="font-semibold text-primary">
                Privacy notice
              </a>
              . Your account is held with VFD Microfinance Bank, licensed by the CBN.
            </p>
          )}
        </div>
      </form>
    </div>
  );
}

// ------------------------------------------------------------------ copy --

const STEP_COPY: Record<
  SignupStep,
  {
    say: string | ((phone: string) => string);
    ask: string;
    why?: string;
    cta: string;
    busy: string;
  }
> = {
  phone: {
    say: "Hi, I'm Nella 👋 Let's open your account — it takes about two minutes.",
    ask: "What's your phone number?",
    why: "I'll send a 6-digit code to this number on WhatsApp to make sure it's yours.",
    cta: "Send my code",
    busy: "Sending…",
  },
  otp: {
    say: (phone) => `I just sent a code to ${phone} on WhatsApp.`,
    ask: "Enter the 6-digit code",
    cta: "Confirm",
    busy: "Checking…",
  },
  nin: {
    say: "Lovely, your number is confirmed ✅",
    ask: "What's your NIN?",
    why: "The bank needs your NIN to open any account in Nigeria. It also fills in your name, so you don't have to.",
    cta: "Continue",
    busy: "…",
  },
  dob: {
    say: "Thanks! Next, a quick one.",
    ask: "When were you born?",
    why: "It has to match your BVN record. You need to be 18 or older.",
    cta: "Continue",
    busy: "…",
  },
  bvn: {
    say: "Almost halfway there 🙌",
    ask: "What's your BVN?",
    why: "Dial *565*0# on the line you registered it with if you don't have it handy. Nella never uses your BVN to move money.",
    cta: "Continue",
    busy: "…",
  },
  address: {
    say: "Great. Where should the bank reach you?",
    ask: "What's your home address?",
    why: "House number, street and town is enough.",
    cta: "Continue",
    busy: "…",
  },
  pin: {
    say: "Now let's lock things up 🔐",
    ask: "Create a 4-digit PIN",
    why: "You'll use it to log in and approve payments. Avoid 1234, 0000 or your birth year.",
    cta: "Continue",
    busy: "…",
  },
  pinConfirm: {
    say: "One more time, just to be sure.",
    ask: "Confirm your PIN",
    cta: "Continue",
    busy: "…",
  },
  referral: {
    say: "Last thing, I promise!",
    ask: "Did a friend invite you?",
    why: "Enter their referral code, or skip.",
    cta: "Open my account",
    busy: "Opening your account…",
  },
};

function firstName(fullName: string | null): string | null {
  const first = fullName?.trim().split(/\s+/)[0];
  if (!first) return null;
  return first.charAt(0).toUpperCase() + first.slice(1).toLowerCase();
}

// ---------------------------------------------------------------- pieces --

function SectionProgress({ current }: { current: number }) {
  let offset = 0;
  return (
    <div
      className="mt-2 flex gap-1.5"
      role="progressbar"
      aria-label="Sign-up progress"
      aria-valuemin={1}
      aria-valuemax={ORDER.length}
      aria-valuenow={current + 1}
    >
      {SECTIONS.map((sec) => {
        const start = offset;
        offset += sec.steps.length;
        const done = Math.min(Math.max(current + 1 - start, 0), sec.steps.length);
        return (
          <span
            key={sec.name}
            className="h-1.5 overflow-hidden rounded-full bg-white/15"
            style={{ flexGrow: sec.steps.length, flexBasis: 0 }}
          >
            <span
              className="block h-full rounded-full bg-white transition-[width] duration-300"
              style={{ width: `${(done / sec.steps.length) * 100}%` }}
            />
          </span>
        );
      })}
    </div>
  );
}

function ElevenDigits({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
}) {
  // 123 4567 8901 — easier to check against the slip.
  const shown = value.replace(/^(\d{3})(\d{0,4})(\d{0,4}).*$/, (_, a, b, c) =>
    [a, b, c].filter(Boolean).join(" "),
  );
  return (
    <div>
      <input
        aria-label={label}
        className={cn(field, "text-center tracking-[0.2em] tabular-nums")}
        inputMode="numeric"
        enterKeyHint="next"
        autoComplete="off"
        autoFocus
        placeholder="11 digits"
        value={shown}
        onChange={(e) => onChange(e.target.value.replace(/\D/g, "").slice(0, 11))}
      />
      <p className="mt-2 text-right text-xs tabular-nums text-muted-foreground">
        {value.length}/11
      </p>
    </div>
  );
}

function AccountReady({ session, onDone }: { session: SignupSession; onDone: () => void }) {
  const name = firstName(session.user.fullName);
  const account = session.user.accountNumber;
  const [copied, setCopied] = useState(false);
  const copyDetails = async () => {
    try {
      await navigator.clipboard.writeText(
        `${account} · ${session.user.bankName ?? ""} · ${session.user.fullName ?? ""}`.replace(
          / · $/,
          "",
        ),
      );
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      /* clipboard unavailable: the number is on screen */
    }
  };
  return (
    <div className="step-enter mx-auto flex w-full max-w-sm flex-1 flex-col justify-center px-6 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-[max(1.5rem,env(safe-area-inset-top))] text-center">
      <NellaMascot className="mx-auto h-32 w-32" />
      <div className="mx-auto mt-2 flex h-12 w-12 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-glow">
        <Check className="h-6 w-6" />
      </div>
      <h1 className="mt-5 text-[28px] font-extrabold leading-tight">
        {name ? `Welcome to Nella, ${name}!` : "Welcome to Nella!"}
      </h1>
      <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
        {account
          ? "Your account is open. Share these details to receive money:"
          : "Your account is being set up. I'll tell you in the chat the moment your account number is ready."}
      </p>
      {account && (
        <div className="mx-auto mt-5 w-full max-w-xs rounded-2xl border border-border bg-card p-4">
          <p className="text-2xl font-extrabold tracking-wider tabular-nums">{account}</p>
          <p className="mt-1 text-sm text-muted-foreground">{session.user.bankName}</p>
          <Button
            type="button"
            variant="outline"
            className="mt-3 h-11 w-full rounded-xl font-semibold"
            onClick={() => void copyDetails()}
          >
            {copied ? <Check /> : <Copy />} {copied ? "Copied" : "Copy account details"}
          </Button>
        </div>
      )}
      <Button
        type="button"
        onClick={onDone}
        className="mt-8 h-14 w-full rounded-2xl text-base font-bold shadow-glow"
      >
        Start chatting with Nella <ArrowRight />
      </Button>
    </div>
  );
}
