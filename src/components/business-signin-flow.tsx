// "I have a business on Nella" (27 Dec 2026): a business owner or team member
// with no personal Nella account signs in with their number, a WhatsApp code
// once, and a 4-digit app PIN — then lands in their business. The same steps
// are their "Forgot PIN?" (the server says `reset`, the copy says "Set a new
// PIN"). Everything typed stays in this component's memory.
import { useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowLeft, ArrowRight, LockKeyhole, RotateCw } from "lucide-react";
import type { PublicUser } from "@/lib/api";
import {
  businessSignInProblem,
  completeBusinessSignIn,
  startBusinessSignIn,
  verifyBusinessSignIn,
  type BizSignInAction,
  type BizSignInStep,
} from "@/lib/business-signin";
import { formatPhone, normalizePhone } from "@/lib/mobile-ux";
import { countdownWords } from "@/lib/business-setup";
import { OTP_LENGTH, RESEND_AFTER_SEC, weakPinMessage, weakPinReason } from "@/lib/signup";
import { Button } from "@/components/ui/button";
import { NellaMascot } from "@/components/nella-mascot";
import { DigitBoxes, PhoneField } from "@/components/auth-fields";
import { useBackHandler } from "@/hooks/use-back-handler";
import nellaLogoLight from "@/assets/nella-footer-logo.png";

const ORDER: BizSignInStep[] = ["phone", "code", "pin", "pinConfirm"];

interface Props {
  /** Prefilled (a remembered business-only number, or what was typed on the log-in form). */
  initialPhone?: string;
  /** Opened from "Forgot PIN?": the copy leads with the new PIN. */
  forgot?: boolean;
  onCancel: () => void;
  onDone: (user: PublicUser) => void;
  /** has_personal / has_pin / merged: log in with phone + PIN instead. */
  onUseSignIn: (phone: string) => void;
  /** no_business: open a personal account, then apply inside. */
  onSignup: () => void;
}

export function BusinessSignInFlow({
  initialPhone = "",
  forgot = false,
  onCancel,
  onDone,
  onUseSignIn,
  onSignup,
}: Props) {
  const [step, setStep] = useState<BizSignInStep>("phone");
  const [phone, setPhone] = useState(() => (initialPhone ? formatPhone(initialPhone) : ""));
  const [normalized, setNormalized] = useState("");
  const [code, setCode] = useState("");
  const [token, setToken] = useState("");
  const [reset, setReset] = useState(forgot);
  const [pin, setPin] = useState("");
  const [pinConfirm, setPinConfirm] = useState("");
  const [error, setError] = useState("");
  const [action, setAction] = useState<BizSignInAction>(null);
  const [badPhone, setBadPhone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [resendAt, setResendAt] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const index = ORDER.indexOf(step);
  // After a wrong code or a refused PIN the boxes were disabled while the
  // request was out, which dropped focus (and the keyboard): put it back once
  // they are enabled again.
  const codeRef = useRef<HTMLInputElement>(null);
  const confirmRef = useRef<HTMLInputElement>(null);
  const wasBusy = useRef(false);
  useEffect(() => {
    if (wasBusy.current && !busy) {
      if (step === "code") codeRef.current?.focus();
      else if (step === "pinConfirm") confirmRef.current?.focus();
    }
    wasBusy.current = busy;
  }, [busy, step]);

  useEffect(() => {
    if (step !== "code") return;
    const id = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(id);
  }, [step]);
  const resendIn = Math.max(0, Math.ceil((resendAt - now) / 1000));

  const go = (next: BizSignInStep) => {
    setError("");
    setAction(null);
    setStep(next);
  };

  const fail = (err: unknown) => {
    const p = businessSignInProblem(err);
    if (p.step && p.step !== step) {
      setStep(p.step);
      if (p.step === "phone") {
        setCode("");
        setToken("");
      }
    }
    if (p.step === "code" || step === "code") setCode("");
    if (p.step === "pin") {
      setPin("");
      setPinConfirm("");
    }
    // Staying on the confirm step (the last call failed on our side): its
    // boxes are emptied, and focus returns to them once they are enabled, so
    // typing the 4 digits again sends it again (audit 2, app-business-12).
    if ((p.step ?? step) === "pinConfirm") setPinConfirm("");
    setAction(p.action);
    setBadPhone(p.code === "invalid_phone");
    setError(p.message);
  };

  const back = () => {
    if (busy) return;
    if (index <= 0) {
      onCancel();
      return;
    }
    // A confirmed code cannot be typed again: back from the PIN starts over.
    if (step === "pin") {
      setToken("");
      setCode("");
      setPin("");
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
      setBadPhone(true);
      setError("Enter your business phone number, e.g. 803 123 4567.");
      return;
    }
    setBusy(true);
    setError("");
    setAction(null);
    try {
      await startBusinessSignIn(number);
      setNormalized(number);
      setResendAt(Date.now() + RESEND_AFTER_SEC * 1000);
      setNow(Date.now());
      setCode("");
      go("code");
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
      const r = await verifyBusinessSignIn(normalized, value);
      setToken(r.setupToken);
      setReset(r.reset);
      go("pin");
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };

  const finish = async (value: string) => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const user = await completeBusinessSignIn(token, value);
      setPin("");
      setPinConfirm("");
      onDone(user);
    } catch (err) {
      fail(err);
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
    } else if (step === "pin") choosePin(pin);
    else confirmPin(pinConfirm);
  };

  const shownPhone = `+234 ${formatPhone(normalized || phone)}`;
  const copy = {
    phone: {
      say: forgot
        ? "No problem 🙂 I'll send a code to your WhatsApp, then you set a new PIN."
        : "Welcome 👋 Sign in to your business — no personal account needed.",
      ask: "What's your business phone number?",
      why: "The number you use for your business on Nella (as the owner or on the team). I'll send a 6-digit code to it on WhatsApp.",
      cta: "Send my code",
      busy: "Sending…",
    },
    code: {
      say: `I just sent a code to ${shownPhone} on WhatsApp.`,
      ask: "Enter the 6-digit code",
      why: "It expires in 10 minutes.",
      cta: "Confirm",
      busy: "Checking…",
    },
    pin: {
      say: reset ? "Number confirmed ✅ Let's set a new PIN." : "Number confirmed ✅",
      ask: reset ? "Set a new PIN" : "Create a 4-digit app PIN",
      why: reset
        ? "Your old PIN stops working, and other phones signed in to this number are signed out."
        : "You'll use it to open your business in Nella on this phone. Avoid 1234, 0000 or 1212.",
      cta: "Continue",
      busy: "…",
    },
    pinConfirm: {
      say: "One more time, just to be sure.",
      ask: reset ? "Confirm your new PIN" : "Confirm your PIN",
      why: "",
      cta: "Continue",
      busy: "Signing you in…",
    },
  }[step];
  const ready =
    step === "phone"
      ? phone.replace(/\D/g, "").length >= 10
      : step === "code"
        ? code.length === OTP_LENGTH
        : step === "pin"
          ? pin.length === 4
          : pinConfirm.length === 4;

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
            <span className="text-white">{forgot || reset ? "New PIN" : "Business sign-in"}</span>
            <span className="tabular-nums text-white/60">Step {Math.min(index, 2) + 1} of 3</span>
          </div>
          <div
            className="mt-2 grid grid-cols-3 gap-1.5"
            role="progressbar"
            aria-label="Sign-in progress"
            aria-valuemin={1}
            aria-valuemax={3}
            aria-valuenow={Math.min(index, 2) + 1}
          >
            {[0, 1, 2].map((i) => (
              <span
                key={i}
                className={`h-1.5 rounded-full transition-colors duration-300 ${i <= Math.min(index, 2) ? "bg-white" : "bg-white/15"}`}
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
        aria-labelledby="biz-signin-question"
      >
        <div className="flex items-end gap-3">
          <NellaMascot small className="h-11 w-11" />
          <p className="rounded-2xl rounded-bl-md bg-secondary px-4 py-2.5 text-sm font-medium leading-relaxed text-secondary-foreground">
            {copy.say}
          </p>
        </div>
        <h1
          id="biz-signin-question"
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
              invalid={Boolean(error) && badPhone}
              onChange={(v) => {
                setPhone(v);
                setError("");
                setAction(null);
                setBadPhone(false);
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
                inputRef={codeRef}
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
                    Send again in {countdownWords(resendIn)}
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
          {step === "pin" && (
            <DigitBoxes
              label={reset ? "New 4-digit PIN" : "4-digit app PIN"}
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
              label="Confirm your PIN"
              length={4}
              secret
              disabled={busy}
              inputRef={confirmRef}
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
            className={
              // "Log in instead" and "open a personal account" are a next step, not a failure.
              action === "login" || action === "signup"
                ? "step-enter mt-4 rounded-2xl bg-primary/10 p-3 text-sm leading-relaxed text-foreground"
                : "step-enter mt-4 rounded-2xl bg-destructive/10 p-3 text-sm leading-relaxed text-destructive"
            }
          >
            {error}
            {action === "login" && (
              <button
                type="button"
                className="mt-1 flex h-11 items-center font-bold text-primary underline underline-offset-4"
                onClick={() => onUseSignIn(normalizePhone(phone) ?? "")}
              >
                Log in with my PIN
              </button>
            )}
            {action === "signup" && (
              <button
                type="button"
                className="mt-1 flex h-11 items-center font-bold text-primary underline underline-offset-4"
                onClick={onSignup}
              >
                Open a personal account
              </button>
            )}
            {action === "restart" && (
              <button
                type="button"
                className="mt-1 flex h-11 items-center font-bold text-primary underline underline-offset-4"
                onClick={() => {
                  setToken("");
                  setCode("");
                  setPin("");
                  setPinConfirm("");
                  go("phone");
                }}
              >
                Start again
              </button>
            )}
          </div>
        )}

        <div className="mt-auto pt-6">
          {step === "pin" || step === "pinConfirm" ? (
            <p className="flex items-center justify-center gap-1.5 text-xs font-semibold text-muted-foreground">
              <LockKeyhole className="h-3.5 w-3.5" />
              {busy ? copy.busy : "Nella never asks for your PIN in chat"}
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
          {step === "phone" && (
            <p className="mt-4 text-center text-xs leading-relaxed text-muted-foreground">
              Have a personal Nella account on this number? Go back and log in with your PIN — your
              business is in the same app.
            </p>
          )}
        </div>
      </form>
    </div>
  );
}
