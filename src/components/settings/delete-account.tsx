// "Delete my account" (28 Dec 2026; App Store guideline 5.1.1(v)). Explains
// what happens, checks that no money is left (and offers to move it out), then
// asks for the PIN in the approval sheet. The server freezes debits, signs out
// every phone and puts the request in front of our team, who finish it.
// Server: nella/src/lib/account-closure.ts.
import { useEffect, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { AlertTriangle, Check, Loader2, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  SheetGrabber,
  useSheetDrag,
} from "@/components/ui/dialog";
import { ApprovalSheet } from "@/components/chat/approval-sheet";
import { ApiError, type PublicUser } from "@/lib/api";
import { formatPhone } from "@/lib/mobile-ux";
import { logout } from "@/lib/logout";
import { forgetAccount } from "@/lib/remembered-account";
import {
  CLOSED_NOTICE_KEY,
  closeAccount,
  closurePreflight,
  type ClosureBlocker,
  type ClosurePreflight,
} from "@/lib/account-safety";

const failure = (e: unknown, fallback: string) => (e instanceof ApiError ? e.message : fallback);

/** What to say in the chat to move each kind of money out. */
const MOVE_OUT: Partial<Record<string, { label: string; say: string }>> = {
  wallet: { label: "Send it to my bank", say: "Send money" },
  card: { label: "Move card money to my wallet", say: "Withdraw from my card" },
  savings: { label: "Withdraw my savings", say: "Withdraw from savings" },
};

export function DeleteAccountSheet({
  user,
  onClose,
  onAsk,
}: {
  user: PublicUser;
  onClose: () => void;
  /** Close settings and say this in the chat (to move money out first). */
  onAsk?: ((text: string) => void) | undefined;
}) {
  const drag = useSheetDrag();
  const navigate = useNavigate();
  const [step, setStep] = useState<"explain" | "checks">("explain");
  const [reason, setReason] = useState("");
  const [checks, setChecks] = useState<ClosurePreflight | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = () => {
    setLoading(true);
    setError("");
    void closurePreflight()
      .then(setChecks)
      .catch((e: unknown) => setError(failure(e, "Couldn’t check your account. Try again.")))
      .finally(() => setLoading(false));
  };
  useEffect(() => {
    if (step === "checks") load();
  }, [step]);

  const finish = async (pin: string) => {
    setBusy(true);
    setError("");
    try {
      const r = await closeAccount(pin, reason);
      if (!r.ok) {
        if (r.blockers?.length)
          setChecks((c) => ({
            ...(c ?? { pending: null, emailOnFile: false }),
            canClose: false,
            blockers: r.blockers ?? [],
          }));
        setError(r.message);
        return;
      }
      try {
        sessionStorage.setItem(CLOSED_NOTICE_KEY, r.message);
      } catch {
        /* the log-in screen just won't repeat it */
      }
      // The server already signed out every phone: clear this one and leave.
      await logout();
      forgetAccount();
      void navigate({ to: "/auth", replace: true });
    } catch (e) {
      setError(failure(e, "Couldn’t close your account. Try again."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent
        showCloseButton={false}
        className="nella-profile nella-profile-expanded bottom-0 left-0 top-auto flex flex-col gap-0 overflow-hidden translate-x-0 translate-y-0 rounded-t-3xl p-0 sm:bottom-auto sm:left-1/2 sm:top-1/2 sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-2xl"
      >
        <SheetGrabber />
        <div {...drag} className="shrink-0 px-5 pt-1 sm:pt-6">
          <div className="-mr-2 flex items-center gap-2">
            <Trash2 className="h-5 w-5 text-destructive" aria-hidden />
            <DialogTitle className="min-w-0 flex-1">Delete my account</DialogTitle>
            <Button
              variant="ghost"
              size="icon"
              className="h-11 w-11 shrink-0 text-muted-foreground"
              aria-label="Close"
              disabled={busy}
              onClick={onClose}
            >
              <X />
            </Button>
          </div>
          <DialogDescription>Close your Nella account for good.</DialogDescription>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-4">
          {step === "explain" ? (
            <div className="space-y-4 text-sm leading-relaxed">
              <ul className="space-y-3">
                <li className="rounded-2xl bg-muted p-3">
                  <p className="font-bold">Your account closes</p>
                  <p className="mt-0.5 text-muted-foreground">
                    No money can leave it from the moment you confirm, and you’re signed out on
                    every phone. Your card, savings and saved recipients close with it. This can’t
                    be undone.
                  </p>
                </li>
                <li className="rounded-2xl bg-muted p-3">
                  <p className="font-bold">We remove your personal data</p>
                  <p className="mt-0.5 text-muted-foreground">
                    Except what Nigerian law makes us keep: CBN rules require us to keep your
                    identity and transaction records for up to five years after your account closes.
                    They are kept securely and not used to contact you.
                  </p>
                </li>
                <li className="rounded-2xl bg-muted p-3">
                  <p className="font-bold">Your money comes out first</p>
                  <p className="mt-0.5 text-muted-foreground">
                    Your Nella balance, card balance and savings must be ₦0, and no transfer can
                    still be on its way. We’ll show you what’s left and help you move it.
                  </p>
                </li>
              </ul>
              <label className="block text-xs font-semibold text-muted-foreground">
                Why are you leaving? (optional)
                <textarea
                  rows={2}
                  maxLength={300}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-input bg-card px-4 py-3 text-base text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
                />
              </label>
              <Button
                variant="destructive"
                className="h-12 w-full"
                onClick={() => setStep("checks")}
              >
                Continue
              </Button>
              <Button variant="outline" className="h-11 w-full" onClick={onClose}>
                Keep my account
              </Button>
            </div>
          ) : (
            <div className="space-y-4 text-sm">
              {loading && (
                <p className="flex items-center gap-2 text-muted-foreground">
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Checking your account…
                </p>
              )}
              {checks?.pending && (
                <p role="status" className="rounded-2xl bg-primary/10 p-4 leading-relaxed">
                  We already have your request to close this account. Our team will finish it and
                  let you know.
                </p>
              )}
              {checks && !checks.pending && checks.blockers.length > 0 && (
                <div className="space-y-2">
                  <p className="font-bold">Before your account can close</p>
                  {checks.blockers.map((b) => (
                    <Blocker key={b.key} blocker={b} onAsk={onAsk} />
                  ))}
                  <Button
                    variant="outline"
                    className="h-11 w-full"
                    disabled={loading}
                    onClick={load}
                  >
                    Check again
                  </Button>
                </div>
              )}
              {checks && !checks.pending && checks.canClose && (
                <div className="space-y-3">
                  <p className="flex items-center gap-2 font-bold text-primary">
                    <Check className="h-4 w-4" /> Nothing is left in your account
                  </p>
                  <p className="leading-relaxed text-muted-foreground">
                    When you confirm with your PIN, your account stops all payments and you’re
                    signed out.
                    {checks.emailOnFile ? " We’ll also confirm by email." : ""}
                  </p>
                  <Button
                    variant="destructive"
                    className="h-12 w-full"
                    disabled={busy}
                    onClick={() => setAsking(true)}
                  >
                    {busy ? "Closing…" : "Delete my account"}
                  </Button>
                </div>
              )}
              {error && (
                <p role="alert" className="rounded-2xl bg-destructive/10 p-3 text-destructive">
                  {error}
                </p>
              )}
              {/* A failed check (offline, server error) or an answer with nothing to act on
                  is never a dead end: the blockers block has its own "Check again". */}
              {!loading &&
                !busy &&
                Boolean(error || checks) &&
                !checks?.pending &&
                !checks?.canClose &&
                !checks?.blockers.length && (
                  <>
                    {!error && checks && (
                      <p className="rounded-2xl bg-muted p-3 leading-relaxed">
                        Your account can’t be closed just yet. Check again in a moment, or write to
                        us in Help &amp; support.
                      </p>
                    )}
                    <Button variant="outline" className="h-11 w-full" onClick={load}>
                      Check again
                    </Button>
                  </>
                )}
              <Button variant="outline" className="h-11 w-full" disabled={busy} onClick={onClose}>
                Keep my account
              </Button>
            </div>
          )}
        </div>
      </DialogContent>
      {asking && (
        <ApprovalSheet
          request={{
            // PIN only: biometrics never close an account (the server refuses them).
            purpose: "card_terminate",
            reference: "account-close",
            title: "Delete my account",
            lines: [
              { label: "Account", value: `+234 ${formatPhone(user.phone)}` },
              { label: "This can’t be undone", value: "Closes for good" },
            ],
            pinOnly: true,
          }}
          phone={user.phone}
          biometric={null}
          onResult={(approval) => {
            setAsking(false);
            if (approval && "pin" in approval) void finish(approval.pin);
          }}
        />
      )}
    </Dialog>
  );
}

function Blocker({
  blocker,
  onAsk,
}: {
  blocker: ClosureBlocker;
  onAsk?: ((text: string) => void) | undefined;
}) {
  const move = MOVE_OUT[blocker.key];
  return (
    <div className="rounded-2xl border border-border p-3">
      <p className="flex items-start gap-2 font-semibold">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" aria-hidden />
        {blocker.label}
      </p>
      {blocker.action && <p className="mt-1 pl-6 text-muted-foreground">{blocker.action}</p>}
      {move && onAsk && (
        <Button
          variant="outline"
          className="ml-6 mt-2 h-10 rounded-full px-4 text-xs font-semibold"
          onClick={() => onAsk(move.say)}
        >
          {move.label}
        </Button>
      )}
    </div>
  );
}
