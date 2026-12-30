import { useEffect, useRef, useState, type FormEvent, type MouseEvent } from "react";
import { Loader2, LockKeyhole, ShieldCheck } from "lucide-react";
import { DigitBoxes } from "@/components/auth-fields";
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
import { cn } from "@/lib/utils";

export type ApprovalRequest = Parameters<CardContext["approve"]>[0];

/** A wallet address (or any long unbroken value) must wrap, never widen the sheet. */
const isAddress = (label: string, value: string) =>
  label === "To" || /^(?:0x[0-9a-fA-F]{20,}|\S{30,})$/.test(value.trim());

/**
 * The approval sheet cards use (card reveal, card issue/fund/withdraw,
 * savings, crypto, paying a request): biometrics when this phone has them on
 * and the server allows them for this purpose and amount, else the 4-digit
 * PIN. The PIN lives in this sheet's memory until it is handed over, never
 * longer.
 *
 * With `request.run` the sheet sends the approval itself and stays open while
 * the server works ("Funding your card…"): it cannot be closed in that time,
 * and a wrong PIN is asked again here for the same reference instead of
 * throwing the customer's work away. Without it the sheet only produces the
 * approval and the caller sends it.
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
  /** The approval is with the server (`request.run`): nothing here may close or resend. */
  const [working, setWorking] = useState(false);
  const [note, setNote] = useState("");
  const [refused, setRefused] = useState(false);
  const done = useRef(false);
  const sending = useRef(false);
  const pinRef = useRef<HTMLInputElement>(null);
  const label = biometric ? biometricLabel(biometric) : "biometrics";
  const locked = busy || working;

  const finish = (approval: Approval | null) => {
    if (done.current) return;
    done.current = true;
    setPin("");
    onResult(approval);
  };

  useEffect(() => {
    const away = () => {
      if (document.hidden && !locked) finish(null);
    };
    document.addEventListener("visibilitychange", away);
    return () => document.removeEventListener("visibilitychange", away);
    // finish is stable enough for this listener: it reads refs only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [locked]);

  const toPin = (message = "", wrong = false) => {
    setMode("pin");
    setNote(message);
    setRefused(wrong);
    requestAnimationFrame(() => pinRef.current?.focus());
  };

  /** Hand the approval over: to the caller, or to `run` while this sheet waits. */
  const hand = async (approval: Approval) => {
    if (done.current || sending.current) return;
    markAction("pin" in approval ? "card_pin_submitted" : "card_biometric_submitted");
    const run = request.run;
    if (!run) {
      finish(approval);
      return;
    }
    sending.current = true;
    setWorking(true);
    setNote("");
    setRefused(false);
    let verdict: Awaited<ReturnType<typeof run>>;
    try {
      verdict = await run(approval);
    } catch {
      verdict = undefined;
    }
    sending.current = false;
    if (verdict && typeof verdict.again === "string") {
      // Same reference, asked again here: nothing the customer typed is lost.
      setWorking(false);
      setPin("");
      toPin(verdict.again || "Enter your PIN to approve this one.", !verdict.pinOnly);
      return;
    }
    finish(approval);
  };

  const approveBiometric = async () => {
    if (locked) return;
    setBusy(true);
    setNote("");
    try {
      const unlocked = await unlockBiometric(phone, request.title);
      if (!unlocked.ok) {
        if (unlocked.reason === "cancelled") setNote(unlocked.message);
        else toPin(unlocked.message);
        return;
      }
      const approval = await unlocked.key.sign(request.purpose, request.reference);
      setBusy(false);
      await hand(approval);
    } catch {
      toPin("Couldn’t reach Nella to check your biometrics. Use your PIN.");
    } finally {
      setBusy(false);
    }
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (/^\d{4}$/.test(pin) && !locked) void hand({ pin });
  };

  /** A stray tap on the sheet (a quick second tap on the button behind) keeps the PIN field in focus. */
  const refocus = (event: MouseEvent<HTMLElement>) => {
    if (mode !== "pin" || locked) return;
    if ((event.target as HTMLElement).closest("button,a,input")) return;
    pinRef.current?.focus();
  };

  const workingText = request.working || "Working on it…";

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !locked) finish(null);
      }}
    >
      <DialogContent
        overlayClassName={request.instant ? "nella-instant-overlay bg-transparent" : undefined}
        showCloseButton={!working}
        onClick={refocus}
        className={cn(
          request.instant && "nella-instant",
          "nella-approval left-0 top-auto bottom-0 max-h-[calc(var(--app-height,100dvh)-1rem)] overflow-y-auto overflow-x-hidden translate-x-0 translate-y-0 rounded-t-3xl px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-6 sm:bottom-auto sm:left-1/2 sm:top-1/2 sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-2xl [&>*]:min-w-0",
        )}
      >
        <SheetGrabber className="absolute left-1/2 top-0 h-6 w-32 -translate-x-1/2" />
        <div className="pr-12">
          <LockKeyhole className="mb-3 h-6 w-6 text-primary" />
          <DialogTitle>{request.title}</DialogTitle>
          <DialogDescription className="mt-2">
            {working
              ? "Please keep Nella open."
              : mode === "biometric"
                ? `Approve with your ${label}, or use your PIN.`
                : "Enter your 4-digit Nella PIN to approve."}
          </DialogDescription>
        </div>
        {request.lines.length > 0 && (
          <dl className="min-w-0 space-y-2 border-y border-border py-4 text-sm">
            {request.lines.map((line, i) =>
              line.label ? (
                <div key={i} className="flex min-w-0 justify-between gap-3">
                  <dt className="shrink-0 text-muted-foreground">{line.label}</dt>
                  <dd
                    className={cn(
                      "min-w-0 whitespace-pre-line text-right font-semibold [overflow-wrap:anywhere]",
                      isAddress(line.label, line.value) && "break-all font-mono text-xs",
                    )}
                  >
                    {line.value}
                  </dd>
                </div>
              ) : (
                // A plain sentence from the server: read left to right, not as a figure.
                <div key={i} className="min-w-0">
                  <dt className="sr-only">Note</dt>
                  <dd className="min-w-0 whitespace-pre-line text-left text-muted-foreground [overflow-wrap:anywhere]">
                    {line.value}
                  </dd>
                </div>
              ),
            )}
          </dl>
        )}
        {working ? (
          <div
            role="status"
            className="flex items-center gap-3 rounded-2xl bg-muted px-4 py-4 text-sm font-semibold"
          >
            <Loader2 aria-hidden className="h-5 w-5 shrink-0 animate-spin text-primary" />
            <span className="min-w-0">
              {workingText}
              <span className="block text-xs font-normal text-muted-foreground">
                Don’t close the app or send it again.
              </span>
            </span>
          </div>
        ) : mode === "biometric" && biometric ? (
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
              <p
                role={refused ? "alert" : "status"}
                className={cn(
                  "rounded-xl px-3 py-2 text-sm",
                  refused ? "bg-destructive/10 text-destructive" : "bg-secondary text-foreground",
                )}
              >
                {note}
              </p>
            )}
            {/* The same four boxes as the payment approval sheet. */}
            <div className="space-y-3">
              <p className="text-center text-sm font-semibold">Enter your 4-digit PIN</p>
              <DigitBoxes
                label="4-digit PIN"
                length={4}
                secret
                inputRef={pinRef}
                value={pin}
                invalid={refused && pin.length === 0}
                autoFocus={!biometric}
                onChange={(value) => {
                  setPin(value);
                  if (value.length === 4) void hand({ pin: value });
                }}
              />
            </div>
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
