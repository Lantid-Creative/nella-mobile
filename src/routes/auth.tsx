import { createFileRoute, Link, useNavigate, useRouter } from "@tanstack/react-router";
import { useEffect, useState, type FormEvent } from "react";
import { ArrowRight, Loader2, LockKeyhole, MessageCircle, Store } from "lucide-react";
import {
  currentUser,
  hasPersonalAccount,
  initSession,
  signIn,
  takeSignedOutReason,
  ApiError,
  type PublicUser,
} from "@/lib/api";
import { launchPath, rememberSide } from "@/lib/account-side";
import { formatPhone, loginPinReady, normalizePhone, signInError } from "@/lib/mobile-ux";
import { forgetAccount, rememberAccount, rememberedAccount } from "@/lib/remembered-account";
import { DigitBoxes, PhoneField } from "@/components/auth-fields";
import { markAction } from "@/lib/diag";
import { useBusyFeedback } from "@/hooks/use-busy-feedback";
import { Button } from "@/components/ui/button";
import { NellaMascot } from "@/components/nella-mascot";
import { SignupFlow } from "@/components/signup-flow";
import { BusinessSignInFlow } from "@/components/business-signin-flow";
import { ForgotPinFlow } from "@/components/forgot-pin-flow";
import { CLOSED_NOTICE_KEY } from "@/lib/account-safety";
import nellaLogoLight from "@/assets/nella-footer-logo.png";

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
  // Set when the account has no PIN yet: the fix is on WhatsApp, so link it.
  const [needsWhatsAppPin, setNeedsWhatsAppPin] = useState(false);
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
  const enter = (user: PublicUser | null) => navigate({ to: launchPath(user), replace: true });
  const slow = useBusyFeedback(busy, "signin");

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
    });
    return () => {
      cancelled = true;
    };
  }, [navigate]);

  const login = async (value: string) => {
    if (busy) return;
    setError("");
    setNeedsWhatsAppPin(false);
    const normalized = normalizePhone(phone);
    if (!normalized) {
      setError("Enter the phone number on your Nella account, e.g. 803 123 4567.");
      return;
    }
    setBusy(true);
    markAction("signin_pin");
    try {
      const res = await signIn(normalized, value);
      rememberAccount(normalized, res.user.fullName, !hasPersonalAccount(res.user));
      void enter(res.user);
    } catch (err) {
      setPin("");
      setError(signInError(err));
      // On a small phone the message would sit below the fold.
      requestAnimationFrame(() =>
        document
          .getElementById("auth-error")
          ?.scrollIntoView({ block: "center", behavior: "smooth" }),
      );
      setNeedsWhatsAppPin(err instanceof ApiError && err.code === "no_pin");
    } finally {
      setBusy(false);
    }
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    // 0803 123 4567, 8031234567 and +234 803 123 4567 are the same line.
    if (!normalizePhone(phone)) {
      setError("Enter the phone number on your Nella account, e.g. 803 123 4567.");
      return;
    }
    if (!/^\d{4}$/.test(pin)) {
      setError("Enter your 4-digit PIN.");
      return;
    }
    await login(pin);
  };

  const notYou = () => {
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
          onDone={(user) => {
            const national = user.phone.replace(/^234/, "0");
            if (/^0\d{10}$/.test(national))
              rememberAccount(national, user.fullName, !hasPersonalAccount(user));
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
          onCancel={() => setMode("signin")}
          onDone={() => void enter(currentUser())}
          onUseSignIn={(number) => {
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
  return (
    <main className="auth-surface flex min-h-dvh flex-col">
      <section className="splash-surface relative overflow-hidden px-6 pb-16 pt-[max(1rem,env(safe-area-inset-top))] text-white">
        <div
          aria-hidden
          className="pointer-events-none absolute -right-16 -top-20 h-64 w-64 rounded-full bg-orb opacity-50 blur-2xl"
        />
        <header className="relative flex h-12 items-center justify-between">
          <img src={nellaLogoLight} alt="Nella" width={697} height={178} className="h-7 w-auto" />
          <a
            href={`${WHATSAPP}?text=${encodeURIComponent("Hi Nella, I need help logging in.")}`}
            target="_blank"
            rel="noreferrer"
            className="flex h-11 items-center gap-1.5 rounded-full bg-white/10 px-3.5 text-xs font-semibold text-white/90 backdrop-blur"
          >
            <MessageCircle className="h-4 w-4" /> Help
          </a>
        </header>
        <div className="relative mt-4 flex items-end gap-3 [@media(max-height:620px)]:hidden">
          <NellaMascot className="h-28 w-28 shrink-0 drop-shadow-[0_14px_30px_rgb(0_0_0/35%)]" />
          <p className="step-enter mb-4 rounded-2xl rounded-bl-md bg-white/12 px-4 py-3 text-sm font-medium leading-relaxed text-white backdrop-blur">
            {known
              ? "Good to see you again 👋 Your chat is right where you left it."
              : "Hi, I'm Nella 👋 Your bank, in a chat. Send money, pay bills and save — just tell me."}
          </p>
        </div>
      </section>

      <section className="relative -mt-9 flex flex-1 flex-col rounded-t-[32px] bg-background px-6 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-7 shadow-[0_-12px_40px_-24px_rgb(0_0_0/45%)]">
        <div className="mx-auto flex w-full max-w-sm flex-1 flex-col">
          <h1 className="text-[26px] font-extrabold leading-tight tracking-tight">
            {known ? `Welcome back${name ? `, ${name}` : ""}` : "Log in to Nella"}
          </h1>
          <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
            {known
              ? "Enter your 4-digit PIN to continue."
              : "Use the phone number and PIN you use with Nella."}
          </p>

          <form onSubmit={submit} className="mt-6 space-y-5" noValidate>
            {known ? (
              <div className="flex items-center gap-3 rounded-2xl border border-border bg-card p-3">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-primary/12 text-base font-extrabold text-primary">
                  {(name ?? "N").charAt(0)}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-bold">{name ?? "Your Nella account"}</p>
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
                  Not you?
                </Button>
              </div>
            ) : (
              <div className="space-y-2">
                <span className="block text-sm font-semibold">Phone number</span>
                <PhoneField
                  value={phone}
                  autoFocus={!phone}
                  onChange={(v) => {
                    setPhone(v);
                    setError("");
                  }}
                />
              </div>
            )}

            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold">PIN</span>
                <button
                  type="button"
                  className="-my-2 -mr-2 h-11 rounded-full px-3 text-xs font-semibold text-primary"
                  onClick={() => setShowPin(!showPin)}
                >
                  {showPin ? "Hide" : "Show"}
                </button>
              </div>
              <DigitBoxes
                label="4-digit PIN"
                length={4}
                secret={!showPin}
                autoFocus={Boolean(known)}
                autoComplete="current-password"
                disabled={busy}
                invalid={Boolean(error) && !pin}
                value={pin}
                onChange={(value) => {
                  setPin(value);
                  setError("");
                  if (!busy && loginPinReady(phone, value)) void login(value);
                }}
              />
              {busy && (
                <p
                  role="status"
                  className="flex items-center justify-center gap-1.5 text-xs text-muted-foreground"
                >
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
                  {slow ? "Still working — your connection is slow." : "Checking your PIN…"}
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
                {known?.business ? (
                  <button
                    type="button"
                    className="flex h-11 items-center rounded-full px-4 text-sm font-bold text-primary"
                    onClick={() => {
                      setError("");
                      setForgot(true);
                      setMode("business");
                    }}
                  >
                    Forgot PIN?
                  </button>
                ) : (
                  <button
                    type="button"
                    className="flex h-11 items-center rounded-full px-4 text-sm font-bold text-primary"
                    onClick={() => {
                      setError("");
                      setNotice("");
                      setMode("forgot");
                    }}
                  >
                    Forgot PIN?
                  </button>
                )}
              </div>
            </div>

            {needsWhatsAppPin && (
              <Button variant="outline" className="h-12 w-full rounded-2xl" asChild>
                <a
                  href={`${WHATSAPP}?text=${encodeURIComponent("Hi Nella, I need to set my PIN.")}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  Set my PIN on WhatsApp
                </a>
              </Button>
            )}
            <Button
              type="submit"
              disabled={busy}
              className="h-14 w-full rounded-2xl text-base font-bold shadow-glow"
            >
              {busy && <Loader2 className="animate-spin" aria-hidden />}
              {busy ? "Logging in…" : "Log in"}
              {!busy && <ArrowRight />}
            </Button>
          </form>

          <div className="mt-7 flex items-center gap-3 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            <span className="h-px flex-1 bg-border" /> New to Nella?{" "}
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
            Open an account — 2 minutes
          </Button>
          <a
            href={`${WHATSAPP}?text=${encodeURIComponent("Hi Nella, I'd like to open an account.")}`}
            target="_blank"
            rel="noreferrer"
            className="mx-auto mt-1 inline-flex h-11 items-center rounded-full px-4 text-sm font-semibold text-muted-foreground"
          >
            or open one on WhatsApp
          </a>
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
            <Store className="text-primary" />I have a business on Nella
          </Button>

          <footer className="mt-auto pt-6 text-center">
            <p className="flex items-center justify-center gap-1.5 text-[11px] font-semibold text-muted-foreground">
              <LockKeyhole className="h-3.5 w-3.5" /> Nella never asks for your PIN in chat
            </p>
            <nav
              aria-label="About Nella"
              className="mt-1 flex items-center justify-center text-xs font-semibold text-muted-foreground"
            >
              <Link to="/privacy" className="flex h-11 items-center px-3">
                Privacy
              </Link>
              <span aria-hidden>·</span>
              <Link to="/terms" className="flex h-11 items-center px-3">
                Terms
              </Link>
              <span aria-hidden>·</span>
              <Link to="/support" className="flex h-11 items-center px-3">
                Help
              </Link>
            </nav>
          </footer>
        </div>
      </section>
    </main>
  );
}
