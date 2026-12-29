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
  "Narration",
  "When",
  "Repeats",
  "Fee",
  "Total",
  "Reference",
];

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
}: {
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
  /** OS prompt → signed approval → execute (same quote, same safety net as the PIN). */
  onApproveBiometric?: ((onChecking: () => void) => Promise<BiometricOutcome>) | undefined;
}) {
  const canBiometric = !!biometric && !!onApproveBiometric;
  const [mode, setMode] = useState<"biometric" | "pin">(canBiometric ? "biometric" : "pin");
  const [pin, setPin] = useState("");
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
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
  const slow = useBusyFeedback(busy && !checking, "approval");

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
    try {
      const outcome = await onApproveBiometric(() => setChecking(true));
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
  const status = checking
    ? "We couldn’t confirm your payment yet — checking with Nella. Don’t close the app or send it again."
    : slow
      ? "Still working — the bank is confirming your payment. Don’t close the app or send it again."
      : busy
        ? mode === "biometric"
          ? `Waiting for your ${label}…`
          : "Sending your payment…"
        : expired
          ? onRequote
            ? "This quote expired after 3 minutes, so nothing was sent. Tap Quote again — your details are kept."
            : "This quote expired after 3 minutes, so nothing was sent. Go back and approve again for a fresh quote."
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
      <DialogContent className="nella-approval left-0 top-auto bottom-0 max-h-[calc(var(--app-height,100dvh)-1rem)] overflow-y-auto translate-x-0 translate-y-0 rounded-t-3xl px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-6 sm:bottom-auto sm:left-1/2 sm:top-1/2 sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-2xl">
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
          {typeof expiresAt === "number" && !expired && !busy && (
            <p className="mt-2 text-xs text-muted-foreground" aria-live="off">
              This quote holds for {countdownLabel(expiresAt - now)}
            </p>
          )}
        </div>
        {(expired || ranOut) && onRequote && !busy && (
          <div className="space-y-2">
            <p role="status" className="text-sm font-semibold">
              This quote ran out, so nothing was sent.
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
              {busy ? `Waiting for your ${label}…` : `Approve with ${label}`}
            </Button>
            <p role="status" className="flex items-start gap-1.5 text-xs text-muted-foreground">
              {busy && <Loader2 className="mt-px h-3.5 w-3.5 shrink-0 animate-spin" aria-hidden />}
              {status}
            </p>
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
            <div className="space-y-3">
              <p className="text-center text-sm font-semibold">Enter your 4-digit PIN</p>
              <div key={shake} className={shake ? "pin-shake" : undefined}>
                <DigitBoxes
                  label="4-digit PIN"
                  length={4}
                  secret
                  inputRef={pinRef}
                  value={pin}
                  disabled={locked}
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
            <p role="status" className="flex items-start gap-1.5 text-xs text-muted-foreground">
              {busy && <Loader2 className="mt-px h-3.5 w-3.5 shrink-0 animate-spin" aria-hidden />}
              {status}
            </p>
            {error && (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
            <Button type="submit" disabled={locked || pin.length !== 4} className="h-12 w-full">
              {busy ? <Loader2 className="animate-spin" aria-hidden /> : <ShieldCheck />}
              {busy ? "Sending…" : "Confirm payment"}
            </Button>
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
              .filter(([key]) => DETAIL_ROWS.includes(key))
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
