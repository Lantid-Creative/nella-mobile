import { createFileRoute, Link, useNavigate, useRouter } from "@tanstack/react-router";
import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  ArrowRight,
  LifeBuoy,
  Loader2,
  LockKeyhole,
  MessageCircle,
  RotateCw,
  Store,
} from "lucide-react";
import {
  currentUser,
  hasPersonalAccount,
  initSession,
  takeSignedOutReason,
  ApiError,
  type PublicUser,
} from "@/lib/api";
import {
  SIGNIN_CODE_LENGTH,
  clearSignInHold,
  finishSignInWithCode,
  loadSignInHold,
  saveSignInHold,
  signInWithPin,
} from "@/lib/signin-code";
import { useBackHandler } from "@/hooks/use-back-handler";
import { applyChosenLanguage, resendClock } from "@/lib/auth-phrases";
import { LanguagePicker, useAuthLang } from "@/components/auth-language";
import { openExternal } from "@/lib/open-external";
import { announceSignIn } from "@/lib/app-lock";
import { RESEND_AFTER_SEC, loadSignupProgress } from "@/lib/signup";
import { loadPinResetProgress } from "@/lib/pin-reset-progress";
import { launchPath, rememberSide } from "@/lib/account-side";
import { formatPhone, loginPinReady, normalizePhone, signInError } from "@/lib/mobile-ux";
import { forgetAccount, rememberAccount, rememberedAccount } from "@/lib/remembered-account";
import { DigitBoxes, PhoneField } from "@/components/auth-fields";
import { markAction, markAuthShown, markSignedIn } from "@/lib/diag";
import { useBusyFeedback } from "@/hooks/use-busy-feedback";
import { Button } from "@/components/ui/button";
import { NellaMascot } from "@/components/nella-mascot";
import { SignupFlow } from "@/components/signup-flow";
import { BusinessSignInFlow } from "@/components/business-signin-flow";
import { ForgotPinFlow } from "@/components/forgot-pin-flow";
import { CLOSED_NOTICE_KEY } from "@/lib/account-safety";
import nellaLogoLight from "@/assets/nella-footer-logo.png";

/** Nella's WhatsApp chat: where a sign-in code arrives (opened only to read the code). */
const WHATSAPP = "https://wa.me/2348079574994";

export const Route = createFileRoute("/auth")({
  head: () => ({
    meta: [
      { title: "Nella — Log in" },
      {
        name: "description",
        content:
          "Log in to Nella or open an account — your money companion on WhatsApp and in the app.",
      },
      { property: "og:title", content: "Nella — Log in" },
      {
        property: "og:description",
        content: "Log in to Nella with the phone number and PIN you use on WhatsApp.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: AuthPage,
});

function AuthPage() {
  const navigate = useNavigate();
  // The last account on this phone: greet them and ask only for the PIN.
  const [known, setKnown] = useState(() => rememberedAccount());
  const [phone, setPhone] = useState(() => (known ? formatPhone(known.phone) : ""));
  const [pin, setPin] = useState("");
  const [showPin, setShowPin] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  // Set when the account has no PIN yet: the team sets it, so link Help.
  const [needsPinHelp, setNeedsPinHelp] = useState(false);
  // "Open an account" swaps the log-in form for the step-by-step sign-up on
  // this same page (no extra route to navigate).
  const [mode, setMode] = useState<"signin" | "signup" | "business" | "forgot">("signin");
  // A calm note (not an error): the account-closure request went in, or the
  // PIN was reset and the sign-in needs doing by hand.
  const [notice, setNotice] = useState(() => {
    try {
      const text = sessionStorage.getItem(CLOSED_NOTICE_KEY) ?? "";
      sessionStorage.removeItem(CLOSED_NOTICE_KEY);
      return text;
    } catch {
      return "";
    }
  });
  // "Forgot PIN?" for a business-only sign-in: the business flow, PIN first.
  const [forgot, setForgot] = useState(false);
  // Where a signed-in customer goes: business-only to the business side, the
  // rest to the side they used last.
  // This launch went through sign-in: its chat_ready is not a cold start (diag.ts).
  useEffect(() => markAuthShown(), []);
  const enter = (user: PublicUser | null) => {
    markSignedIn();
    // The one-time app-lock offer listens for this (components/app-lock.tsx).
    announceSignIn();
    return navigate({ to: launchPath(user), replace: true });
  };
  const slow = useBusyFeedback(busy, "signin");
  // English, Pidgin, Hausa, Yoruba or Igbo, chosen before signing in.
  const { lang, setLang, t } = useAuthLang(known?.phone);
  // A new phone for this account: the server holds the sign-in until the
  // 6-digit WhatsApp code is typed (src/lib/signin-code.ts). The PIN stays in
  // memory only, for "Send the code again"; the hold token is kept for the
  // code's 10 minutes so a reload or a trip to WhatsApp returns to this step.
  const [challenge, setChallenge] = useState<{
    loginToken: string;
    channel: "whatsapp" | "sms";
    /** The server sent nothing new: the code already sent still works. */
    reused?: boolean;
  } | null>(null);
  const heldPin = useRef("");
  // "Send the code again" after a reload: the next PIN asks for a NEW code
  // (app-auth-6); without it the server hands back the old one.
  const wantResend = useRef(false);
  const phoneNow = useRef(phone);
  phoneNow.current = phone;
  const firstPhone = useRef(phone);
  const [code, setCode] = useState("");
  const [resendAt, setResendAt] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!challenge) return;
    const id = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(id);
  }, [challenge]);
  const resendIn = Math.max(0, Math.ceil((resendAt - now) / 1000));
  const problem = (err: unknown) => {
    if (err instanceof ApiError && err.code === "no_pin") return t.login.noPin;
    if (lang === "en") return signInError(err);
    if (!(err instanceof ApiError)) return t.common.offline;
    return err.code === "invalid_credentials" ? t.login.wrongCredentials : signInError(err);
  };
  const signedIn = (normalized: string, user: PublicUser) => {
    heldPin.current = "";
    void clearSignInHold();
    rememberAccount(normalized, user.fullName, !hasPersonalAccount(user));
    // A language picked on this screen becomes the account's language.
    void applyChosenLanguage(user.phone);
    void enter(user);
  };

  // The chat is where a PIN leads: fetch its code while they type, so the
  // fourth digit opens it without a wait.
  const router = useRouter();
  useEffect(() => {
    const id = window.setTimeout(() => {
      void router.preloadRoute({ to: "/chat" }).catch(() => undefined);
    }, 300);
    return () => window.clearTimeout(id);
  }, [router]);

  useEffect(() => {
    let cancelled = false;
    void initSession().then(() => {
      if (cancelled) return;
      if (currentUser()) {
        void navigate({ to: launchPath(currentUser()), replace: true });
        return;
      }
      // Sent here because the session ran out: say so once.
      const reason = takeSignedOutReason();
      if (reason) setError(reason);
      // A code step left for WhatsApp (or closed by the phone) inside the
      // code's lifetime carries on, so no second code is asked for.
      void loadSignInHold().then((hold) => {
        if (cancelled) return;
        if (!hold) {
          // A sign-up left half-way (for WhatsApp or an SMS code, or closed by
          // the phone) opens straight in sign-up mode (app-auth-7); SignupFlow
          // picks up the saved step. Not when another number was typed here.
          // A forgot-PIN reset left the same way comes back first (app-auth-5).
          const typedOther = (number: string) =>
            phoneNow.current !== firstPhone.current && normalizePhone(phoneNow.current) !== number;
          void loadPinResetProgress().then((reset) => {
            if (cancelled) return;
            if (reset) {
              if (!typedOther(reset.phone)) setMode((m) => (m === "signin" ? "forgot" : m));
              return;
            }
            void loadSignupProgress().then((saved) => {
              if (cancelled || !saved || saved.step === "phone" || typedOther(saved.phone)) return;
              setMode((m) => (m === "signin" ? "signup" : m));
            });
          });
          return;
        }
        const shown = rememberedAccount();
        if (shown && normalizePhone(shown.phone) !== hold.phone) return;
        // Another number typed meanwhile: leave them to it.
        const typed = phoneNow.current;
        if (typed && normalizePhone(typed) !== hold.phone) return;
        setPhone(formatPhone(hold.phone));
        setCode("");
        // The 60 s wait carries over a reload (app-auth-6).
        setResendAt(hold.resendAt ?? 0);
        setNow(Date.now());
        setChallenge({ loginToken: hold.loginToken, channel: hold.channel });
      });
    });
    return () => {
      cancelled = true;
    };
  }, [navigate]);

  const login = async (value: string, resend = false) => {
    if (busy) return;
    setError("");
    setNeedsPinHelp(false);
    const normalized = normalizePhone(phone);
    if (!normalized) {
      setError(t.common.phoneNeeded);
      return;
    }
    setBusy(true);
    markAction("signin_pin");
    // Used up by this login, whatever its answer.
    const fresh = resend || wantResend.current;
    wantResend.current = false;
    try {
      const res = await signInWithPin(normalized, value, { resend: fresh });
      if (res.step === "code") {
        // Right PIN, new phone: the code step.
        heldPin.current = value;
        setPin("");
        setCode("");
        // A reused code was sent a while ago: "Send the code again" is there at once.
        const nextResend = res.reused && !fresh ? 0 : Date.now() + RESEND_AFTER_SEC * 1000;
        setResendAt(nextResend);
        setNow(Date.now());
        setNotice("");
        setChallenge({ loginToken: res.loginToken, channel: res.channel, reused: res.reused });
        void saveSignInHold({
          phone: normalized,
          loginToken: res.loginToken,
          expiresAt: Date.now() + res.expiresIn * 1000,
          channel: res.channel,
          resendAt: nextResend,
        });
        return;
      }
      signedIn(normalized, res.user);
    } catch (err) {
      setPin("");
      setError(problem(err));
      // On a small phone the message would sit below the fold.
      requestAnimationFrame(() =>
        document
          .getElementById("auth-error")
          ?.scrollIntoView({ block: "center", behavior: "smooth" }),
      );
      setNeedsPinHelp(err instanceof ApiError && err.code === "no_pin");
    } finally {
      setBusy(false);
    }
  };

  const checkCode = async (value: string) => {
    if (busy || !challenge) return;
    const normalized = normalizePhone(phone);
    if (!normalized) return;
    setBusy(true);
    setError("");
    markAction("signin_code");
    try {
      const res = await finishSignInWithCode(challenge.loginToken, value);
      signedIn(normalized, res.user);
    } catch (err) {
      setCode("");
      setError(problem(err));
      // Out of time or tries: back to the PIN, which sends a new code.
      // `code_tries` (app-auth-10): the 5th wrong code, not an expired one.
      if (err instanceof ApiError && (err.code === "code_expired" || err.code === "code_tries"))
        leaveCodeStep(true);
    } finally {
      setBusy(false);
    }
  };

  /**
   * Back to the PIN. The hold stays on the phone unless the code is `spent`
   * (expired, out of tries, another account): reopening the app within its
   * 10 minutes then returns to the code step without a new code.
   */
  const leaveCodeStep = (spent = false) => {
    heldPin.current = "";
    setChallenge(null);
    setCode("");
    if (spent) void clearSignInHold();
  };

  // Android back on the code step: back to the PIN, never out of the app.
  useBackHandler(Boolean(challenge) && mode === "signin", () => {
    if (busy) return;
    setError("");
    leaveCodeStep();
  });

  /** "Send the code again": needs the PIN, which is never kept across a reload. */
  const resendCode = () => {
    if (heldPin.current) {
      void login(heldPin.current, true);
      return;
    }
    setError("");
    leaveCodeStep(true);
    wantResend.current = true;
    setNotice(t.login.pinForNewCode);
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (challenge) {
      if (code.length === SIGNIN_CODE_LENGTH) await checkCode(code);
      else setError(t.common.codeNeeded);
      return;
    }
    // 0803 123 4567, 8031234567 and +234 803 123 4567 are the same line.
    if (!normalizePhone(phone)) {
      setError(t.common.phoneNeeded);
      return;
    }
    if (!/^\d{4}$/.test(pin)) {
      setError(t.login.pinNeeded);
      return;
    }
    await login(pin);
  };

  const notYou = () => {
    leaveCodeStep(true);
    wantResend.current = false;
    forgetAccount();
    setKnown(null);
    setPhone("");
    setPin("");
    setError("");
  };

  if (mode === "business") {
    return (
      <main className="auth-surface flex min-h-dvh flex-col">
        <BusinessSignInFlow
          initialPhone={
            known ? (forgot || known.business ? known.phone : "") : (normalizePhone(phone) ?? "")
          }
          forgot={forgot}
          onCancel={() => {
            setForgot(false);
            setMode("signin");
          }}
          onDone={(user) => {
            const national = user.phone.replace(/^234/, "0");
            if (/^0\d{10}$/.test(national)) rememberAccount(national, user.fullName, true);
            rememberSide(user.phone, "business");
            announceSignIn();
            void navigate({ to: "/business", replace: true });
          }}
          onUseSignIn={(number) => {
            setForgot(false);
            if (number && (!known || known.phone !== number)) {
              forgetAccount();
              setKnown(null);
            }
            setPhone(formatPhone(number));
            setPin("");
            setError("");
            setMode("signin");
          }}
          onSignup={() => {
            setForgot(false);
            setError("");
            setMode("signup");
          }}
        />
      </main>
    );
  }

  if (mode === "forgot") {
    return (
      <main className="auth-surface flex min-h-dvh flex-col">
        <ForgotPinFlow
          initialPhone={known ? known.phone : (normalizePhone(phone) ?? "")}
          onCancel={() => setMode("signin")}
          lang={lang}
          onLang={setLang}
          onDone={(user) => {
            if (!user) return setMode("signin");
            const national = user.phone.replace(/^234/, "0");
            if (/^0\d{10}$/.test(national))
              rememberAccount(national, user.fullName, !hasPersonalAccount(user));
            void applyChosenLanguage(user.phone);
            void enter(user);
          }}
          onUseSignIn={(number, text) => {
            if (number && known && normalizePhone(known.phone) !== number) {
              forgetAccount();
              setKnown(null);
            }
            setPhone(formatPhone(number));
            setPin("");
            setError("");
            setNotice(text);
            setMode("signin");
          }}
          onBusiness={() => {
            setError("");
            setForgot(true);
            setMode("business");
          }}
        />
      </main>
    );
  }

  if (mode === "signup") {
    return (
      <main className="auth-surface flex min-h-dvh flex-col">
        <SignupFlow
          lang={lang}
          onLang={setLang}
          onCancel={() => setMode("signin")}
          onDone={() => void enter(currentUser())}
          onUseSignIn={(number) => {
            // "" (account_on_other_number): the account is on another number,
            // so the phone field opens empty, even over a remembered account.
            if (!number) setKnown(null);
            setPhone(formatPhone(number));
            setPin("");
            setError("");
            setMode("signin");
          }}
        />
      </main>
    );
  }

  const name = known?.firstName;
  // Where the code went: WhatsApp, unless the server says it went by SMS.
  const newPhoneSay = challenge?.reused
    ? t.login.codeStillWorks
    : challenge?.channel === "sms"
      ? t.login.newPhoneSaySms
      : t.login.newPhoneSay;
  return (
    <main className="auth-surface flex min-h-dvh flex-col">
      <section className="splash-surface relative overflow-hidden px-6 pb-16 pt-[max(1rem,env(safe-area-inset-top))] text-white">
        <div
          aria-hidden
          className="pointer-events-none absolute -right-16 -top-20 h-64 w-64 rounded-full bg-orb opacity-50 blur-2xl"
        />
        <header className="relative flex h-12 items-center justify-between">
          <img
            src={nellaLogoLight}
            alt="Nella"
            width={697}
            height={178}
            className="h-7 w-auto shrink-0"
          />
          {/* Yoruba and Igbo labels are long: the pills shrink instead of running off a 360 px screen. */}
          <div className="ml-2 flex min-w-0 items-center gap-2">
            <LanguagePicker
              lang={lang}
              onChange={setLang}
              label={t.common.language}
              className="min-w-0 shrink"
            />
            {/* The in-app Help page: someone using the app is never sent to WhatsApp for help. */}
            {/* Under 380 px the word gives way to the icon (still read aloud), so
                neither pill is cut to "Engli…" / "He…" on a 360 px phone. */}
            <Link
              to="/support"
              className="flex h-11 shrink-0 items-center gap-1.5 rounded-full bg-white/10 px-3.5 text-xs font-semibold text-white/90 backdrop-blur"
            >
              <LifeBuoy className="h-4 w-4 shrink-0" />{" "}
              <span className="max-[379px]:sr-only">{t.login.help}</span>
            </Link>
          </div>
        </header>
        <div className="relative mt-4 flex items-end gap-3 [@media(max-height:620px)]:hidden">
          <NellaMascot className="h-28 w-28 shrink-0 drop-shadow-[0_14px_30px_rgb(0_0_0/35%)]" />
          <p className="step-enter mb-4 rounded-2xl rounded-bl-md bg-white/12 px-4 py-3 text-sm font-medium leading-relaxed text-white backdrop-blur">
            {challenge ? newPhoneSay : known ? t.login.bubbleKnown : t.login.bubbleNew}
          </p>
        </div>
      </section>

      <section className="relative -mt-9 flex flex-1 flex-col rounded-t-[32px] bg-background px-6 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-7 shadow-[0_-12px_40px_-24px_rgb(0_0_0/45%)]">
        <div className="mx-auto flex w-full max-w-sm flex-1 flex-col">
          <h1 className="text-[26px] font-extrabold leading-tight tracking-tight">
            {challenge
              ? t.login.newPhoneTitle
              : known
                ? t.login.welcomeBack(name ?? null)
                : t.login.title}
          </h1>
          <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
            {challenge
              ? challenge.reused
                ? newPhoneSay
                : `${newPhoneSay} ${t.common.codeExpires}`
              : known
                ? t.login.subKnown
                : t.login.subNew}
          </p>

          <form onSubmit={submit} className="mt-6 space-y-5" noValidate>
            {known ? (
              <div className="flex items-center gap-3 rounded-2xl border border-border bg-card p-3">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-primary/12 text-base font-extrabold text-primary">
                  {(name ?? "N").charAt(0)}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-bold">{name ?? "Nella"}</p>
                  <p className="text-sm tabular-nums text-muted-foreground">
                    +234 {formatPhone(known.phone)}
                  </p>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  className="h-11 shrink-0 rounded-full px-3 text-sm font-semibold text-primary"
                  onClick={notYou}
                  disabled={busy}
                >
                  {t.login.notYou}
                </Button>
              </div>
            ) : challenge ? (
              <p className="rounded-2xl border border-border bg-card p-3 text-sm font-semibold tabular-nums">
                +234 {formatPhone(phone)}
              </p>
            ) : (
              <div className="space-y-2">
                <span className="block text-sm font-semibold">{t.login.phone}</span>
                <PhoneField
                  value={phone}
                  autoFocus={!phone}
                  label={t.login.phone}
                  onChange={(v) => {
                    setPhone(v);
                    setError("");
                  }}
                />
              </div>
            )}

            {challenge ? (
              // New phone for this account: the 6-digit code from WhatsApp.
              <div className="space-y-2.5">
                <span className="block text-sm font-semibold">{t.common.codeAsk}</span>
                <DigitBoxes
                  key="signin-code"
                  label={t.common.codeAsk}
                  length={SIGNIN_CODE_LENGTH}
                  autoComplete="one-time-code"
                  disabled={busy}
                  keepFocus
                  invalid={Boolean(error) && !code}
                  value={code}
                  onChange={(value) => {
                    setCode(value);
                    setError("");
                    if (!busy && value.length === SIGNIN_CODE_LENGTH) void checkCode(value);
                  }}
                />
                {busy && (
                  <p
                    role="status"
                    className="flex items-center justify-center gap-1.5 text-xs text-muted-foreground"
                  >
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
                    {slow ? t.login.slow : t.login.signingIn}
                  </p>
                )}
                {error && (
                  <p
                    id="auth-error"
                    role="alert"
                    className="step-enter rounded-2xl bg-destructive/10 p-3 text-sm leading-relaxed text-destructive"
                  >
                    {error}
                  </p>
                )}
                {challenge.channel !== "sms" && (
                  <Button
                    type="button"
                    variant="outline"
                    className="h-12 w-full rounded-2xl text-[15px] font-bold"
                    onClick={() => void openExternal(WHATSAPP)}
                  >
                    <MessageCircle className="text-primary" /> {t.common.openWhatsApp}
                  </Button>
                )}
                <div className="flex flex-wrap items-center justify-between gap-x-2 text-sm">
                  <button
                    type="button"
                    className="-ml-2 flex min-h-11 items-center rounded-full px-2 font-semibold text-muted-foreground"
                    onClick={() => {
                      setError("");
                      leaveCodeStep();
                    }}
                    disabled={busy}
                  >
                    {t.common.back}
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
                      onClick={resendCode}
                      disabled={busy}
                    >
                      <RotateCw className="h-4 w-4" /> {t.common.resend}
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold">PIN</span>
                  <button
                    type="button"
                    className="-my-2 -mr-2 h-11 rounded-full px-3 text-xs font-semibold text-primary"
                    onClick={() => setShowPin(!showPin)}
                  >
                    {showPin ? t.login.hide : t.login.show}
                  </button>
                </div>
                <DigitBoxes
                  key="signin-pin"
                  label={t.common.pinLabel}
                  length={4}
                  secret={!showPin}
                  autoFocus={Boolean(known)}
                  // "off": the phone's password manager must never offer to save a banking PIN.
                  autoComplete="off"
                  disabled={busy}
                  keepFocus
                  invalid={Boolean(error) && !pin}
                  value={pin}
                  onChange={(value) => {
                    setPin(value);
                    setError("");
                    if (busy) return;
                    if (loginPinReady(phone, value)) void login(value);
                    // Four digits with no usable number used to do nothing at all.
                    else if (value.length === 4 && !normalizePhone(phone))
                      setError(t.common.phoneNeeded);
                  }}
                />
                {busy && (
                  <p
                    role="status"
                    className="flex items-center justify-center gap-1.5 text-xs text-muted-foreground"
                  >
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
                    {slow ? t.login.slow : t.login.checkingPin}
                  </p>
                )}
                {notice && !error && (
                  <p
                    role="status"
                    className="step-enter rounded-2xl bg-primary/10 p-3 text-sm leading-relaxed text-foreground"
                  >
                    {notice}
                  </p>
                )}
                {error && (
                  <p
                    id="auth-error"
                    role="alert"
                    className="step-enter rounded-2xl bg-destructive/10 p-3 text-sm leading-relaxed text-destructive"
                  >
                    {error}
                  </p>
                )}
                <div className="flex justify-center">
                  <button
                    type="button"
                    className="flex h-11 items-center rounded-full px-4 text-sm font-bold text-primary"
                    onClick={() => {
                      setError("");
                      if (known?.business) {
                        setForgot(true);
                        setMode("business");
                      } else {
                        setNotice("");
                        setMode("forgot");
                      }
                    }}
                  >
                    {t.login.forgot}
                  </button>
                </div>
              </div>
            )}

            {needsPinHelp && !challenge && (
              <Button variant="outline" className="h-12 w-full rounded-2xl" asChild>
                <Link to="/support">{t.login.getHelp}</Link>
              </Button>
            )}
            <Button
              type="submit"
              disabled={busy}
              className="h-14 w-full rounded-2xl text-base font-bold shadow-glow"
            >
              {busy && <Loader2 className="animate-spin" aria-hidden />}
              {busy ? t.login.loggingIn : challenge ? t.common.confirm : t.login.logIn}
              {!busy && <ArrowRight />}
            </Button>
          </form>

          {!challenge && (
            <>
              <div className="mt-7 flex items-center gap-3 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                <span className="h-px flex-1 bg-border" /> {t.login.newHere}{" "}
                <span className="h-px flex-1 bg-border" />
              </div>
              <Button
                type="button"
                variant="outline"
                className="mt-4 h-13 w-full rounded-2xl text-base font-bold text-primary"
                onClick={() => {
                  setError("");
                  setMode("signup");
                }}
              >
                {t.login.openAccount}
              </Button>
              <p className="mt-1.5 text-center text-xs text-muted-foreground">{t.login.openHint}</p>
              <Button
                type="button"
                variant="secondary"
                className="mt-3 h-13 w-full rounded-2xl text-[15px] font-bold"
                onClick={() => {
                  setError("");
                  setForgot(false);
                  setMode("business");
                }}
              >
                <Store className="text-primary" />
                {t.login.business}
              </Button>
            </>
          )}

          <footer className="mt-auto pt-6 text-center">
            <p className="flex items-center justify-center gap-1.5 text-xs font-semibold text-muted-foreground">
              <LockKeyhole className="h-3.5 w-3.5" /> {t.common.neverAsksPin}
            </p>
            <nav
              aria-label="About Nella"
              className="mt-1 flex items-center justify-center text-xs font-semibold text-muted-foreground"
            >
              <Link to="/privacy" className="flex h-11 items-center px-3">
                {t.login.privacy}
              </Link>
              <span aria-hidden>·</span>
              <Link to="/terms" className="flex h-11 items-center px-3">
                {t.login.terms}
              </Link>
              <span aria-hidden>·</span>
              <Link to="/support" className="flex h-11 items-center px-3">
                {t.login.help}
              </Link>
            </nav>
          </footer>
        </div>
      </section>
    </main>
  );
}
