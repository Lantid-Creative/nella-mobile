// Switching on a business our team set up for this number (AWAITING_OWNER),
// in the app (owner, 27 Dec 2026: "signed-in app users must never need
// WhatsApp"). "Is this your business?" Yes needs the owner's PIN, and this
// phone must have confirmed the business WhatsApp code once (as for opening a
// business); No tells our team to check the number. The PIN lives only in
// this component until the answer and is cleared after every try.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Building2, CheckCircle2 } from "lucide-react";
import { activateBusiness, type BizActivation } from "@/lib/business-api";
import { activationErrorView } from "@/lib/business-setup";
import { DigitBoxes } from "@/components/auth-fields";
import { BizButton, BizCard, BizError } from "./business-ui";

type Stage = "ask" | "code" | "pin" | "no" | "on" | "declined";

export function ActivationCard({
  activation,
  trusted,
  renderCode,
  onOpen,
  onReload,
}: {
  activation: BizActivation;
  /** This phone confirmed the business code (the switch-on needs it). */
  trusted: boolean;
  /** The WhatsApp code step; `done` continues to the PIN. */
  renderCode: (done: () => void) => ReactNode;
  /** Open the business (it is on). */
  onOpen: (businessId: string) => void;
  /** Read the business home again (declined, or no longer waiting). */
  onReload: () => void;
}) {
  const [stage, setStage] = useState<Stage>("ask");
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [locked, setLocked] = useState(false);
  const pinRef = useRef<HTMLInputElement>(null);
  // Focus goes back to the PIN only once the boxes are enabled again.
  const [refocus, setRefocus] = useState(0);
  useEffect(() => {
    if (refocus && !busy) pinRef.current?.focus();
  }, [refocus, busy]);
  const a = activation;

  const yes = async (value: string) => {
    if (busy || locked) return;
    setBusy(true);
    setError(null);
    try {
      const r = await activateBusiness(a.businessId, "yes", value);
      setPin("");
      setStage(r.status === "ACTIVE" ? "on" : "declined");
    } catch (e) {
      setPin("");
      const v = activationErrorView(e);
      setError(v.message);
      if (v.action === "pin") setRefocus((n) => n + 1);
      else if (v.action === "locked") setLocked(true);
      else if (v.action === "code") setStage("code");
      else if (v.action === "open") onOpen(a.businessId);
      else if (v.action === "reload") onReload();
    } finally {
      setBusy(false);
    }
  };

  const no = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await activateBusiness(a.businessId, "no");
      setStage("declined");
    } catch (e) {
      const v = activationErrorView(e);
      setError(v.message);
      if (v.action === "reload") onReload();
    } finally {
      setBusy(false);
    }
  };

  if (stage === "on") {
    return (
      <BizCard className="space-y-3 text-center">
        <CheckCircle2 className="mx-auto size-10 text-primary" />
        <p className="text-lg font-bold">{a.name} is on</p>
        <p className="text-sm text-muted-foreground">
          {a.accountNo
            ? `Its account ${a.accountNo} (${a.bank}) is ready for payments. Payments out are approved with your Nella PIN.`
            : "Payments out of the business are approved with your Nella PIN."}
        </p>
        <BizButton onClick={() => onOpen(a.businessId)}>Open {a.name}</BizButton>
      </BizCard>
    );
  }

  if (stage === "declined") {
    return (
      <BizCard className="space-y-3">
        <p className="font-semibold">Thanks for telling us</p>
        <p className="text-sm text-muted-foreground">
          Nothing was switched on. Our team will check the number on {a.name}, and you will hear
          from us here in the app if we need you.
        </p>
        <BizButton variant="outline" onClick={onReload}>
          Done
        </BizButton>
      </BizCard>
    );
  }

  if (stage === "code") {
    return (
      <div className="space-y-3">
        <p className="break-words text-lg font-bold">Switch on {a.name}</p>
        {renderCode(() => {
          setError(null);
          setStage("pin");
        })}
        <BizButton variant="ghost" onClick={() => setStage("ask")}>
          Back
        </BizButton>
      </div>
    );
  }

  return (
    <BizCard className="space-y-4 border-primary/30">
      <div className="flex gap-3">
        <Building2 className="mt-0.5 size-6 shrink-0 text-primary" />
        <div className="min-w-0">
          <p className="text-lg font-bold">Is this your business?</p>
          <p className="mt-1 text-sm text-muted-foreground">
            Our team set it up on Nella with this phone number as the owner’s. Confirm it’s yours to
            switch it on.
          </p>
        </div>
      </div>
      <dl className="divide-y divide-border rounded-xl border border-border text-sm">
        <Row label="Business" value={a.name} />
        {a.regNumber ? (
          <Row label="CAC registration" value={`${a.regType || "RC"} ${a.regNumber}`} />
        ) : null}
        {a.accountNo ? <Row label="Business account" value={`${a.accountNo} · ${a.bank}`} /> : null}
      </dl>

      {stage === "pin" ? (
        <div className="space-y-3">
          <p className="text-sm font-semibold">Enter your Nella PIN to switch it on</p>
          <DigitBoxes
            label="Your 4-digit Nella PIN"
            length={4}
            value={pin}
            secret
            disabled={busy || locked}
            invalid={!!error}
            inputRef={pinRef}
            onChange={(v) => {
              setPin(v);
              if (v.length === 4) void yes(v);
            }}
          />
          <p className="text-xs text-muted-foreground">
            The same PIN then approves the business’s payments.
          </p>
          <BizError text={error} />
          <BizButton
            busy={busy}
            disabled={pin.length !== 4 || locked}
            onClick={() => void yes(pin)}
          >
            Switch it on
          </BizButton>
          <BizButton
            variant="ghost"
            disabled={busy}
            onClick={() => {
              setPin("");
              setError(null);
              setStage("ask");
            }}
          >
            Back
          </BizButton>
        </div>
      ) : stage === "no" ? (
        <div className="space-y-3">
          <p className="text-sm">
            Tell our team {a.name} isn’t yours? Nothing is switched on, and we check the number with
            whoever asked for it.
          </p>
          <BizError text={error} />
          <div className="grid grid-cols-2 gap-2">
            <BizButton className="h-11" variant="destructive" busy={busy} onClick={() => void no()}>
              Yes, tell them
            </BizButton>
            <BizButton
              className="h-11"
              variant="outline"
              disabled={busy}
              onClick={() => setStage("ask")}
            >
              Back
            </BizButton>
          </div>
        </div>
      ) : (
        <div className="space-y-2">
          <BizError text={error} />
          <BizButton onClick={() => (setError(null), setStage(trusted ? "pin" : "code"))}>
            Yes, it’s mine
          </BizButton>
          <BizButton variant="outline" onClick={() => (setError(null), setStage("no"))}>
            No, it’s not mine
          </BizButton>
        </div>
      )}
    </BizCard>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-3 px-3 py-2.5">
      <dt className="shrink-0 text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-words text-right font-semibold">{value}</dd>
    </div>
  );
}
