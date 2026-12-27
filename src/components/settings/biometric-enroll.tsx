import { useState, type FormEvent } from "react";
import { ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  SheetGrabber,
} from "@/components/ui/dialog";
import { BiometricIcon } from "@/components/chat/biometric-icon";
import { ApiError } from "@/lib/api";
import {
  biometricLabel,
  enrollBiometric,
  promptBiometric,
  type BiometricKind,
} from "@/lib/biometric-approval";

/**
 * Turn on biometric approvals: first the phone's own prompt (fingerprint,
 * face or iris — whatever it has), then the Nella PIN once so the server can
 * issue this phone a key. The PIN is sent and forgotten.
 */
export function BiometricEnroll({
  phone,
  kind,
  onDone,
}: {
  phone: string;
  kind: BiometricKind;
  onDone: (enabled: boolean) => void;
}) {
  const [step, setStep] = useState<"intro" | "pin" | "done">("intro");
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const label = biometricLabel(kind);

  const verify = async () => {
    setBusy(true);
    setError("");
    const result = await promptBiometric(`Use your ${label} to approve small Nella payments`);
    setBusy(false);
    if (result.ok) setStep("pin");
    else if (result.message) setError(result.message);
  };

  const enroll = async (value: string) => {
    if (busy) return;
    setBusy(true);
    setError("");
    setPin("");
    try {
      const result = await enrollBiometric(phone, value);
      if (result.ok) setStep("done");
      else setError(result.message);
    } catch (e) {
      setError(
        e instanceof ApiError
          ? e.message
          : "Couldn’t reach Nella. Check your connection and try again.",
      );
    } finally {
      setBusy(false);
    }
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (/^\d{4}$/.test(pin)) void enroll(pin);
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) onDone(step === "done");
      }}
    >
      <DialogContent className="nella-approval left-0 top-auto bottom-0 max-h-[calc(var(--app-height,100dvh)-1rem)] overflow-y-auto translate-x-0 translate-y-0 rounded-t-3xl px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-6 sm:bottom-auto sm:left-1/2 sm:top-1/2 sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-2xl">
        <SheetGrabber className="absolute left-1/2 top-0 h-6 w-32 -translate-x-1/2" />
        <span className="mb-2 flex h-14 w-14 items-center justify-center rounded-2xl bg-primary/15 text-primary">
          <BiometricIcon kind={kind} className="h-8 w-8" />
        </span>
        <DialogTitle>
          {step === "done" ? `${capital(label)} approvals are on` : `Approve with your ${label}`}
        </DialogTitle>
        <DialogDescription>
          {step === "intro"
            ? `Approve payments up to ₦5,000 and show your card details with your ${label}. Bigger payments, and closing your card, still need your PIN.`
            : step === "pin"
              ? "Enter your Nella PIN once to link this phone. It isn’t stored."
              : `Next time, tap “Approve with ${label}”. You can turn this off in Settings → Security.`}
        </DialogDescription>
        {step === "intro" && (
          <div className="space-y-2 pt-2">
            <Button className="h-12 w-full" disabled={busy} onClick={() => void verify()}>
              <BiometricIcon kind={kind} />
              {busy ? "Waiting…" : `Continue with ${label}`}
            </Button>
            <Button
              variant="ghost"
              className="h-11 w-full"
              disabled={busy}
              onClick={() => onDone(false)}
            >
              Not now
            </Button>
          </div>
        )}
        {step === "pin" && (
          <form onSubmit={submit} className="space-y-3 pt-2">
            <input
              aria-label="4-digit PIN"
              type="password"
              inputMode="numeric"
              autoComplete="off"
              maxLength={4}
              autoFocus
              disabled={busy}
              value={pin}
              onChange={(event) => {
                const value = event.target.value.replace(/\D/g, "").slice(0, 4);
                setPin(value);
                setError("");
                if (value.length === 4) void enroll(value);
              }}
              className="h-14 w-full rounded-xl border border-input bg-card px-4 text-center text-xl tracking-[0.6em] tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
            <Button type="submit" className="h-12 w-full" disabled={busy || pin.length !== 4}>
              <ShieldCheck />
              {busy ? "Linking this phone…" : "Turn on"}
            </Button>
            <Button
              type="button"
              variant="ghost"
              className="h-11 w-full"
              disabled={busy}
              onClick={() => onDone(false)}
            >
              Cancel
            </Button>
          </form>
        )}
        {step === "done" && (
          <Button className="mt-2 h-12 w-full" onClick={() => onDone(true)}>
            Done
          </Button>
        )}
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
      </DialogContent>
    </Dialog>
  );
}

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
