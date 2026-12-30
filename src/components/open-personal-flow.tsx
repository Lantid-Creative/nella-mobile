// "Open a personal account" from a business-only sign-in (27 Dec 2026).
//
// The sign-up's own questions (NIN, date of birth, BVN, address, an optional
// referral code), with the current app PIN first. The server opens the
// account exactly as a new customer's and, from its answer on, this sign-in is
// a personal one: no second log in. The PIN, NIN and BVN stay in this
// component's memory until the answer.
import { useState, type FormEvent } from "react";
import { ArrowLeft, ArrowRight, Check, LockKeyhole } from "lucide-react";
import { me, type PublicUser } from "@/lib/api";
import {
  openPersonalAccount,
  openPersonalProblem,
  type OpenPersonalStep,
} from "@/lib/business-signin";
import {
  SIGNUP_WELCOME_KEY,
  cleanAddress,
  cleanReferral,
  dobProblem,
  elevenDigits,
  weakPinMessage,
  weakPinReason,
} from "@/lib/signup";
import { Button } from "@/components/ui/button";
import { NellaMascot } from "@/components/nella-mascot";
import { AUTH_INPUT, DigitBoxes, DobFields } from "@/components/auth-fields";
import { ElevenDigits } from "@/components/signup-flow";
import { useBackHandler } from "@/hooks/use-back-handler";
import { cn } from "@/lib/utils";

const MAIN: OpenPersonalStep[] = ["pin", "nin", "dob", "bvn", "address", "referral"];

const COPY: Record<OpenPersonalStep, { say: string; ask: string; why?: string; cta: string }> = {
  pin: {
    say: "Let's open your personal Nella account 🙌 It takes about two minutes.",
    ask: "Enter your Nella PIN",
    why: "The 4-digit PIN you use to open your business. It stays your PIN for both sides.",
    cta: "Continue",
  },
  nin: {
    say: "Thanks! Now the details the bank needs.",
    ask: "What's your NIN?",
    why: "The bank needs your NIN to open any account in Nigeria. It also fills in your name.",
    cta: "Continue",
  },
  dob: {
    say: "Next, a quick one.",
    ask: "When were you born?",
    why: "It has to match your BVN record. You need to be 18 or older.",
    cta: "Continue",
  },
  bvn: {
    say: "Almost there 🙌",
    ask: "What's your BVN?",
    why: "Dial *565*0# on the line you registered it with if you don't have it handy. Nella never uses your BVN to move money.",
    cta: "Continue",
  },
  address: {
    say: "Great. Where should the bank reach you?",
    ask: "What's your home address?",
    why: "House number, street and town is enough.",
    cta: "Continue",
  },
  referral: {
    say: "Last thing, I promise!",
    ask: "Did a friend invite you?",
    why: "Enter their referral code, or skip.",
    cta: "Open my account",
  },
  newPin: {
    say: "One more thing before I open it 🔐",
    ask: "Choose a new PIN",
    why: "You'll use it to log in and approve payments, on both sides. Avoid 1234, 0000 or your birth year.",
    cta: "Continue",
  },
  newPinConfirm: {
    say: "One more time, just to be sure.",
    ask: "Confirm your new PIN",
    cta: "Open my account",
  },
};

export function OpenPersonalFlow({
  onCancel,
  onDone,
  thenBank = false,
}: {
  onCancel: () => void;
  /** Opened for the business bank account: done goes back to it, and says so. */
  thenBank?: boolean;
  /** The account is open and the session is personal: go to the chat. */
  onDone: (user: PublicUser) => void;
}) {
  const [step, setStep] = useState<OpenPersonalStep>("pin");
  const [pin, setPin] = useState("");
  const [nin, setNin] = useState("");
  const [dob, setDob] = useState("");
  const [bvn, setBvn] = useState("");
  const [address, setAddress] = useState("");
  const [referral, setReferral] = useState("");
  const [newPin, setNewPin] = useState("");
  const [newPinConfirm, setNewPinConfirm] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [opened, setOpened] = useState<PublicUser | null>(null);
  // The server sent us back to fix one answer (a wrong PIN, a NIN it could
  // not match): once fixed, open the account at once instead of walking
  // every later step again.
  const [fixing, setFixing] = useState(false);

  const go = (next: OpenPersonalStep) => {
    setError("");
    setStep(next);
  };
  const back = () => {
    if (busy) return;
    if (opened) {
      onDone(opened);
      return;
    }
    if (step === "newPin") return go("referral");
    if (step === "newPinConfirm") {
      setNewPinConfirm("");
      return go("newPin");
    }
    const i = MAIN.indexOf(step);
    if (i <= 0) onCancel();
    else go(MAIN[i - 1]!);
  };
  useBackHandler(true, back);

  const finish = async (withReferral: string, chosenPin = newPin, currentPin = pin) => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const user = await openPersonalAccount({
        pin: currentPin,
        nin,
        dob,
        bvn,
        address: cleanAddress(address) ?? address,
        ...(withReferral ? { referral: withReferral } : {}),
        ...(chosenPin ? { newPin: chosenPin } : {}),
      });
      setPin("");
      setNewPin("");
      setNewPinConfirm("");
      setNin("");
      setBvn("");
      try {
        sessionStorage.setItem(
          SIGNUP_WELCOME_KEY,
          JSON.stringify({ name: user.fullName?.split(/\s+/)[0] ?? null, at: Date.now() }),
        );
      } catch {
        /* the chat just won't say the special hello */
      }
      setOpened(user);
    } catch (err) {
      const p = openPersonalProblem(err);
      if (p.alreadyPersonal) {
        // Opened already (in the WhatsApp chat, say): straight to it.
        const fresh = await me().catch(() => null);
        if (fresh?.hasPersonal) onDone(fresh);
        else setError(p.message);
        return;
      }
      if (p.step) {
        if (p.step === "pin") setPin("");
        if (p.step === "newPin") {
          setNewPin("");
          setNewPinConfirm("");
        }
        setStep(p.step);
        setFixing(p.step !== "newPin");
      }
      setError(p.message);
    } finally {
      setBusy(false);
    }
  };

  /** On to `next`, or, when fixing an answer the server refused, open the account now. */
  const advance = (next: OpenPersonalStep, currentPin = pin) => {
    if (!fixing) return go(next);
    setFixing(false);
    if (!newPin && weakPinReason(currentPin, dob)) go("newPin");
    else void finish(cleanReferral(referral) ?? "", newPin, currentPin);
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setError("");
    switch (step) {
      case "pin":
        if (/^\d{4}$/.test(pin)) advance("nin");
        else setError("Enter your 4-digit PIN.");
        return;
      case "nin":
        if (elevenDigits(nin)) advance("dob");
        else setError("Your NIN is 11 digits. You'll find it on your NIN slip or in the NIMC app.");
        return;
      case "dob": {
        const problem = dobProblem(dob);
        if (problem) setError(problem);
        else advance("bvn");
        return;
      }
      case "bvn":
        if (elevenDigits(bvn)) advance("address");
        else setError("Your BVN is 11 digits. Dial *565*0# on the line you registered it with.");
        return;
      case "address":
        if (cleanAddress(address)) advance("referral");
        else setError("Add a little more — house number, street and town.");
        return;
      case "referral": {
        const value = cleanReferral(referral);
        if (value === null) setError("Referral codes are 3 to 20 letters or digits.");
        // A PIN the bank's rules call weak is replaced before the account opens.
        else if (!newPin && weakPinReason(pin, dob)) {
          setError("");
          setStep("newPin");
        } else void finish(value ?? "");
        return;
      }
      case "newPin": {
        const weak = weakPinReason(newPin, dob);
        if (weak) {
          setError(weakPinMessage(weak));
          setNewPin("");
        } else go("newPinConfirm");
        return;
      }
      case "newPinConfirm":
        if (newPinConfirm === newPin) void finish(cleanReferral(referral) ?? "", newPin);
        else {
          setNewPinConfirm("");
          setError("Those two PINs don't match. Type the same 4 digits again.");
        }
        return;
    }
  };

  if (opened) {
    return (
      <div className="step-enter mx-auto flex min-h-dvh w-full max-w-sm flex-col justify-center bg-background px-6 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-[max(1.5rem,env(safe-area-inset-top))] text-center">
        <NellaMascot className="mx-auto h-28 w-28" />
        <div className="mx-auto mt-2 flex h-12 w-12 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-glow">
          <Check className="h-6 w-6" />
        </div>
        <h1 className="mt-5 text-[26px] font-extrabold leading-tight">
          Your personal account is open
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
          {thenBank
            ? "Next, the business bank account — it picks up where you left off."
            : opened.accountNumber
              ? "Share these details to receive money. Your business is always one tap away under “Switch account” in your profile."
              : "Your account number is being set up — I'll tell you in the chat the moment it's ready. Your business is always one tap away under “Switch account” in your profile."}
        </p>
        {opened.accountNumber ? (
          <div className="mx-auto mt-5 w-full max-w-xs rounded-2xl border border-border bg-card p-4">
            <p className="text-2xl font-extrabold tracking-wider tabular-nums">
              {opened.accountNumber}
            </p>
            <p className="mt-1 text-sm text-muted-foreground">{opened.bankName}</p>
          </div>
        ) : null}
        <Button
          type="button"
          onClick={() => onDone(opened)}
          className="mt-8 h-14 w-full rounded-2xl text-base font-bold shadow-glow"
        >
          {thenBank ? "Continue to the business account" : "Go to my personal account"}{" "}
          <ArrowRight />
        </Button>
      </div>
    );
  }

  const copy = COPY[step];
  const position =
    step === "newPin" || step === "newPinConfirm" ? MAIN.length : MAIN.indexOf(step) + 1;
  const ready = (() => {
    switch (step) {
      case "pin":
        return pin.length === 4;
      case "nin":
        return nin.length === 11;
      case "dob":
        return Boolean(dob);
      case "bvn":
        return bvn.length === 11;
      case "address":
        return address.trim().length >= 10;
      case "referral":
        return true;
      case "newPin":
        return newPin.length === 4;
      case "newPinConfirm":
        return newPinConfirm.length === 4;
    }
  })();

  return (
    <div className="flex min-h-dvh flex-col bg-background">
      <header className="splash-surface px-4 pb-4 pt-[max(0.75rem,env(safe-area-inset-top))] text-white">
        <div className="mx-auto flex h-12 w-full max-w-sm items-center justify-between">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={step === "pin" ? "Back to your business" : "Back"}
            className="h-11 w-11 rounded-full text-white hover:bg-white/10 hover:text-white"
            onClick={back}
            disabled={busy}
          >
            <ArrowLeft className="size-5!" />
          </Button>
          <span className="text-sm font-bold">Open a personal account</span>
          <span className="w-11" />
        </div>
        <div className="mx-auto mt-2 w-full max-w-sm px-2">
          <div className="flex items-baseline justify-end text-xs font-semibold">
            <span className="tabular-nums text-white/60">
              Step {position} of {MAIN.length}
            </span>
          </div>
          <div
            className="mt-2 flex gap-1.5"
            role="progressbar"
            aria-label="Progress"
            aria-valuemin={1}
            aria-valuemax={MAIN.length}
            aria-valuenow={position}
          >
            {MAIN.map((s, i) => (
              <span
                key={s}
                className={`h-1.5 flex-1 rounded-full transition-colors duration-300 ${i < position ? "bg-white" : "bg-white/15"}`}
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
        aria-labelledby="open-personal-question"
      >
        <div className="flex items-end gap-3">
          <NellaMascot small className="h-11 w-11" />
          <p className="rounded-2xl rounded-bl-md bg-secondary px-4 py-2.5 text-sm font-medium leading-relaxed text-secondary-foreground">
            {copy.say}
          </p>
        </div>
        <h1
          id="open-personal-question"
          className="mt-5 text-[26px] font-extrabold leading-tight tracking-tight"
        >
          {copy.ask}
        </h1>
        {copy.why ? (
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{copy.why}</p>
        ) : null}

        <div className="mt-6">
          {step === "pin" && (
            <DigitBoxes
              label="Your 4-digit PIN"
              length={4}
              secret
              autoComplete="current-password"
              disabled={busy}
              value={pin}
              invalid={Boolean(error) && !pin}
              onChange={(v) => {
                setPin(v);
                setError("");
                if (v.length === 4) advance("nin", v);
              }}
            />
          )}
          {step === "nin" && (
            <ElevenDigits label="NIN" value={nin} onChange={(v) => (setNin(v), setError(""))} />
          )}
          {step === "dob" && (
            <DobFields
              value={dob}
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
              aria-label="Home address"
              className={cn(
                AUTH_INPUT,
                "h-28 resize-none py-3 text-base font-medium leading-relaxed",
              )}
              autoComplete="street-address"
              autoCapitalize="words"
              autoFocus
              maxLength={200}
              placeholder="House number, street and town"
              value={address}
              onChange={(e) => {
                setAddress(e.target.value);
                setError("");
              }}
            />
          )}
          {step === "referral" && (
            <input
              aria-label="Referral code (optional)"
              className={cn(AUTH_INPUT, "uppercase tracking-widest")}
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
          {step === "newPin" && (
            <DigitBoxes
              label="New 4-digit PIN"
              length={4}
              secret
              value={newPin}
              invalid={Boolean(error) && !newPin}
              onChange={(v) => {
                setNewPin(v);
                setError("");
                if (v.length === 4) {
                  const weak = weakPinReason(v, dob);
                  if (weak) {
                    setError(weakPinMessage(weak));
                    setNewPin("");
                  } else go("newPinConfirm");
                }
              }}
            />
          )}
          {step === "newPinConfirm" && (
            <DigitBoxes
              label="Confirm your new PIN"
              length={4}
              secret
              disabled={busy}
              value={newPinConfirm}
              invalid={Boolean(error) && !newPinConfirm}
              onChange={(v) => {
                setNewPinConfirm(v);
                setError("");
                if (v.length === 4) {
                  if (v === newPin) void finish(cleanReferral(referral) ?? "", v);
                  else {
                    setNewPinConfirm("");
                    setError("Those two PINs don't match. Type the same 4 digits again.");
                  }
                }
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
          </div>
        )}

        <div className="mt-auto pt-6">
          {step === "pin" || step === "newPin" || step === "newPinConfirm" ? (
            <p className="flex items-center justify-center gap-1.5 text-xs font-semibold text-muted-foreground">
              <LockKeyhole className="h-3.5 w-3.5" />
              {busy ? "Opening your account…" : "Nella never asks for your PIN in chat"}
            </p>
          ) : (
            <Button
              type="submit"
              disabled={busy || !ready}
              className="h-14 w-full rounded-2xl text-base font-bold shadow-glow"
            >
              {busy ? "Opening your account…" : copy.cta}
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
                if (!newPin && weakPinReason(pin, dob)) setStep("newPin");
                else void finish("");
              }}
            >
              Skip — I don't have one
            </Button>
          )}
        </div>
      </form>
    </div>
  );
}
