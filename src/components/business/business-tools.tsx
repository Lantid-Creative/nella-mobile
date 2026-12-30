// Business tools in the app (28 Dec 2026): bulk payouts and payroll, expenses,
// refunds, reports and the invoice book — the website dashboard's own
// functions (lib/business-tools.ts). Money only leaves on the owner's PIN
// under "Waiting for your PIN"; the server checks every line and every role.
import { useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  BarChart3,
  Camera,
  FileDown,
  FileText,
  ImagePlus,
  Plus,
  Receipt,
  RotateCcw,
  Send,
  Share2,
  ShieldCheck,
  Trash2,
  Users,
} from "lucide-react";
import {
  biz,
  businessApprovals,
  naira,
  type BizApproval,
  type BizOrder,
  type BizRole,
} from "@/lib/business-api";
import {
  batchAwaitingPin,
  batchCanSubmit,
  batchOutcome,
  batchOutcomeWords,
  batchPaidMinor,
  batchRowWords,
  batchStarted,
  batchStatusWords,
  batchTotals,
  bizTools,
  filterInvoices,
  groupDays,
  invoiceStatusWords,
  koboFromCell,
  lagosMonth,
  mayMarkPaid,
  refundable,
  mayRefund,
  monthWords,
  payoutsIn,
  prevMonth,
  readPastedLines,
  refundStatusWords,
  repeatLines,
  reportCsv,
  topCustomers,
  type BizBatch,
  type BizPayee,
  type BizTool,
  type InvoiceFilter,
  type PayLineInput,
  type ReportGroup,
} from "@/lib/business-tools";
import { ApiError } from "@/lib/api";
import { base64Blob } from "@/lib/native-camera";
import { shareFile } from "@/components/cards/parts";
import { dayWords, rangeFor } from "@/components/statement-download";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import {
  BankListError,
  BizButton,
  BizCard,
  BizEmpty,
  BizError,
  BizField,
  BizLoading,
  BizScreen,
  errorWords,
  inputClass,
  phoneWords,
  useBankList,
  useSingleFlight,
  whenLagos,
} from "./business-ui";
import {
  ApproveNow,
  ApprovePinSheet,
  Approvals,
  LinkedOwnerContext,
  koboFromTyped,
  linkedApprovalWords,
} from "./business-money";
import { photoDataUrl, pickPhoto } from "./business-products";

const TOOL: Record<BizTool, { label: string; icon: typeof Users; hint: string }> = {
  payroll: { label: "Payroll", icon: Users, hint: "Pay staff and suppliers at once" },
  expenses: { label: "Expenses", icon: Receipt, hint: "What the business spent" },
  refunds: { label: "Refunds", icon: RotateCcw, hint: "Money back to a customer" },
  reports: { label: "Reports", icon: BarChart3, hint: "Sales, spend and profit" },
  invoices: { label: "Invoices", icon: FileText, hint: "Sent, overdue and paid" },
};

/** The tools as a grid (Today) or a list of buttons (More). */
export function ToolsGrid({ tools, onOpen }: { tools: BizTool[]; onOpen: (t: BizTool) => void }) {
  if (!tools.length) return null;
  return (
    <section className="space-y-2" aria-label="Business tools">
      <h2 className="text-sm font-bold">Run the business</h2>
      <div className="grid grid-cols-2 gap-2">
        {tools.map((t) => {
          const { label, icon: Icon, hint } = TOOL[t];
          return (
            <button
              key={t}
              type="button"
              onClick={() => onOpen(t)}
              className="flex min-h-16 items-center gap-3 rounded-2xl border border-border bg-card px-3 py-2 text-left"
            >
              <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
                <Icon className="size-4" />
              </span>
              <span className="min-w-0">
                <span className="block text-sm font-semibold">{label}</span>
                <span className="block text-xs leading-tight text-muted-foreground">{hint}</span>
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}

export function ToolButtons({ tools, onOpen }: { tools: BizTool[]; onOpen: (t: BizTool) => void }) {
  return (
    <>
      {tools.map((t) => {
        const { label, icon: Icon } = TOOL[t];
        return (
          <BizButton key={t} variant="outline" onClick={() => onOpen(t)}>
            <Icon />
            {label}
          </BizButton>
        );
      })}
    </>
  );
}

/** One tool as a full screen over the tabs. */
export function BusinessToolScreen({
  tool,
  businessId,
  businessName,
  role,
  onBack,
}: {
  tool: BizTool;
  businessId: string;
  businessName: string;
  role: BizRole;
  onBack: () => void;
}) {
  return (
    <BizScreen title={TOOL[tool].label} subtitle={businessName} onBack={onBack}>
      {tool === "payroll" ? <PayrollPanel businessId={businessId} role={role} /> : null}
      {tool === "expenses" ? <ExpensesPanel businessId={businessId} /> : null}
      {tool === "refunds" ? <RefundsPanel businessId={businessId} role={role} /> : null}
      {tool === "reports" ? (
        <ReportsPanel businessId={businessId} businessName={businessName} role={role} />
      ) : null}
      {tool === "invoices" ? <InvoicesPanel businessId={businessId} role={role} /> : null}
    </BizScreen>
  );
}

const sheetClass =
  "max-h-[calc(var(--app-height,100dvh)-2rem)] w-[calc(100%-1.5rem)] max-w-sm overflow-y-auto overscroll-contain rounded-2xl";

function Chips<T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: Array<[T, string]>;
  onChange: (v: T) => void;
  label: string;
}) {
  return (
    <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1" role="tablist" aria-label={label}>
      {options.map(([id, text]) => (
        <button
          key={id || "all"}
          type="button"
          role="tab"
          aria-selected={value === id}
          onClick={() => onChange(id)}
          className={cn(
            "min-h-10 shrink-0 rounded-full border px-4 text-sm font-semibold",
            value === id
              ? "border-primary bg-primary text-primary-foreground"
              : "border-border bg-card",
          )}
        >
          {text}
        </button>
      ))}
    </div>
  );
}

/**
 * A form sheet's content: a tap beside the sheet does not close it once
 * something is typed (the X, the back button and the sheet's own buttons do).
 */
function FormSheet({ dirty, children }: { dirty: boolean; children: ReactNode }) {
  return (
    <DialogContent
      className={sheetClass}
      onInteractOutside={(e) => {
        if (dirty) e.preventDefault();
      }}
    >
      {children}
    </DialogContent>
  );
}

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={cn("flex justify-between gap-3 text-sm", strong && "font-bold")}>
      <span className="text-muted-foreground">{label}</span>
      <span className="shrink-0">{value}</span>
    </div>
  );
}

// ----------------------------------------------------------------- payroll --

function PayrollPanel({ businessId, role }: { businessId: string; role: BizRole }) {
  const qc = useQueryClient();
  const list = useQuery({
    queryKey: ["biz", businessId, "batches"],
    queryFn: bizTools.batches,
    retry: 1,
  });
  const slow = useQuery({
    queryKey: ["biz", businessId, "bankSlow"],
    queryFn: bizTools.bankSlow,
    retry: false,
  });
  const second = useQuery({
    queryKey: ["biz", businessId, "secondApprovals"],
    queryFn: bizTools.secondApprovals,
    enabled: role === "Manager" || role === "Accountant",
    retry: false,
  });
  const [openId, setOpenId] = useState<string | null>(null);
  const [creating, setCreating] = useState<PayLineInput[] | null>(null);
  const decide = useMutation({
    mutationFn: ({ reference, approve }: { reference: string; approve: boolean }) =>
      bizTools.secondApprovalDecide(reference, approve),
    onSettled: () => void qc.invalidateQueries({ queryKey: ["biz", businessId] }),
  });
  return (
    <div className="space-y-4">
      {role === "Owner" ? <Approvals businessId={businessId} /> : null}
      {(second.data || []).length ? (
        <section className="space-y-2">
          <h2 className="text-sm font-bold">Needs your approval first</h2>
          <p className="text-xs text-muted-foreground">
            The owner asked you to check large payments. After you approve, it goes to the owner for
            their PIN.
          </p>
          {second.data!.map((s) => (
            <BizCard key={s.reference} className="space-y-2">
              <div className="flex justify-between gap-2">
                <div className="min-w-0">
                  <p className="break-words font-semibold">{s.to || "Payment"}</p>
                  <p className="text-xs text-muted-foreground">
                    {s.startedBy ? `Asked for by ${s.startedBy}` : ""}
                  </p>
                </div>
                <div className="shrink-0 text-right">
                  <p className="font-semibold">{naira(s.amountMinor)}</p>
                  {s.feeMinor ? (
                    <p className="text-xs text-muted-foreground">+ {naira(s.feeMinor)} fee</p>
                  ) : null}
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <BizButton
                  className="h-11"
                  busy={decide.isPending && decide.variables?.approve === true}
                  disabled={decide.isPending}
                  onClick={() => decide.mutate({ reference: s.reference, approve: true })}
                >
                  Approve
                </BizButton>
                <BizButton
                  className="h-11"
                  variant="outline"
                  disabled={decide.isPending}
                  onClick={() => decide.mutate({ reference: s.reference, approve: false })}
                >
                  Decline
                </BizButton>
              </div>
            </BizCard>
          ))}
          {decide.data ? (
            <p role="status" className="text-sm text-primary">
              {decide.data.message}
            </p>
          ) : null}
          <BizError text={decide.error ? errorWords(decide.error) : null} />
        </section>
      ) : null}
      {slow.data?.slow ? (
        <p className="rounded-xl bg-amber-500/10 px-3 py-2 text-sm text-amber-700">
          The bank is slow right now. Payments may take longer than usual to arrive.
        </p>
      ) : null}
      <BizCard className="space-y-2 bg-primary/5">
        <p className="text-sm">
          Pay many people at once: salaries, suppliers. Nella checks every account name and shows
          the fees before anything is sent. The owner approves the whole run once with their PIN.
        </p>
        <BizButton onClick={() => setCreating([])}>
          <Plus />
          New payroll run
        </BizButton>
      </BizCard>
      <SavedPayees businessId={businessId} onCreated={setOpenId} />
      <section className="space-y-2">
        <h2 className="text-sm font-bold">Runs</h2>
        {list.isLoading ? <BizLoading /> : null}
        <BizError
          text={list.error ? errorWords(list.error) : null}
          onRetry={() => void list.refetch()}
          retrying={list.isFetching}
        />
        {list.data && !list.error && !list.data.length ? (
          <BizEmpty title="No runs yet" text="Your payroll and bulk payouts show here." />
        ) : null}
        {(list.data || []).map((b) => (
          <button
            key={b.id}
            type="button"
            onClick={() => setOpenId(b.id)}
            className="flex w-full items-center justify-between gap-3 rounded-2xl border border-border bg-card px-4 py-3 text-left"
          >
            <span className="min-w-0">
              <span className="block truncate font-semibold">{b.label}</span>
              <span className="block text-xs text-muted-foreground">
                {b.lines} {b.lines === 1 ? "person" : "people"} · {whenLagos(b.createdAt)} ·{" "}
                {batchRowWords(b)}
              </span>
            </span>
            <span className="shrink-0 text-right">
              {/* A finished run shows what it paid, not what its last approval asked for. */}
              <span className="block font-semibold">
                {naira(b.status === "DONE" ? batchPaidMinor(b) : b.totalMinor)}
              </span>
              {b.feeMinor && b.status !== "DONE" ? (
                <span className="block text-xs text-muted-foreground">
                  + {naira(b.feeMinor)} fees
                </span>
              ) : null}
            </span>
          </button>
        ))}
      </section>
      <NewRunSheet
        businessId={businessId}
        start={creating}
        onClose={() => setCreating(null)}
        onCreated={(id) => {
          setCreating(null);
          setOpenId(id);
        }}
      />
      <BatchSheet
        businessId={businessId}
        role={role}
        id={openId}
        onClose={() => setOpenId(null)}
        onRepeat={(lines) => {
          setOpenId(null);
          setCreating(lines);
        }}
      />
    </div>
  );
}

/**
 * Saved payees: the people paid every month, each checked with the bank once
 * when saved (payroll-payees.ts). Tick people, adjust this month's amounts,
 * and "Pay these people" builds a run the owner approves with their PIN.
 */
function SavedPayees({
  businessId,
  onCreated,
}: {
  businessId: string;
  onCreated: (batchId: string) => void;
}) {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["biz", businessId, "payees"],
    queryFn: bizTools.payees,
    retry: 1,
  });
  const [picked, setPicked] = useState<Record<string, string>>({});
  const [label, setLabel] = useState("");
  const [editing, setEditing] = useState<BizPayee | "new" | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const refresh = () => void qc.invalidateQueries({ queryKey: ["biz", businessId] });
  const remove = useMutation({
    mutationFn: (id: string) => bizTools.payeeRemove(id),
    onSuccess: (_r, id) => {
      setRemoving(null);
      setPicked(({ [id]: _gone, ...rest }) => rest);
      refresh();
    },
  });
  const chosen = Object.entries(picked);
  const amounts = chosen.map(([id, v]) => ({ id, amountMinor: koboFromTyped(v) }));
  const ready = chosen.length > 0 && amounts.every((a) => a.amountMinor >= 10_000);
  // One run per tap sequence: a second run would wait as a second approval.
  const payOnce = useSingleFlight(() => bizTools.payPayees(label.trim() || "Payroll", amounts));
  const pay = useMutation({
    mutationFn: payOnce,
    onSuccess: (b) => {
      setPicked({});
      setLabel("");
      refresh();
      onCreated(b.id);
    },
  });
  const list = q.data || [];
  return (
    <section className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-bold">Saved people</h2>
        <button
          type="button"
          className="flex h-11 items-center gap-1 rounded-full px-3 text-sm font-semibold text-primary"
          onClick={() => setEditing("new")}
        >
          <Plus className="size-4" />
          Add
        </button>
      </div>
      {q.isLoading ? <BizLoading /> : null}
      <BizError
        text={q.error ? errorWords(q.error) : null}
        onRetry={() => void q.refetch()}
        retrying={q.isFetching}
      />
      <BizError
        text={remove.error ? errorWords(remove.error) : pay.error ? errorWords(pay.error) : null}
      />
      {q.data && !q.error && !list.length ? (
        <BizEmpty
          title="No saved people yet"
          text="Save the people you pay every month, then pay them all in a few taps."
        />
      ) : null}
      {list.map((p) => {
        const on = p.id in picked;
        return (
          <BizCard key={p.id} className="space-y-2 py-3">
            <div className="flex items-start gap-1">
              {/* The label is the 44px tap target; the box itself stays 20px. */}
              <label className="-ml-2 -mt-2 flex size-11 shrink-0 cursor-pointer items-center justify-center">
                <input
                  type="checkbox"
                  className="size-5 accent-primary"
                  aria-label={`Pay ${p.name || p.accountName}`}
                  checked={on}
                  disabled={pay.isPending}
                  onChange={(e) =>
                    setPicked((cur) => {
                      const next = { ...cur };
                      if (e.target.checked)
                        next[p.id] = p.defaultAmountMinor ? String(p.defaultAmountMinor / 100) : "";
                      else delete next[p.id];
                      return next;
                    })
                  }
                />
              </label>
              <div className="min-w-0 flex-1">
                <p className="break-words font-semibold">{p.name || p.accountName}</p>
                <p className="break-words text-xs text-muted-foreground">
                  {p.accountName} · {p.bankName} ··{p.accountNo.slice(-4)}
                </p>
              </div>
              <p className="shrink-0 text-sm font-semibold">
                {p.defaultAmountMinor ? naira(p.defaultAmountMinor) : "—"}
              </p>
            </div>
            {on ? (
              <input
                className={inputClass}
                inputMode="decimal"
                aria-label={`Amount for ${p.name || p.accountName} this time (₦)`}
                placeholder="Amount this time (₦)"
                value={picked[p.id]}
                onChange={(e) => setPicked({ ...picked, [p.id]: e.target.value })}
              />
            ) : null}
            {removing === p.id ? (
              <div className="grid grid-cols-2 gap-2">
                <BizButton
                  className="h-11"
                  variant="destructive"
                  busy={remove.isPending}
                  onClick={() => remove.mutate(p.id)}
                >
                  Yes, remove
                </BizButton>
                <BizButton
                  className="h-11"
                  variant="outline"
                  disabled={remove.isPending}
                  onClick={() => setRemoving(null)}
                >
                  Keep
                </BizButton>
              </div>
            ) : (
              <div className="flex gap-2">
                <button
                  type="button"
                  className="h-11 rounded-full border border-border px-4 text-xs font-semibold"
                  onClick={() => setEditing(p)}
                >
                  Edit
                </button>
                <button
                  type="button"
                  className="h-11 rounded-full px-4 text-xs font-semibold text-destructive"
                  onClick={() => setRemoving(p.id)}
                >
                  Remove
                </button>
              </div>
            )}
          </BizCard>
        );
      })}
      {chosen.length ? (
        <BizCard className="space-y-2 bg-primary/5">
          <input
            className={inputClass}
            aria-label="Name of this run"
            placeholder="Name of this run, e.g. December salaries"
            maxLength={80}
            value={label}
            onChange={(e) => setLabel(e.target.value)}
          />
          <p className="text-sm">
            {chosen.length} {chosen.length === 1 ? "person" : "people"} ·{" "}
            {naira(amounts.reduce((s, a) => s + (a.amountMinor > 0 ? a.amountMinor : 0), 0))} before
            fees
          </p>
          {!ready ? (
            <p className="text-xs text-muted-foreground">Give everyone ticked at least ₦100.</p>
          ) : null}
          <BizButton busy={pay.isPending} disabled={!ready} onClick={() => pay.mutate()}>
            <Send />
            Pay these {chosen.length === 1 ? "person" : "people"}
          </BizButton>
          <p className="text-xs text-muted-foreground">
            Next you see the fees. Nothing is paid until the owner approves with their PIN.
          </p>
        </BizCard>
      ) : null}
      <PayeeSheet businessId={businessId} payee={editing} onClose={() => setEditing(null)} />
    </section>
  );
}

/** Add or change a saved person. A new account or bank is checked with the bank; a new name or amount is not. */
function PayeeSheet({
  businessId,
  payee,
  onClose,
}: {
  businessId: string;
  payee: BizPayee | "new" | null;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const bankList = useBankList(payee !== null);
  const [name, setName] = useState("");
  const [account, setAccount] = useState("");
  const [bankCode, setBankCode] = useState("");
  const [amount, setAmount] = useState("");
  useEffect(() => {
    const p = payee && payee !== "new" ? payee : null;
    setName(p?.name ?? "");
    setAccount(p?.accountNo ?? "");
    setBankCode(p?.bankCode ?? "");
    setAmount(p?.defaultAmountMinor ? String(p.defaultAmountMinor / 100) : "");
  }, [payee]);
  // One save per tap sequence: a double tap must not send a second save (it
  // used up a second name check and answered "already saved").
  const saveOnce = useSingleFlight(() =>
    bizTools.payeeSave({
      ...(payee && payee !== "new" ? { id: payee.id } : {}),
      name: name.trim(),
      accountNo: account,
      bankCode,
      defaultAmountMinor: amount.trim() ? koboFromTyped(amount) : 0,
    }),
  );
  const save = useMutation({
    mutationFn: saveOnce,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["biz", businessId, "payees"] });
      onClose();
    },
  });
  useEffect(() => {
    save.reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [payee]);
  const kobo = amount.trim() ? koboFromTyped(amount) : 0;
  const ready = /^\d{10}$/.test(account) && !!bankCode && (kobo === 0 || kobo >= 10_000);
  const current = payee && payee !== "new" ? payee : null;
  // A tap beside the sheet keeps what was typed (the X and Back still close it).
  const dirty = current
    ? name !== (current.name ?? "") ||
      account !== (current.accountNo ?? "") ||
      bankCode !== (current.bankCode ?? "") ||
      amount !== (current.defaultAmountMinor ? String(current.defaultAmountMinor / 100) : "")
    : Boolean(name.trim() || account || bankCode || amount.trim());
  return (
    <Dialog open={payee !== null} onOpenChange={(o) => !o && !save.isPending && onClose()}>
      <FormSheet dirty={dirty || save.isPending}>
        <DialogTitle className="break-words pr-10 leading-snug">
          {current ? "Change saved person" : "Save a person"}
        </DialogTitle>
        <div className="space-y-3">
          <BizField label="Name">
            <input
              className={inputClass}
              value={name}
              maxLength={80}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Ada Obi"
            />
          </BizField>
          <BizField label="Account number">
            <input
              className={inputClass}
              inputMode="numeric"
              maxLength={10}
              placeholder="0123456789"
              value={account}
              onChange={(e) => setAccount(e.target.value.replace(/\D/g, ""))}
            />
          </BizField>
          <BizField label="Bank">
            <select
              className={inputClass}
              value={bankCode}
              onChange={(e) => setBankCode(e.target.value)}
            >
              <option value="">{bankList.loading ? "Loading banks…" : "Choose a bank"}</option>
              {current && !bankList.list.some((b) => b.code === current.bankCode) ? (
                <option value={current.bankCode}>{current.bankName}</option>
              ) : null}
              {bankList.list.map((b) => (
                <option key={b.code} value={b.code}>
                  {b.name}
                </option>
              ))}
            </select>
            <BankListError failed={bankList.failed} onRetry={bankList.retry} />
          </BizField>
          <BizField
            label="Usual amount (₦, optional)"
            hint={kobo > 0 && kobo < 10_000 ? "At least ₦100." : undefined}
          >
            <input
              className={inputClass}
              inputMode="decimal"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
          </BizField>
          {current?.accountName ? (
            <p className="text-xs text-muted-foreground">
              The bank says this account is {current.accountName}.
            </p>
          ) : (
            <p className="text-xs text-muted-foreground">
              Nella checks the account name with the bank when you save.
            </p>
          )}
          <BizError text={save.error ? errorWords(save.error) : null} />
          <BizButton busy={save.isPending} disabled={!ready} onClick={() => save.mutate()}>
            Save
          </BizButton>
        </div>
      </FormSheet>
    </Dialog>
  );
}

interface DraftLine {
  name: string;
  account: string;
  bank: string;
  amount: string;
}
const emptyLine = (): DraftLine => ({ name: "", account: "", bank: "", amount: "" });

/** A new run: typed one by one, pasted from a sheet, or the same people as an earlier run. */
function NewRunSheet({
  businessId,
  start,
  onClose,
  onCreated,
}: {
  businessId: string;
  start: PayLineInput[] | null;
  onClose: () => void;
  onCreated: (id: string) => void;
}) {
  const open = start !== null;
  const bankList = useBankList(open);
  const qc = useQueryClient();
  const [discarding, setDiscarding] = useState(false);
  const [label, setLabel] = useState("");
  const [mode, setMode] = useState<"type" | "paste">("type");
  const [lines, setLines] = useState<DraftLine[]>([emptyLine()]);
  const [pasted, setPasted] = useState("");
  useEffect(() => {
    if (!start) return;
    setDiscarding(false);
    setLabel("");
    setPasted("");
    setMode("type");
    setLines(
      start.length
        ? start.map((l) => ({
            name: l.note.replace(/^Salary - /, ""),
            account: l.account,
            bank: l.bank,
            amount: String(l.amountMinor / 100),
          }))
        : [emptyLine()],
    );
  }, [start]);
  const typed = lines
    .filter((l) => l.account || l.amount || l.name)
    .map((l) => ({
      account: l.account,
      bank: l.bank,
      amountMinor: koboFromCell(l.amount) ?? 0,
      note: l.name.trim() ? `Salary - ${l.name.trim()}`.slice(0, 60) : "Salary",
    }));
  const pastedRows = useMemo(() => readPastedLines(pasted), [pasted]);
  const out: PayLineInput[] =
    mode === "type"
      ? typed
      : pastedRows
          .filter((r) => !r.error)
          .map(({ account, bank, amountMinor, note }) => ({ account, bank, amountMinor, note }));
  const typedOk =
    typed.length > 0 &&
    typed.every((l) => /^\d{10}$/.test(l.account) && l.bank && l.amountMinor >= 10_000);
  const ready = mode === "type" ? typedOk : out.length > 0;
  const sum = out.reduce((s, l) => s + l.amountMinor, 0);
  // One run per tap sequence: a second run would wait as a second approval.
  const createOnce = useSingleFlight(() => bizTools.batchCreate(label.trim() || "Payroll", out));
  const create = useMutation({
    mutationFn: createOnce,
    onSuccess: (b) => {
      void qc.invalidateQueries({ queryKey: ["biz", businessId, "batches"] });
      onCreated(b.id);
    },
  });
  const set = (i: number, patch: Partial<DraftLine>) =>
    setLines((ls) => ls.map((l, n) => (n === i ? { ...l, ...patch } : l)));
  // Anything typed is asked about before it is thrown away (a tap beside the
  // sheet, the X or the back button used to drop every person entered).
  const dirty =
    Boolean(label.trim() || pasted.trim()) ||
    lines.some((l) => l.name.trim() || l.account || l.amount.trim());
  const tryClose = () => {
    if (create.isPending) return;
    if (dirty && !discarding) {
      setDiscarding(true);
      return;
    }
    setDiscarding(false);
    onClose();
  };
  // Why "Check the run" is still grey, for the first line that is not ready.
  const lineHint = (l: DraftLine): string => {
    if (!(l.account || l.amount || l.name)) return "";
    const kobo = koboFromCell(l.amount) ?? 0;
    const needs: string[] = [];
    if (!/^\d{10}$/.test(l.account)) needs.push("a 10-digit account number");
    if (!l.bank) needs.push("a bank");
    if (kobo < 10_000) needs.push("an amount of at least ₦100");
    return needs.length ? `Needs ${needs.join(", ")}.` : "";
  };
  return (
    <Dialog open={open} onOpenChange={(o) => !o && tryClose()}>
      <FormSheet dirty={dirty}>
        <DialogTitle className="break-words pr-10 leading-snug">New payroll run</DialogTitle>
        {discarding ? (
          <div className="space-y-3" role="alertdialog" aria-label="Discard this run?">
            <p className="text-sm font-semibold">Discard this run?</p>
            <p className="text-sm text-muted-foreground">
              What you typed will be lost. Nobody has been paid.
            </p>
            <div className="grid grid-cols-2 gap-2">
              <BizButton className="h-11" variant="outline" onClick={() => setDiscarding(false)}>
                Keep editing
              </BizButton>
              <BizButton className="h-11" variant="destructive" onClick={tryClose}>
                Discard
              </BizButton>
            </div>
          </div>
        ) : null}
        <div className={cn("space-y-3", discarding && "hidden")}>
          <BizField label="Name of this run">
            <input
              className={inputClass}
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="e.g. December salaries"
              maxLength={80}
            />
          </BizField>
          <div className="grid grid-cols-2 rounded-xl bg-muted p-1" role="tablist">
            {(["type", "paste"] as const).map((m) => (
              <button
                key={m}
                type="button"
                role="tab"
                aria-selected={mode === m}
                onClick={() => setMode(m)}
                className={cn(
                  "h-10 rounded-lg text-sm font-semibold",
                  mode === m ? "bg-background shadow-sm" : "text-muted-foreground",
                )}
              >
                {m === "type" ? "Add people" : "Paste a sheet"}
              </button>
            ))}
          </div>
          {mode === "type" ? (
            <div className="space-y-3">
              {lines.map((l, i) => (
                <BizCard key={i} className="space-y-2 p-3">
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-semibold text-muted-foreground">Person {i + 1}</p>
                    {lines.length > 1 ? (
                      <button
                        type="button"
                        className="flex h-11 items-center gap-1 px-2 text-xs text-destructive"
                        onClick={() => setLines((ls) => ls.filter((_x, n) => n !== i))}
                      >
                        <Trash2 className="size-3.5" />
                        Remove
                      </button>
                    ) : null}
                  </div>
                  <input
                    className={inputClass}
                    aria-label={`Person ${i + 1} name`}
                    placeholder="Name (for the narration)"
                    value={l.name}
                    onChange={(e) => set(i, { name: e.target.value })}
                  />
                  <input
                    className={inputClass}
                    aria-label={`Person ${i + 1} account number`}
                    inputMode="numeric"
                    maxLength={10}
                    placeholder="Account number"
                    value={l.account}
                    onChange={(e) => set(i, { account: e.target.value.replace(/\D/g, "") })}
                  />
                  <select
                    className={inputClass}
                    aria-label={`Person ${i + 1} bank`}
                    value={l.bank}
                    onChange={(e) => set(i, { bank: e.target.value })}
                  >
                    <option value="">
                      {bankList.loading ? "Loading banks…" : "Choose a bank"}
                    </option>
                    {l.bank && !bankList.list.some((b) => b.name === l.bank) ? (
                      <option value={l.bank}>{l.bank}</option>
                    ) : null}
                    {bankList.list.map((b) => (
                      <option key={b.code} value={b.name}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                  <input
                    className={inputClass}
                    aria-label={`Person ${i + 1} amount in naira`}
                    inputMode="decimal"
                    placeholder="Amount (₦)"
                    value={l.amount}
                    onChange={(e) => set(i, { amount: e.target.value })}
                  />
                  {lineHint(l) ? (
                    <p className="text-xs text-muted-foreground">{lineHint(l)}</p>
                  ) : null}
                </BizCard>
              ))}
              <BankListError failed={bankList.failed} onRetry={bankList.retry} />
              {lines.length < 200 ? (
                <BizButton variant="outline" onClick={() => setLines((ls) => [...ls, emptyLine()])}>
                  <Plus />
                  Add another person
                </BizButton>
              ) : null}
            </div>
          ) : (
            <div className="space-y-2">
              <textarea
                className={cn(inputClass, "h-40 py-2 font-mono text-xs")}
                aria-label="Payroll lines"
                placeholder={"account, bank, amount, name\n0123456789, GTBank, 150000, Ada Obi"}
                value={pasted}
                onChange={(e) => setPasted(e.target.value)}
              />
              <p className="text-xs text-muted-foreground">
                One person per line: account number, bank, amount in naira, name. Copy it from a
                spreadsheet.
              </p>
              {pastedRows.some((r) => r.error) ? (
                <ul className="space-y-1 text-xs text-destructive">
                  {pastedRows
                    .filter((r) => r.error)
                    .slice(0, 8)
                    .map((r) => (
                      <li key={r.line}>
                        Line {r.line}: {r.error}
                      </li>
                    ))}
                </ul>
              ) : null}
            </div>
          )}
          {out.length ? (
            <p className="text-sm">
              {out.length} {out.length === 1 ? "person" : "people"} · {naira(sum)} before fees
            </p>
          ) : null}
          <p className="text-xs text-muted-foreground">
            Next, Nella checks each account and shows the fees. Nothing is paid yet.
          </p>
          <BizError text={create.error ? errorWords(create.error) : null} />
          <BizButton busy={create.isPending} disabled={!ready} onClick={() => create.mutate()}>
            Check the run
          </BizButton>
        </div>
      </FormSheet>
    </Dialog>
  );
}

/** One run: what the server checked, the totals and fees, each line's status, then send it for the PIN. */
function BatchSheet({
  businessId,
  role,
  id,
  onClose,
  onRepeat,
}: {
  businessId: string;
  role: BizRole;
  id: string | null;
  onClose: () => void;
  onRepeat: (lines: PayLineInput[]) => void;
}) {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["biz", businessId, "batch", id],
    queryFn: () => bizTools.batch(id as string),
    enabled: !!id,
    refetchInterval: (query) => {
      const s = (query.state.data as BizBatch | undefined)?.status;
      return s === "RUNNING" || s === "AWAITING_APPROVAL" ? 10_000 : false;
    },
  });
  const [cancelling, setCancelling] = useState(false);
  const refresh = () => void qc.invalidateQueries({ queryKey: ["biz", businessId] });
  // One approval per tap sequence: every submit makes a new approval card.
  const submitOnce = useSingleFlight(() => bizTools.batchSubmit(id as string));
  const submit = useMutation({
    mutationFn: submitOnce,
    onSuccess: refresh,
  });
  const [pinFor, setPinFor] = useState<BizApproval | null>(null);
  const cancel = useMutation({
    mutationFn: () => bizTools.batchCancel(id as string),
    onSuccess: () => {
      setCancelling(false);
      refresh();
    },
  });
  useEffect(() => {
    submit.reset();
    cancel.reset();
    setCancelling(false);
    setPinFor(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);
  const b = q.data;
  const t = b ? batchTotals(b) : null;
  const o = b && batchStarted(b) ? batchOutcome(b) : null;
  const busy = submit.isPending || cancel.isPending;
  // Already with the owner: never "Send for approval" again (each send makes
  // another approval for the same run). The owner approves it from here.
  const waiting = !!b && (batchAwaitingPin(b) || (!!submit.data && b.status !== "RUNNING"));
  const isOwner = role === "Owner";
  const linked = useContext(LinkedOwnerContext);
  const approvals = useQuery({
    queryKey: ["biz", businessId, "approvals"],
    queryFn: businessApprovals,
    enabled: isOwner && !linked && waiting && !pinFor,
  });
  const approval =
    b && waiting ? runApproval(approvals.data || [], b, submit.data?.approvalRef) : null;
  return (
    <Dialog open={id !== null} onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent className={sheetClass}>
        <DialogTitle className="break-words pr-10 leading-snug">{b?.label || "Run"}</DialogTitle>
        {q.isLoading ? <BizLoading /> : null}
        <BizError
          text={q.error ? errorWords(q.error) : null}
          onRetry={() => void q.refetch()}
          retrying={q.isFetching}
        />
        {b && t ? (
          <div className="space-y-3">
            {o ? (
              // Started or finished: what happened to each line, never "0 to pay ₦0".
              <BizCard className="space-y-1.5 p-3">
                <Row label="Status" value={batchRowWords(b)} />
                {batchOutcomeWords(o) ? (
                  <p className="text-sm font-semibold">{batchOutcomeWords(o)}</p>
                ) : null}
                <Row label={`${o.paid} paid`} value={naira(o.paidMinor)} />
                {o.paidFeeMinor ? (
                  <Row label="Fees on those" value={naira(o.paidFeeMinor)} />
                ) : null}
                {o.notPaid ? (
                  <Row
                    label={`${o.notPaid} not paid (failed or held)`}
                    value={naira(o.notPaidMinor)}
                    strong
                  />
                ) : null}
                {o.checking ? (
                  <p className="pt-1 text-xs text-amber-700 dark:text-amber-400">
                    {o.checking} {o.checking === 1 ? "payment is" : "payments are"} still being
                    checked with the bank. Do not pay {o.checking === 1 ? "it" : "them"} again until
                    this settles.
                  </p>
                ) : null}
              </BizCard>
            ) : (
              <BizCard className="space-y-1.5 p-3">
                <Row label="Status" value={batchStatusWords(b.status)} />
                <Row label={`${t.ready} to pay`} value={naira(t.totalMinor)} />
                <Row label="Fees" value={naira(t.feeMinor)} />
                <Row
                  label="Total from the account"
                  value={naira(t.totalMinor + t.feeMinor)}
                  strong
                />
                {t.problems ? (
                  <p className="pt-1 text-xs text-destructive">
                    {t.problems} {t.problems === 1 ? "line" : "lines"} cannot be paid and will be
                    left out.
                  </p>
                ) : null}
              </BizCard>
            )}
            {waiting ? (
              <div className="space-y-2 rounded-xl bg-primary/10 px-3 py-3">
                <p role="status" className="text-sm text-primary">
                  {isOwner && linked
                    ? "Waiting for the owner’s PIN. Nothing is paid until it is approved."
                    : isOwner && approvals.isSuccess && !approval
                      ? "Not approved yet. Nothing has been paid."
                      : isOwner
                        ? "Waiting for your PIN. Nothing is paid until you approve."
                        : submit.data?.message || "Sent. It is waiting for the owner’s PIN."}
                </p>
                {isOwner && linked ? (
                  <p className="text-sm text-muted-foreground">{linkedApprovalWords(linked)}</p>
                ) : isOwner ? (
                  approval ? (
                    <BizButton onClick={() => setPinFor(approval)}>
                      <ShieldCheck />
                      Approve now
                    </BizButton>
                  ) : approvals.isLoading ? (
                    <BizButton busy disabled>
                      Approve now
                    </BizButton>
                  ) : approvals.isSuccess ? (
                    // Nothing waits for this owner's PIN: the approval was
                    // turned down or ran out, or a second approver checks it
                    // first. Sending again is safe: the server answers with
                    // the same approval while one is still live (audit 2,
                    // app-business-3).
                    <>
                      <p className="text-sm text-muted-foreground">
                        {submit.data?.message ||
                          "Nothing is waiting for your PIN for this run. It was turned down or ran out of time, or your second approver has to check it first."}
                      </p>
                      <BizButton
                        variant="outline"
                        busy={submit.isPending}
                        disabled={busy}
                        onClick={() => submit.mutate()}
                      >
                        <Send />
                        Send for approval again
                      </BizButton>
                    </>
                  ) : (
                    <p className="text-sm text-muted-foreground">
                      Close this and approve it under “Waiting for your PIN” on the Payroll page.
                    </p>
                  )
                ) : null}
              </div>
            ) : null}
            <BizError
              text={
                submit.error
                  ? errorWords(submit.error)
                  : cancel.error
                    ? errorWords(cancel.error)
                    : null
              }
            />
            {batchCanSubmit(b) && !submit.data && !waiting ? (
              <BizButton
                className="h-auto min-h-12 whitespace-normal py-2 leading-snug"
                busy={submit.isPending}
                disabled={busy}
                onClick={() => submit.mutate()}
              >
                <Send />
                {b.status !== "DONE"
                  ? "Send for approval"
                  : o?.notPaid
                    ? `Send ${o.notPaid} unpaid ${o.notPaid === 1 ? "payment" : "payments"} for approval again`
                    : "Send unpaid payments for approval again"}
              </BizButton>
            ) : null}
            {(b.status === "DRAFT" || b.status === "AWAITING_APPROVAL") && !cancelling ? (
              <BizButton variant="ghost" disabled={busy} onClick={() => setCancelling(true)}>
                Cancel this run
              </BizButton>
            ) : null}
            {cancelling ? (
              <div className="space-y-2 rounded-xl bg-destructive/5 p-3">
                <p className="text-sm">Cancel this run? Nobody is paid.</p>
                <div className="grid grid-cols-2 gap-2">
                  <BizButton
                    className="h-11"
                    variant="destructive"
                    busy={cancel.isPending}
                    onClick={() => cancel.mutate()}
                  >
                    Yes, cancel
                  </BizButton>
                  <BizButton
                    className="h-11"
                    variant="outline"
                    disabled={busy}
                    onClick={() => setCancelling(false)}
                  >
                    Keep it
                  </BizButton>
                </div>
              </div>
            ) : null}
            {canRepeat(b) ? (
              <BizButton variant="outline" onClick={() => onRepeat(repeatLines(b))}>
                <RotateCcw />
                Pay the same people again
              </BizButton>
            ) : null}
            <section className="space-y-2">
              <h3 className="text-sm font-bold">People</h3>
              {(b.items || []).map((l) => (
                <div key={l.seq} className="space-y-0.5 border-b border-border py-2 text-sm">
                  <div className="flex justify-between gap-2">
                    <span className="min-w-0 break-words font-medium">
                      {l.name || l.note || `Line ${l.seq}`}
                    </span>
                    <span className="shrink-0 font-semibold">{naira(l.amountMinor)}</span>
                  </div>
                  <div className="flex justify-between gap-2 text-xs text-muted-foreground">
                    <span className="min-w-0 break-words">
                      {l.bank} ··{l.account.slice(-4)}
                      {l.feeMinor ? ` · fee ${naira(l.feeMinor)}` : ""}
                    </span>
                    <span
                      className={cn(
                        "shrink-0",
                        l.status === "SENT" && "text-emerald-600",
                        (l.status === "INVALID" || l.status === "FAILED") && "text-destructive",
                      )}
                    >
                      {batchStatusWords(l.status)}
                    </span>
                  </div>
                  {l.error ? <p className="text-xs text-destructive">{l.error}</p> : null}
                </div>
              ))}
            </section>
          </div>
        ) : null}
        {/* Inside this sheet's tree, so the PIN sheet stacks over it. */}
        <ApprovePinSheet
          approval={pinFor}
          onDone={(changed) => {
            setPinFor(null);
            if (changed) {
              submit.reset();
              refresh();
            }
          }}
        />
      </DialogContent>
    </Dialog>
  );
}

/**
 * "Pay the same people again" (audit 2, app-business-4): a cancelled run, or
 * a finished one with every line settled. Not while lines failed, were held
 * or are still being checked: the re-send button covers those, and a new run
 * from all of them would pay the people already paid a second time.
 */
export function canRepeat(b: BizBatch): boolean {
  if (b.status === "CANCELLED") return true;
  if (b.status !== "DONE") return false;
  const o = batchOutcome(b);
  return !o.notPaid && !o.checking && !o.paying;
}

/**
 * The approval waiting for one run: the reference the send just returned, or
 * the newest bulk approval with the run's name and total (an older one for
 * the same run is spent: the server pays only the run's latest reference).
 */
export function runApproval(
  list: BizApproval[],
  b: BizBatch,
  approvalRef?: string | undefined,
): BizApproval | null {
  if (approvalRef) {
    const exact = list.find((a) => a.reference === approvalRef);
    if (exact) return exact;
  }
  const same = list.filter(
    (a) => a.bulk && a.toName === b.label && a.amountMinor === Number(b.totalMinor),
  );
  return same[same.length - 1] ?? null;
}

// ---------------------------------------------------------------- expenses --

const CATEGORIES = [
  "Stock",
  "Rent",
  "Salaries",
  "Transport",
  "Utilities",
  "Data & airtime",
  "Marketing",
  "Repairs",
  "Other",
];
const METHODS = ["Cash", "Transfer", "Card", "POS"];

function ExpensesPanel({ businessId }: { businessId: string }) {
  const qc = useQueryClient();
  const [month, setMonth] = useState(() => lagosMonth());
  const [category, setCategory] = useState("");
  const [adding, setAdding] = useState(false);
  const [viewing, setViewing] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const list = useQuery({
    queryKey: ["biz", businessId, "expenses", month],
    queryFn: () => bizTools.expenses(month),
    retry: 1,
  });
  const sum = useQuery({
    queryKey: ["biz", businessId, "expensesSummary", month],
    queryFn: () => bizTools.expensesSummary(month),
  });
  const remove = useMutation({
    mutationFn: (id: string) => bizTools.expenseDelete(id),
    onSuccess: () => {
      setDeleting(null);
      void qc.invalidateQueries({ queryKey: ["biz", businessId] });
    },
  });
  const months = useMemo(() => {
    const out = [lagosMonth()];
    for (let i = 0; i < 5; i += 1) out.push(prevMonth(out[out.length - 1]!));
    return out;
  }, []);
  const rows = (list.data || []).filter((e) => !category || e.category === category);
  return (
    <div className="space-y-4">
      <Chips
        label="Month"
        value={month}
        onChange={(m) => {
          setMonth(m);
          setCategory("");
        }}
        options={months.map((m) => [m, monthWords(m)])}
      />
      <BizCard className="bg-primary/5">
        <p className="text-xs text-muted-foreground">Spent in {monthWords(month)}</p>
        <p className="mt-1 text-3xl font-bold">{naira(sum.data?.totalMinor ?? 0)}</p>
        <p className="mt-1 text-xs text-muted-foreground">
          {sum.data?.count ?? 0} {sum.data?.count === 1 ? "expense" : "expenses"}
        </p>
        <BizButton className="mt-3" onClick={() => setAdding(true)}>
          <Plus />
          Record an expense
        </BizButton>
      </BizCard>
      {sum.data?.byCategory.length ? (
        <section className="space-y-1">
          <h2 className="text-sm font-bold">By category</h2>
          <p className="text-xs text-muted-foreground">Tap one to see only those.</p>
          {sum.data.byCategory.map((c) => (
            <button
              key={c.category}
              type="button"
              aria-pressed={category === c.category}
              onClick={() => setCategory(category === c.category ? "" : c.category)}
              className={cn(
                "flex w-full justify-between gap-3 rounded-xl px-3 py-2 text-left text-sm",
                category === c.category ? "bg-primary/10 font-semibold text-primary" : "",
              )}
            >
              <span>
                {c.category} · {c.count}
              </span>
              <span className="shrink-0 font-semibold">{naira(c.totalMinor)}</span>
            </button>
          ))}
        </section>
      ) : null}
      <section className="space-y-2">
        <h2 className="text-sm font-bold">{category ? category : "All expenses"}</h2>
        {list.isLoading ? <BizLoading /> : null}
        <BizError
          text={list.error ? errorWords(list.error) : null}
          onRetry={() => void list.refetch()}
          retrying={list.isFetching}
        />
        <BizError text={remove.error ? errorWords(remove.error) : null} />
        {list.data && !list.error && !rows.length ? (
          <BizEmpty
            title="No expenses here"
            text="Record what the business spends to see your real profit."
          />
        ) : null}
        {rows.map((e) => (
          <BizCard key={e.id} className="space-y-2 py-3">
            <div className="flex justify-between gap-3">
              <div className="min-w-0">
                <p className="break-words font-semibold">{e.description || e.vendor}</p>
                <p className="text-xs text-muted-foreground">
                  {dayWords(e.spentOn)} · {e.category} · {e.method}
                  {e.vendor && e.description ? ` · ${e.vendor}` : ""} · by {e.byRole}
                </p>
              </div>
              <p className="shrink-0 font-semibold">{naira(e.amountMinor)}</p>
            </div>
            {deleting === e.id ? (
              <div className="grid grid-cols-2 gap-2">
                <BizButton
                  className="h-11"
                  variant="destructive"
                  busy={remove.isPending}
                  onClick={() => remove.mutate(e.id)}
                >
                  Yes, delete
                </BizButton>
                <BizButton className="h-11" variant="outline" onClick={() => setDeleting(null)}>
                  Keep
                </BizButton>
              </div>
            ) : (
              <div className="flex gap-2">
                {e.hasReceipt ? (
                  <button
                    type="button"
                    className="h-9 rounded-full border border-border px-3 text-xs font-semibold"
                    onClick={() => setViewing(e.id)}
                  >
                    See receipt
                  </button>
                ) : null}
                <button
                  type="button"
                  className="h-9 rounded-full px-3 text-xs font-semibold text-destructive"
                  onClick={() => setDeleting(e.id)}
                >
                  Delete
                </button>
              </div>
            )}
          </BizCard>
        ))}
      </section>
      <ExpenseSheet businessId={businessId} open={adding} onClose={() => setAdding(false)} />
      <ReceiptSheet id={viewing} onClose={() => setViewing(null)} />
    </div>
  );
}

function ExpenseSheet({
  businessId,
  open,
  onClose,
}: {
  businessId: string;
  open: boolean;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const [amount, setAmount] = useState("");
  const [category, setCategory] = useState("Stock");
  const [description, setDescription] = useState("");
  const [vendor, setVendor] = useState("");
  const [method, setMethod] = useState("Cash");
  const [spentOn, setSpentOn] = useState("");
  const [receipt, setReceipt] = useState<string | null>(null);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const saveOnce = useSingleFlight(() =>
    bizTools.expenseCreate({
      amountMinor: koboFromTyped(amount),
      category,
      description: description.trim(),
      vendor: vendor.trim(),
      method,
      ...(spentOn ? { spentOn } : {}),
      ...(receipt ? { receipt } : {}),
    }),
  );
  const save = useMutation({
    mutationFn: saveOnce,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["biz", businessId] });
      close(true);
    },
  });
  const close = (force = false) => {
    if (save.isPending && !force) return;
    setAmount("");
    setDescription("");
    setVendor("");
    setSpentOn("");
    setReceipt(null);
    setPhotoError(null);
    save.reset();
    onClose();
  };
  const photo = async (source: "camera" | "library") => {
    setPhotoError(null);
    try {
      const file = await pickPhoto(source);
      if (!file) return;
      // Small enough for the server's 512 KB: a receipt is still readable at 1000px.
      setReceipt(await photoDataUrl(file, 1000));
    } catch (e) {
      setPhotoError(errorWords(e));
    }
  };
  const kobo = koboFromTyped(amount);
  const ready = kobo > 0 && (description.trim() || vendor.trim());
  return (
    <Dialog open={open} onOpenChange={(o) => !o && close()}>
      <FormSheet dirty={Boolean(amount.trim() || description.trim() || vendor.trim() || receipt)}>
        <DialogTitle className="break-words pr-10 leading-snug">Record an expense</DialogTitle>
        <div className="space-y-3">
          <BizField label="Amount (₦)" hint={kobo > 0 ? naira(kobo) : undefined}>
            <input
              className={inputClass}
              inputMode="decimal"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="e.g. 15,000"
            />
          </BizField>
          <BizField label="What it was for">
            <input
              className={inputClass}
              value={description}
              maxLength={200}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="e.g. Diesel for the generator"
            />
          </BizField>
          <BizField label="Category">
            <select
              className={inputClass}
              value={category}
              onChange={(e) => setCategory(e.target.value)}
            >
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </BizField>
          <BizField label="Paid to (optional)">
            <input
              className={inputClass}
              value={vendor}
              maxLength={120}
              onChange={(e) => setVendor(e.target.value)}
            />
          </BizField>
          <BizField label="Paid by">
            <select
              className={inputClass}
              value={method}
              onChange={(e) => setMethod(e.target.value)}
            >
              {METHODS.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </BizField>
          <BizField label="Date" hint="Leave it for today.">
            <input
              type="date"
              className={inputClass}
              value={spentOn}
              onChange={(e) => setSpentOn(e.target.value)}
            />
          </BizField>
          <div className="space-y-2">
            <p className="text-sm font-semibold">Receipt photo (optional)</p>
            {receipt ? (
              <div className="flex items-center gap-3">
                <img src={receipt} alt="Receipt" className="size-16 rounded-lg object-cover" />
                <button
                  type="button"
                  className="h-9 px-2 text-xs font-semibold text-destructive"
                  onClick={() => setReceipt(null)}
                >
                  Remove
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                <BizButton className="h-11" variant="outline" onClick={() => void photo("camera")}>
                  <Camera />
                  Take photo
                </BizButton>
                <BizButton className="h-11" variant="outline" onClick={() => void photo("library")}>
                  <ImagePlus />
                  Choose
                </BizButton>
              </div>
            )}
            <BizError text={photoError} />
          </div>
          <BizError text={save.error ? errorWords(save.error) : null} />
          <BizButton busy={save.isPending} disabled={!ready} onClick={() => save.mutate()}>
            Save expense
          </BizButton>
        </div>
      </FormSheet>
    </Dialog>
  );
}

function ReceiptSheet({ id, onClose }: { id: string | null; onClose: () => void }) {
  const q = useQuery({
    queryKey: ["biz", "expenseReceipt", id],
    queryFn: () => bizTools.expenseReceipt(id as string),
    enabled: !!id,
    staleTime: 5 * 60_000,
  });
  return (
    <Dialog open={id !== null} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className={sheetClass}>
        <DialogTitle className="break-words pr-10 leading-snug">Receipt</DialogTitle>
        {q.isLoading ? <BizLoading /> : null}
        <BizError text={q.error ? errorWords(q.error) : null} />
        {q.data ? (
          <img src={q.data.dataUrl} alt="Receipt photo" className="w-full rounded-xl" />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

// ----------------------------------------------------------------- refunds --

function RefundsPanel({ businessId, role }: { businessId: string; role: BizRole }) {
  const list = useQuery({
    queryKey: ["biz", businessId, "refunds"],
    queryFn: bizTools.refunds,
    retry: 1,
  });
  const [picking, setPicking] = useState(false);
  const [order, setOrder] = useState<BizOrder | null>(null);
  return (
    <div className="space-y-4">
      {role === "Owner" ? <Approvals businessId={businessId} /> : null}
      {mayRefund(role) ? (
        <BizCard className="space-y-2 bg-primary/5">
          <p className="text-sm">
            Send money back to a customer for a paid order, all of it or part. The owner approves it
            with their PIN. A full refund puts the goods back on the shelf once the money has gone.
          </p>
          <BizButton onClick={() => setPicking(true)}>
            <RotateCcw />
            Refund an order
          </BizButton>
        </BizCard>
      ) : null}
      <section className="space-y-2">
        <h2 className="text-sm font-bold">Refunds</h2>
        {list.isLoading ? <BizLoading /> : null}
        <BizError
          text={list.error ? errorWords(list.error) : null}
          onRetry={() => void list.refetch()}
          retrying={list.isFetching}
        />
        {list.data && !list.error && !list.data.length ? <BizEmpty title="No refunds yet" /> : null}
        {(list.data || []).map((r) => (
          <BizCard key={r.id} className="space-y-1 py-3">
            <div className="flex justify-between gap-3">
              <div className="min-w-0">
                <p className="break-words font-semibold">
                  {r.code} · {r.toName || `··${r.toAccount.slice(-4)}`}
                </p>
                <p className="text-xs text-muted-foreground">
                  {r.toBank} · {whenLagos(r.createdAt)}
                </p>
              </div>
              <p className="shrink-0 font-semibold">{naira(r.amountMinor)}</p>
            </div>
            <p className="break-words text-xs text-muted-foreground">{r.reason}</p>
            <p
              className={cn(
                "text-xs font-semibold",
                r.status === "REFUNDED"
                  ? "text-emerald-600"
                  : r.status === "FAILED"
                    ? "text-destructive"
                    : "text-amber-600",
              )}
            >
              {refundStatusWords(r.status)}
              {r.failure ? `: ${r.failure}` : ""}
            </p>
          </BizCard>
        ))}
      </section>
      <PaidOrderPicker
        businessId={businessId}
        open={picking}
        onClose={() => setPicking(false)}
        onPick={(o) => {
          setPicking(false);
          setOrder(o);
        }}
      />
      <RefundSheet
        businessId={businessId}
        order={order}
        isOwner={role === "Owner"}
        onClose={() => setOrder(null)}
      />
    </div>
  );
}

function PaidOrderPicker({
  businessId,
  open,
  onClose,
  onPick,
}: {
  businessId: string;
  open: boolean;
  onClose: () => void;
  onPick: (o: BizOrder) => void;
}) {
  const [search, setSearch] = useState("");
  const q = useQuery({
    queryKey: ["biz", businessId, "orders", ""],
    queryFn: () => biz.orders(""),
    enabled: open,
  });
  const s = search.trim().toLowerCase();
  const rows = (q.data || [])
    .filter(refundable)
    .filter(
      (o) =>
        !s ||
        o.code.toLowerCase().includes(s) ||
        (o.customer || "").toLowerCase().includes(s) ||
        (o.phone || "").includes(s.replace(/\D/g, "") || "~"),
    )
    .slice(0, 50);
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className={sheetClass}>
        <DialogTitle className="break-words pr-10 leading-snug">Which order?</DialogTitle>
        <input
          className={inputClass}
          aria-label="Find an order"
          placeholder="Order code, name or number"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        {q.isLoading ? <BizLoading /> : null}
        <BizError text={q.error ? errorWords(q.error) : null} />
        {q.data && !rows.length ? <BizEmpty title="No paid orders match" /> : null}
        <div className="space-y-2">
          {rows.map((o) => (
            <button
              key={o.id}
              type="button"
              onClick={() => onPick(o)}
              className="flex w-full items-center justify-between gap-3 rounded-2xl border border-border bg-card px-4 py-3 text-left"
            >
              <span className="min-w-0">
                <span className="block truncate font-semibold">{o.customer || "Walk-in"}</span>
                <span className="block text-xs text-muted-foreground">
                  {o.code} · {whenLagos(o.createdAt)}
                </span>
              </span>
              <span className="shrink-0 font-semibold">{naira(o.totalMinor)}</span>
            </button>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Refund one order, all or part. The server counts what is still refundable
 * under a lock on the order (two refunds at once cannot both pass) and the
 * owner approves it with their PIN.
 */
export function RefundSheet({
  businessId,
  order,
  isOwner,
  onClose,
}: {
  businessId: string;
  order: BizOrder | null;
  isOwner: boolean;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const bankList = useBankList(order !== null);
  const [amount, setAmount] = useState("");
  const [account, setAccount] = useState("");
  const [bank, setBank] = useState("");
  const [reason, setReason] = useState("");
  useEffect(() => {
    setAmount(order ? String(order.totalMinor / 100) : "");
    setAccount("");
    setBank("");
    setReason("");
  }, [order]);
  // One refund request per tap sequence: each one waits as its own approval.
  const startOnce = useSingleFlight(() =>
    bizTools.refund({
      orderId: order!.id,
      amountMinor: koboFromTyped(amount),
      toAccount: account,
      toBank: bank,
      reason: reason.trim(),
    }),
  );
  const start = useMutation({
    mutationFn: startOnce,
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["biz", businessId] }),
  });
  useEffect(() => {
    start.reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [order?.id]);
  const kobo = koboFromTyped(amount);
  const ready =
    !!order &&
    kobo >= 10_000 &&
    kobo <= order.totalMinor &&
    /^\d{10}$/.test(account) &&
    !!bank &&
    reason.trim().length > 1;
  const close = () => {
    if (start.isPending) return;
    onClose();
  };
  return (
    <Dialog open={order !== null} onOpenChange={(o) => !o && close()}>
      <FormSheet dirty={!start.data && Boolean(account || bank || reason.trim())}>
        <DialogTitle className="break-words pr-10 leading-snug">
          Refund {order?.code ?? ""}
        </DialogTitle>
        {order && start.data ? (
          <div className="space-y-3">
            <p className="text-sm">
              {naira(start.data.amountMinor)} back to <b>{start.data.toName}</b>.
            </p>
            {isOwner ? (
              <ApproveNow
                businessId={businessId}
                reference={start.data.reference}
                fallback="Nothing has left yet. Approve it with your PIN under “Waiting for your PIN”."
              />
            ) : (
              <p className="text-sm text-muted-foreground">{start.data.message}</p>
            )}
            <BizButton variant={isOwner ? "outline" : "default"} onClick={close}>
              Done
            </BizButton>
          </div>
        ) : order ? (
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground">
              {order.customer || "Walk-in"} · paid {naira(order.totalMinor)}
              {order.phone ? ` · ${phoneWords(order.phone)}` : ""}
            </p>
            <BizField
              label="Amount to refund (₦)"
              hint={
                kobo > order.totalMinor
                  ? `At most ${naira(order.totalMinor)}.`
                  : kobo >= 10_000
                    ? kobo === order.totalMinor
                      ? "The whole order."
                      : `Part of it: ${naira(kobo)}.`
                    : "At least ₦100."
              }
            >
              <input
                className={inputClass}
                inputMode="decimal"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
              />
            </BizField>
            <BizField label="Customer’s account number">
              <input
                className={inputClass}
                inputMode="numeric"
                maxLength={10}
                placeholder="0123456789"
                value={account}
                onChange={(e) => setAccount(e.target.value.replace(/\D/g, ""))}
              />
            </BizField>
            <BizField label="Their bank">
              <select className={inputClass} value={bank} onChange={(e) => setBank(e.target.value)}>
                <option value="">{bankList.loading ? "Loading banks…" : "Choose a bank"}</option>
                {bankList.list.map((b) => (
                  <option key={b.code} value={b.name}>
                    {b.name}
                  </option>
                ))}
              </select>
              <BankListError failed={bankList.failed} onRetry={bankList.retry} />
            </BizField>
            <BizField label="Why">
              <input
                className={inputClass}
                value={reason}
                maxLength={200}
                onChange={(e) => setReason(e.target.value)}
                placeholder="e.g. Returned, wrong size"
              />
            </BizField>
            <p className="text-xs text-muted-foreground">
              Nella checks the account name first. Nothing leaves until the owner approves it with
              their PIN.
            </p>
            <BizError text={start.error ? errorWords(start.error) : null} />
            <BizButton busy={start.isPending} disabled={!ready} onClick={() => start.mutate()}>
              Start refund
            </BizButton>
          </div>
        ) : null}
      </FormSheet>
    </Dialog>
  );
}

// ----------------------------------------------------------------- reports --

const PERIODS: Array<[string, string]> = [
  ["7", "7 days"],
  ["30", "30 days"],
  ["90", "3 months"],
  ["365", "12 months"],
];

function ReportsPanel({
  businessId,
  businessName,
  role,
}: {
  businessId: string;
  businessName: string;
  role: BizRole;
}) {
  const [days, setDays] = useState("30");
  const [group, setGroup] = useState<ReportGroup>("day");
  const [note, setNote] = useState<string | null>(null);
  const [sharing, setSharing] = useState(false);
  const report = useQuery({
    queryKey: ["biz", businessId, "report", days],
    queryFn: () => bizTools.report(Number(days)),
    retry: 1,
  });
  // Who paid most in the chosen period; an older server without it gives the all-time list.
  const customers = useQuery({
    queryKey: ["biz", businessId, "topCustomers", days],
    queryFn: async () => {
      try {
        return { period: true, list: await bizTools.topCustomers(Number(days)) };
      } catch (e) {
        if (!(e instanceof ApiError) || e.status !== 404) throw e;
        return { period: false, list: topCustomers(await bizTools.customers()) };
      }
    },
    retry: false,
  });
  const batches = useQuery({
    queryKey: ["biz", businessId, "batches"],
    queryFn: bizTools.batches,
    retry: false,
  });
  const r = report.data;
  const top = useMemo(() => topCustomers(customers.data?.list || []), [customers.data]);
  const payouts = useMemo(() => payoutsIn(batches.data || [], Number(days)), [batches.data, days]);
  const rows = useMemo(() => (r ? groupDays(r.days_, group) : []), [r, group]);
  const shareCsv = async () => {
    if (!r) return;
    setNote(null);
    setSharing(true);
    try {
      const csv = reportCsv(businessName, r, top, payouts);
      const res = await shareFile(
        new Blob([csv], { type: "text/csv" }),
        `Nella-report-${days}-days.csv`,
        `${businessName} report`,
      );
      if (res === "failed") setNote("Couldn’t share the report. Try again.");
    } finally {
      setSharing(false);
    }
  };
  return (
    <div className="space-y-4">
      <Chips label="Period" value={days} onChange={setDays} options={PERIODS} />
      {report.isLoading ? <BizLoading /> : null}
      <BizError
        text={report.error ? errorWords(report.error) : null}
        onRetry={() => void report.refetch()}
        retrying={report.isFetching}
      />
      {r ? (
        <>
          <div className="grid grid-cols-2 gap-3">
            <Tile label="Sales" value={naira(r.revenueMinor)} />
            <Tile
              label={r.profitMinor < 0 ? "Loss" : "Profit"}
              value={naira(Math.abs(r.profitMinor))}
              tone={r.profitMinor < 0 ? "bad" : "good"}
            />
            <Tile label="Expenses" value={naira(r.expensesMinor)} />
            <Tile label="Cost of goods" value={naira(r.costMinor)} />
            <Tile label="Orders" value={String(r.orders)} />
            <Tile label="Average order" value={naira(r.aovMinor)} />
            <Tile label="Bulk payouts" value={naira(payouts)} />
            <Tile
              label="Repeat buyers"
              value={r.buyers ? `${r.repeatBuyers} of ${r.buyers}` : "0"}
            />
          </div>
          <p className="text-xs text-muted-foreground">
            Profit is sales, less what the goods cost, less expenses. Bulk payouts are runs that
            finished in the period.
          </p>
          <section className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-bold">Over time</h2>
              <div
                className="flex rounded-full bg-muted p-0.5"
                role="tablist"
                aria-label="Group by"
              >
                {(["day", "week", "month"] as const).map((g) => (
                  <button
                    key={g}
                    type="button"
                    role="tab"
                    aria-selected={group === g}
                    onClick={() => setGroup(g)}
                    className={cn(
                      "h-8 rounded-full px-3 text-xs font-semibold",
                      group === g ? "bg-background shadow-sm" : "text-muted-foreground",
                    )}
                  >
                    {g === "day" ? "Day" : g === "week" ? "Week" : "Month"}
                  </button>
                ))}
              </div>
            </div>
            {rows.length ? (
              <Bars rows={rows} group={group} />
            ) : (
              <BizEmpty title="No sales or spend in this period" />
            )}
          </section>
          {r.topProducts.length ? (
            <section className="space-y-1">
              <h2 className="text-sm font-bold">Top products</h2>
              {r.topProducts.map((p) => (
                <div
                  key={p.name}
                  className="flex justify-between gap-3 border-b border-border py-2 text-sm"
                >
                  <span className="min-w-0 break-words">
                    {p.name} <span className="text-muted-foreground">× {p.qty}</span>
                  </span>
                  <span className="shrink-0 text-right">
                    <span className="block font-semibold">{naira(p.revenueMinor)}</span>
                    <span className="block text-xs text-muted-foreground">
                      profit {naira(p.profitMinor)}
                    </span>
                  </span>
                </div>
              ))}
            </section>
          ) : null}
          {top.length ? (
            <section className="space-y-1">
              <h2 className="text-sm font-bold">Top customers</h2>
              <p className="text-xs text-muted-foreground">
                {customers.data?.period
                  ? "By what they paid in this period."
                  : "All time, by what they have spent."}
              </p>
              {top.map((c) => (
                <div
                  key={c.id}
                  className="flex justify-between gap-3 border-b border-border py-2 text-sm"
                >
                  <span className="min-w-0">
                    <span className="block break-words">{c.name || phoneWords(c.phone)}</span>
                    <span className="block text-xs text-muted-foreground">
                      {c.orders} {c.orders === 1 ? "order" : "orders"}
                    </span>
                  </span>
                  <span className="shrink-0 font-semibold">{naira(c.spentMinor)}</span>
                </div>
              ))}
            </section>
          ) : null}
          {r.channels.length ? (
            <section className="space-y-1">
              <h2 className="text-sm font-bold">Where sales came from</h2>
              {r.channels.map((c) => (
                <Row
                  key={c.channel}
                  label={`${c.channel === "WHATSAPP" ? "WhatsApp" : c.channel === "WEB" ? "Shop" : c.channel === "POS" ? "Counter" : c.channel} · ${c.orders}`}
                  value={naira(c.revenueMinor)}
                />
              ))}
            </section>
          ) : null}
          <BizButton variant="outline" busy={sharing} onClick={() => void shareCsv()}>
            <Share2 />
            Share as a spreadsheet (CSV)
          </BizButton>
          <BizError text={note} />
        </>
      ) : null}
      {role !== "Cashier" ? <BusinessStatement businessId={businessId} /> : null}
    </div>
  );
}

function Tile({ label, value, tone }: { label: string; value: string; tone?: "good" | "bad" }) {
  return (
    <div className="rounded-2xl border border-border bg-card p-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p
        className={cn(
          "mt-1 break-words text-lg font-bold",
          tone === "good" && "text-emerald-600",
          tone === "bad" && "text-destructive",
        )}
      >
        {value}
      </p>
    </div>
  );
}

function Bars({
  rows,
  group,
}: {
  rows: Array<{ key: string; revenueMinor: number; expensesMinor: number }>;
  group: ReportGroup;
}) {
  const max = Math.max(1, ...rows.map((r) => Math.max(r.revenueMinor, r.expensesMinor)));
  const label = (k: string) =>
    group === "month" ? monthWords(k) : group === "week" ? `Week of ${dayWords(k)}` : dayWords(k);
  return (
    <div className="space-y-2">
      <div className="flex gap-3 text-xs text-muted-foreground">
        <span className="flex items-center gap-1">
          <span className="size-2 rounded-full bg-primary" /> Sales
        </span>
        <span className="flex items-center gap-1">
          <span className="size-2 rounded-full bg-amber-500" /> Expenses
        </span>
      </div>
      {rows.slice(0, 31).map((r) => (
        <div key={r.key} className="space-y-1">
          <div className="flex justify-between gap-2 text-xs">
            <span className="text-muted-foreground">{label(r.key)}</span>
            <span className="font-semibold">
              {naira(r.revenueMinor)}
              {r.expensesMinor ? (
                <span className="font-normal text-muted-foreground">
                  {" "}
                  · −{naira(r.expensesMinor)}
                </span>
              ) : null}
            </span>
          </div>
          <div className="h-1.5 rounded-full bg-muted">
            <div
              className="h-1.5 rounded-full bg-primary"
              style={{ width: `${Math.round((r.revenueMinor / max) * 100)}%` }}
            />
          </div>
          {r.expensesMinor ? (
            <div className="h-1.5 rounded-full bg-muted">
              <div
                className="h-1.5 rounded-full bg-amber-500"
                style={{ width: `${Math.round((r.expensesMinor / max) * 100)}%` }}
              />
            </div>
          ) : null}
        </div>
      ))}
    </div>
  );
}

const STATEMENT_RANGES: Array<["this_month" | "last_month" | "three_months", string]> = [
  ["this_month", "This month"],
  ["last_month", "Last month"],
  ["three_months", "Last 3 months"],
];

/** The business account statement as the bank-style PDF the website makes (statementPdf). */
function BusinessStatement({ businessId }: { businessId: string }) {
  const [key, setKey] = useState<(typeof STATEMENT_RANGES)[number][0]>("this_month");
  const range = rangeFor(key);
  const totals = useQuery({
    queryKey: ["biz", businessId, "statement", range.from, range.to],
    queryFn: () => bizTools.statement(range.from, range.to),
    retry: false,
  });
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const pdf = async () => {
    setBusy(true);
    setNote(null);
    try {
      const r = await bizTools.statementPdf(range.from, range.to);
      const res = await shareFile(
        base64Blob(r.base64, "application/pdf"),
        r.filename,
        "Business statement",
      );
      if (res === "failed") setNote("Couldn’t save the PDF. Try again.");
    } catch (e) {
      setNote(errorWords(e, "Couldn’t get that statement right now. Try again."));
    } finally {
      setBusy(false);
    }
  };
  const t = totals.data;
  return (
    <section
      className="space-y-3 rounded-2xl border border-border bg-card p-4"
      aria-label="Business statement"
    >
      <div>
        <h2 className="text-sm font-bold">Business statement (PDF)</h2>
        <p className="mt-0.5 text-xs text-muted-foreground">
          Every naira in and out of the business account, for your accountant or the bank.
        </p>
      </div>
      <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Statement dates">
        {STATEMENT_RANGES.map(([k, label]) => (
          <button
            key={k}
            type="button"
            role="radio"
            aria-checked={key === k}
            onClick={() => setKey(k)}
            className={cn(
              "h-10 rounded-full border px-4 text-xs font-semibold",
              key === k ? "border-primary bg-primary text-primary-foreground" : "border-border",
            )}
          >
            {label}
          </button>
        ))}
      </div>
      <p className="text-xs text-muted-foreground">
        {dayWords(range.from)} to {dayWords(range.to)}
      </p>
      {t && t.accountNo ? (
        <div className="space-y-1">
          <Row label="Money in" value={naira(t.inMinor)} />
          <Row label="Money out" value={naira(t.outMinor)} />
          <Row label="Closing balance" value={naira(t.closingMinor)} strong />
        </div>
      ) : t && !t.accountNo ? (
        <p className="text-sm text-muted-foreground">
          The statement starts once the business bank account is open.
        </p>
      ) : null}
      <BizButton
        variant="outline"
        busy={busy}
        disabled={!!t && !t.accountNo}
        onClick={() => void pdf()}
      >
        <FileDown />
        Save or share the PDF
      </BizButton>
      <BizError text={note} />
    </section>
  );
}

// ---------------------------------------------------------------- invoices --

const INVOICE_FILTERS: Array<[InvoiceFilter, string]> = [
  ["", "All"],
  ["open", "Unpaid"],
  ["OVERDUE", "Overdue"],
  ["DRAFT", "Not sent"],
  ["PAID", "Paid"],
];

function InvoicesPanel({ businessId, role }: { businessId: string; role: BizRole }) {
  const qc = useQueryClient();
  const [filter, setFilter] = useState<InvoiceFilter>("open");
  const [openId, setOpenId] = useState<string | null>(null);
  const [confirmPaid, setConfirmPaid] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const q = useQuery({
    queryKey: ["biz", businessId, "invoices"],
    queryFn: bizTools.invoices,
    retry: 1,
  });
  const refresh = () => void qc.invalidateQueries({ queryKey: ["biz", businessId] });
  // One WhatsApp send per tap sequence.
  const sendOnce = useSingleFlight((id: string) => bizTools.invoiceSend(id));
  const send = useMutation({
    mutationFn: sendOnce,
    onSuccess: () => {
      setDone("Sent on WhatsApp.");
      refresh();
    },
  });
  const paid = useMutation({
    mutationFn: (id: string) => bizTools.invoicePaid(id),
    onSuccess: () => {
      setConfirmPaid(null);
      setDone("Marked as paid.");
      refresh();
    },
  });
  const rows = filterInvoices(q.data || [], filter).filter((i) => i.kind !== "QUOTE");
  const owed = (q.data || [])
    .filter((i) => i.kind !== "QUOTE" && ["SENT", "OVERDUE", "PART_PAID"].includes(i.status))
    .reduce((s, i) => s + (Number(i.balanceMinor) || 0), 0);
  return (
    <div className="space-y-3">
      <BizCard className="bg-primary/5">
        <p className="text-xs text-muted-foreground">Customers still owe you</p>
        <p className="mt-1 text-3xl font-bold">{naira(owed)}</p>
      </BizCard>
      <Chips label="Invoice status" value={filter} onChange={setFilter} options={INVOICE_FILTERS} />
      {done ? (
        <p
          role="status"
          className="rounded-xl bg-primary/10 px-3 py-2 text-sm font-semibold text-primary"
        >
          {done}
        </p>
      ) : null}
      {q.isLoading ? <BizLoading /> : null}
      <BizError
        text={q.error ? errorWords(q.error) : null}
        onRetry={() => void q.refetch()}
        retrying={q.isFetching}
      />
      <BizError
        text={send.error ? errorWords(send.error) : paid.error ? errorWords(paid.error) : null}
      />
      {q.data && !q.error && !rows.length ? (
        <BizEmpty title="No invoices here" text="Use “Request payment” on Today to send one." />
      ) : null}
      {rows.map((i) => {
        const open = openId === i.id;
        const unpaid = ["DRAFT", "SENT", "OVERDUE", "PART_PAID"].includes(i.status);
        return (
          <BizCard key={i.id} className="py-3">
            <button
              type="button"
              className="flex w-full items-center justify-between gap-3 text-left"
              aria-expanded={open}
              onClick={() => {
                setDone(null);
                setConfirmPaid(null);
                setOpenId(open ? null : i.id);
              }}
            >
              <span className="min-w-0">
                <span className="block truncate font-semibold">{i.customer}</span>
                <span className="block text-xs text-muted-foreground">
                  {i.number}
                  {i.dueAt ? ` · due ${dayWords(String(i.dueAt).slice(0, 10))}` : ""}
                </span>
              </span>
              <span className="shrink-0 text-right">
                <span className="block font-semibold">{naira(i.totalMinor)}</span>
                <span
                  className={cn(
                    "block text-xs",
                    i.status === "OVERDUE"
                      ? "text-destructive"
                      : i.status === "PAID"
                        ? "text-emerald-600"
                        : "text-muted-foreground",
                  )}
                >
                  {invoiceStatusWords(i.status)}
                </span>
              </span>
            </button>
            {open ? (
              <div className="mt-3 space-y-2 border-t border-border pt-3">
                {i.items.map((l, n) => (
                  <div key={n} className="flex justify-between gap-3 text-sm">
                    <span className="min-w-0 break-words">
                      {l.qty} × {l.name}
                    </span>
                    <span className="shrink-0">{naira(l.qty * l.priceMinor)}</span>
                  </div>
                ))}
                {i.amountPaidMinor > 0 && i.status !== "PAID" ? (
                  <Row label="Paid so far" value={naira(i.amountPaidMinor)} />
                ) : null}
                {i.balanceMinor > 0 && i.status !== "PAID" ? (
                  <Row label="Still owed" value={naira(i.balanceMinor)} strong />
                ) : null}
                {i.phone ? (
                  <p className="text-xs text-muted-foreground">{phoneWords(i.phone)}</p>
                ) : null}
                {unpaid && !i.phone ? (
                  <p className="text-xs text-muted-foreground">
                    No WhatsApp number on this invoice, so it cannot be sent from here.
                  </p>
                ) : null}
                {unpaid && confirmPaid === i.id ? (
                  <div className="space-y-2 rounded-xl bg-primary/5 p-3">
                    <p className="text-sm">
                      Mark {i.number} as paid in full? Only do this if the money reached you another
                      way (cash, another bank). A transfer to your Nella account that names the
                      invoice marks it paid by itself.
                    </p>
                    <div className="grid grid-cols-2 gap-2">
                      <BizButton
                        className="h-11"
                        busy={paid.isPending}
                        onClick={() => paid.mutate(i.id)}
                      >
                        Yes, it’s paid
                      </BizButton>
                      <BizButton
                        className="h-11"
                        variant="outline"
                        disabled={paid.isPending}
                        onClick={() => setConfirmPaid(null)}
                      >
                        Back
                      </BizButton>
                    </div>
                  </div>
                ) : unpaid ? (
                  <div className="grid grid-cols-2 gap-2 pt-1">
                    <BizButton
                      className="h-11"
                      variant="outline"
                      busy={send.isPending && send.variables === i.id}
                      disabled={send.isPending || !i.phone}
                      onClick={() => {
                        setDone(null);
                        send.mutate(i.id);
                      }}
                    >
                      <Send />
                      {i.status === "DRAFT" ? "Send" : "Send again"}
                    </BizButton>
                    {mayMarkPaid(role) ? (
                      <BizButton className="h-11" onClick={() => setConfirmPaid(i.id)}>
                        Mark paid
                      </BizButton>
                    ) : (
                      <span />
                    )}
                  </div>
                ) : null}
              </div>
            ) : null}
          </BizCard>
        );
      })}
    </div>
  );
}
