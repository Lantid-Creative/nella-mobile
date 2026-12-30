import { useEffect, useState, type ReactNode } from "react";
import { BarChart3, Check, ChevronRight, Pencil, Plus, Tag, Target, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  budgets as fetchBudgets,
  categorise,
  deleteBudget,
  searchHistory,
  setBudget,
  spending as fetchSpending,
} from "@/lib/api-v2";
import type {
  BudgetsCard as BudgetsData,
  CardContext,
  ReceiptLine,
  SpendingCard as SpendingData,
} from "@/lib/cards";
import { cn } from "@/lib/utils";
import {
  ActionButton,
  ActionRow,
  Bar,
  CardShell,
  FIELD,
  Notice,
  SkeletonLines,
  Toast,
  dateTime,
  errorText,
  money,
  parseNaira,
  useToast,
} from "./parts";

const PERIODS: { id: SpendingData["period"]; label: string }[] = [
  { id: "week", label: "This week" },
  { id: "month", label: "This month" },
  { id: "last_month", label: "Last month" },
];

export const CATEGORIES = [
  "Food",
  "Transport",
  "Airtime & data",
  "Bills",
  "Shopping",
  "Family",
  "Rent",
  "Entertainment",
  "Savings",
  "Other",
];

/**
 * Listing the payments behind one category needs a category filter on the
 * server's history, and it has none: the only search is free text (names,
 * amounts, dates, bill types), which knows nothing of "Food" or "Family". A
 * row that opened "No payments left in Food" under a figure of 12 payments was
 * simply untrue, so the rows are not tappable until the server can answer
 * (GET /history?category=…; see the contract notes). The card says where the
 * payments are instead.
 */
export const CATEGORY_DRILLDOWN: boolean = false;

const PERIOD_WORDS: Record<SpendingData["period"], string> = {
  week: "this week",
  month: "this month",
  last_month: "last month",
};

export function SpendingCard({ card: initial, ctx }: { card: SpendingData; ctx: CardContext }) {
  const [data, setData] = useState(initial);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [openCategory, setOpenCategory] = useState<string | null>(null);
  useEffect(() => setData(initial), [initial]);

  const switchPeriod = (period: SpendingData["period"]) => {
    if (period === data.period || loading) return;
    setLoading(true);
    setError("");
    setOpenCategory(null);
    fetchSpending(period)
      .then(setData)
      .catch((e: unknown) => setError(errorText(e, "Spending couldn’t load.")))
      .finally(() => setLoading(false));
  };

  const max = Math.max(1, ...data.categories.map((c) => c.amountKobo));
  const net = data.totalInKobo - data.totalOutKobo;

  return (
    <CardShell icon={BarChart3} title="Spending" subtitle={data.label}>
      <div role="tablist" aria-label="Period" className="flex gap-1 rounded-full bg-muted p-1">
        {PERIODS.map((p) => (
          <button
            key={p.id}
            type="button"
            role="tab"
            aria-selected={data.period === p.id}
            onClick={() => switchPeriod(p.id)}
            className={cn(
              "tap-44 h-8 flex-1 rounded-full text-xs font-semibold transition-colors",
              data.period === p.id
                ? "bg-background text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {p.label}
          </button>
        ))}
      </div>

      <div className={cn("transition-opacity", loading && "opacity-50")}>
        <div className="mt-3 grid grid-cols-2 gap-2">
          <div className="rounded-xl bg-muted/70 px-3 py-2">
            <p className="text-xs text-muted-foreground">Money out</p>
            <p className="text-lg font-extrabold tabular-nums">{money(data.totalOutKobo)}</p>
          </div>
          <div className="rounded-xl bg-muted/70 px-3 py-2">
            <p className="text-xs text-muted-foreground">Money in</p>
            <p className="text-lg font-extrabold tabular-nums text-emerald-600 dark:text-emerald-400">
              {money(data.totalInKobo)}
            </p>
          </div>
        </div>
        <p className="mt-1.5 text-xs text-muted-foreground">
          {net >= 0 ? `You kept ${money(net)}` : `You spent ${money(-net)} more than came in`}
        </p>

        {data.categories.length ? (
          <ul className="mt-3 space-y-1" aria-label="Spending by category">
            {data.categories.map((c) => {
              const open = openCategory === c.name;
              const share = data.totalOutKobo > 0 ? c.amountKobo / data.totalOutKobo : 0;
              return (
                <li key={c.name}>
                  <CategoryRow
                    open={open}
                    onToggle={
                      CATEGORY_DRILLDOWN ? () => setOpenCategory(open ? null : c.name) : undefined
                    }
                    title={`${c.name}: ${money(c.amountKobo)}, ${c.count} payment${c.count === 1 ? "" : "s"}`}
                  >
                    <span className="flex items-baseline justify-between gap-2 text-xs">
                      <span className="flex min-w-0 items-center gap-1 font-semibold">
                        {CATEGORY_DRILLDOWN ? (
                          <ChevronRight
                            aria-hidden
                            className={cn(
                              "h-3 w-3 shrink-0 text-muted-foreground transition-transform",
                              open && "rotate-90",
                            )}
                          />
                        ) : null}
                        <span className="truncate">{c.name}</span>
                        <span className="font-normal text-muted-foreground">· {c.count}</span>
                      </span>
                      <span className="shrink-0 font-bold tabular-nums">
                        {money(c.amountKobo)}
                        <span className="ml-1 font-normal text-muted-foreground">
                          {Math.round(share * 100)}%
                        </span>
                      </span>
                    </span>
                    {/* One series: one hue; the label and value carry the meaning. */}
                    <span aria-hidden className="mt-1 block h-2 w-full rounded-full bg-muted">
                      <span
                        className="block h-full rounded-full bg-primary transition-[width] duration-700 ease-out group-hover:bg-primary/85"
                        style={{ width: `${Math.max(2, (c.amountKobo / max) * 100)}%` }}
                      />
                    </span>
                  </CategoryRow>
                  {CATEGORY_DRILLDOWN && open && (
                    <CategoryPayments
                      category={c.name}
                      period={data.period}
                      onMoved={() => switchPeriodRefresh()}
                    />
                  )}
                </li>
              );
            })}
          </ul>
        ) : (
          <Notice className="mt-3">No spending in this period yet.</Notice>
        )}
        {data.categories.length && !CATEGORY_DRILLDOWN ? (
          <p className="mt-2 text-xs text-muted-foreground">
            These are totals. Each payment, with its receipt, is in Activity.{" "}
            <button
              type="button"
              className="tap-44 font-semibold text-primary underline underline-offset-2"
              onClick={() => {
                if (!ctx.open?.("activity")) ctx.say("show my activity");
              }}
            >
              Open Activity
            </button>
          </p>
        ) : null}

        {data.topRecipients.length > 0 && (
          <div className="mt-3">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Top recipients
            </p>
            <ul className="mt-1 divide-y divide-border">
              {data.topRecipients.slice(0, 3).map((r) => (
                <li key={r.name} className="flex items-center justify-between gap-2 py-1.5 text-sm">
                  <span className="truncate">{r.name}</span>
                  <span className="shrink-0 font-semibold tabular-nums">{money(r.amountKobo)}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
      {error && (
        <Notice tone="error" className="mt-2">
          {error}
        </Notice>
      )}
      <ActionRow className="mt-3">
        <ActionButton icon={Target} onClick={() => ctx.say("show my budgets")}>
          Budgets
        </ActionButton>
        <ActionButton
          icon={BarChart3}
          variant="ghost"
          onClick={() => ctx.say(`statement for ${PERIOD_WORDS[data.period]}`)}
        >
          Statement
        </ActionButton>
      </ActionRow>
    </CardShell>
  );

  function switchPeriodRefresh() {
    fetchSpending(data.period)
      .then(setData)
      .catch(() => {});
  }
}

/** One category line: a button only when its payments can really be listed. */
function CategoryRow({
  open,
  onToggle,
  title,
  children,
}: {
  open: boolean;
  onToggle?: (() => void) | undefined;
  title: string;
  children: ReactNode;
}) {
  if (!onToggle)
    return (
      <div className="group w-full px-1 py-1.5 text-left" title={title}>
        {children}
      </div>
    );
  return (
    <button
      type="button"
      aria-expanded={open}
      onClick={onToggle}
      className="group w-full rounded-lg px-1 py-1.5 text-left hover:bg-accent/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      title={title}
    >
      {children}
    </button>
  );
}

function CategoryPayments({
  category,
  period,
  onMoved,
}: {
  category: string;
  period: SpendingData["period"];
  onMoved: () => void;
}) {
  const [items, setItems] = useState<ReceiptLine[] | null>(null);
  const [error, setError] = useState("");
  const [picking, setPicking] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [toast, showToast] = useToast();
  useEffect(() => {
    let active = true;
    searchHistory(`${category} payments ${PERIOD_WORDS[period]}`)
      .then((page) => {
        if (active) setItems(page.items.filter((i) => i.direction === "out"));
      })
      .catch((e: unknown) => {
        if (active) setError(errorText(e, "Those payments couldn’t load."));
      });
    return () => {
      active = false;
    };
  }, [category, period]);

  const move = (reference: string, next: string) => {
    setSaving(true);
    categorise(reference, next)
      .then((res) => {
        if (!res.ok) throw new Error(res.message || "Couldn’t change that.");
        setItems((list) => list?.filter((i) => i.reference !== reference) ?? null);
        setPicking(null);
        showToast(`Moved to ${next}`);
        onMoved();
      })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : "Couldn’t change that."))
      .finally(() => setSaving(false));
  };

  return (
    <div className="animate-in fade-in slide-in-from-top-1 mb-1 ml-4 border-l-2 border-primary/20 pl-3">
      {error && <Notice tone="error">{error}</Notice>}
      {!error && items === null && <SkeletonLines lines={2} />}
      {items && !items.length && (
        <p className="py-1 text-xs text-muted-foreground">No payments left in {category}.</p>
      )}
      {items && (
        <ul className="divide-y divide-border/70">
          {items.slice(0, 8).map((i) => (
            <li key={i.reference} className="py-1.5">
              <div className="flex items-center gap-2 text-xs">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold">{i.counterparty}</p>
                  <p className="text-xs text-muted-foreground">{dateTime(i.at)}</p>
                </div>
                <span className="shrink-0 font-bold tabular-nums">{money(i.amountKobo)}</span>
                <button
                  type="button"
                  onClick={() => setPicking(picking === i.reference ? null : i.reference)}
                  className="tap-44 inline-flex shrink-0 items-center gap-1 rounded-full border border-border px-2 py-1 text-xs font-semibold hover:bg-accent"
                >
                  <Tag aria-hidden className="h-3 w-3" />
                  That was…
                </button>
              </div>
              {picking === i.reference && (
                <div className="mt-1.5 flex flex-wrap gap-1.5" aria-label="Choose a category">
                  {CATEGORIES.filter((c) => c !== category).map((c) => (
                    <button
                      key={c}
                      type="button"
                      disabled={saving}
                      onClick={() => move(i.reference, c)}
                      className="tap-44 rounded-full bg-muted px-2.5 py-1 text-xs font-semibold hover:bg-primary/10 hover:text-primary disabled:opacity-50"
                    >
                      {c}
                    </button>
                  ))}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      <Toast message={toast} />
    </div>
  );
}

// ---------------------------------------------------------------------------

export function BudgetsCard({ card: initial }: { card: BudgetsData; ctx: CardContext }) {
  const [items, setItems] = useState(initial.items);
  const [editing, setEditing] = useState<string | null>(null);
  const [value, setValue] = useState("");
  const [adding, setAdding] = useState(false);
  const [newCategory, setNewCategory] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  // Removing a budget asks first ("Remove? Keep / Remove"), on that row.
  const [removing, setRemoving] = useState<string | null>(null);
  const [toast, showToast] = useToast();
  useEffect(() => setItems(initial.items), [initial]);

  const reload = async () => {
    try {
      setItems((await fetchBudgets()).items);
    } catch {
      /* keep */
    }
  };

  const save = async (category: string) => {
    const limit = parseNaira(value);
    if (limit === null) {
      setError("Enter an amount in Naira.");
      return;
    }
    setBusy(category);
    setError("");
    try {
      const res = await setBudget(category, limit);
      if (!res.ok) throw new Error(res.message || "That budget couldn’t be saved.");
      setEditing(null);
      setAdding(false);
      showToast(`${category} budget set to ${money(limit * 100)}`);
      await reload();
    } catch (e: unknown) {
      setError(e instanceof Error && e.message ? e.message : "That budget couldn’t be saved.");
    } finally {
      setBusy("");
    }
  };

  const remove = async (category: string) => {
    setBusy(category);
    setError("");
    try {
      const res = await deleteBudget(category);
      if (!res.ok) throw new Error(res.message || "Couldn’t remove that budget.");
      setItems((list) => list.filter((i) => i.category !== category));
      setRemoving(null);
      showToast(`${category} budget removed`);
    } catch (e: unknown) {
      setError(e instanceof Error && e.message ? e.message : "Couldn’t remove that budget.");
    } finally {
      setBusy("");
    }
  };

  const unused = CATEGORIES.filter((c) => !items.some((i) => i.category === c));

  return (
    <CardShell icon={Target} title="Budgets" subtitle="This month">
      {items.length === 0 && !adding && (
        <Notice>Set a monthly limit for a category and Nella will warn you at 80%.</Notice>
      )}
      <ul className="space-y-3">
        {items.map((b) => {
          const ratio = b.limitKobo > 0 ? b.spentKobo / b.limitKobo : 0;
          const tone = ratio >= 1 ? "bad" : ratio >= 0.8 ? "warn" : "primary";
          const left = b.limitKobo - b.spentKobo;
          return (
            <li key={b.category}>
              <div className="flex items-baseline justify-between gap-2 text-sm">
                <span className="truncate font-semibold">{b.category}</span>
                <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                  <strong className="text-foreground">{money(b.spentKobo)}</strong> of{" "}
                  {money(b.limitKobo)}
                </span>
              </div>
              <div className="mt-1.5">
                <Bar value={ratio} tone={tone} />
              </div>
              <div className="mt-1 flex items-center justify-between gap-2">
                <span
                  className={cn(
                    "text-xs",
                    tone === "bad"
                      ? "text-destructive"
                      : tone === "warn"
                        ? "text-amber-700 dark:text-amber-300"
                        : "text-muted-foreground",
                  )}
                >
                  {left >= 0 ? `${money(left)} left` : `${money(-left)} over`}
                </span>
                {/* 44px buttons side by side: their tap areas no longer overlap. */}
                <span className="-my-2 flex">
                  <button
                    type="button"
                    aria-label={`Edit ${b.category} budget`}
                    onClick={() => {
                      setRemoving(null);
                      setEditing(b.category);
                      setValue(String(b.limitKobo / 100));
                    }}
                    className="grid h-11 w-11 place-items-center rounded-full text-muted-foreground hover:bg-accent"
                  >
                    <Pencil aria-hidden className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    aria-label={`Delete ${b.category} budget`}
                    disabled={busy === b.category}
                    onClick={() => {
                      setEditing(null);
                      setError("");
                      setRemoving(b.category);
                    }}
                    className="grid h-11 w-11 place-items-center rounded-full text-muted-foreground hover:bg-accent hover:text-destructive"
                  >
                    <Trash2 aria-hidden className="h-4 w-4" />
                  </button>
                </span>
              </div>
              {removing === b.category && (
                <div className="mt-2 flex items-center justify-between gap-2 rounded-xl bg-destructive/5 px-3 py-2 text-xs">
                  <span>Remove the {b.category} budget?</span>
                  <span className="flex shrink-0 gap-1">
                    <ActionButton variant="ghost" onClick={() => setRemoving(null)}>
                      Keep
                    </ActionButton>
                    <ActionButton
                      variant="danger"
                      busy={busy === b.category}
                      onClick={() => void remove(b.category)}
                    >
                      Remove
                    </ActionButton>
                  </span>
                </div>
              )}
              {editing === b.category && (
                <LimitEditor
                  value={value}
                  onChange={setValue}
                  busy={busy === b.category}
                  onSave={() => void save(b.category)}
                  onCancel={() => setEditing(null)}
                />
              )}
            </li>
          );
        })}
      </ul>
      {adding && (
        <div className="mt-3 space-y-2 rounded-xl bg-muted/60 p-3">
          <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Category">
            {unused.map((c) => (
              <button
                key={c}
                type="button"
                role="radio"
                aria-checked={newCategory === c}
                onClick={() => setNewCategory(c)}
                className={cn(
                  "tap-44 rounded-full border px-2.5 py-1 text-xs font-semibold",
                  newCategory === c
                    ? "border-primary bg-primary/10 text-primary"
                    : "border-border bg-background",
                )}
              >
                {c}
              </button>
            ))}
          </div>
          {newCategory && (
            <LimitEditor
              value={value}
              onChange={setValue}
              busy={busy === newCategory}
              onSave={() => void save(newCategory)}
              onCancel={() => setAdding(false)}
            />
          )}
        </div>
      )}
      <Toast message={toast} />
      {error && (
        <Notice tone="error" className="mt-2">
          {error}
        </Notice>
      )}
      {!adding && unused.length > 0 && (
        <ActionRow className="mt-3">
          <ActionButton
            icon={Plus}
            onClick={() => {
              setAdding(true);
              setNewCategory("");
              setValue("");
            }}
          >
            Add budget
          </ActionButton>
        </ActionRow>
      )}
    </CardShell>
  );
}

function LimitEditor({
  value,
  onChange,
  busy,
  onSave,
  onCancel,
}: {
  value: string;
  onChange: (v: string) => void;
  busy: boolean;
  onSave: () => void;
  onCancel: () => void;
}) {
  return (
    <form
      className="mt-2 flex items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        onSave();
      }}
    >
      <label className="relative min-w-0 flex-1">
        <span className="sr-only">Monthly limit in Naira</span>
        <span
          aria-hidden
          className="absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground"
        >
          ₦
        </span>
        <input
          autoFocus
          inputMode="decimal"
          value={value}
          onChange={(e) => onChange(e.target.value.replace(/[^\d.,]/g, ""))}
          className={cn(FIELD, "h-11 pl-7 text-base")}
        />
      </label>
      <Button
        type="submit"
        size="icon"
        className="h-10 w-10 rounded-full"
        disabled={busy}
        aria-label="Save limit"
      >
        <Check />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="h-10 w-10 rounded-full"
        onClick={onCancel}
        aria-label="Cancel"
      >
        <X />
      </Button>
    </form>
  );
}
