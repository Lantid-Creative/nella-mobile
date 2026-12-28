import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowDownLeft, ArrowUpRight, Banknote, Send, ShieldCheck } from "lucide-react";
import {
  approveBusinessPayment,
  biz,
  businessApprovals,
  declineBusinessPayment,
  naira,
  type BizApproval,
  type BizRole,
} from "@/lib/business-api";
import { banks, type Bank } from "@/lib/api";
import { DigitBoxes } from "@/components/auth-fields";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import {
  BizButton,
  BizCard,
  BizEmpty,
  BizError,
  BizField,
  BizLoading,
  errorWords,
  inputClass,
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
  const wallet = useQuery({ queryKey: ["biz", businessId, "wallet"], queryFn: biz.wallet });
  const [withdrawing, setWithdrawing] = useState(false);
  if (wallet.isLoading) return <BizLoading />;
  if (wallet.error) return <BizError text={errorWords(wallet.error)} />;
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

/** Payments waiting for this owner's PIN: withdrawals, bulk payouts, refunds, plan payments. */
export function Approvals({ businessId }: { businessId: string }) {
  const q = useQuery({
    queryKey: ["biz", businessId, "approvals"],
    queryFn: businessApprovals,
    refetchInterval: 30_000,
  });
  const [approving, setApproving] = useState<BizApproval | null>(null);
  // Declining cannot be undone (whoever asked starts again): one more tap.
  const [declining, setDeclining] = useState<string | null>(null);
  const qc = useQueryClient();
  const decline = useMutation({
    mutationFn: (reference: string) => declineBusinessPayment(reference),
    onSuccess: () => setDeclining(null),
    onSettled: () => void qc.invalidateQueries({ queryKey: ["biz", businessId] }),
  });
  const list = q.data || [];
  if (!list.length) return null;
  return (
    <section className="space-y-2">
      <h2 className="text-sm font-bold">Waiting for your PIN</h2>
      {list.map((a) => (
        <BizCard key={a.reference} className="space-y-2">
          <div className="flex justify-between gap-2">
            <div className="min-w-0">
              <p className="truncate font-semibold">
                {a.bulk ? a.toName || "Bulk payout" : a.toName || "Payment"}
              </p>
              <p className="text-xs text-muted-foreground">
                {a.bulk ? "Bulk payout" : `${a.toBank} ··${a.toAccountLast4}`}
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
                <BizButton className="h-11" onClick={() => setApproving(a)}>
                  <ShieldCheck />
                  Approve
                </BizButton>
                <BizButton
                  className="h-11"
                  variant="outline"
                  disabled={decline.isPending}
                  onClick={() => setDeclining(a.reference)}
                >
                  Decline
                </BizButton>
              </>
            )}
          </div>
        </BizCard>
      ))}
      <BizError text={decline.error ? errorWords(decline.error) : null} />
      <ApprovePinSheet
        approval={approving}
        onDone={() => {
          setApproving(null);
          void qc.invalidateQueries({ queryKey: ["biz", businessId] });
        }}
      />
    </section>
  );
}

/**
 * The owner's PIN for one approval. The PIN lives only in this dialog, is sent
 * once to the approve endpoint and cleared after every answer. The dialog does
 * not close while the payment is being sent; after a lost answer the owner
 * approves the same reference again (the server answers "already approved"
 * and never pays twice).
 */
export function ApprovePinSheet({
  approval,
  onDone,
}: {
  approval: BizApproval | null;
  onDone: () => void;
}) {
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const pinRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    setPin("");
    setError(null);
    setDone(null);
  }, [approval?.reference]);

  const send = async (value: string) => {
    if (!approval || busy) return;
    setBusy(true);
    setError(null);
    try {
      const r = await approveBusinessPayment(approval.reference, value);
      setPin("");
      if (r.ok) setDone(r.message || "Approved.");
      else {
        setError(r.message || "That did not go through.");
        if (r.retryable) pinRef.current?.focus();
      }
    } catch (e) {
      setPin("");
      // No answer: the same reference can be approved again safely (the
      // server answers "already approved" and never pays twice).
      setError(
        errorWords(
          e,
          "We could not confirm it. Check your connection and approve again. It will not be sent twice.",
        ),
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={approval !== null}
      onOpenChange={(o) => {
        if (!o && !busy) onDone();
      }}
    >
      <DialogContent className="max-h-[calc(var(--app-height,100dvh)-2rem)] w-[calc(100%-1.5rem)] max-w-sm overflow-y-auto overscroll-contain rounded-2xl">
        <DialogTitle className="break-words pr-10 leading-snug">
          {done ? "Done" : "Approve with your PIN"}
        </DialogTitle>
        {approval ? (
          <DialogDescription>
            {naira(approval.amountMinor)}
            {approval.feeMinor ? ` + ${naira(approval.feeMinor)} fee` : ""} to{" "}
            {approval.toName || "the payee"}
            {approval.bulk ? "" : ` (${approval.toBank} ··${approval.toAccountLast4})`}.
          </DialogDescription>
        ) : null}
        {done ? (
          <div className="space-y-3">
            <p className="text-sm">{done}</p>
            <BizButton onClick={onDone}>Close</BizButton>
          </div>
        ) : (
          <div className="space-y-3">
            <DigitBoxes
              label="Your 4-digit Nella PIN"
              length={4}
              value={pin}
              secret
              disabled={busy}
              invalid={!!error}
              inputRef={pinRef}
              onChange={(v) => {
                setPin(v);
                if (v.length === 4) void send(v);
              }}
            />
            <BizError text={error} />
            <BizButton busy={busy} disabled={pin.length !== 4} onClick={() => void send(pin)}>
              Approve
            </BizButton>
            <BizButton variant="ghost" disabled={busy} onClick={onDone}>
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
  const [bankList, setBankList] = useState<Bank[]>([]);
  const qc = useQueryClient();
  useEffect(() => {
    if (open && !bankList.length)
      void banks()
        .then(setBankList)
        .catch(() => setBankList([]));
  }, [open, bankList.length]);
  const req = useMutation({
    mutationFn: () => biz.withdraw(koboFromTyped(amount), account, bank),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["biz", businessId] }),
  });
  const kobo = koboFromTyped(amount);
  const ready = kobo >= 10_000 && /^\d{10}$/.test(account) && !!bank;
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
      <DialogContent className="max-h-[calc(var(--app-height,100dvh)-2rem)] w-[calc(100%-1.5rem)] max-w-sm overflow-y-auto overscroll-contain rounded-2xl">
        <DialogTitle className="break-words pr-10 leading-snug">Withdraw</DialogTitle>
        {req.data ? (
          <div className="space-y-3">
            <p className="text-sm">
              {naira(kobo)} to <b>{req.data.toName}</b>
              {req.data.feeMinor ? ` (fee ${naira(req.data.feeMinor)})` : ""}.
            </p>
            <p className="text-sm text-muted-foreground">
              {isOwner
                ? "Nothing has left yet. Approve it with your PIN under “Waiting for your PIN”, at the top of this page."
                : req.data.message}
            </p>
            <BizButton onClick={close}>Done</BizButton>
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
                onChange={(e) => setAccount(e.target.value.replace(/\D/g, ""))}
              />
            </BizField>
            <BizField label="Bank">
              <select className={inputClass} value={bank} onChange={(e) => setBank(e.target.value)}>
                <option value="">Choose a bank</option>
                {bankList.map((b) => (
                  <option key={b.code} value={b.name}>
                    {b.name}
                  </option>
                ))}
              </select>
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
export function RequestPaymentSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [customer, setCustomer] = useState("");
  const [phone, setPhone] = useState("");
  const [item, setItem] = useState("");
  const [amount, setAmount] = useState("");
  const req = useMutation({
    mutationFn: () =>
      biz.requestPayment(customer.trim(), phone.trim(), item.trim(), koboFromTyped(amount)),
  });
  const ready =
    customer.trim().length > 1 &&
    phone.replace(/\D/g, "").length >= 10 &&
    item.trim().length > 1 &&
    koboFromTyped(amount) >= 100;
  const close = () => {
    if (req.isPending) return;
    setCustomer("");
    setPhone("");
    setItem("");
    setAmount("");
    req.reset();
    onClose();
  };
  return (
    <Dialog open={open} onOpenChange={(o) => !o && close()}>
      <DialogContent className="max-h-[calc(var(--app-height,100dvh)-2rem)] w-[calc(100%-1.5rem)] max-w-sm overflow-y-auto overscroll-contain rounded-2xl">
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
                onChange={(e) => setCustomer(e.target.value)}
              />
            </BizField>
            <BizField label="Their WhatsApp number">
              <input
                className={inputClass}
                inputMode="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="0803 123 4567"
              />
            </BizField>
            <BizField label="What it is for">
              <input
                className={inputClass}
                value={item}
                onChange={(e) => setItem(e.target.value)}
                placeholder="e.g. 2 trays of jollof"
              />
            </BizField>
            <BizField label="Amount (₦)">
              <input
                className={inputClass}
                inputMode="decimal"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
              />
            </BizField>
            <BizError text={req.error ? errorWords(req.error) : null} />
            <BizButton busy={req.isPending} disabled={!ready} onClick={() => req.mutate()}>
              <Send />
              Send on WhatsApp
            </BizButton>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
