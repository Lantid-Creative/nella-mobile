// Forgot PIN at the log-in screen (28 Dec 2026): the phone number, a 6-digit
// WhatsApp code, the NIN and BVN on the account, then a new 4-digit PIN. The
// same steps and look as the business "Forgot PIN" (business-signin-flow.tsx).
// The server checks the NIN and BVN as hashes, pauses transfers out for 24
// hours, signs out every other phone and sends a security alert; then this
// phone signs in with the new PIN. Everything typed stays in this component's
// memory. Server: nella/src/lib/pin-recovery-app.ts.
import { useEffect, useState, type FormEvent } from "react";
import { ArrowLeft, ArrowRight, LockKeyhole, RotateCw } from "lucide-react";
import { ApiError, signIn, type PublicUser } from "@/lib/api";
import {
  pinResetComplete,
  pinResetStart,
  pinResetStepFor,
  pinResetVerify,
  type PinResetStep,
} from "@/lib/account-safety";
import { formatPhone, normalizePhone } from "@/lib/mobile-ux";
import { OTP_LENGTH, RESEND_AFTER_SEC, weakPinMessage, weakPinReason } from "@/lib/signup";
import { Button } from "@/components/ui/button";
import { NellaMascot } from "@/components/nella-mascot";
import { DigitBoxes, PhoneField } from "@/components/auth-fields";
import { ElevenDigits } from "@/components/signup-flow";
import { useBackHandler } from "@/hooks/use-back-handler";
import nellaLogoLight from "@/assets/nella-footer-logo.png";

const ORDER: PinResetStep[] = ["phone", "code", "nin", "bvn", "pin", "pinConfirm"];
/** Progress shown as 4 parts: number, code, identity, new PIN. */
const PART: Record<PinResetStep, number> = {
  phone: 0,
  code: 1,
  nin: 2,
  bvn: 2,
  pin: 3,
  pinConfirm: 3,
};

interface Props {
  initialPhone?: string;
  onCancel: () => void;
  /** Signed in with the new PIN. */
  onDone: (user: PublicUser) => void;
  /** The PIN is reset but the sign-in did not go through: log in by hand. */
  onUseSignIn: (phone: string, notice: string) => void;
  /** business_login: the business "Forgot PIN". */
  onBusiness: () => void;
}

export function ForgotPinFlow({
  initialPhone = "",
  onCancel,
  onDone,
  onUseSignIn,
  onBusiness,
}: Props) {
  const [step, setStep] = useState<PinResetStep>("phone");
  const [phone, setPhone] = useState(() => (initialPhone ? formatPhone(initialPhone) : ""));
  const [normalized, setNormalized] = useState("");
  const [code, setCode] = useState("");
  const [token, setToken] = useState("");
  const [nin, setNin] = useState("");
  const [bvn, setBvn] = useState("");
  const [pin, setPin] = useState("");
  const [pinConfirm, setPinConfirm] = useState("");
  const [error, setError] = useState("");
  const [errorCode, setErrorCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [resendAt, setResendAt] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const index = ORDER.indexOf(step);

  useEffect(() => {
    if (step !== "code") return;
    const id = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(id);
  }, [step]);
  const resendIn = Math.max(0, Math.ceil((resendAt - now) / 1000));

  const go = (next: PinResetStep) => {
    setError("");
    setErrorCode("");
    setStep(next);
  };

  const fail = (err: unknown, fallback: string) => {
    const code = err instanceof ApiError ? err.code : "";
    const message = err instanceof ApiError && err.message ? err.message : fallback;
    let to = pinResetStepFor(code);
    // A wrong NIN or BVN: the server says which in its words.
    if (code === "mismatch") to = /BVN/.test(message) ? "bvn" : "nin";
    if (to && to !== step) setStep(to);
    if (to === "phone" && code === "invalid_token") {
      setToken("");
      setCode("");
    }
    if (to === "code" || step === "code") setCode("");
    if (to === "pin" || step === "pinConfirm") {
      setPin("");
      setPinConfirm("");
    }
    setErrorCode(code);
    setError(message);
  };

  const back = () => {
    if (busy) return;
    if (index <= 0) {
      onCancel();
      return;
    }
    // A confirmed code cannot be typed again: back from NIN starts over.
    if (step === "nin") {
      setToken("");
      setCode("");
      go("phone");
      return;
    }
    if (step === "pinConfirm") {
      setPinConfirm("");
      setPin("");
      go("pin");
      return;
    }
    go(ORDER[index - 1]!);
  };
  useBackHandler(true, back);

  const sendCode = async () => {
    const number = normalizePhone(phone);
    if (!number) {
      setError("Enter the phone number on your Nella account, e.g. 803 123 4567.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await pinResetStart(number);
      setNormalized(number);
      setResendAt(Date.now() + RESEND_AFTER_SEC * 1000);
      setNow(Date.now());
      setCode("");
      go("code");
    } catch (err) {
      fail(err, "Couldn’t send a code just now. Try again in a minute.");
    } finally {
      setBusy(false);
    }
  };

  const checkCode = async (value: string) => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      setToken(await pinResetVerify(normalized, value));
      go("nin");
    } catch (err) {
      fail(err, "That code isn’t right. Check WhatsApp and try again.");
    } finally {
      setBusy(false);
    }
  };

  const finish = async (value: string) => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const message = await pinResetComplete({ resetToken: token, nin, bvn, newPin: value });
      setNin("");
      setBvn("");
      try {
        const res = await signIn(normalized, value);
        setPin("");
        setPinConfirm("");
        onDone(res.user);
      } catch {
        onUseSignIn(normalized, `${message} Log in with your new PIN.`);
      }
    } catch (err) {
      fail(err, "Couldn’t reset your PIN. Try again.");
    } finally {
      setBusy(false);
    }
  };

  const choosePin = (v: string) => {
    const weak = weakPinReason(v);
    if (weak) {
      setError(weakPinMessage(weak));
      setPin("");
    } else go("pinConfirm");
  };
  const confirmPin = (v: string) => {
    if (v === pin) void finish(v);
    else {
      setPinConfirm("");
      setError("Those two PINs don't match. Type the same 4 digits again.");
    }
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (step === "phone") void sendCode();
    else if (step === "code") {
      if (code.length === OTP_LENGTH) void checkCode(code);
      else setError(`Enter the ${OTP_LENGTH}-digit code from WhatsApp.`);
    } else if (step === "nin") {
      if (/^\d{11}$/.test(nin)) go("bvn");
      else setError("Your NIN is 11 digits.");
    } else if (step === "bvn") {
      if (/^\d{11}$/.test(bvn)) go("pin");
      else setError("Your BVN is 11 digits.");
    } else if (step === "pin") choosePin(pin);
    else confirmPin(pinConfirm);
  };

  const shownPhone = `+234 ${formatPhone(normalized || phone)}`;
  const copy = {
    phone: {
      say: "No problem 🙂 I’ll send a code to your WhatsApp, then check your NIN and BVN.",
      ask: "What’s your phone number?",
      why: "The number on your Nella account. The 6-digit code goes to it on WhatsApp.",
      cta: "Send my code",
    },
    code: {
      say: `I just sent a code to ${shownPhone} on WhatsApp.`,
      ask: "Enter the 6-digit code",
      why: "It expires in 10 minutes.",
      cta: "Confirm",
    },
    nin: {
      say: "Number confirmed ✅ Now let’s make sure it’s you.",
      ask: "Your NIN",
      why: "The 11-digit National Identification Number on your account. Dial *346# to see it.",
      cta: "Continue",
    },
    bvn: {
      say: "Thanks. One more check.",
      ask: "Your BVN",
      why: "The 11-digit number from your bank. Dial *565*0# to see it.",
      cta: "Continue",
    },
    pin: {
      say: "All checked ✅ Let’s set a new PIN.",
      ask: "Choose a new 4-digit PIN",
      why: "For your safety, transfers out pause for 24 hours after a reset, and other phones are signed out. Avoid 1234, 0000 or 1212.",
      cta: "Continue",
    },
    pinConfirm: {
      say: "One more time, just to be sure.",
      ask: "Confirm your new PIN",
      why: "",
      cta: "Continue",
    },
  }[step];
  const ready =
    step === "phone"
      ? phone.replace(/\D/g, "").length >= 10
      : step === "code"
        ? code.length === OTP_LENGTH
        : step === "nin"
          ? nin.length === 11
          : step === "bvn"
            ? bvn.length === 11
            : step === "pin"
              ? pin.length === 4
              : pinConfirm.length === 4;
  const part = PART[step];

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
            <span className="text-white">Reset your PIN</span>
            <span className="tabular-nums text-white/60">Step {part + 1} of 4</span>
          </div>
          <div
            className="mt-2 grid grid-cols-4 gap-1.5"
            role="progressbar"
            aria-label="Reset progress"
            aria-valuemin={1}
            aria-valuemax={4}
            aria-valuenow={part + 1}
          >
            {[0, 1, 2, 3].map((i) => (
              <span
                key={i}
                className={`h-1.5 rounded-full transition-colors duration-300 ${i <= part ? "bg-white" : "bg-white/15"}`}
              />
            ))}
          </div>
        </div>
      </header>

      <form
        key={step}
        onSubmit={submit}
        className="step-enter mx-auto flex w-full max-w-sm flex-1 flex-col px-6 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-6"
        noValidate
        aria-labelledby="pin-reset-question"
      >
        <div className="flex items-end gap-3">
          <NellaMascot small className="h-11 w-11" />
          <p className="rounded-2xl rounded-bl-md bg-secondary px-4 py-2.5 text-sm font-medium leading-relaxed text-secondary-foreground">
            {copy.say}
          </p>
        </div>
        <h1
          id="pin-reset-question"
          className="mt-5 text-[26px] font-extrabold leading-tight tracking-tight"
        >
          {copy.ask}
        </h1>
        {copy.why ? (
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{copy.why}</p>
        ) : null}

        <div className="mt-6">
          {step === "phone" && (
            <PhoneField
              value={phone}
              autoFocus
              invalid={Boolean(error) && !errorCode.startsWith("not_")}
              onChange={(v) => {
                setPhone(v);
                setError("");
              }}
            />
          )}
          {step === "code" && (
            <>
              <DigitBoxes
                label="6-digit code"
                length={OTP_LENGTH}
                value={code}
                autoComplete="one-time-code"
                disabled={busy}
                invalid={Boolean(error) && !code}
                onChange={(v) => {
                  setCode(v);
                  setError("");
                  if (v.length === OTP_LENGTH) void checkCode(v);
                }}
              />
              <div className="mt-4 flex items-center justify-between gap-2 text-sm">
                <button
                  type="button"
                  className="flex h-11 items-center font-semibold text-muted-foreground underline-offset-4 hover:underline"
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
                    className="flex h-11 items-center gap-1.5 font-bold text-primary"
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
            <ElevenDigits
              label="NIN"
              value={nin}
              onChange={(v) => {
                setNin(v);
                setError("");
              }}
            />
          )}
          {step === "bvn" && (
            <ElevenDigits
              label="BVN"
              value={bvn}
              onChange={(v) => {
                setBvn(v);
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
              invalid={Boolean(error) && !pin}
              onChange={(v) => {
                setPin(v);
                setError("");
                if (v.length === 4) choosePin(v);
              }}
            />
          )}
          {step === "pinConfirm" && (
            <DigitBoxes
              label="Confirm your new PIN"
              length={4}
              secret
              disabled={busy}
              value={pinConfirm}
              invalid={Boolean(error) && !pinConfirm}
              onChange={(v) => {
                setPinConfirm(v);
                setError("");
                if (v.length === 4) confirmPin(v);
              }}
            />
          )}
        </div>

        {error && (
          <div
            role="alert"
            className="step-enter mt-4 rounded-2xl bg-destructive/10 p-3 text-sm leading-relaxed text-destructive"
          >
            {error}
            {errorCode === "business_login" && (
              <button
                type="button"
                className="mt-1 flex h-11 items-center font-bold text-primary underline underline-offset-4"
                onClick={onBusiness}
              >
                Reset my business PIN
              </button>
            )}
          </div>
        )}

        <div className="mt-auto pt-6">
          {step === "pin" || step === "pinConfirm" ? (
            <p className="flex items-center justify-center gap-1.5 text-xs font-semibold text-muted-foreground">
              <LockKeyhole className="h-3.5 w-3.5" />
              {busy ? "Resetting your PIN…" : "Nella never asks for your PIN in chat"}
            </p>
          ) : (
            <Button
              type="submit"
              disabled={busy || !ready}
              className="h-14 w-full rounded-2xl text-base font-bold shadow-glow"
            >
              {busy ? "…" : copy.cta}
              {!busy && <ArrowRight />}
            </Button>
          )}
          {(step === "nin" || step === "bvn") && (
            <p className="mt-4 text-center text-xs leading-relaxed text-muted-foreground">
              We compare it with what’s on your account. It isn’t kept on this phone.
            </p>
          )}
        </div>
      </form>
    </div>
  );
}
