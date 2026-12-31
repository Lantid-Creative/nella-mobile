import { createContext, useContext, useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowDownLeft, ArrowUpRight, Banknote, Send, ShieldCheck } from "lucide-react";
import {
  approveBusinessPayment,
  biz,
  businessApprovalOutcome,
  businessApprovals,
  declineBusinessPayment,
  naira,
  type BizApproval,
  type BizApprovalOutcome,
  type BizApprovalResult,
  type BizInvoice,
  type BizRole,
} from "@/lib/business-api";
import { ApiError } from "@/lib/api";
import { DigitBoxes } from "@/components/auth-fields";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import {
  BankListError,
  BizButton,
  BizCard,
  BizEmpty,
  BizError,
  BizField,
  BizLoading,
  errorWords,
  inputClass,
  useBankList,
  useSingleFlight,
  whenLagos,
} from "./business-ui";
import { BankAccountPrompt } from "./business-bank";

/** Naira typed by a person ("12,500.50") to kobo; NaN when it is not an amount. */
export function koboFromTyped(raw: string): number {
  const clean = raw.replace(/[₦,\s]/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(clean)) return Number.NaN;
  return Math.round(Number(clean) * 100);
}

/**
 * Money: the business balance and what came in and went out, payments waiting
 * for the owner's PIN, and a withdrawal. Owner, Manager and Accountant (the
 * server checks every call). Nothing leaves without the owner's PIN.
 */
export function MoneyTab({
  businessId,
  role,
  onOpenBank,
}: {
  businessId: string;
  role: BizRole;
  /** The business bank account's opening (owner). */
  onOpenBank: () => void;
}) {
  const wallet = useQuery({
    queryKey: ["biz", businessId, "wallet"],
    queryFn: biz.wallet,
    // One more try, then say so with a way to try again (not ten seconds of spinner).
    retry: 1,
  });
  const [withdrawing, setWithdrawing] = useState(false);
  if (wallet.isLoading) return <BizLoading />;
  if (wallet.error && !wallet.data)
    return (
      <BizError
        text={errorWords(wallet.error)}
        onRetry={() => void wallet.refetch()}
        retrying={wallet.isFetching}
      />
    );
  const w = wallet.data!;
  if (!w.accountNo) {
    return (
      <div className="space-y-4">
        {role === "Owner" ? <Approvals businessId={businessId} /> : null}
        <BankAccountPrompt role={role} onOpen={onOpenBank} />
      </div>
    );
  }
  return (
    <div className="space-y-4">
      {/* A withdrawal waits here for the owner's PIN, as on the Today tab. */}
      {role === "Owner" ? <Approvals businessId={businessId} /> : null}
      <BizCard className="bg-primary/5">
        <p className="text-xs text-muted-foreground">Business balance</p>
        <p className="mt-1 text-3xl font-bold">{naira(w.balanceMinor)}</p>
        <p className="mt-1 text-xs text-muted-foreground">
          {w.bank} · {w.accountNo}
        </p>
        <BizButton className="mt-3" onClick={() => setWithdrawing(true)}>
          <Banknote />
          Withdraw
        </BizButton>
      </BizCard>

      <section className="space-y-2">
        <h2 className="text-sm font-bold">Money in and out</h2>
        {w.entries.length ? (
          w.entries.slice(0, 30).map((e, i) => {
            const credit = e.direction === "CREDIT";
            return (
              <div
                key={`${e.ref ?? "x"}-${i}`}
                className="flex items-center gap-3 border-b border-border py-2.5"
              >
                <span
                  className={cn(
                    "flex size-9 shrink-0 items-center justify-center rounded-full",
                    credit ? "bg-emerald-500/10 text-emerald-600" : "bg-muted text-foreground",
                  )}
                >
                  {credit ? (
                    <ArrowDownLeft className="size-4" />
                  ) : (
                    <ArrowUpRight className="size-4" />
                  )}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="line-clamp-2 break-words text-sm font-medium">
                    {e.memo || (credit ? "Money in" : "Money out")}
                  </p>
                  <p className="text-xs text-muted-foreground">{whenLagos(e.createdAt)}</p>
                </div>
                <p className={cn("shrink-0 text-sm font-semibold", credit && "text-emerald-600")}>
                  {credit ? "+" : "−"}
                  {naira(e.amountMinor)}
                </p>
              </div>
            );
          })
        ) : (
          <BizEmpty
            title="Nothing yet"
            text="Money into and out of the business account shows here."
          />
        )}
      </section>

      <WithdrawSheet
        open={withdrawing}
        onClose={() => setWithdrawing(false)}
        businessId={businessId}
        isOwner={role === "Owner"}
      />
    </div>
  );
}

/** "12 people, December salaries" for a run; the payee and masked account otherwise. */
export function approvalPayeeWords(a: BizApproval): string {
  if (a.bulk) {
    const people = /^\d+\s+(people|person)$/i.test(a.toBank.trim()) ? a.toBank.trim() : "";
    return [people, a.toName].filter(Boolean).join(", ") || "a bulk payout";
  }
  // A payment to Nella (a plan): no bank or account, what it is for instead.
  if (!a.toBank && !a.toAccountLast4) return nellaPaymentWords(a);
  return `${a.toName || "the payee"} (${a.toBank} ··${a.toAccountLast4})`;
}

/** "Nella for your Starter plan, 1 month" (the server sends no bank for a payment to Nella). */
function nellaPaymentWords(a: BizApproval): string {
  const what = a.note.trim().replace(/^Nella\s+/i, "");
  return `${a.toName || "Nella"}${what ? ` for your ${what}` : ""}`;
}

/**
 * The owner number of a business linked into this login (its Owner seat on
 * another number), or null. Its payments wait for the PIN of the Nella
 * account on THAT number, which this login cannot list or approve yet (audit
 * 2, app-business-2): the app says so plainly instead of "approve it here".
 */
export const LinkedOwnerContext = createContext<string | null>(null);

/** Where a linked business's approvals wait. Never sends anyone to WhatsApp. */
export function linkedApprovalWords(phone: string): string {
  const last4 = phone.replace(/\D/g, "").slice(-4);
  return `Payments from this business wait for the PIN of the Nella account on the number ending ${last4}. Sign in to Nella with that number to approve them. Nothing leaves until then.`;
}

/** Payments waiting for this owner's PIN: withdrawals, bulk payouts, refunds, plan payments. */
export function Approvals({ businessId }: { businessId: string }) {
  const linked = useContext(LinkedOwnerContext);
  if (linked)
    return (
      <p role="status" className="rounded-xl bg-primary/10 px-3 py-2 text-sm text-primary">
        {linkedApprovalWords(linked)}
      </p>
    );
  return <ApprovalsList businessId={businessId} />;
}

/**
 * "Approve now" for one approval just asked for (a withdrawal, a refund), by
 * the reference the request returned (audit 2, app-business-16): the PIN
 * sheet opens here instead of sending the owner to find it. Falls back to
 * `fallback` when it is not in this owner's list.
 */
export function ApproveNow({
  businessId,
  reference,
  fallback,
}: {
  businessId: string;
  reference: string;
  fallback: string;
}) {
  const linked = useContext(LinkedOwnerContext);
  const [pinFor, setPinFor] = useState<BizApproval | null>(null);
  const [tried, setTried] = useState(false);
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["biz", businessId, "approvals"],
    queryFn: businessApprovals,
    enabled: !linked && !!reference && !pinFor,
  });
  const approval = (q.data || []).find((a) => a.reference === reference) ?? null;
  if (linked) return <p className="text-sm text-muted-foreground">{linkedApprovalWords(linked)}</p>;
  return (
    <div className="space-y-2">
      <p className="text-sm text-muted-foreground">
        {approval
          ? "Nothing has left yet. Approve it with your PIN now, or later under “Waiting for your PIN”."
          : tried && q.isSuccess
            ? "This payment is no longer waiting for your PIN. Check “Money in and out” to see it."
            : fallback}
      </p>
      {approval ? (
        <BizButton onClick={() => setPinFor(approval)}>
          <ShieldCheck />
          Approve now
        </BizButton>
      ) : q.isLoading && !!reference ? (
        <BizButton busy disabled>
          Approve now
        </BizButton>
      ) : null}
      <ApprovePinSheet
        approval={pinFor}
        onDone={(changed) => {
          setPinFor(null);
          if (changed) {
            setTried(true);
            void qc.invalidateQueries({ queryKey: ["biz", businessId] });
          }
        }}
      />
    </div>
  );
}

function ApprovalsList({ businessId }: { businessId: string }) {
  const [approving, setApproving] = useState<BizApproval | null>(null);
  // The tapped card shows it was pressed for one painted frame before the PIN
  // sheet (a heavy first render on a slow phone) starts to mount.
  const [opening, setOpening] = useState<string | null>(null);
  const q = useQuery({
    queryKey: ["biz", businessId, "approvals"],
    queryFn: businessApprovals,
    // The list holds only WAITING approvals: the one being paid drops out of
    // it, so it is not refreshed under an open PIN sheet.
    refetchInterval: approving ? false : 30_000,
    refetchOnWindowFocus: !approving,
  });
  // Declining cannot be undone (whoever asked starts again): one more tap.
  const [declining, setDeclining] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const qc = useQueryClient();
  const declineOnce = useSingleFlight((reference: string) => declineBusinessPayment(reference));
  const decline = useMutation({
    mutationFn: declineOnce,
    onSuccess: (r) => {
      setDeclining(null);
      setNotice(
        r.message || (r.ok ? "Turned down. Nothing left the account." : "It was not turned down."),
      );
    },
    onSettled: () => void qc.invalidateQueries({ queryKey: ["biz", businessId] }),
  });
  const openPin = (a: BizApproval) => {
    if (opening || approving) return;
    setNotice(null);
    setOpening(a.reference);
    afterPaint(() => {
      setApproving(a);
      setOpening(null);
    });
  };
  const list = q.data || [];
  // The sheet is mounted whatever the list holds: a refresh that empties the
  // list must never take the PIN sheet (or its "Done") away.
  const sheet = (
    <ApprovePinSheet
      approval={approving}
      onDone={(changed) => {
        setApproving(null);
        if (changed) void qc.invalidateQueries({ queryKey: ["biz", businessId] });
      }}
    />
  );
  const declineError = decline.error ? errorWords(decline.error) : null;
  // ONE tree whatever the list holds: returning the sheet from a different
  // place when the list is empty would remount it, and a remount in the
  // middle of a payment throws away "Sending…" and the result.
  const nothing = !list.length && !notice && !declineError;
  return (
    <section className="space-y-2" hidden={nothing}>
      {list.length ? <h2 className="text-sm font-bold">Waiting for your PIN</h2> : null}
      {list.map((a) => {
        const people = a.bulk && /^\d+\s+(people|person)$/i.test(a.toBank.trim());
        return (
          <BizCard key={a.reference} className="space-y-2">
            <div className="flex justify-between gap-2">
              <div className="min-w-0">
                <p className="line-clamp-2 break-words font-semibold">
                  {a.toName || (a.bulk ? "Bulk payout" : "Payment")}
                </p>
                <p className="text-xs text-muted-foreground">
                  {a.bulk
                    ? people
                      ? a.toBank.trim()
                      : a.toName
                        ? "Bulk payout"
                        : "Several people"
                    : !a.toBank && !a.toAccountLast4
                      ? a.note.trim().replace(/^Nella\s+/i, "") || "Nella plan"
                      : `${a.toBank} ··${a.toAccountLast4}`}
                  {a.startedBy ? ` · asked for by ${a.startedBy}` : ""}
                </p>
              </div>
              <div className="shrink-0 text-right">
                <p className="font-semibold">{naira(a.amountMinor)}</p>
                {a.feeMinor ? (
                  <p className="text-xs text-muted-foreground">+ {naira(a.feeMinor)} fee</p>
                ) : null}
              </div>
            </div>
            {declining === a.reference ? (
              <p className="text-sm text-muted-foreground">
                Decline this payment? Nothing is sent
                {a.startedBy ? `, and ${a.startedBy} has to ask again` : ""}.
              </p>
            ) : null}
            <div className="grid grid-cols-2 gap-2">
              {declining === a.reference ? (
                <>
                  <BizButton
                    className="h-11"
                    variant="destructive"
                    busy={decline.isPending}
                    onClick={() => decline.mutate(a.reference)}
                  >
                    Yes, decline
                  </BizButton>
                  <BizButton
                    className="h-11"
                    variant="outline"
                    disabled={decline.isPending}
                    onClick={() => setDeclining(null)}
                  >
                    Back
                  </BizButton>
                </>
              ) : (
                <>
                  <BizButton
                    className="h-11"
                    busy={opening === a.reference}
                    disabled={decline.isPending || opening !== null}
                    onClick={() => openPin(a)}
                  >
                    {opening === a.reference ? null : <ShieldCheck />}
                    Approve
                  </BizButton>
                  <BizButton
                    className="h-11"
                    variant="outline"
                    disabled={decline.isPending || opening !== null}
                    onClick={() => {
                      setNotice(null);
                      setDeclining(a.reference);
                    }}
                  >
                    Decline
                  </BizButton>
                </>
              )}
            </div>
          </BizCard>
        );
      })}
      {notice ? (
        <p role="status" className="rounded-xl bg-primary/10 px-3 py-2 text-sm text-primary">
          {notice}
        </p>
      ) : null}
      <BizError text={declineError} />
      {sheet}
    </section>
  );
}

/** Runs `fn` after the browser has painted the current state once. */
function afterPaint(fn: () => void): void {
  if (typeof requestAnimationFrame !== "function") {
    setTimeout(fn, 0);
    return;
  }
  requestAnimationFrame(() => setTimeout(fn, 0));
}

/** What the owner is told when the approve call got no usable answer. */
export function unknownApprovalWords(outcome: BizApprovalOutcome): string {
  switch (outcome) {
    case "waiting":
      return "That did not reach us, so nothing was sent. Enter your PIN to approve it again.";
    case "sent":
      return "This payment was approved and sent. It was not sent twice.";
    case "running":
      return "This payment is still being sent. Do not approve it again or start it afresh.";
    case "closed":
      return "This payment was turned down or ran out of time. Nothing was sent.";
    default:
      return "We could not confirm this payment. Do not send it again. Check “Money in and out” to see whether it left the account.";
  }
}

/**
 * What an approve ANSWER means for the PIN sheet (audit 2, app-business-1).
 * "unconfirmed" (the bank's answer is not known, or another phone is sending
 * it) and a lost claim ("no_pending" while RUNNING or APPROVED) are settled by
 * asking where the approval stands, never titled "Not approved": the money
 * may already have left. Clear refusals stay refusals.
 */
export function approveAnswer(
  r: BizApprovalResult,
): { kind: "done" | "retry" | "refused"; message: string } | { kind: "settle" } {
  if (r.ok) return { kind: "done", message: r.message || "Approved." };
  if (r.code === "unconfirmed") return { kind: "settle" };
  // No longer waiting because another phone is sending it, or it went.
  const status = String(r.status || "").toUpperCase();
  if (r.code === "no_pending" && (status === "RUNNING" || status === "APPROVED"))
    return { kind: "settle" };
  if (r.retryable) return { kind: "retry", message: r.message || "That did not go through." };
  return { kind: "refused", message: r.message || "That did not go through." };
}

/** True when an approve error leaves the outcome open (the money may have moved). */
export function approvalOutcomeUnknown(e: unknown): boolean {
  if (!(e instanceof ApiError)) return true;
  // No answer (offline, time-out) or a server fault: the transfer may have
  // been sent before the answer was lost. A 4xx is a clear refusal.
  return e.status === 0 || e.status >= 500;
}

type PinPhase =
  | { kind: "pin" }
  | { kind: "done"; message: string }
  /** The outcome is open: no PIN boxes, a status check and plain words. */
  | { kind: "unsure"; outcome: BizApprovalOutcome }
  /** Refused for good: nothing more to type. */
  | { kind: "refused"; message: string };

/**
 * The owner's PIN for one approval. The PIN lives only in this dialog, is sent
 * once to the approve endpoint and cleared after every answer. The dialog does
 * not close while the payment is being sent or its outcome is being checked,
 * and it holds its own copy of the approval, so the list refreshing (the
 * approval being paid is no longer "waiting") cannot take it away. An answer
 * that never came is never shown as a failure: the server is asked where the
 * approval stands, and unless it says "still waiting" the owner is told not
 * to send it again.
 */
export function ApprovePinSheet({
  approval,
  onDone,
}: {
  approval: BizApproval | null;
  /** `changed` is false when the owner only looked and closed. */
  onDone: (changed: boolean) => void;
}) {
  // The last approval shown stays in the sheet while it closes.
  const [shown, setShown] = useState<BizApproval | null>(approval);
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [phase, setPhase] = useState<PinPhase>({ kind: "pin" });
  const [refocus, setRefocus] = useState(0);
  const changed = useRef(false);
  const sending = useRef(false);
  const pinRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!approval) return;
    setShown(approval);
    setPin("");
    setError(null);
    setPhase({ kind: "pin" });
    changed.current = false;
  }, [approval]);
  // Focus returns to the PIN boxes only after they are enabled again
  // (focusing a disabled input does nothing, and the keyboard dropped).
  useEffect(() => {
    if (refocus && !busy && !checking) pinRef.current?.focus();
  }, [refocus, busy, checking]);

  const settle = async (reference: string) => {
    setChecking(true);
    const outcome = await businessApprovalOutcome(reference);
    setChecking(false);
    if (outcome === "waiting") {
      setPhase({ kind: "pin" });
      setError(unknownApprovalWords("waiting"));
      setRefocus((n) => n + 1);
    } else if (outcome === "sent") {
      setPhase({ kind: "done", message: unknownApprovalWords("sent") });
    } else setPhase({ kind: "unsure", outcome });
  };

  const send = async (value: string) => {
    const a = approval;
    // The ref closes the gap before `busy` has rendered (the fourth digit
    // and a tap on Approve can land in the same frame).
    if (!a || sending.current || phase.kind !== "pin") return;
    sending.current = true;
    setBusy(true);
    setError(null);
    changed.current = true;
    try {
      const r = approveAnswer(await approveBusinessPayment(a.reference, value));
      setPin("");
      if (r.kind === "settle") await settle(a.reference);
      else if (r.kind === "done") setPhase({ kind: "done", message: r.message });
      else if (r.kind === "retry") {
        setError(r.message);
        setRefocus((n) => n + 1);
      } else setPhase({ kind: "refused", message: r.message });
    } catch (e) {
      setPin("");
      if (approvalOutcomeUnknown(e)) await settle(a.reference);
      else setPhase({ kind: "refused", message: errorWords(e) });
    } finally {
      sending.current = false;
      setBusy(false);
    }
  };

  const locked = busy || checking;
  const close = () => {
    if (locked) return;
    onDone(changed.current);
  };
  const a = approval ?? shown;
  const title =
    phase.kind === "done"
      ? "Done"
      : phase.kind === "unsure"
        ? phase.outcome === "running"
          ? "Still being sent"
          : phase.outcome === "closed"
            ? "Not sent"
            : "Could not confirm"
        : phase.kind === "refused"
          ? "Not approved"
          : "Approve with your PIN";

  return (
    <Dialog
      open={approval !== null}
      onOpenChange={(o) => {
        if (!o) close();
      }}
    >
      <DialogContent
        className="max-h-[calc(var(--app-height,100dvh)-2rem)] w-[calc(100%-1.5rem)] max-w-sm overflow-y-auto overscroll-contain rounded-2xl duration-100"
        // A stray tap beside the sheet never drops a PIN step or a result.
        onInteractOutside={(e) => e.preventDefault()}
      >
        <DialogTitle className="break-words pr-10 leading-snug">{title}</DialogTitle>
        {a ? (
          <DialogDescription className="break-words">
            {naira(a.amountMinor)}
            {a.feeMinor ? ` + ${naira(a.feeMinor)} fee` : ""} to {approvalPayeeWords(a)}.
          </DialogDescription>
        ) : null}
        {phase.kind === "done" ? (
          <div className="space-y-3">
            <p role="status" className="text-sm">
              {phase.message}
            </p>
            <BizButton onClick={close}>Close</BizButton>
          </div>
        ) : phase.kind === "refused" ? (
          <div className="space-y-3">
            <BizError text={phase.message} />
            <BizButton onClick={close}>Close</BizButton>
          </div>
        ) : phase.kind === "unsure" ? (
          <div className="space-y-3">
            <p
              role="alert"
              className="rounded-xl bg-amber-500/10 px-3 py-2 text-sm text-amber-800 dark:text-amber-300"
            >
              {unknownApprovalWords(phase.outcome)}
            </p>
            {phase.outcome === "closed" ? null : (
              <BizButton
                variant="outline"
                busy={checking}
                onClick={() => (a ? void settle(a.reference) : undefined)}
              >
                Check again
              </BizButton>
            )}
            <BizButton disabled={checking} onClick={close}>
              Close
            </BizButton>
          </div>
        ) : (
          <div className="space-y-3">
            <DigitBoxes
              label="Your 4-digit Nella PIN"
              length={4}
              value={pin}
              secret
              disabled={locked}
              invalid={!!error}
              inputRef={pinRef}
              onChange={(v) => {
                setPin(v);
                if (v.length === 4) void send(v);
              }}
            />
            {checking ? (
              <p role="status" className="text-sm text-muted-foreground">
                No answer yet. Checking whether it was sent…
              </p>
            ) : busy ? (
              <p role="status" className="text-sm text-muted-foreground">
                Sending. Keep this open…
              </p>
            ) : null}
            <BizError text={error} />
            <BizButton busy={locked} disabled={pin.length !== 4} onClick={() => void send(pin)}>
              Approve
            </BizButton>
            <BizButton variant="ghost" disabled={locked} onClick={close}>
              Not now
            </BizButton>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** A withdrawal: checked by the server (name, limits, balance), then the owner's PIN. */
function WithdrawSheet({
  open,
  onClose,
  businessId,
  isOwner,
}: {
  open: boolean;
  onClose: () => void;
  businessId: string;
  isOwner: boolean;
}) {
  const [amount, setAmount] = useState("");
  const [account, setAccount] = useState("");
  const [bank, setBank] = useState("");
  const bankList = useBankList(open);
  const qc = useQueryClient();
  // One withdrawal request per tap sequence: each one becomes its own
  // "Waiting for your PIN" card, and approving two pays twice.
  const withdrawOnce = useSingleFlight(() => biz.withdraw(koboFromTyped(amount), account, bank));
  const req = useMutation({
    mutationFn: withdrawOnce,
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["biz", businessId] }),
  });
  const kobo = koboFromTyped(amount);
  const ready = kobo >= 10_000 && /^\d{10}$/.test(account) && !!bank;
  const typed = !req.data && Boolean(amount.trim() || account || bank);
  const close = () => {
    if (req.isPending) return;
    setAmount("");
    setAccount("");
    setBank("");
    req.reset();
    onClose();
  };
  return (
    <Dialog open={open} onOpenChange={(o) => !o && close()}>
      <DialogContent
        className="max-h-[calc(var(--app-height,100dvh)-2rem)] w-[calc(100%-1.5rem)] max-w-sm overflow-y-auto overscroll-contain rounded-2xl"
        // A tap beside the sheet does not throw away what was typed.
        onInteractOutside={(e) => {
          if (typed) e.preventDefault();
        }}
      >
        <DialogTitle className="break-words pr-10 leading-snug">Withdraw</DialogTitle>
        {req.data ? (
          <div className="space-y-3">
            <p className="text-sm">
              {naira(kobo)} to <b>{req.data.toName}</b>
              {req.data.feeMinor ? ` (fee ${naira(req.data.feeMinor)})` : ""}.
            </p>
            {isOwner ? (
              <ApproveNow
                businessId={businessId}
                reference={req.data.reference}
                fallback="Nothing has left yet. Approve it with your PIN under “Waiting for your PIN”, at the top of this page."
              />
            ) : (
              <p className="text-sm text-muted-foreground">{req.data.message}</p>
            )}
            <BizButton variant={isOwner ? "outline" : "default"} onClick={close}>
              Done
            </BizButton>
          </div>
        ) : (
          <div className="space-y-3">
            <BizField
              label="Amount (₦)"
              hint={
                kobo >= 10_000
                  ? `You are withdrawing ${naira(kobo)}.`
                  : amount.trim()
                    ? "Enter at least ₦100."
                    : undefined
              }
            >
              <input
                className={inputClass}
                inputMode="decimal"
                value={amount}
                disabled={req.isPending}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="e.g. 50,000"
              />
            </BizField>
            <BizField label="Account number" hint="The 10-digit account to send it to.">
              <input
                className={inputClass}
                inputMode="numeric"
                placeholder="0123456789"
                maxLength={10}
                value={account}
                disabled={req.isPending}
                onChange={(e) => setAccount(e.target.value.replace(/\D/g, ""))}
              />
            </BizField>
            <BizField label="Bank">
              <select
                className={inputClass}
                value={bank}
                disabled={req.isPending}
                onChange={(e) => setBank(e.target.value)}
              >
                <option value="">{bankList.loading ? "Loading banks…" : "Choose a bank"}</option>
                {bankList.list.map((b) => (
                  <option key={b.code} value={b.name}>
                    {b.name}
                  </option>
                ))}
              </select>
              <BankListError failed={bankList.failed} onRetry={bankList.retry} />
            </BizField>
            <p className="text-xs text-muted-foreground">
              Nella checks the account name first. Nothing leaves until the owner approves with
              their PIN.
            </p>
            <BizError text={req.error ? errorWords(req.error) : null} />
            <BizButton busy={req.isPending} disabled={!ready} onClick={() => req.mutate()}>
              Check and continue
            </BizButton>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** Ask a customer to pay: a one-line invoice sent to their WhatsApp with the account to pay into. */
export function RequestPaymentSheet({
  open,
  onClose,
  role,
}: {
  open: boolean;
  onClose: () => void;
  /** A cashier may not cancel an invoice (merchant-roles invoicesCancel), so no "Change details". */
  role?: BizRole;
}) {
  const mayCancel = role !== "Cashier";
  const [customer, setCustomer] = useState("");
  const [phone, setPhone] = useState("");
  const [item, setItem] = useState("");
  const [amount, setAmount] = useState("");
  // The invoice already made for exactly these details: a send that failed is
  // tried again for it, never as a second invoice.
  const made = useRef<{ key: string; invoice: BizInvoice } | null>(null);
  const [unsent, setUnsent] = useState<string | null>(null);
  const sendOnce = useSingleFlight(async () => {
    const key = JSON.stringify([customer.trim(), phone.trim(), item.trim(), koboFromTyped(amount)]);
    if (made.current?.key !== key) {
      setUnsent(null);
      made.current = {
        key,
        invoice: await biz.createPaymentInvoice(
          customer.trim(),
          phone.trim(),
          item.trim(),
          koboFromTyped(amount),
        ),
      };
    }
    const invoice = made.current.invoice;
    try {
      await biz.sendInvoice(invoice.id);
    } catch (e) {
      setUnsent(invoice.number);
      throw e;
    }
    setUnsent(null);
    return invoice;
  });
  const req = useMutation({ mutationFn: sendOnce });
  // Once an invoice is saved but not sent, its details are locked: "Send
  // again" sends that same invoice, and "Change details" cancels it first, so
  // an edit never leaves a second invoice behind (audit 2, app-business-13).
  const locked = unsent !== null && !req.data;
  const changeOnce = useSingleFlight(async () => {
    const id = made.current?.invoice.id;
    if (id) await biz.cancelInvoice(id);
  });
  const change = useMutation({
    mutationFn: changeOnce,
    onSuccess: () => {
      made.current = null;
      setUnsent(null);
      req.reset();
    },
  });
  const ready =
    customer.trim().length > 1 &&
    phone.replace(/\D/g, "").length >= 10 &&
    item.trim().length > 1 &&
    koboFromTyped(amount) >= 100;
  const typed = !req.data && Boolean(customer.trim() || phone.trim() || item.trim() || amount);
  const close = () => {
    if (req.isPending) return;
    setCustomer("");
    setPhone("");
    setItem("");
    setAmount("");
    made.current = null;
    setUnsent(null);
    req.reset();
    onClose();
  };
  return (
    <Dialog open={open} onOpenChange={(o) => !o && close()}>
      <DialogContent
        className="max-h-[calc(var(--app-height,100dvh)-2rem)] w-[calc(100%-1.5rem)] max-w-sm overflow-y-auto overscroll-contain rounded-2xl"
        onInteractOutside={(e) => {
          if (typed) e.preventDefault();
        }}
      >
        <DialogTitle className="break-words pr-10 leading-snug">Request payment</DialogTitle>
        {req.data ? (
          <div className="space-y-3">
            <p className="text-sm">
              Invoice {req.data.number} for {naira(req.data.totalMinor)} was sent to {customer} on
              WhatsApp, with your account to pay into. It is marked paid when the money lands.
            </p>
            <BizButton onClick={close}>Done</BizButton>
          </div>
        ) : (
          <div className="space-y-3">
            <BizField label="Customer’s name">
              <input
                className={inputClass}
                value={customer}
                disabled={req.isPending || locked || change.isPending}
                onChange={(e) => setCustomer(e.target.value)}
              />
            </BizField>
            <BizField label="Their WhatsApp number">
              <input
                className={inputClass}
                inputMode="tel"
                value={phone}
                disabled={req.isPending || locked || change.isPending}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="0803 123 4567"
              />
            </BizField>
            <BizField label="What it is for">
              <input
                className={inputClass}
                value={item}
                disabled={req.isPending || locked || change.isPending}
                onChange={(e) => setItem(e.target.value)}
                placeholder="e.g. 2 trays of jollof"
              />
            </BizField>
            <BizField label="Amount (₦)">
              <input
                className={inputClass}
                inputMode="decimal"
                value={amount}
                disabled={req.isPending || locked || change.isPending}
                onChange={(e) => setAmount(e.target.value)}
              />
            </BizField>
            <BizError text={req.error ? errorWords(req.error) : null} />
            <BizError text={change.error ? errorWords(change.error) : null} />
            {unsent && req.error ? (
              <p role="status" className="text-sm text-muted-foreground">
                Invoice {unsent} is saved but was not sent. “Send again” sends that same invoice.{" "}
                {mayCancel
                  ? `To change a detail, tap “Change details”: invoice ${unsent} is cancelled first.`
                  : `To change a detail, ask the owner or a manager to cancel invoice ${unsent} first.`}
              </p>
            ) : null}
            <BizButton
              busy={req.isPending}
              disabled={!ready || change.isPending}
              onClick={() => req.mutate()}
            >
              <Send />
              {unsent && req.error ? "Send again" : "Send on WhatsApp"}
            </BizButton>
            {locked && req.error && mayCancel ? (
              <BizButton
                variant="outline"
                busy={change.isPending}
                disabled={req.isPending}
                onClick={() => change.mutate()}
              >
                Change details
              </BizButton>
            ) : null}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
