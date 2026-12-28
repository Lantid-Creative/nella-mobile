import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  CalendarClock,
  Lock,
  PiggyBank,
  Plus,
  Repeat,
  Target,
  Trash2,
  Wallet,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  createGoal,
  deleteGoal,
  getSavings,
  isRefusal,
  savingsExecute,
  savingsProducts,
  savingsQuote,
  setAutosave,
  type Quote,
  type SavingsProduct,
} from "@/lib/api-v2";
import type { CardContext, SavingsCard as SavingsData, SavingsPlan } from "@/lib/cards";
import { cn } from "@/lib/utils";
import {
  ActionButton,
  ActionRow,
  AmountSheet,
  CardShell,
  FIELD,
  Notice,
  ProgressRing,
  Sheet,
  Toast,
  approveAndExecute,
  errorText,
  getQuote,
  longDate,
  money,
  parseNaira,
  useToast,
} from "./parts";

type Mode = "deposit" | "withdraw" | "lock" | "goal" | "autosave" | null;

const LOCK_DAYS = [30, 90, 180, 365];
const QUOTE_FRESH_MS = 150_000;

function PlanIcon({ plan }: { plan: SavingsPlan }) {
  if (plan.kind === "goal" && plan.targetKobo) {
    const value = plan.balanceKobo / plan.targetKobo;
    return (
      <ProgressRing
        value={value}
        size={42}
        stroke={4}
        label={`${Math.round(Math.min(1, value) * 100)}% of goal`}
      >
        <span className="text-[10px] font-bold tabular-nums">
          {Math.min(100, Math.round(value * 100))}%
        </span>
      </ProgressRing>
    );
  }
  const Icon = plan.kind === "locked" ? Lock : plan.kind === "goal" ? Target : Wallet;
  return (
    <span className="grid h-[42px] w-[42px] shrink-0 place-items-center rounded-full bg-primary/10 text-primary">
      <Icon aria-hidden className="h-4 w-4" />
    </span>
  );
}

export function SavingsCard({ card: initial, ctx }: { card: SavingsData; ctx: CardContext }) {
  const [data, setData] = useState(initial);
  const [mode, setMode] = useState<Mode>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [toast, showToast] = useToast();
  const [products, setProducts] = useState<SavingsProduct[]>([]);
  const [target, setTarget] = useState<string>("");
  useEffect(() => setData(initial), [initial]);

  const refresh = async () => {
    try {
      setData(await getSavings());
    } catch {
      /* keep the last figures */
    }
  };

  useEffect(() => {
    if (mode !== "lock") return;
    let active = true;
    savingsProducts()
      .then((list) => {
        if (active) setProducts(list.filter((p) => p.kind === "locked"));
      })
      .catch(() => {
        if (active) setProducts([]);
      });
    return () => {
      active = false;
    };
  }, [mode]);

  const run = async (quote: Quote, title: string) => {
    setMode(null);
    setBusy(true);
    setError("");
    try {
      const outcome = await approveAndExecute({
        ctx,
        quote,
        purpose: "savings",
        title,
        execute: savingsExecute,
      });
      if (outcome.state === "done") {
        ctx.post(outcome.message);
        await refresh();
      } else if (outcome.state !== "cancelled") setError(outcome.message);
    } finally {
      setBusy(false);
    }
  };

  const goals = data.plans.filter((p) => p.kind === "goal");
  const withdrawable = data.plans.filter((p) => p.kind !== "locked");
  const interest = data.plans.reduce((sum, p) => sum + (p.interestKobo || 0), 0);

  return (
    <CardShell
      icon={PiggyBank}
      title="Your savings"
      subtitle={interest > 0 ? `${money(interest)} interest earned` : "Grow your money with Nella"}
    >
      <p className="text-[28px] font-extrabold leading-tight tracking-tight tabular-nums">
        {money(data.totalKobo)}
      </p>
      {data.autosave && (
        <p className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
          <Repeat aria-hidden className="h-3.5 w-3.5" />
          {data.autosave.active
            ? `Autosave ${money(data.autosave.amountKobo)} ${data.autosave.frequency}`
            : "Autosave is paused"}
        </p>
      )}

      {data.plans.length > 0 ? (
        <ul className="mt-3 space-y-2">
          {data.plans.map((plan) => (
            <li
              key={plan.id}
              className="flex items-center gap-3 rounded-xl bg-muted/60 px-3 py-2.5"
            >
              <PlanIcon plan={plan} />
              <div className="min-w-0 flex-1">
                <p className="line-clamp-2 text-sm font-semibold leading-tight [overflow-wrap:anywhere]">
                  {plan.product}
                </p>
                <p className="line-clamp-2 text-[11px] leading-snug text-muted-foreground">
                  {plan.kind === "goal" && plan.targetKobo
                    ? `Target ${money(plan.targetKobo)}`
                    : plan.maturesAt
                      ? `Unlocks ${longDate(plan.maturesAt)}`
                      : "Withdraw any time"}
                  {data.interestLive && plan.ratePct ? ` · ${plan.ratePct}% p.a.` : ""}
                </p>
              </div>
              <div className="shrink-0 text-right">
                <p className="text-sm font-bold tabular-nums">{money(plan.balanceKobo)}</p>
                {plan.interestKobo > 0 && (
                  <p className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                    +{money(plan.interestKobo)}
                  </p>
                )}
              </div>
              {plan.kind === "goal" && (
                <button
                  type="button"
                  aria-label={`Delete goal ${plan.product}`}
                  onClick={() => {
                    if (plan.balanceKobo > 0) {
                      setError("Withdraw the money in this goal before deleting it.");
                      return;
                    }
                    deleteGoal(plan.id)
                      .then((res) => {
                        if (!res.ok) throw new Error(res.message || "Couldn’t delete that goal.");
                        showToast("Goal deleted");
                        return refresh();
                      })
                      .catch((e: unknown) =>
                        setError(e instanceof Error ? e.message : "Couldn’t delete that goal."),
                      );
                  }}
                  className="tap-44 grid h-8 w-8 shrink-0 place-items-center rounded-full text-muted-foreground hover:bg-accent hover:text-destructive"
                >
                  <Trash2 aria-hidden className="h-3.5 w-3.5" />
                </button>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <Notice className="mt-3">
          {data.interestLive
            ? "No savings yet. Put money aside any time, lock it for higher interest, or save toward a goal."
            : "No savings yet. Put money aside any time, lock it away until a date you choose, or save toward a goal."}
        </Notice>
      )}

      <Toast message={toast} />
      {busy && <Notice className="mt-2">Waiting for your approval…</Notice>}
      {error && (
        <Notice tone="error" className="mt-2">
          {error}
        </Notice>
      )}

      <ActionRow className="mt-3">
        <ActionButton
          icon={ArrowDownToLine}
          variant="primary"
          disabled={busy}
          onClick={() => {
            setTarget("");
            setMode("deposit");
          }}
        >
          Add money
        </ActionButton>
        <ActionButton
          icon={ArrowUpFromLine}
          disabled={busy || !withdrawable.some((p) => p.balanceKobo > 0)}
          onClick={() => {
            setTarget(withdrawable.find((p) => p.balanceKobo > 0)?.id ?? "");
            setMode("withdraw");
          }}
        >
          Withdraw
        </ActionButton>
        <ActionButton icon={Lock} disabled={busy} onClick={() => setMode("lock")}>
          Lock
        </ActionButton>
        <ActionButton icon={Plus} disabled={busy} onClick={() => setMode("goal")}>
          New goal
        </ActionButton>
        <ActionButton icon={Repeat} disabled={busy} onClick={() => setMode("autosave")}>
          Autosave
        </ActionButton>
      </ActionRow>

      <AmountSheet
        open={mode === "deposit" || mode === "withdraw"}
        onClose={() => setMode(null)}
        title={mode === "withdraw" ? "Withdraw to your wallet" : "Add to savings"}
        description={
          mode === "withdraw"
            ? "Money goes back to your Nella wallet."
            : "Money moves from your Nella wallet into savings."
        }
        maxNaira={
          mode === "withdraw"
            ? (withdrawable.find((p) => p.id === target)?.balanceKobo ?? 0) / 100
            : undefined
        }
        submitLabel="Continue"
        onSubmit={async (amountNaira) => {
          const action = mode === "withdraw" ? "withdraw" : "deposit";
          const q = await getQuote(() =>
            savingsQuote({ action, amountNaira, ...(target ? { product: target } : {}) }),
          );
          if ("error" in q) return q.error;
          await run(q.quote, action === "withdraw" ? "Withdraw savings" : "Add to savings");
          return undefined;
        }}
      >
        {(mode === "withdraw" ? withdrawable : goals).length > 0 && (
          <PlanPicker
            plans={mode === "withdraw" ? withdrawable : goals}
            value={target}
            onChange={setTarget}
            allowAnytime={mode === "deposit"}
          />
        )}
      </AmountSheet>

      <LockSheet
        open={mode === "lock"}
        onClose={() => setMode(null)}
        products={products}
        interestLive={data.interestLive === true}
        onConfirm={(quote) => run(quote, "Lock savings")}
      />

      <GoalSheet
        open={mode === "goal"}
        onClose={() => setMode(null)}
        onCreated={async (name) => {
          setMode(null);
          showToast(`Goal “${name}” created`);
          await refresh();
        }}
      />

      <AutosaveSheet
        open={mode === "autosave"}
        onClose={() => setMode(null)}
        current={data.autosave}
        onSaved={async (message) => {
          setMode(null);
          showToast(message);
          await refresh();
        }}
      />
    </CardShell>
  );
}

function PlanPicker({
  plans,
  value,
  onChange,
  allowAnytime,
}: {
  plans: SavingsPlan[];
  value: string;
  onChange: (id: string) => void;
  allowAnytime?: boolean;
}) {
  const options = [
    ...(allowAnytime ? [{ id: "", label: "Anytime savings" }] : []),
    ...plans.map((p) => ({ id: p.id, label: `${p.product} · ${money(p.balanceKobo)}` })),
  ];
  return (
    <div role="radiogroup" aria-label="Which plan" className="flex flex-wrap gap-2">
      {options.map((o) => (
        <button
          key={o.id || "anytime"}
          type="button"
          role="radio"
          aria-checked={value === o.id}
          onClick={() => onChange(o.id)}
          className={cn(
            "tap-44 rounded-full border px-3 py-1.5 text-xs font-semibold",
            value === o.id ? "border-primary bg-primary/10 text-primary" : "border-border",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function LockSheet({
  open,
  onClose,
  products,
  interestLive,
  onConfirm,
}: {
  open: boolean;
  onClose: () => void;
  products: SavingsProduct[];
  /** Rates and "you'll earn" only while the server says interest is on. */
  interestLive: boolean;
  onConfirm: (quote: Quote) => Promise<void>;
}) {
  const options = products.length
    ? products.map((p) => ({
        key: p.id,
        days: p.days ?? 0,
        product: p.id as string | undefined,
        label: p.name,
        rate: p.ratePct,
      }))
    : LOCK_DAYS.map((d) => ({
        key: String(d),
        days: d,
        product: undefined as string | undefined,
        label: `${d} days`,
        rate: undefined as number | undefined,
      }));
  const [choice, setChoice] = useState(0);
  const [amount, setAmount] = useState<number | null>(null);
  const [preview, setPreview] = useState<{ quote: Quote; at: number } | null>(null);
  const [previewError, setPreviewError] = useState("");
  const [loading, setLoading] = useState(false);
  const option = options[Math.min(choice, options.length - 1)];
  const optionKey = option?.key;
  const seq = useRef(0);

  useEffect(() => {
    if (open) {
      setChoice(0);
      setPreview(null);
      setPreviewError("");
    }
  }, [open]);

  // Live interest quote as the amount and period change.
  useEffect(() => {
    if (!open || !option || amount === null) {
      setPreview(null);
      return;
    }
    const id = (seq.current += 1);
    setLoading(true);
    const timer = setTimeout(() => {
      savingsQuote({
        action: "lock",
        amountNaira: amount,
        ...(option.days ? { days: option.days } : {}),
        ...(option.product ? { product: option.product } : {}),
      })
        .then((res) => {
          if (id !== seq.current) return;
          if (isRefusal(res)) {
            setPreview(null);
            setPreviewError(res.message);
          } else {
            setPreview({ quote: res, at: Date.now() });
            setPreviewError("");
          }
        })
        .catch((e: unknown) => {
          if (id === seq.current)
            setPreviewError(
              errorText(
                e,
                interestLive ? "Couldn’t work out the interest." : "Couldn’t check that.",
              ),
            );
        })
        .finally(() => {
          if (id === seq.current) setLoading(false);
        });
    }, 400);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, amount, optionKey]);

  const onAmountChange = useCallback((value: number | null) => setAmount(value), []);

  return (
    <AmountSheet
      open={open}
      onClose={onClose}
      title="Lock savings"
      description={
        interestLive
          ? "Locked money earns more and can’t be withdrawn until it matures."
          : "Locked money can’t be withdrawn until the date you choose. Locked plans don’t pay interest yet."
      }
      submitLabel="Lock it"
      quick={[5000, 20000, 50000, 100000]}
      onAmountChange={onAmountChange}
      hint={
        loading ? (
          interestLive ? (
            "Working out your interest…"
          ) : (
            "Checking…"
          )
        ) : preview && !(interestLive && (preview.quote.interestKobo ?? 0) > 0) ? (
          preview.quote.maturesAt ? (
            <span className="block rounded-xl bg-muted px-3 py-2">
              It unlocks {longDate(preview.quote.maturesAt)}.
            </span>
          ) : null
        ) : preview ? (
          <span className="block rounded-xl bg-emerald-500/10 px-3 py-2 text-emerald-700 dark:text-emerald-300">
            You’ll earn{" "}
            <strong>
              {typeof preview.quote.interestKobo === "number"
                ? money(preview.quote.interestKobo)
                : "interest"}
            </strong>
            {preview.quote.maturesAt ? `, unlocking ${longDate(preview.quote.maturesAt)}` : ""}.
          </span>
        ) : (
          previewError
        )
      }
      onSubmit={async (amountNaira) => {
        if (!option) return "Choose how long to lock it.";
        let quote = preview && amountNaira === amount ? preview : null;
        if (!quote || Date.now() - quote.at > QUOTE_FRESH_MS) {
          const q = await getQuote(() =>
            savingsQuote({
              action: "lock",
              amountNaira,
              ...(option.days ? { days: option.days } : {}),
              ...(option.product ? { product: option.product } : {}),
            }),
          );
          if ("error" in q) return q.error;
          quote = { quote: q.quote, at: Date.now() };
        }
        await onConfirm(quote.quote);
        return undefined;
      }}
    >
      <div role="radiogroup" aria-label="Lock period" className="grid grid-cols-2 gap-2">
        {options.map((o, i) => (
          <button
            key={o.key}
            type="button"
            role="radio"
            aria-checked={i === choice}
            onClick={() => setChoice(i)}
            className={cn(
              "rounded-xl border px-3 py-2 text-left",
              i === choice ? "border-primary bg-primary/10" : "border-border",
            )}
          >
            <span className="flex items-center gap-1.5 text-sm font-semibold">
              <CalendarClock aria-hidden className="h-3.5 w-3.5" />
              {o.label}
            </span>
            {interestLive && o.rate !== undefined && (
              <span className="text-[11px] text-muted-foreground">{o.rate}% a year</span>
            )}
          </button>
        ))}
      </div>
    </AmountSheet>
  );
}

function GoalSheet({
  open,
  onClose,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: (name: string) => Promise<void>;
}) {
  const [name, setName] = useState("");
  const [target, setTarget] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    if (open) {
      setName("");
      setTarget("");
      setError("");
    }
  }, [open]);
  const amount = parseNaira(target);
  return (
    <Sheet open={open} onClose={onClose} title="New savings goal" locked={busy}>
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (!name.trim() || amount === null || busy) return;
          setBusy(true);
          setError("");
          createGoal(name.trim(), amount)
            .then(async (res) => {
              if (!res.ok) setError(res.message || "That goal couldn’t be created.");
              else await onCreated(name.trim());
            })
            .catch((err: unknown) => setError(errorText(err, "That goal couldn’t be created.")))
            .finally(() => setBusy(false));
        }}
      >
        <label className="block text-xs font-semibold">
          What are you saving for?
          <input
            className={cn(FIELD, "mt-1.5")}
            maxLength={40}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="New phone, rent, Detty December…"
          />
        </label>
        <label className="block text-xs font-semibold">
          Target amount (₦)
          <input
            className={cn(FIELD, "mt-1.5")}
            inputMode="decimal"
            value={target}
            onChange={(e) => setTarget(e.target.value.replace(/[^\d.,]/g, ""))}
            placeholder="250,000"
          />
        </label>
        {error && <Notice tone="error">{error}</Notice>}
        <Button
          type="submit"
          className="h-12 w-full rounded-xl font-bold"
          disabled={busy || !name.trim() || amount === null}
        >
          {busy ? "Creating…" : "Create goal"}
        </Button>
      </form>
    </Sheet>
  );
}

function AutosaveSheet({
  open,
  onClose,
  current,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  current: SavingsData["autosave"];
  onSaved: (message: string) => Promise<void>;
}) {
  const [amount, setAmount] = useState("");
  const [frequency, setFrequency] = useState<"daily" | "weekly" | "monthly">("weekly");
  const [active, setActive] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!open) return;
    setAmount(current ? String(current.amountKobo / 100) : "");
    setFrequency(current?.frequency ?? "weekly");
    setActive(current?.active ?? true);
    setError("");
  }, [open, current]);
  const value = parseNaira(amount);
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Autosave"
      description="Nella moves this amount from your wallet into savings on schedule."
      locked={busy}
    >
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (value === null || busy) return;
          setBusy(true);
          setError("");
          setAutosave({ amountNaira: value, frequency, active })
            .then(async (res) => {
              if (!res.ok) setError(res.message || "Autosave couldn’t be saved.");
              else
                await onSaved(
                  active ? `Autosave on: ${money(value * 100)} ${frequency}` : "Autosave paused",
                );
            })
            .catch((err: unknown) => setError(errorText(err, "Autosave couldn’t be saved.")))
            .finally(() => setBusy(false));
        }}
      >
        <label className="block text-xs font-semibold">
          Amount (₦)
          <input
            className={cn(FIELD, "mt-1.5")}
            inputMode="decimal"
            value={amount}
            onChange={(e) => setAmount(e.target.value.replace(/[^\d.,]/g, ""))}
            placeholder="2,000"
          />
        </label>
        <div role="radiogroup" aria-label="How often" className="grid grid-cols-3 gap-2">
          {(["daily", "weekly", "monthly"] as const).map((f) => (
            <button
              key={f}
              type="button"
              role="radio"
              aria-checked={frequency === f}
              onClick={() => setFrequency(f)}
              className={cn(
                "h-10 rounded-xl border text-sm font-semibold capitalize",
                frequency === f ? "border-primary bg-primary/10 text-primary" : "border-border",
              )}
            >
              {f}
            </button>
          ))}
        </div>
        <label className="flex items-center justify-between rounded-xl bg-muted px-3 py-3 text-sm font-semibold">
          Autosave is {active ? "on" : "off"}
          <button
            type="button"
            role="switch"
            aria-checked={active}
            aria-label="Autosave on"
            onClick={() => setActive((a) => !a)}
            className={cn(
              "relative h-6 w-11 rounded-full transition-colors",
              active ? "bg-primary" : "bg-input",
            )}
          >
            <span
              className={cn(
                "absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform",
                active ? "translate-x-5" : "translate-x-0.5",
              )}
            />
          </button>
        </label>
        {error && <Notice tone="error">{error}</Notice>}
        <Button
          type="submit"
          className="h-12 w-full rounded-xl font-bold"
          disabled={busy || value === null}
        >
          {busy ? "Saving…" : "Save autosave"}
        </Button>
      </form>
    </Sheet>
  );
}
