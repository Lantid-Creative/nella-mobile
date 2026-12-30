// Forgot PIN (28 Dec 2026) — ONE flow for both places it is offered:
//
//   - the log-in screen: the phone number, a 6-digit WhatsApp code, the NIN
//     and BVN on the account, then a new 4-digit PIN; this phone then signs
//     in with the new PIN (server: nella/src/lib/pin-recovery-app.ts);
//   - Settings → Security (`signedIn`): the session already proves the phone,
//     so it starts at the NIN — same screens, same words, same PIN boxes
//     (server: POST /security/pin/reset).
//
// The first screen says what a reset needs and costs — the NIN and BVN, and a
// 24-hour pause on transfers — before anything is typed. The server checks
// the NIN and BVN as hashes, pauses transfers out for 24 hours, signs out
// every other phone and sends a security alert. Everything typed stays in
// this component's memory.
import { useEffect, useState, type FormEvent } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Info,
  LockKeyhole,
  MessageCircle,
  RotateCw,
} from "lucide-react";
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
import { authPhrases, resendClock } from "@/lib/auth-phrases";
import type { Lang } from "@/lib/phrases";
import { Button } from "@/components/ui/button";
import { NellaMascot } from "@/components/nella-mascot";
import { DigitBoxes, PhoneField } from "@/components/auth-fields";
import { ElevenDigits } from "@/components/signup-flow";
import { LanguagePicker } from "@/components/auth-language";
import { useBackHandler } from "@/hooks/use-back-handler";
import { openExternal } from "@/lib/open-external";
import nellaLogoLight from "@/assets/nella-footer-logo.png";

/** Nella's WhatsApp chat: where the reset code arrives (opened only to read it). */
const NELLA_WHATSAPP = "https://wa.me/2348079574994";
/** The phone field turns red only when the number itself is the problem. */
const PHONE_CODES = ["", "invalid_phone", "no_account", "not_verifiable", "business_login"];

const SIGNED_OUT: PinResetStep[] = ["phone", "code", "nin", "bvn", "pin", "pinConfirm"];
const SIGNED_IN: PinResetStep[] = ["nin", "bvn", "pin", "pinConfirm"];
/** Progress shown in parts: number, code, identity, new PIN. */
const PART: Record<PinResetStep, number> = {
  phone: 0,
  code: 1,
  nin: 2,
  bvn: 2,
  pin: 3,
  pinConfirm: 3,
};

/** What the signed-in reset answers (settings-api.ts resetPin). */
type ResetAnswer = { ok: true; message?: string } | { ok: false; message: string; code?: string };

interface Props {
  initialPhone?: string;
  onCancel: () => void;
  /** Signed in with the new PIN (log-in screen), or the reset is done (Settings). */
  onDone: (user: PublicUser | null) => void;
  /** The PIN is reset but the sign-in did not go through: log in by hand. */
  onUseSignIn?: (phone: string, notice: string) => void;
  /** business_login: the business "Forgot PIN". */
  onBusiness?: () => void;
  /**
   * Settings → Security: already signed in, so no phone number or code. The
   * NIN, BVN and new PIN go to this call (POST /security/pin/reset).
   */
  signedIn?: { reset: (nin: string, bvn: string, newPin: string) => Promise<ResetAnswer> };
  lang?: Lang;
  onLang?: (lang: Lang) => void;
}

export function ForgotPinFlow({
  initialPhone = "",
  onCancel,
  onDone,
  onUseSignIn,
  onBusiness,
  signedIn,
  lang = "en",
  onLang,
}: Props) {
  const t = authPhrases(lang);
  const order = signedIn ? SIGNED_IN : SIGNED_OUT;
  const [step, setStep] = useState<PinResetStep>(order[0]!);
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
  /** Settings only: the server's closing words once the PIN is reset. */
  const [doneMessage, setDoneMessage] = useState("");
  // Back from the NIN step would throw the confirmed number away: ask first.
  const [confirmRestart, setConfirmRestart] = useState(false);
  // The last call got no answer (timeout, offline, server error): the PIN may
  // or may not have changed, so the screen says so and offers the log-in.
  const [unsure, setUnsure] = useState(false);
  const index = order.indexOf(step);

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

  /** Show a refusal on the step it belongs to. */
  const refuse = (code: string, message: string) => {
    let to = pinResetStepFor(code);
    // A wrong NIN or BVN: the server says which in its words.
    if (code === "mismatch" || (signedIn && !to)) {
      if (/BVN/.test(message)) to = "bvn";
      else if (/NIN/.test(message)) to = "nin";
    }
    if (to && !order.includes(to)) to = null;
    if (to && to !== step) setStep(to);
    if (to === "phone" && code === "invalid_token") {
      setToken("");
      setCode("");
    }
    if (to === "code" || step === "code") setCode("");
    if (to === "pin" || step === "pinConfirm") {
      setPin("");
      setPinConfirm("");
      if (!to) setStep("pin");
    }
    setErrorCode(code);
    setError(message);
  };

  const fail = (err: unknown, fallback: string) => {
    const code = err instanceof ApiError ? err.code : "network";
    refuse(code, err instanceof ApiError && err.message ? err.message : fallback);
  };

  /** No answer to the last call is not a "no": the reset may have gone through. */
  const noAnswer = (err: unknown) =>
    !(err instanceof ApiError) ||
    err.status === 0 ||
    err.status >= 500 ||
    err.code === "timeout" ||
    err.code === "offline";

  const back = () => {
    if (busy) return;
    if (doneMessage) {
      onDone(null);
      return;
    }
    if (index <= 0) {
      onCancel();
      return;
    }
    // A confirmed code cannot be typed again: back from NIN starts over, so
    // it is confirmed first (a second press is "stay").
    if (step === "nin") {
      setConfirmRestart((open) => !open);
      return;
    }
    if (step === "pinConfirm") {
      setPinConfirm("");
      setPin("");
      go("pin");
      return;
    }
    go(order[index - 1]!);
  };
  useBackHandler(true, back);

  const changeNumber = () => {
    setConfirmRestart(false);
    setToken("");
    setCode("");
    setNin("");
    setBvn("");
    go("phone");
  };

  const sendCode = async () => {
    const number = normalizePhone(phone);
    if (!number) {
      setErrorCode("");
      setError(t.common.phoneNeeded);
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
      fail(err, "That code is wrong or has expired. Check the digits, or ask for a new code.");
    } finally {
      setBusy(false);
    }
  };

  const finish = async (value: string) => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      if (signedIn) {
        const r = await signedIn.reset(nin, bvn, value);
        if (!r.ok) {
          refuse(r.code ?? "", r.message);
          return;
        }
        setNin("");
        setBvn("");
        setPin("");
        setPinConfirm("");
        setDoneMessage(
          r.message || "Your PIN is reset. For your safety, transfers pause for 24 hours.",
        );
        return;
      }
      const message = await pinResetComplete({ resetToken: token, nin, bvn, newPin: value });
      setNin("");
      setBvn("");
      try {
        const res = await signIn(normalized, value);
        setPin("");
        setPinConfirm("");
        onDone(res.user);
      } catch {
        onUseSignIn?.(normalized, `${message} Log in with your new PIN.`);
      }
    } catch (err) {
      // The first try went through and its answer was lost (409 already_reset):
      // that is success. Straight to log in, saying so.
      if (!signedIn && err instanceof ApiError && err.code === "already_reset" && onUseSignIn) {
        setPin("");
        setPinConfirm("");
        setNin("");
        setBvn("");
        onUseSignIn(normalized, t.forgot.wasReset);
        return;
      }
      // After a call that got no answer, "your reset timed out" on the retry
      // most likely means the first one went through.
      const spent = unsure && err instanceof ApiError && err.code === "invalid_token";
      if (!signedIn && (noAnswer(err) || spent)) {
        setUnsure(true);
        setPin("");
        setPinConfirm("");
        setStep("pin");
        setErrorCode("unsure");
        setError(t.forgot.maybeChanged);
      } else fail(err, "Couldn’t reset your PIN. Try again.");
    } finally {
      setBusy(false);
    }
  };

  const choosePin = (v: string) => {
    const weak = weakPinReason(v);
    if (weak) {
      setError(lang === "en" ? weakPinMessage(weak) : t.common.weakPin);
      setPin("");
    } else go("pinConfirm");
  };
  const confirmPin = (v: string) => {
    if (v === pin) void finish(v);
    else {
      setPinConfirm("");
      setError(t.common.pinMismatch);
    }
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (step === "phone") void sendCode();
    else if (step === "code") {
      if (code.length === OTP_LENGTH) void checkCode(code);
      else setError(t.common.codeNeeded);
    } else if (step === "nin") {
      if (/^\d{11}$/.test(nin)) go("bvn");
      else setError(t.common.nin11);
    } else if (step === "bvn") {
      if (/^\d{11}$/.test(bvn)) go("pin");
      else setError(t.common.bvn11);
    } else if (step === "pin") choosePin(pin);
    else confirmPin(pinConfirm);
  };

  const shownPhone = `+234 ${formatPhone(normalized || phone)}`;
  const words =
    step === "code"
      ? { say: t.common.codeSent(shownPhone), ask: t.common.codeAsk, why: t.common.codeExpires }
      : t.forgot[step];
  const cta =
    step === "phone"
      ? busy
        ? t.common.sending
        : t.common.sendCode
      : step === "code"
        ? busy
          ? t.common.checking
          : t.common.confirm
        : busy
          ? t.forgot.resetting
          : t.common.continue;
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
  const parts = signedIn ? 2 : 4;
  const part = signedIn ? PART[step] - 2 : PART[step];
  // Said before anything is typed: what is needed, and what a reset costs.
  const firstScreen = index === 0;

  const header = (
    <header className="splash-surface px-4 pb-4 pt-[max(0.75rem,env(safe-area-inset-top))] text-white">
      <div className="mx-auto flex h-12 w-full max-w-sm items-center justify-between gap-2">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={index === 0 && !signedIn ? t.common.backToLogin : t.common.back}
          className="h-11 w-11 rounded-full text-white hover:bg-white/10 hover:text-white"
          onClick={back}
          disabled={busy}
        >
          <ArrowLeft className="size-5!" />
        </Button>
        <img src={nellaLogoLight} alt="Nella" width={697} height={178} className="h-6 w-auto" />
        {onLang ? (
          <LanguagePicker lang={lang} onChange={onLang} label={t.common.language} />
        ) : (
          <span className="w-11" />
        )}
      </div>
      {!doneMessage && (
        <div className="mx-auto mt-2 w-full max-w-sm px-2">
          <div className="flex items-baseline justify-between text-xs font-semibold">
            <span className="text-white">{t.forgot.header}</span>
            <span className="tabular-nums text-white/70">{t.signup.stepOf(part + 1, parts)}</span>
          </div>
          <div
            className="mt-2 flex gap-1.5"
            role="progressbar"
            aria-label="Reset progress"
            aria-valuemin={1}
            aria-valuemax={parts}
            aria-valuenow={part + 1}
          >
            {Array.from({ length: parts }, (_, i) => (
              <span
                key={i}
                className={`h-1.5 flex-1 rounded-full transition-colors duration-300 ${i <= part ? "bg-white" : "bg-white/15"}`}
              />
            ))}
          </div>
        </div>
      )}
    </header>
  );

  if (doneMessage) {
    return (
      <div className="flex flex-1 flex-col">
        {header}
        <div className="step-enter mx-auto flex w-full max-w-sm flex-1 flex-col px-6 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-8 text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-glow">
            <Check className="h-7 w-7" />
          </div>
          <p role="status" className="mt-5 text-base font-semibold leading-relaxed">
            {doneMessage}
          </p>
          <div className="mt-auto pt-6">
            <Button
              type="button"
              className="h-14 w-full rounded-2xl text-base font-bold shadow-glow"
              onClick={() => onDone(null)}
            >
              {t.common.continue}
            </Button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-1 flex-col">
      {header}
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
            {words.say}
          </p>
        </div>
        <h1
          id="pin-reset-question"
          className="mt-5 text-[26px] font-extrabold leading-tight tracking-tight"
        >
          {words.ask}
        </h1>
        {words.why ? (
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{words.why}</p>
        ) : null}
        {firstScreen && (
          <p
            data-testid="reset-cost"
            className="mt-3 flex items-start gap-2 rounded-2xl bg-amber-500/10 p-3 text-sm font-medium leading-relaxed text-amber-900 dark:text-amber-100"
          >
            <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
            {t.forgot.warn}
          </p>
        )}

        {confirmRestart && step === "nin" && !signedIn && (
          <div
            role="alertdialog"
            aria-labelledby="change-number-ask"
            className="step-enter mt-4 rounded-2xl border border-border bg-card p-4"
          >
            <p id="change-number-ask" className="text-base font-bold">
              {t.common.changeNumberAsk}
            </p>
            <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
              {t.common.changeNumberWhy}
            </p>
            <div className="mt-3 grid grid-cols-2 gap-2">
              <Button
                type="button"
                variant="outline"
                className="h-12 rounded-2xl font-bold"
                onClick={changeNumber}
              >
                {t.common.changeNumberYes}
              </Button>
              <Button
                type="button"
                className="h-12 rounded-2xl font-bold"
                onClick={() => setConfirmRestart(false)}
              >
                {t.common.changeNumberNo}
              </Button>
            </div>
          </div>
        )}

        <div className="mt-6">
          {step === "phone" && (
            <PhoneField
              value={phone}
              autoFocus
              invalid={Boolean(error) && PHONE_CODES.includes(errorCode)}
              onChange={(v) => {
                setPhone(v);
                setError("");
              }}
            />
          )}
          {step === "code" && (
            <>
              <DigitBoxes
                label={t.common.codeAsk}
                length={OTP_LENGTH}
                value={code}
                autoComplete="one-time-code"
                disabled={busy}
                keepFocus
                invalid={Boolean(error) && !code}
                onChange={(v) => {
                  setCode(v);
                  setError("");
                  if (v.length === OTP_LENGTH) void checkCode(v);
                }}
              />
              <Button
                type="button"
                variant="outline"
                className="mt-4 h-12 w-full rounded-2xl text-[15px] font-bold"
                onClick={() => void openExternal(NELLA_WHATSAPP)}
              >
                <MessageCircle className="text-primary" /> {t.common.openWhatsApp}
              </Button>
              <div className="mt-2 flex flex-wrap items-center justify-between gap-x-2 text-sm">
                <button
                  type="button"
                  className="-ml-2 flex min-h-11 items-center rounded-full px-2 font-semibold text-muted-foreground underline-offset-4 hover:underline"
                  onClick={() => go("phone")}
                  disabled={busy}
                >
                  {t.common.wrongNumber}
                </button>
                {resendIn > 0 ? (
                  <span
                    className="flex min-h-11 items-center tabular-nums text-muted-foreground"
                    aria-live="polite"
                  >
                    {t.common.resendIn(resendClock(resendIn))}
                  </span>
                ) : (
                  <button
                    type="button"
                    className="-mr-2 flex min-h-11 items-center gap-1.5 rounded-full px-2 font-bold text-primary"
                    onClick={() => void sendCode()}
                    disabled={busy}
                  >
                    <RotateCw className="h-4 w-4" /> {t.common.resend}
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
              label={words.ask}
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
              label={words.ask}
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
            {errorCode === "unsure" && onUseSignIn && (
              <button
                type="button"
                className="mt-1 flex min-h-11 items-center font-bold text-primary underline underline-offset-4"
                onClick={() => onUseSignIn(normalized, t.forgot.tryNewPin)}
              >
                {t.forgot.logInNew}
              </button>
            )}
            {errorCode === "business_login" && onBusiness && (
              <button
                type="button"
                className="mt-1 flex h-11 items-center font-bold text-primary underline underline-offset-4"
                onClick={onBusiness}
              >
                {t.forgot.businessReset}
              </button>
            )}
          </div>
        )}

        <div className="mt-auto pt-6">
          <Button
            type="submit"
            disabled={busy || !ready}
            className="h-14 w-full rounded-2xl text-base font-bold shadow-glow"
          >
            {cta}
            {!busy && <ArrowRight />}
          </Button>
          {(step === "pin" || step === "pinConfirm") && (
            <p className="mt-3 flex items-center justify-center gap-1.5 text-xs font-semibold text-muted-foreground">
              <LockKeyhole className="h-3.5 w-3.5" />
              {t.common.neverAsksPin}
            </p>
          )}
          {(step === "nin" || step === "bvn") && (
            <p className="mt-4 text-center text-xs leading-relaxed text-muted-foreground">
              {t.common.notKept}
            </p>
          )}
        </div>
      </form>
    </div>
  );
}
