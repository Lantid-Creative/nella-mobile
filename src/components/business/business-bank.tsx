// The business bank account, opened in the app (owner, 27 Dec 2026: "signed-in
// app users must never need WhatsApp"). The same opening as the chat's "open
// business bank account", on the same server row: a director's BVN (the server
// holds it encrypted for 30 minutes), then the same director's NIN, and our
// partner bank opens the account in the business's name. Neither number is
// kept on the phone: each lives in this screen's memory until it is sent.
import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CheckCircle2,
  CircleHelp,
  Clock,
  Copy,
  Landmark,
  Loader2,
  Share2,
  ShieldCheck,
  UserRound,
  X,
} from "lucide-react";
import {
  bankAccount,
  bankAccountBvn,
  bankAccountCancel,
  bankAccountNin,
  type BizRole,
} from "@/lib/business-api";
import {
  bankErrorView,
  bankStep,
  countdownWords,
  heldSecondsLeft,
  type BankStep,
  type BizBankAccount,
} from "@/lib/business-setup";
import { shareTextNative } from "@/lib/native-share";
import { SUPPORT_EMAIL } from "@/lib/store-links";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle, SheetGrabber } from "@/components/ui/dialog";
import { SupportPanel } from "@/components/menu-panels";
import { ElevenDigits } from "@/components/signup-flow";
import { cn } from "@/lib/utils";
import { BizButton, BizCard, BizError, BizLoading, BizScreen } from "./business-ui";

/** "Open a business bank account": the Money tab and Today when there is none yet. */
export function BankAccountPrompt({
  role,
  onOpen,
  compact,
}: {
  role: BizRole;
  onOpen: () => void;
  /** Today: one line and the button. */
  compact?: boolean;
}) {
  const owner = role === "Owner";
  return (
    <BizCard className={cn("space-y-3", compact && "border-primary/30 bg-primary/5")}>
      <div className="flex gap-3">
        <Landmark className="mt-0.5 size-5 shrink-0 text-primary" />
        <div className="min-w-0">
          <p className="font-semibold">No business bank account yet</p>
          <p className="mt-1 text-sm text-muted-foreground">
            {owner
              ? compact
                ? "Open one here in about 2 minutes, so customers can pay you by transfer."
                : "Open one here in the app, in your business’s name. You need a director’s BVN and NIN. It takes about 2 minutes."
              : "Only the business owner can open it, in their Nella app."}
          </p>
        </div>
      </div>
      {owner ? <BizButton onClick={onOpen}>Open a business bank account</BizButton> : null}
    </BizCard>
  );
}

/** Help & support as a sheet, from wherever a step needs our team. */
export function BizSupportSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        showCloseButton={false}
        className="nella-sheet left-0 top-auto flex max-h-[calc(var(--app-height,100dvh)-1rem)] flex-col gap-0 overflow-hidden translate-x-0 translate-y-0 rounded-t-3xl p-0 sm:left-1/2 sm:max-w-md sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-2xl"
      >
        <SheetGrabber />
        <div className="flex shrink-0 items-center gap-2 px-5 pb-3 pt-1 sm:pt-5">
          <DialogTitle className="min-w-0 flex-1 text-lg font-extrabold">
            Help & support
          </DialogTitle>
          <Button
            variant="ghost"
            size="icon"
            className="-mr-2 h-11 w-11 shrink-0 rounded-full text-muted-foreground"
            aria-label="Close"
            onClick={onClose}
          >
            <X className="size-5!" />
          </Button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
          {open ? <SupportPanel category="Something else" email={SUPPORT_EMAIL} /> : null}
        </div>
      </DialogContent>
    </Dialog>
  );
}

const STEP_TITLE: Partial<Record<BankStep, string>> = {
  bvn: "Step 1 of 2",
  nin: "Step 2 of 2",
};

export function BusinessBankScreen({
  businessId,
  businessName,
  onBack,
  onOpenPersonal,
}: {
  businessId: string;
  businessName: string;
  onBack: () => void;
  /** A business-only sign-in: open a personal account first (then come back here). */
  onOpenPersonal?: (() => void) | undefined;
}) {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["biz", businessId, "bank"],
    queryFn: () => bankAccount(businessId),
    retry: false,
    // While the bank is opening it, look again every few seconds.
    refetchInterval: (query) => (query.state.data?.status === "opening" ? 5000 : false),
  });
  const [account, setAccount] = useState<BizBankAccount | null>(null);
  // A step the owner chose (Start → BVN), over what the status says.
  const [chosen, setChosen] = useState<BankStep | null>(null);
  const [bvn, setBvn] = useState("");
  const [nin, setNin] = useState("");
  const [busy, setBusy] = useState<"bvn" | "nin" | "cancel" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [support, setSupport] = useState<string | null>(null);
  const [helpOpen, setHelpOpen] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  const current = account ?? q.data ?? null;
  useEffect(() => {
    if (q.data) setAccount(q.data);
  }, [q.data]);

  const step: BankStep | null =
    busy === "nin" ? "opening" : (chosen ?? (current ? bankStep(current, now) : null));

  // The held BVN's countdown: once a second while the NIN step is up.
  const left = current?.status === "awaiting_nin" ? heldSecondsLeft(current.bvnHeldUntil, now) : 0;
  useEffect(() => {
    if (step !== "nin") return;
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [step]);
  useEffect(() => {
    if (step === "nin" && current?.status === "awaiting_nin" && left === 0) {
      setChosen("bvn");
      setNin("");
      setError("The BVN is kept for 30 minutes only, and that time has passed. Enter it again.");
    }
  }, [step, left, current?.status]);

  const landed = (next: BizBankAccount) => {
    setAccount(next);
    setChosen(null);
    setNow(Date.now());
    qc.setQueryData(["biz", businessId, "bank"], next);
    if (next.status === "open")
      void qc.invalidateQueries({ queryKey: ["biz", businessId, "wallet"] });
  };

  const refused = (e: unknown) => {
    const v = bankErrorView(e);
    switch (v.action) {
      case "fix_bvn":
      case "fix_nin":
      case "retry":
      case "code":
        setError(v.message);
        return;
      case "bvn":
        setChosen("bvn");
        setNin("");
        setError(v.message);
        return;
      case "personal":
        setChosen("personal_needed");
        setError(null);
        return;
      case "support":
        setChosen(null);
        setSupport(v.message);
        return;
      case "reload":
        setChosen(null);
        setError(v.message);
        void q.refetch();
        return;
    }
  };

  const sendBvn = async () => {
    if (bvn.length !== 11 || busy) return;
    setBusy("bvn");
    setError(null);
    setSupport(null);
    try {
      landed(await bankAccountBvn(businessId, bvn));
      setBvn("");
    } catch (e) {
      refused(e);
    } finally {
      setBusy(null);
    }
  };

  const sendNin = async () => {
    if (nin.length !== 11 || busy) return;
    setBusy("nin");
    setError(null);
    setSupport(null);
    try {
      landed(await bankAccountNin(businessId, nin));
    } catch (e) {
      refused(e);
    } finally {
      setNin("");
      setBusy(null);
    }
  };

  const startAgain = async () => {
    if (busy) return;
    setBusy("cancel");
    setError(null);
    try {
      landed(await bankAccountCancel(businessId));
      setChosen("bvn");
    } catch (e) {
      refused(e);
    } finally {
      setBusy(null);
    }
  };

  const name = current?.name || businessName;
  return (
    <BizScreen
      title="Business bank account"
      subtitle={step && STEP_TITLE[step] ? `${STEP_TITLE[step]} · ${name}` : name}
      onBack={onBack}
    >
      {!current ? (
        q.error ? (
          <div className="space-y-3">
            <BizError text={bankErrorView(q.error).message} />
            <BizButton onClick={() => void q.refetch()}>Try again</BizButton>
          </div>
        ) : (
          <BizLoading />
        )
      ) : support ? (
        <div className="space-y-4">
          <BizCard className="space-y-2 border-amber-500/40 bg-amber-500/5">
            <p className="font-semibold">The bank could not open it yet</p>
            <p className="text-sm text-muted-foreground">{support}</p>
          </BizCard>
          <BizButton onClick={() => setHelpOpen(true)}>
            <CircleHelp />
            Message our team
          </BizButton>
          <BizButton variant="ghost" onClick={onBack}>
            Back
          </BizButton>
        </div>
      ) : step === "open" ? (
        <AccountOpen account={current} onDone={onBack} />
      ) : step === "opening" ? (
        <div className="space-y-4 pt-6 text-center" role="status">
          <Loader2 className="mx-auto size-10 animate-spin text-primary" />
          <p className="text-lg font-bold">Opening your account</p>
          <p className="text-sm text-muted-foreground">
            The bank is opening {name}’s account. This usually takes under a minute. Please keep
            this screen open.
          </p>
          {busy !== "nin" ? (
            <BizButton variant="outline" onClick={() => void q.refetch()} busy={q.isFetching}>
              Check again
            </BizButton>
          ) : null}
        </div>
      ) : step === "failed" ? (
        <div className="space-y-4">
          <BizCard className="space-y-2 border-destructive/30 bg-destructive/5">
            <p className="font-semibold">The account was not opened</p>
            <p className="text-sm text-muted-foreground">
              {current.failure?.message ||
                "The bank could not open the account with those details. Check that the BVN and NIN belong to the same director, then try again."}
            </p>
          </BizCard>
          <BizError text={error} />
          {current.failure?.reason === "bank" || !current.failure ? (
            <BizButton onClick={() => (setError(null), setChosen("bvn"))}>Try again</BizButton>
          ) : null}
          <BizButton
            variant={current.failure?.reason === "bank" || !current.failure ? "ghost" : "default"}
            onClick={() => setHelpOpen(true)}
          >
            <CircleHelp />
            Message our team
          </BizButton>
        </div>
      ) : step === "agent_only" ? (
        <div className="space-y-4">
          <BizCard className="space-y-2">
            <p className="font-semibold">Sales agent only</p>
            <p className="text-sm text-muted-foreground">
              {name} is on Nella for the sales agent only, so it has no Nella bank account. To add
              one, message our team.
            </p>
          </BizCard>
          <BizButton onClick={() => setHelpOpen(true)}>
            <CircleHelp />
            Message our team
          </BizButton>
        </div>
      ) : step === "personal_needed" ? (
        <div className="space-y-4">
          <BizCard className="space-y-2 border-primary/30 bg-primary/5">
            <UserRound className="size-6 text-primary" />
            <p className="font-semibold">First, your personal Nella account</p>
            <p className="text-sm text-muted-foreground">
              A business bank account is opened by a verified Nella customer. Open your personal
              account (about 2 minutes), and you come straight back here to open {name}’s.
            </p>
          </BizCard>
          {onOpenPersonal ? (
            <BizButton onClick={onOpenPersonal}>Open my personal account</BizButton>
          ) : (
            <BizButton onClick={() => setHelpOpen(true)}>
              <CircleHelp />
              Message our team
            </BizButton>
          )}
          <BizButton variant="ghost" onClick={onBack}>
            Not now
          </BizButton>
        </div>
      ) : step === "bvn" ? (
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            void sendBvn();
          }}
        >
          <StepDots at={1} />
          <div>
            <p className="text-lg font-bold">A director’s BVN</p>
            <p className="mt-1 text-sm text-muted-foreground">
              Any director of {name}. Dial *565*0# on the line they registered it with if it’s not
              handy.
            </p>
          </div>
          <ElevenDigits label="Director’s BVN" value={bvn} onChange={setBvn} />
          <BizError text={error} />
          <BizButton type="submit" busy={busy === "bvn"} disabled={bvn.length !== 11}>
            Continue
          </BizButton>
          <p className="flex gap-2 text-xs text-muted-foreground">
            <ShieldCheck className="size-4 shrink-0" />
            Nella holds it encrypted for 30 minutes while you enter the NIN, then drops it. It is
            never used to move money.
          </p>
        </form>
      ) : step === "nin" ? (
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            void sendNin();
          }}
        >
          <StepDots at={2} />
          <div>
            <p className="text-lg font-bold">The same director’s NIN</p>
            <p className="mt-1 text-sm text-muted-foreground">
              It must belong to the director whose BVN you entered. Then the bank opens the account.
            </p>
          </div>
          <p
            className="flex items-center gap-2 rounded-xl bg-muted px-3 py-2 text-sm"
            role="timer"
            aria-live="off"
          >
            <Clock className="size-4 shrink-0 text-primary" />
            <span>
              BVN held for <b className="tabular-nums">{countdownWords(left)}</b>
            </span>
          </p>
          <ElevenDigits label="Director’s NIN" value={nin} onChange={setNin} />
          <BizError text={error} />
          <BizButton type="submit" disabled={nin.length !== 11}>
            Open the account
          </BizButton>
          <BizButton
            type="button"
            variant="ghost"
            busy={busy === "cancel"}
            onClick={() => void startAgain()}
          >
            Use a different BVN
          </BizButton>
        </form>
      ) : (
        <div className="space-y-4">
          <BizCard className="space-y-3">
            <Landmark className="size-6 text-primary" />
            <p className="text-lg font-bold">Open {name}’s bank account</p>
            <p className="text-sm text-muted-foreground">
              A current account in your business’s name at our partner bank. Customers pay it by
              transfer; you see the balance and withdraw here, approved with your PIN.
            </p>
            <ul className="space-y-2 text-sm">
              <li className="flex gap-2">
                <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-primary" />A director’s BVN
              </li>
              <li className="flex gap-2">
                <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-primary" />
                The same director’s NIN
              </li>
              <li className="flex gap-2">
                <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-primary" />
                About 2 minutes
              </li>
            </ul>
          </BizCard>
          <BizError text={error} />
          <BizButton onClick={() => (setError(null), setChosen("bvn"))}>Start</BizButton>
          <p className="text-center text-xs text-muted-foreground">
            The bank checks the business details our team already has (CAC registration, address).
          </p>
        </div>
      )}
      <BizSupportSheet open={helpOpen} onClose={() => setHelpOpen(false)} />
    </BizScreen>
  );
}

function StepDots({ at }: { at: 1 | 2 }) {
  return (
    <div className="grid grid-cols-2 gap-1.5" aria-hidden>
      {[1, 2].map((n) => (
        <span key={n} className={cn("h-1.5 rounded-full", n <= at ? "bg-primary" : "bg-muted")} />
      ))}
    </div>
  );
}

function AccountOpen({ account, onDone }: { account: BizBankAccount; onDone: () => void }) {
  const [note, setNote] = useState<string | null>(null);
  const details = `${account.name}\n${account.accountNo ?? ""}\n${account.bank ?? ""}`;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(account.accountNo ?? "");
      setNote("Account number copied");
    } catch {
      setNote("Couldn’t copy. Press and hold the number to select it.");
    }
  };
  const share = async () => {
    const r = await shareTextNative(details, `${account.name}: account details`);
    if (r === null) {
      if (typeof navigator.share === "function") {
        await navigator.share({ text: details }).catch(() => undefined);
      } else void copy();
    } else if (r === "failed") setNote("Couldn’t open sharing. Copy the number instead.");
  };
  return (
    <div className="space-y-4 pt-2">
      <div className="text-center">
        <CheckCircle2 className="mx-auto size-12 text-primary" />
        <p className="mt-2 text-lg font-bold">{account.name}’s account is open</p>
        <p className="mt-1 text-sm text-muted-foreground">
          Customers can pay it by transfer. Your balance and withdrawals are on the Money tab.
        </p>
      </div>
      <BizCard className="space-y-1 bg-primary/5 text-center">
        <p className="text-xs text-muted-foreground">Account number</p>
        <p className="select-all text-3xl font-bold tracking-wider tabular-nums">
          {account.accountNo}
        </p>
        <p className="text-sm text-muted-foreground">{account.bank}</p>
        <p className="break-words text-sm font-semibold">{account.name}</p>
      </BizCard>
      <div className="grid grid-cols-2 gap-2">
        <BizButton variant="outline" onClick={() => void copy()}>
          <Copy />
          Copy
        </BizButton>
        <BizButton variant="outline" onClick={() => void share()}>
          <Share2 />
          Share
        </BizButton>
      </div>
      {note ? (
        <p role="status" className="text-center text-sm text-muted-foreground">
          {note}
        </p>
      ) : null}
      <BizButton onClick={onDone}>Done</BizButton>
    </div>
  );
}
