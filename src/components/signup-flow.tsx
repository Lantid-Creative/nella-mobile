// Opening a Nella account in the app (Dec 2026, app v2).
//
// One question per screen, in Nella's voice, with progress dots: phone →
// code (WhatsApp, or SMS as a second try) → NIN → date of birth → BVN →
// address → PIN → confirm PIN (with an optional referral code) → account
// ready → chat. Identity comes first, so the answers the bank can refuse are
// given before the PIN; when the bank does refuse one, the customer lands
// back on that field with everything else kept.
//
// The NIN, BVN, date of birth, address and PIN live in this component's
// memory only. The phone number, the step and the sign-up token are kept for
// 30 minutes (src/lib/signup.ts saveSignupProgress), so reading the code in
// WhatsApp never starts the customer over. The server judges every rule.
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link } from "@tanstack/react-router";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Copy,
  LifeBuoy,
  LockKeyhole,
  MessageCircle,
  MessageSquareText,
  RotateCw,
} from "lucide-react";
import { adoptSession } from "@/lib/api";
import { formatPhone } from "@/lib/mobile-ux";
import {
  OTP_LENGTH,
  RESEND_AFTER_SEC,
  SIGNUP_WELCOME_KEY,
  ageOn,
  cleanAddress,
  cleanReferral,
  clearSignupProgress,
  completeSignup,
  dobProblem,
  elevenDigits,
  loadSignupProgress,
  saveSignupProgress,
  signupProblem,
  startSignup,
  tokenLifeAfter,
  toSignupError,
  waitClock,
  verifySignup,
  weakPinMessage,
  weakPinReason,
  type SignupSession,
  type SignupStep,
} from "@/lib/signup";
import {
  applyChosenLanguage,
  authPhrases,
  resendClock,
  type AuthPhrases,
} from "@/lib/auth-phrases";
import type { Lang } from "@/lib/phrases";
import { Button } from "@/components/ui/button";
import { useBackHandler } from "@/hooks/use-back-handler";
import { useBusyFeedback } from "@/hooks/use-busy-feedback";
import { externalClick, openExternal } from "@/lib/open-external";
import { PRIVACY_URL, TERMS_URL } from "@/lib/store-links";
import { NellaMascot } from "@/components/nella-mascot";
import { AUTH_INPUT, DigitBoxes, DobFields, PhoneField } from "@/components/auth-fields";
import { LanguagePicker } from "@/components/auth-language";
import { rememberAccount } from "@/lib/remembered-account";
import { cn } from "@/lib/utils";
import nellaLogoLight from "@/assets/nella-footer-logo.png";

/** Nella's WhatsApp chat: where the sign-up code arrives. */
const NELLA_WHATSAPP = "https://wa.me/2348079574994";

type Step = Exclude<SignupStep, "referral">;

/** Identity before the PIN: what the bank can refuse is asked first. */
const ORDER: Step[] = ["phone", "otp", "nin", "dob", "bvn", "address", "pin", "pinConfirm"];

/** Where each step sits, so the header can say "About you · Step 4 of 8". */
const SECTIONS: { name: "yourNumber" | "aboutYou" | "yourPin"; steps: Step[] }[] = [
  { name: "yourNumber", steps: ["phone", "otp"] },
  { name: "aboutYou", steps: ["nin", "dob", "bvn", "address"] },
  { name: "yourPin", steps: ["pin", "pinConfirm"] },
];

interface Props {
  onCancel: () => void;
  onDone: () => void;
  onUseSignIn: (phone: string) => void;
  /** The signed-out screens' language (auth.tsx owns it); English when not given. */
  lang?: Lang;
  onLang?: (lang: Lang) => void;
}

const field = AUTH_INPUT;

export function SignupFlow({ onCancel, onDone, onUseSignIn, lang = "en", onLang }: Props) {
  const t = authPhrases(lang);
  const [step, setStep] = useState<Step>("phone");
  const [phone, setPhone] = useState("");
  const [normalized, setNormalized] = useState("");
  const [code, setCode] = useState("");
  const [token, setToken] = useState("");
  const [tokenExpiresAt, setTokenExpiresAt] = useState(0);
  const [nin, setNin] = useState("");
  const [dob, setDob] = useState("");
  const [bvn, setBvn] = useState("");
  const [address, setAddress] = useState("");
  const [pin, setPin] = useState("");
  const [pinConfirm, setPinConfirm] = useState("");
  const [referral, setReferral] = useState("");
  const [showReferral, setShowReferral] = useState(false);
  const [error, setError] = useState("");
  const [errorCode, setErrorCode] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [resendAt, setResendAt] = useState(0);
  // The bank kept us waiting: "Open my account" waits as long as the server
  // said (audit 2, wa-onboarding-support-R1: quick taps escalated a sign-up).
  const [retryAt, setRetryAt] = useState(0);
  const [resends, setResends] = useState(0);
  const [smsAvailable, setSmsAvailable] = useState(false);
  const [sentBy, setSentBy] = useState<"whatsapp" | "sms">("whatsapp");
  const [now, setNow] = useState(() => Date.now());
  const [opened, setOpened] = useState<SignupSession | null>(null);
  // The bank refused one answer on the last step: once it is fixed, go
  // straight back there instead of through every step in between.
  const [fixing, setFixing] = useState(false);
  // Back from the NIN step would throw the confirmed number away (and the
  // next try costs another code, three an hour): ask first.
  const [confirmRestart, setConfirmRestart] = useState(false);
  // The bank can take most of a minute on the last step: say so after 4 s.
  const openingSlow = useBusyFeedback(busy && step === "pinConfirm", "signup_open", 4_000);
  // Nothing typed yet: a sign-up left half-way may still take this screen over.
  const untouched = useRef(true);

  const index = ORDER.indexOf(step);

  // A sign-up left for WhatsApp (or closed by the phone) in the last 30
  // minutes carries on. The phone step shows at once; the saved one replaces
  // it a few milliseconds later unless the customer has started typing.
  useEffect(() => {
    let live = true;
    void loadSignupProgress().then((saved) => {
      if (!live || !saved || !untouched.current) return;
      untouched.current = false;
      setPhone(formatPhone(saved.phone));
      setNormalized(saved.phone);
      setSmsAvailable(saved.smsAvailable);
      // A code sent by SMS must not come back as "sent on WhatsApp" (app-auth-7).
      setSentBy(saved.channel === "sms" ? "sms" : "whatsapp");
      if (saved.step === "nin") {
        setToken(saved.token);
        setTokenExpiresAt(saved.tokenExpiresAt);
        if (saved.lostAnswers) setNote(authPhrases(lang).signup.resumed);
      }
      setStep(saved.step);
    });
    return () => {
      live = false;
    };
    // Once, on open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Keep where we are (never what was typed after the code): number, step, token.
  const savedOnce = useRef(false);
  useEffect(() => {
    if (opened) return;
    if (step === "phone") {
      // Back at the start by choice ("Wrong number?", Back): nothing to resume.
      if (savedOnce.current) void clearSignupProgress();
      savedOnce.current = false;
      return;
    }
    if (!normalized) return;
    savedOnce.current = true;
    void saveSignupProgress({
      phone: normalized,
      step,
      token,
      tokenExpiresAt,
      smsAvailable,
      channel: sentBy,
    });
  }, [step, token, tokenExpiresAt, normalized, smsAvailable, sentBy, opened]);

  // Resend countdown.
  useEffect(() => {
    if (step !== "otp") return;
    const id = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(id);
  }, [step]);
  const resendIn = Math.max(0, Math.ceil((resendAt - now) / 1000));

  // The wait before "Open my account" works again: ticks only while it runs.
  useEffect(() => {
    if (!retryAt) return;
    setNow(Date.now());
    const id = window.setInterval(() => {
      const at = Date.now();
      setNow(at);
      if (at >= retryAt) setRetryAt(0);
    }, 1000);
    return () => window.clearInterval(id);
  }, [retryAt]);
  const retryIn = retryAt ? Math.max(0, Math.ceil((retryAt - now) / 1000)) : 0;

  const go = (next: Step) => {
    setError("");
    setErrorCode("");
    if (next !== "nin") setNote("");
    setStep(next);
  };

  const fail = (err: unknown) => {
    const e = toSignupError(err);
    setErrorCode(e.code);
    if (e.smsAvailable) setSmsAvailable(true);
    if (e.retryAfterSeconds > 0) setRetryAt(Date.now() + e.retryAfterSeconds * 1000);
    // The server kept the token alive for the wait; so does the saved progress.
    const keep = tokenLifeAfter(e.code);
    if (keep && token) setTokenExpiresAt((at) => Math.max(at, Date.now() + keep));
    // The referral code is typed on the last step.
    const target: Step | null = e.step === "referral" ? "pinConfirm" : e.step;
    if (e.step === "referral") setShowReferral(true);
    if (target && target !== step) {
      setFixing(
        step === "pinConfirm" &&
          (target === "nin" || target === "dob" || target === "bvn" || target === "address"),
      );
      setStep(target);
      if (target === "pin") {
        setPin("");
        setPinConfirm("");
      }
      if (target === "phone") {
        setCode("");
        setToken("");
        setTokenExpiresAt(0);
      }
    }
    if (target === "otp") setCode("");
    setNote("");
    setError(e.message);
  };

  /** The next step, or the last one when a refused answer has just been fixed. */
  const advance = (next: Step) => {
    if (fixing && pin.length === 4 && pinConfirm === pin) {
      setFixing(false);
      go("pinConfirm");
    } else go(next);
  };

  const back = () => {
    if (busy) return;
    setFixing(false);
    if (index <= 0) {
      void clearSignupProgress();
      onCancel();
      return;
    }
    const prev = ORDER[index - 1]!;
    // A verified code cannot be re-entered; going back from NIN restarts the
    // phone check, so it is confirmed first (a second press is "stay").
    if (step === "nin") {
      setConfirmRestart((open) => !open);
      return;
    }
    if (step === "pinConfirm") setPinConfirm("");
    go(prev);
  };

  const changeNumber = () => {
    setConfirmRestart(false);
    setCode("");
    setToken("");
    setTokenExpiresAt(0);
    setNin("");
    go("phone");
  };

  // Android back: the previous step (back to log in from the first), or into
  // the chat once the account is open; never out of the app mid-sign-up.
  useBackHandler(true, () => {
    if (opened) onDone();
    else back();
  });

  const sendCode = async (channel?: "sms") => {
    untouched.current = false;
    setBusy(true);
    setError("");
    setErrorCode("");
    try {
      const res = await startSignup(phone, channel);
      setNormalized(res.phone);
      setSentBy(res.channel);
      if (res.smsAvailable) setSmsAvailable(true);
      if (step === "otp") setResends((n) => n + 1);
      else setResends(0);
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
      setTokenExpiresAt(Date.now() + res.expiresIn * 1000);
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
      void clearSignupProgress();
      // A language picked on the way in becomes the account's language.
      void applyChosenLanguage(session.user.phone);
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

  const weakWords = (reason: string) => (lang === "en" ? weakPinMessage(reason) : t.common.weakPin);
  const dobWords = (problem: string) => {
    if (lang === "en") return problem;
    const age = ageOn(dob);
    return age !== null && age >= 0 && age < 18 ? t.signup.under18 : t.signup.dobBad;
  };

  const choosePin = (value: string) => {
    const weak = weakPinReason(value, dob);
    if (weak) {
      setError(weakWords(weak));
      setPin("");
    } else go("pinConfirm");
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
        else setError(t.common.codeNeeded);
        return;
      case "nin":
        if (elevenDigits(nin)) advance("dob");
        else setError(t.common.nin11);
        return;
      case "dob": {
        const problem = dobProblem(dob);
        if (problem) setError(dobWords(problem));
        else advance("bvn");
        return;
      }
      case "bvn":
        if (elevenDigits(bvn)) advance("address");
        else setError(t.common.bvn11);
        return;
      case "address":
        if (cleanAddress(address)) advance("pin");
        else setError(t.signup.addressMore);
        return;
      case "pin":
        choosePin(pin);
        return;
      case "pinConfirm": {
        // The same details would only spend another NIN check (app-auth-2).
        if (errorCode === "account_on_other_number") return;
        // The server's wait is still running: another tap would only count against the customer.
        if (retryIn > 0) return;
        if (pinConfirm !== pin) {
          setPinConfirm("");
          setError(t.common.pinMismatch);
          return;
        }
        const value = showReferral ? cleanReferral(referral) : undefined;
        if (value === null) setError(t.signup.referralBad);
        else void finish(value ?? "");
        return;
      }
    }
  };

  if (opened) {
    return <AccountReady session={opened} onDone={onDone} t={t} />;
  }

  const words = stepWords(t, step);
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
        return pinConfirm.length === 4 && pinConfirm === pin;
    }
  })();

  const shownPhone = `+234 ${formatPhone(normalized || phone)}`;
  const say =
    step === "otp"
      ? sentBy === "sms"
        ? t.common.smsSent
        : t.common.codeSent(shownPhone)
      : words.say;
  const cta =
    step === "phone"
      ? busy
        ? t.common.sending
        : t.common.sendCode
      : step === "otp"
        ? busy
          ? t.common.checking
          : t.common.confirm
        : step === "pinConfirm"
          ? busy
            ? t.signup.opening
            : retryIn > 0
              ? `${t.signup.open} (${waitClock(retryIn)})`
              : t.signup.open
          : t.common.continue;
  // SMS is a second try: after one resend on WhatsApp, or when WhatsApp could not be reached.
  const offerSms = smsAvailable && sentBy !== "sms";

  const section = SECTIONS.find((x) => x.steps.includes(step)) ?? SECTIONS[0]!;
  return (
    <div className="flex flex-1 flex-col">
      <header className="splash-surface px-4 pb-4 pt-[max(0.75rem,env(safe-area-inset-top))] text-white">
        <div className="mx-auto flex h-12 w-full max-w-sm items-center justify-between gap-2">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={index === 0 ? t.common.backToLogin : t.common.back}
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
        <div className="mx-auto mt-2 w-full max-w-sm px-2">
          <div className="flex items-baseline justify-between text-xs font-semibold">
            <span className="text-white">{t.signup[section.name]}</span>
            <span className="tabular-nums text-white/70">
              {t.signup.stepOf(index + 1, ORDER.length)}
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
            {say}
          </p>
        </div>
        <h1
          id="signup-question"
          className="mt-5 text-[26px] font-extrabold leading-tight tracking-tight"
        >
          {step === "otp" ? t.common.codeAsk : words.ask}
        </h1>
        {step === "otp" ? (
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
            {t.common.codeExpires}
          </p>
        ) : words.why ? (
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{words.why}</p>
        ) : null}
        {note && step === "nin" && (
          <p
            role="status"
            className="mt-3 rounded-2xl bg-primary/10 p-3 text-sm leading-relaxed text-foreground"
          >
            {note}
          </p>
        )}

        {confirmRestart && step === "nin" && (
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
              label={t.login.phone}
              onChange={(v) => {
                untouched.current = false;
                setPhone(v);
                setError("");
              }}
            />
          )}

          {step === "otp" && (
            <>
              <DigitBoxes
                label={t.common.codeAsk}
                length={OTP_LENGTH}
                value={code}
                autoComplete="one-time-code"
                disabled={busy}
                keepFocus
                onChange={(v) => {
                  setCode(v);
                  setError("");
                  if (v.length === OTP_LENGTH) void checkCode(v);
                }}
              />
              {sentBy !== "sms" && (
                <Button
                  type="button"
                  variant="outline"
                  className="mt-4 h-12 w-full rounded-2xl text-[15px] font-bold"
                  onClick={() => void openExternal(NELLA_WHATSAPP)}
                >
                  <MessageCircle className="text-primary" /> {t.common.openWhatsApp}
                </Button>
              )}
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
                    onClick={() => void sendCode(sentBy === "sms" ? "sms" : undefined)}
                    disabled={busy}
                  >
                    <RotateCw className="h-4 w-4" /> {t.common.resend}
                  </button>
                )}
              </div>
              {offerSms && resends >= 1 && resendIn === 0 && (
                <Button
                  type="button"
                  variant="ghost"
                  className="mt-1 h-12 w-full rounded-2xl font-semibold text-primary"
                  disabled={busy}
                  onClick={() => void sendCode("sms")}
                >
                  <MessageSquareText /> {t.common.smsInstead}
                </Button>
              )}
            </>
          )}

          {step === "nin" && (
            <ElevenDigits label="NIN" value={nin} onChange={(v) => (setNin(v), setError(""))} />
          )}

          {step === "dob" && (
            <DobFields
              value={dob}
              words={lang === "en" ? undefined : t.common}
              onChange={(v) => {
                // Only a real change clears a refusal (the bank's reason must stay readable).
                if (v !== dob) setError("");
                setDob(v);
              }}
            />
          )}

          {step === "bvn" && (
            <ElevenDigits label="BVN" value={bvn} onChange={(v) => (setBvn(v), setError(""))} />
          )}

          {step === "address" && (
            <textarea
              aria-label={words.ask}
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
              label={words.ask}
              length={4}
              secret
              value={pin}
              onChange={(v) => {
                setPin(v);
                setError("");
                if (v.length === 4) choosePin(v);
              }}
            />
          )}

          {step === "pinConfirm" && (
            <>
              <DigitBoxes
                label={words.ask}
                length={4}
                secret
                disabled={busy}
                value={pinConfirm}
                onChange={(v) => {
                  setPinConfirm(v);
                  setError("");
                  if (v.length === 4 && v !== pin) {
                    setPinConfirm("");
                    setError(t.common.pinMismatch);
                  }
                }}
              />
              {/* Optional, and out of the way: most people have no code. */}
              {showReferral ? (
                <label className="mt-5 block text-sm font-semibold">
                  {t.signup.referralLabel}
                  <input
                    className={cn(field, "mt-2 uppercase tracking-widest")}
                    autoCapitalize="characters"
                    autoComplete="off"
                    maxLength={20}
                    disabled={busy}
                    value={referral}
                    onChange={(e) => {
                      setReferral(e.target.value);
                      setError("");
                    }}
                  />
                </label>
              ) : (
                <button
                  type="button"
                  className="mx-auto mt-3 flex min-h-11 items-center rounded-full px-4 text-sm font-semibold text-primary"
                  onClick={() => setShowReferral(true)}
                  disabled={busy}
                >
                  {t.signup.haveReferral}
                </button>
              )}
            </>
          )}
        </div>

        {/* account_on_other_number stays on screen while the button is held back. */}
        {(error || errorCode === "account_on_other_number") && (
          <div
            role="alert"
            className="mt-4 rounded-2xl bg-destructive/10 p-3 text-sm leading-relaxed text-destructive"
          >
            {error || signupProblem("account_on_other_number").message}
            {(errorCode === "account_exists" || errorCode === "phone_taken") && (
              <button
                type="button"
                className="mt-1 flex min-h-11 items-center font-bold underline underline-offset-4"
                onClick={() => onUseSignIn(phone)}
              >
                {t.signup.logInInstead}
              </button>
            )}
            {/* The account is on ANOTHER number: log-in opens with the phone field
                empty, so the right PIN is not typed against this number. */}
            {errorCode === "account_on_other_number" && (
              <button
                type="button"
                className="mt-1 flex min-h-11 items-center font-bold underline underline-offset-4"
                onClick={() => onUseSignIn("")}
              >
                {t.signup.logInInstead}
              </button>
            )}
            {/* Not signed in yet, so in-app Help is the way out when WhatsApp can't be reached. */}
            {step === "phone" && errorCode === "unreachable" && (
              <Link
                to="/support"
                className="mt-1 flex min-h-11 items-center gap-1.5 font-bold text-primary underline underline-offset-4"
              >
                <LifeBuoy className="h-4 w-4" /> {t.login.getHelp}
              </Link>
            )}
            {step === "phone" && errorCode === "unreachable" && smsAvailable && (
              <button
                type="button"
                className="mt-1 flex min-h-11 items-center gap-1.5 font-bold text-primary underline underline-offset-4"
                onClick={() => void sendCode("sms")}
                disabled={busy}
              >
                <MessageSquareText className="h-4 w-4" /> {t.common.smsInstead}
              </button>
            )}
          </div>
        )}

        <div className="mt-auto pt-6">
          <Button
            type="submit"
            // account_on_other_number: sending the same details again only
            // spends another NIN check; "Log in instead" is the way on.
            disabled={
              busy ||
              !ready ||
              errorCode === "account_on_other_number" ||
              (step === "pinConfirm" && retryIn > 0)
            }
            className="h-14 w-full rounded-2xl text-base font-bold shadow-glow"
          >
            {cta}
            {!busy && <ArrowRight />}
          </Button>
          {openingSlow && (
            <p
              role="status"
              className="mt-3 text-center text-sm leading-relaxed text-muted-foreground"
            >
              {t.signup.openingSlow}
            </p>
          )}
          {(step === "pin" || step === "pinConfirm") && (
            <p className="mt-3 flex items-center justify-center gap-1.5 text-xs font-semibold text-muted-foreground">
              <LockKeyhole className="h-3.5 w-3.5" /> {t.common.neverAsksPin}
            </p>
          )}
          {step === "phone" && (
            <p className="mt-4 text-center text-xs leading-relaxed text-muted-foreground">
              {/* The legal line is never translated (auth-phrases.ts). */}
              By continuing you agree to Nella's{" "}
              {/* Opened over the app (in-app browser) so the answers typed so far stay put. */}
              <a
                href={TERMS_URL}
                onClick={externalClick}
                className="tap-44 font-semibold text-primary"
              >
                Terms
              </a>{" "}
              and{" "}
              <a
                href={PRIVACY_URL}
                onClick={externalClick}
                className="tap-44 font-semibold text-primary"
              >
                Privacy notice
              </a>
              . Your account is held with our CBN-licensed partner bank.
            </p>
          )}
        </div>
      </form>
    </div>
  );
}

/** The bubble, question and reason for a step, in the chosen language. */
function stepWords(t: AuthPhrases, step: Step): { say: string; ask: string; why: string } {
  if (step === "otp") return { say: "", ask: t.common.codeAsk, why: t.common.codeExpires };
  return t.signup[step];
}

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

export function ElevenDigits({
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

function AccountReady({
  session,
  onDone,
  t,
}: {
  session: SignupSession;
  onDone: () => void;
  t: AuthPhrases;
}) {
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
      <h1 className="mt-5 text-[28px] font-extrabold leading-tight">{t.signup.welcome(name)}</h1>
      <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
        {account ? t.signup.accountOpen : t.signup.accountPending}
      </p>
      {account && (
        <div className="mx-auto mt-5 w-full max-w-xs rounded-2xl border border-border bg-card p-4">
          <p className="text-2xl font-extrabold tracking-wider tabular-nums">{account}</p>
          {/* Owner rule (30 Dec 2026): the bank's name only as the bank for transfers in. */}
          {session.user.bankName && (
            <p className="mt-1 text-sm text-muted-foreground">
              {t.signup.bankForTransfersIn}: {session.user.bankName}
            </p>
          )}
          <Button
            type="button"
            variant="outline"
            className="mt-3 h-11 w-full rounded-xl font-semibold"
            onClick={() => void copyDetails()}
          >
            {copied ? <Check /> : <Copy />} {copied ? t.signup.copied : t.signup.copy}
          </Button>
        </div>
      )}
      <Button
        type="button"
        onClick={onDone}
        className="mt-8 h-14 w-full rounded-2xl text-base font-bold shadow-glow"
      >
        {t.signup.start} <ArrowRight />
      </Button>
    </div>
  );
}
