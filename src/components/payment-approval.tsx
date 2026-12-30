import { useEffect, useRef, useState, type FormEvent } from "react";
import { DigitBoxes } from "@/components/auth-fields";
import { Loader2, LockKeyhole, RotateCcw, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  SheetGrabber,
} from "@/components/ui/dialog";
import { BiometricIcon } from "@/components/chat/biometric-icon";
import { naira } from "@/lib/chat-store";
import { countdownLabel } from "@/lib/chat-ux";
import type { ReceiptPreview } from "@/lib/app-provisions";
import { biometricLabel, type BiometricKind } from "@/lib/biometric-approval";
import { UNKNOWN_MESSAGE, type PaymentOutcome } from "@/lib/payment-reconcile";
import { markAction, markScreen } from "@/lib/diag";
import { useBusyFeedback } from "@/hooks/use-busy-feedback";

const DETAIL_ROWS = [
  "Recipient account",
  "Recipient phone",
  "Phone number",
  "Meter number",
  "Smartcard number",
  "Customer number",
  "Recipient",
  "Account name",
  "Bank",
  "Provider",
  "Plan / package",
  "Item",
  "Address",
  "Narration",
  "When",
  "Repeats",
  "Fee",
  "Total",
  "Reference",
];

/** Refusals that are about the PIN itself: only these offer "Forgot PIN?". */
const PIN_CODES = new Set(["wrong_pin", "locked", "no_pin"]);

/** The ID a betting, internet or exam purchase goes to ("Sportybet user ID"…, src/lib/bills-extra.ts). */
const BILL_ID_ROW =
  / (?:user|customer) ID$|^Smile account number$|^JAMB profile code$|^Phone number to link the PIN to$/;

/** What a biometric approval can come back with, on top of a payment outcome. */
export type BiometricOutcome =
  | PaymentOutcome
  /** The server wants the PIN for this one (over the biometric limit): same quote, PIN pad. */
  | { state: "pin_required"; message: string }
  /** The customer closed the OS prompt, or chose "Use PIN". Nothing was sent. */
  | { state: "cancelled"; message: string; usePin?: boolean };

export function PaymentApproval({
  receipt,
  expiresAt,
  onClose,
  onApprove,
  onSettled,
  biometric,
  onApproveBiometric,
  onRequote,
  onFailed,
  instant,
  warning,
  onForgotPin,
}: {
  /**
   * Something the customer must read before the PIN — the server's "you just
   * sent this same amount to this person" — shown inside the sheet, where the
   * decision is made, not in the chat underneath it.
   */
  warning?: string | undefined;
  /** "Forgot PIN?" after a refused PIN: leaves the sheet for the PIN reset. Nothing is sent. */
  onForgotPin?: (() => void) | undefined;
  /** It replaces the "getting it ready" sheet, which is already up: no second slide-in. */
  instant?: boolean | undefined;
  /**
   * The quote ran out (its three minutes, or the server said so): one tap
   * prices the SAME details again. Only what the customer typed is reused —
   * never the old reference, PIN or approval.
   */
  onRequote?: (() => void) | undefined;
  /** The sheet was closed after a payment that failed for good: the chat says what happened. */
  onFailed?: ((outcome: Extract<PaymentOutcome, { state: "failed" }>) => void) | undefined;
  receipt: ReceiptPreview;
  /** When the server's quote stops accepting a PIN (epoch ms), if known. */
  expiresAt?: number | null | undefined;
  onClose: () => void;
  /** Executes with the PIN; `onChecking` fires when the answer was lost and checks begin. */
  onApprove: (pin: string, onChecking: () => void) => Promise<PaymentOutcome>;
  /** The payment went through, or is being confirmed: the sheet closes. */
  onSettled: (outcome: PaymentOutcome) => void;
  /**
   * Offered when biometric approvals are on for this phone and this payment
   * is within the biometric limit. The icon follows what the phone has.
   */
  biometric?: { kind: BiometricKind } | null | undefined;
  /**
   * OS prompt → signed approval → execute (same quote, same safety net as the
   * PIN). `onSending` fires once the OS prompt has been passed and the
   * payment itself is going to the bank.
   */
  onApproveBiometric?:
    ((onChecking: () => void, onSending?: () => void) => Promise<BiometricOutcome>) | undefined;
}) {
  const canBiometric = !!biometric && !!onApproveBiometric;
  const [mode, setMode] = useState<"biometric" | "pin">(canBiometric ? "biometric" : "pin");
  const [pin, setPin] = useState("");
  const [error, setError] = useState("");
  // The server's reason for the last refusal: "Forgot PIN?" only follows a PIN problem.
  const [errorCode, setErrorCode] = useState<string | undefined>(undefined);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  // Biometric approval: the OS prompt was passed and the payment is on its way.
  const [sending, setSending] = useState(false);
  const [checking, setChecking] = useState(false);
  const [finished, setFinished] = useState(false);
  // The server ended the quote (code "expired" / "no_pending"): offer a fresh one.
  const [ranOut, setRanOut] = useState(false);
  const finalFailure = useRef<Extract<PaymentOutcome, { state: "failed" }> | null>(null);
  const [shake, setShake] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  // Read by the lifecycle listeners, which must not close the sheet mid-payment.
  const busyRef = useRef(false);
  const pinRef = useRef<HTMLInputElement>(null);
  const expired = typeof expiresAt === "number" && now >= expiresAt;
  const label = biometric ? biometricLabel(biometric.kind) : "biometrics";
  // The bank's own send takes a few seconds: after 2.5 s say it is still working.
  // With biometrics the clock starts when the payment leaves, not while the
  // OS prompt is still up.
  const slow = useBusyFeedback(busy && !checking && (mode !== "biometric" || sending), "approval");

  useEffect(() => {
    markScreen("approval");
    return () => markScreen(null);
  }, []);

  useEffect(() => {
    if (typeof expiresAt !== "number") return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [expiresAt]);

  const close = () => {
    if (busyRef.current) return;
    setPin("");
    setError("");
    const failure = finalFailure.current;
    finalFailure.current = null;
    onClose();
    if (failure) onFailed?.(failure);
  };
  const requote = () => {
    if (busyRef.current || !onRequote) return;
    setPin("");
    setError("");
    finalFailure.current = null;
    onRequote();
  };
  useEffect(() => {
    // Leaving the app clears the PIN; a payment already in flight keeps its
    // sheet so its answer (or the check for it) is never lost. The OS
    // biometric prompt itself can background the WebView on some phones, so
    // a biometric approval in progress counts as in flight.
    const visibility = () => {
      if (document.hidden && !busyRef.current) {
        setPin("");
        setError("");
        onClose();
      }
    };
    const leave = () => {
      setPin("");
      if (!busyRef.current) onClose();
    };
    document.addEventListener("visibilitychange", visibility);
    window.addEventListener("pagehide", leave);
    return () => {
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("pagehide", leave);
    };
  }, [onClose]);

  const failed = (outcome: Extract<PaymentOutcome, { state: "failed" }>) => {
    setError(outcome.message);
    setErrorCode(outcome.code);
    if (!outcome.retryable) {
      setFinished(true);
      finalFailure.current = outcome;
      if (
        outcome.code === "expired" ||
        outcome.code === "no_pending" ||
        outcome.code === "quote_expired"
      )
        setRanOut(true);
    }
    setShake((n) => n + 1);
    try {
      navigator.vibrate?.([30, 40, 30]);
    } catch {
      /* unsupported */
    }
  };

  const switchToPin = (message = "") => {
    setMode("pin");
    setNote(message);
    setError("");
    requestAnimationFrame(() => pinRef.current?.focus());
  };

  const submitPin = async (value: string) => {
    if (busyRef.current || finished || expired) return;
    busyRef.current = true;
    markAction("pin_submitted");
    // The four dots stay filled while it sends: the PIN visibly landed.
    setBusy(true);
    setError("");
    try {
      const outcome = await onApprove(value, () => setChecking(true));
      if (outcome.state !== "failed") {
        busyRef.current = false;
        onSettled(outcome);
        return;
      }
      failed(outcome);
    } catch {
      // Never guess: an unexpected fault is reported as "not confirmed yet".
      busyRef.current = false;
      onSettled({ state: "unknown", message: UNKNOWN_MESSAGE });
    } finally {
      busyRef.current = false;
      setPin("");
      setBusy(false);
      setChecking(false);
    }
  };

  const submitBiometric = async () => {
    if (!onApproveBiometric || busyRef.current || finished || expired) return;
    busyRef.current = true;
    markAction("biometric_submitted");
    setBusy(true);
    setError("");
    setNote("");
    setSending(false);
    try {
      const outcome = await onApproveBiometric(
        () => setChecking(true),
        () => setSending(true),
      );
      if (outcome.state === "pin_required") {
        switchToPin(
          outcome.message ||
            "This one needs your PIN — biometrics approve payments up to ₦5,000. Same payment, nothing sent yet.",
        );
        return;
      }
      if (outcome.state === "cancelled") {
        if (outcome.usePin) switchToPin(outcome.message);
        else setNote(outcome.message);
        return;
      }
      if (outcome.state !== "failed") {
        busyRef.current = false;
        onSettled(outcome);
        return;
      }
      failed(outcome);
    } catch {
      busyRef.current = false;
      onSettled({ state: "unknown", message: UNKNOWN_MESSAGE });
    } finally {
      busyRef.current = false;
      setBusy(false);
      setChecking(false);
      setSending(false);
    }
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (/^\d{4}$/.test(pin)) void submitPin(pin);
  };

  const locked = busy || finished || expired;
  const row = (key: string) => receipt.rows.find(([k]) => k === key)?.[1];
  const total = row("Total");
  const fee = row("Fee");
  const when = row("When");
  const repeats = row("Repeats");
  const name = row("Account name") ?? row("Recipient");
  const to = name
    ? [name, row("Bank") ?? row("Provider")].filter(Boolean).join(" · ")
    : [row("Provider"), row("Phone number") ?? row("Meter number") ?? row("Smartcard number")]
        .filter(Boolean)
        .join(" · ");
  // What is being bought and exactly where it goes, in sight at the PIN: the
  // plan, the betting or internet ID, and the meter's address.
  const idRow = receipt.rows.find(([key]) => BILL_ID_ROW.test(key));
  const toDetails = [
    row("Plan / package"),
    idRow ? `${idRow[0]}: ${idRow[1]}` : undefined,
    name && row("Meter number") ? `Meter ${row("Meter number")}` : undefined,
    name && row("Smartcard number") ? `Smartcard ${row("Smartcard number")}` : undefined,
    row("Address"),
  ].filter(Boolean);
  const status = checking
    ? "We couldn’t confirm your payment yet — checking with Nella. Don’t close the app or send it again."
    : slow
      ? "Still working — the bank is confirming your payment. Don’t close the app or send it again."
      : busy
        ? mode === "biometric" && !sending
          ? `Waiting for your ${label}…`
          : "Sending your payment…"
        : expired
          ? onRequote
            ? // Said once, by the "Quote again" block below.
              ""
            : "This quote ran out, so nothing was sent. Go back and approve again for a fresh quote."
          : mode === "biometric"
            ? `Your ${label} approves this payment on this phone. Nella never asks for your PIN in chat.`
            : "Your PIN approves this payment. Nella never asks for it in chat.";

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DialogContent
        // The sheet cannot close while a payment is in flight: no X that invites a tap.
        showCloseButton={!busy}
        overlayClassName={instant ? "nella-instant-overlay" : undefined}
        className={`${instant ? "nella-instant " : ""}nella-approval left-0 top-auto bottom-0 max-h-[calc(var(--app-height,100dvh)-1rem)] overflow-y-auto translate-x-0 translate-y-0 rounded-t-3xl px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-6 sm:bottom-auto sm:left-1/2 sm:top-1/2 sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-2xl`}
      >
        <SheetGrabber className="absolute left-1/2 top-0 h-6 w-32 -translate-x-1/2" />
        <div className="pr-12">
          <LockKeyhole className="mb-3 h-6 w-6 text-primary" />
          <DialogTitle>{when ? "Approve scheduled payment" : "Approve payment"}</DialogTitle>
          <DialogDescription className="mt-2">
            {mode === "biometric"
              ? `Check who gets it, then approve with your ${label}.`
              : "Check who gets it, then enter your 4-digit Nella PIN."}
          </DialogDescription>
        </div>
        <div className="border-y border-border py-4">
          <p className="text-xs font-semibold text-muted-foreground">{receipt.title} · you pay</p>
          <p className="mt-1 break-all text-3xl font-extrabold tabular-nums">
            {total ?? naira(receipt.amount)}
          </p>
          {to && <p className="mt-1 break-words text-sm font-semibold">To {to}</p>}
          {toDetails.map((line) => (
            <p key={line} className="mt-0.5 break-words text-xs text-muted-foreground">
              {line}
            </p>
          ))}
          {fee && fee !== naira(0) && (
            <p className="mt-0.5 text-xs text-muted-foreground">
              {naira(receipt.amount)} + {fee} fee
            </p>
          )}
          {(when || repeats) && (
            <p className="mt-1 text-xs font-semibold text-primary">
              {[when ? `Sends ${when}` : "", repeats ?? ""].filter(Boolean).join(" · ")}
            </p>
          )}
          {typeof expiresAt === "number" && !expired && !busy && !finished && (
            <p className="mt-2 text-xs text-muted-foreground" aria-live="off">
              This quote holds for {countdownLabel(expiresAt - now)}
            </p>
          )}
        </div>
        {warning && !finished && !expired && (
          <p
            role="alert"
            className="rounded-xl border border-amber-500/50 bg-amber-500/10 px-3 py-2 text-sm font-semibold text-foreground"
          >
            {warning}
          </p>
        )}
        {(expired || ranOut) && onRequote && !busy && (
          <div className="space-y-2">
            <p role="status" className="text-sm font-semibold">
              This quote ran out, so nothing was sent. Tap Quote again — your details are kept.
            </p>
            <Button type="button" className="h-12 w-full font-bold" onClick={requote}>
              <RotateCcw aria-hidden />
              Quote again
            </Button>
          </div>
        )}
        {mode === "biometric" && biometric ? (
          <div className="space-y-3">
            <Button
              type="button"
              disabled={locked}
              onClick={() => void submitBiometric()}
              className="h-14 w-full rounded-2xl text-base font-bold"
            >
              <BiometricIcon kind={biometric.kind} className="!size-6" />
              {busy
                ? sending
                  ? "Sending your payment…"
                  : `Waiting for your ${label}…`
                : `Approve with ${label}`}
            </Button>
            {status && (
              <p role="status" className="flex items-start gap-1.5 text-xs text-muted-foreground">
                {busy && (
                  <Loader2 className="mt-px h-3.5 w-3.5 shrink-0 animate-spin" aria-hidden />
                )}
                {status}
              </p>
            )}
            {note && <p className="text-sm text-foreground">{note}</p>}
            {error && (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
            <div className="flex gap-2">
              <Button
                type="button"
                variant="outline"
                className="h-11 flex-1"
                disabled={busy}
                onClick={close}
              >
                Back to chat
              </Button>
              <Button
                type="button"
                variant="ghost"
                className="h-11 flex-1 font-semibold text-primary"
                disabled={busy || finished}
                onClick={() => switchToPin()}
              >
                Use PIN instead
              </Button>
            </div>
          </div>
        ) : (
          <form onSubmit={submit} className="space-y-4">
            {note && (
              <p className="rounded-xl bg-secondary px-3 py-2 text-sm text-foreground">{note}</p>
            )}
            {/* A payment that failed for good asks for no more PINs: only what happened. */}
            <div className={finished || expired ? "hidden" : "space-y-3"}>
              {/* With the keyboard up the summary at the top scrolls away:
                  who and how much stay in sight, on one line, at the PIN. */}
              <p
                data-testid="pin-summary"
                className="truncate text-center text-xs font-semibold text-muted-foreground"
              >
                {total ?? naira(receipt.amount)}
                {to && ` to ${to}`}
              </p>
              <p className="text-center text-sm font-semibold">Enter your 4-digit PIN</p>
              <div key={shake} className={shake ? "pin-shake" : undefined}>
                <DigitBoxes
                  label="4-digit PIN"
                  length={4}
                  secret
                  inputRef={pinRef}
                  value={pin}
                  disabled={locked}
                  // While it sends, the field keeps its focus (and the phone
                  // its keyboard) so a wrong PIN can be typed again at once.
                  keepFocus={busy && !finished && !expired}
                  invalid={Boolean(error)}
                  autoFocus={!canBiometric}
                  onChange={(value) => {
                    setPin(value);
                    setError("");
                    if (value.length === 4) void submitPin(value);
                  }}
                />
              </div>
            </div>
            {!finished && status && (
              <p role="status" className="flex items-start gap-1.5 text-xs text-muted-foreground">
                {busy && (
                  <Loader2 className="mt-px h-3.5 w-3.5 shrink-0 animate-spin" aria-hidden />
                )}
                {status}
              </p>
            )}
            {error && (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
            {/* Only after a PIN problem: never after the bank refused the payment. */}
            {error && onForgotPin && !busy && !ranOut && PIN_CODES.has(errorCode ?? "") && (
              <Button
                type="button"
                variant="ghost"
                className="h-11 w-full font-semibold text-primary"
                onClick={() => {
                  if (busyRef.current) return;
                  setPin("");
                  finalFailure.current = null;
                  onForgotPin();
                }}
              >
                Forgot PIN?
              </Button>
            )}
            {!finished && !expired && (
              <Button type="submit" disabled={locked || pin.length !== 4} className="h-12 w-full">
                {busy ? <Loader2 className="animate-spin" aria-hidden /> : <ShieldCheck />}
                {busy ? "Sending…" : "Confirm payment"}
              </Button>
            )}
            <Button
              type="button"
              variant="outline"
              className="h-11 w-full"
              disabled={busy}
              onClick={close}
            >
              Back to chat
            </Button>
          </form>
        )}
        <details className="rounded-xl border border-border px-3">
          <summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold">
            Payment details
          </summary>
          <dl className="space-y-2 pb-3 text-sm">
            {receipt.rows
              .filter(([key]) => DETAIL_ROWS.includes(key) || BILL_ID_ROW.test(key))
              .map(([key, value]) => (
                <div key={key} className="flex justify-between gap-3">
                  <dt className="text-muted-foreground">{key}</dt>
                  <dd className="min-w-0 break-all text-right font-semibold">{value}</dd>
                </div>
              ))}
          </dl>
        </details>
      </DialogContent>
    </Dialog>
  );
}

/** After this long the "getting it ready" sheet offers a way back to chat. */
export const PREPARING_SLOW_MS = 6000;

/**
 * Shown the instant "Approve payment" is tapped, while the bank confirms the
 * recipient and the server prices the payment. It asks for nothing: the PIN
 * pad only appears with the real quote, in the sheet that replaces this one.
 */
export function PaymentPreparing({
  title,
  amount,
  onLeave,
}: {
  title: string;
  amount: number;
  /** Offered only once the wait has run long: go back to chat, nothing approved. */
  onLeave?: (() => void) | undefined;
}) {
  // A slow bank must never trap the customer behind a sheet with no way out.
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setSlow(true), PREPARING_SLOW_MS);
    return () => window.clearTimeout(timer);
  }, []);
  return (
    <Dialog open>
      <DialogContent
        showCloseButton={false}
        onEscapeKeyDown={(event) => event.preventDefault()}
        onPointerDownOutside={(event) => event.preventDefault()}
        onInteractOutside={(event) => event.preventDefault()}
        className="nella-approval left-0 top-auto bottom-0 max-h-[calc(var(--app-height,100dvh)-1rem)] overflow-y-auto translate-x-0 translate-y-0 rounded-t-3xl px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-6 sm:bottom-auto sm:left-1/2 sm:top-1/2 sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-2xl"
      >
        <div className="pr-12">
          <LockKeyhole className="mb-3 h-6 w-6 text-primary" />
          <DialogTitle>Approve payment</DialogTitle>
          <DialogDescription className="mt-2">
            Getting your payment ready. Your PIN comes next.
          </DialogDescription>
        </div>
        <div className="border-y border-border py-4">
          <p className="text-xs font-semibold text-muted-foreground">{title}</p>
          {amount > 0 && (
            <p className="mt-1 break-all text-3xl font-extrabold tabular-nums">{naira(amount)}</p>
          )}
          <p role="status" className="mt-2 flex items-center gap-1.5 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden />
            {slow
              ? "The bank is taking longer than usual. Nothing has been sent."
              : "Confirming the details and the total…"}
          </p>
        </div>
        {slow && onLeave && (
          <Button type="button" variant="outline" className="h-11 w-full" onClick={onLeave}>
            Back to chat
          </Button>
        )}
        <div aria-hidden className="space-y-3 opacity-40">
          <p className="text-center text-sm font-semibold">Enter your 4-digit PIN</p>
          <div className="flex justify-center gap-3">
            {[0, 1, 2, 3].map((i) => (
              <span key={i} className="h-14 w-12 rounded-xl border border-border bg-secondary" />
            ))}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
