import { useEffect, useRef, useState, type FormEvent } from "react";
import { LockKeyhole, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { BiometricIcon } from "@/components/chat/biometric-icon";
import { naira } from "@/lib/chat-store";
import { countdownLabel } from "@/lib/chat-ux";
import type { ReceiptPreview } from "@/lib/app-provisions";
import { biometricLabel, type BiometricKind } from "@/lib/biometric-approval";
import { UNKNOWN_MESSAGE, type PaymentOutcome } from "@/lib/payment-reconcile";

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
}: {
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
  const [shake, setShake] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  // Read by the lifecycle listeners, which must not close the sheet mid-payment.
  const busyRef = useRef(false);
  const pinRef = useRef<HTMLInputElement>(null);
  const expired = typeof expiresAt === "number" && now >= expiresAt;
  const label = biometric ? biometricLabel(biometric.kind) : "biometrics";

  useEffect(() => {
    if (typeof expiresAt !== "number") return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [expiresAt]);

  const close = () => {
    if (busyRef.current) return;
    setPin("");
    setError("");
    onClose();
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
    if (!outcome.retryable) setFinished(true);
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
    setPin("");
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
      setBusy(false);
      setChecking(false);
    }
  };

  const submitBiometric = async () => {
    if (!onApproveBiometric || busyRef.current || finished || expired) return;
    busyRef.current = true;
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
    : busy
      ? mode === "biometric"
        ? `Waiting for your ${label}…`
        : "Sending your payment…"
      : expired
        ? "This quote expired after 3 minutes, so nothing was sent. Go back and approve again for a fresh quote."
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
            <p role="status" className="text-xs text-muted-foreground">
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
            <label className="block text-sm font-semibold">
              4-digit PIN
              <input
                ref={pinRef}
                aria-label="4-digit PIN"
                type="password"
                inputMode="numeric"
                autoComplete="off"
                maxLength={4}
                disabled={locked}
                value={pin}
                onChange={(event) => {
                  const value = event.target.value.replace(/\D/g, "").slice(0, 4);
                  setPin(value);
                  setError("");
                  if (value.length === 4) void submitPin(value);
                }}
                key={shake}
                className={`${shake ? "pin-shake " : ""}mt-2 h-14 w-full rounded-xl border border-input bg-card px-4 text-center text-xl tracking-[0.6em] tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-ring`}
                autoFocus={!canBiometric}
              />
            </label>
            <p role="status" className="text-xs text-muted-foreground">
              {status}
            </p>
            {error && (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
            <Button type="submit" disabled={locked || pin.length !== 4} className="h-12 w-full">
              <ShieldCheck />
              {busy ? "Processing…" : "Confirm payment"}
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
