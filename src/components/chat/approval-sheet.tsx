import { useEffect, useRef, useState, type FormEvent } from "react";
import { LockKeyhole, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  SheetGrabber,
} from "@/components/ui/dialog";
import { BiometricIcon } from "./biometric-icon";
import { biometricLabel, unlockBiometric, type BiometricKind } from "@/lib/biometric-approval";
import type { Approval, CardContext } from "@/lib/cards";
import { markAction } from "@/lib/diag";

export type ApprovalRequest = Parameters<CardContext["approve"]>[0];

/**
 * The approval sheet cards use (card reveal, card issue/fund/withdraw,
 * savings, paying a request): biometrics when this phone has them on and the
 * server allows them for this purpose and amount, else the 4-digit PIN. It
 * only produces the approval; the card sends it with its own quote. The PIN
 * lives in this sheet's memory until it is handed over, never longer.
 */
export function ApprovalSheet({
  request,
  phone,
  biometric,
  onResult,
}: {
  request: ApprovalRequest;
  phone: string;
  /** Set when biometrics may approve this request on this phone. */
  biometric: BiometricKind | null;
  onResult: (approval: Approval | null) => void;
}) {
  const [mode, setMode] = useState<"biometric" | "pin">(biometric ? "biometric" : "pin");
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const done = useRef(false);
  const pinRef = useRef<HTMLInputElement>(null);
  const label = biometric ? biometricLabel(biometric) : "biometrics";

  const finish = (approval: Approval | null) => {
    if (done.current) return;
    done.current = true;
    setPin("");
    if (approval) markAction("pin" in approval ? "card_pin_submitted" : "card_biometric_submitted");
    onResult(approval);
  };

  useEffect(() => {
    const away = () => {
      if (document.hidden && !busy) finish(null);
    };
    document.addEventListener("visibilitychange", away);
    return () => document.removeEventListener("visibilitychange", away);
    // finish is stable enough for this listener: it reads refs only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [busy]);

  const toPin = (message = "") => {
    setMode("pin");
    setNote(message);
    requestAnimationFrame(() => pinRef.current?.focus());
  };

  const approveBiometric = async () => {
    if (busy) return;
    setBusy(true);
    setNote("");
    try {
      const unlocked = await unlockBiometric(phone, request.title);
      if (!unlocked.ok) {
        if (unlocked.reason === "cancelled") setNote(unlocked.message);
        else toPin(unlocked.message);
        return;
      }
      finish(await unlocked.key.sign(request.purpose, request.reference));
    } catch {
      toPin("Couldn’t reach Nella to check your biometrics. Use your PIN.");
    } finally {
      setBusy(false);
    }
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (/^\d{4}$/.test(pin)) finish({ pin });
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) finish(null);
      }}
    >
      <DialogContent className="nella-approval left-0 top-auto bottom-0 max-h-[calc(var(--app-height,100dvh)-1rem)] overflow-y-auto translate-x-0 translate-y-0 rounded-t-3xl px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-6 sm:bottom-auto sm:left-1/2 sm:top-1/2 sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-2xl">
        <SheetGrabber className="absolute left-1/2 top-0 h-6 w-32 -translate-x-1/2" />
        <div className="pr-12">
          <LockKeyhole className="mb-3 h-6 w-6 text-primary" />
          <DialogTitle>{request.title}</DialogTitle>
          <DialogDescription className="mt-2">
            {mode === "biometric"
              ? `Approve with your ${label}, or use your PIN.`
              : "Enter your 4-digit Nella PIN to approve."}
          </DialogDescription>
        </div>
        {request.lines.length > 0 && (
          <dl className="space-y-2 border-y border-border py-4 text-sm">
            {request.lines.map((line) => (
              <div key={line.label} className="flex justify-between gap-3">
                <dt className="text-muted-foreground">{line.label}</dt>
                <dd className="min-w-0 break-words text-right font-semibold">{line.value}</dd>
              </div>
            ))}
          </dl>
        )}
        {mode === "biometric" && biometric ? (
          <div className="space-y-3">
            <Button
              type="button"
              disabled={busy}
              onClick={() => void approveBiometric()}
              className="h-14 w-full rounded-2xl text-base font-bold"
            >
              <BiometricIcon kind={biometric} className="!size-6" />
              {busy ? `Waiting for your ${label}…` : `Approve with ${label}`}
            </Button>
            {note && (
              <p role="status" className="text-sm text-foreground">
                {note}
              </p>
            )}
            <div className="flex gap-2">
              <Button
                type="button"
                variant="outline"
                className="h-11 flex-1"
                disabled={busy}
                onClick={() => finish(null)}
              >
                Cancel
              </Button>
              <Button
                type="button"
                variant="ghost"
                className="h-11 flex-1 font-semibold text-primary"
                disabled={busy}
                onClick={() => toPin()}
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
                value={pin}
                onChange={(event) => {
                  const value = event.target.value.replace(/\D/g, "").slice(0, 4);
                  setPin(value);
                  if (value.length === 4) finish({ pin: value });
                }}
                className="mt-2 h-14 w-full rounded-xl border border-input bg-card px-4 text-center text-xl tracking-[0.6em] tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-ring"
                autoFocus={!biometric}
              />
            </label>
            <p className="text-xs text-muted-foreground">
              Your PIN approves this. Nella never asks for it in chat.
            </p>
            <Button type="submit" disabled={pin.length !== 4} className="h-12 w-full">
              <ShieldCheck />
              Approve
            </Button>
            <Button
              type="button"
              variant="outline"
              className="h-11 w-full"
              onClick={() => finish(null)}
            >
              Cancel
            </Button>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
