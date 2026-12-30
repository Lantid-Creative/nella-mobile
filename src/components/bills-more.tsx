// Betting wallet funding, internet subscriptions and exam PINs (28 Dec 2026).
//
// Category → provider → (item) → ID → the provider confirms the name →
// amount → the standard approval sheet. Nothing here prices or approves
// anything: the server's quote does, and the PIN sheet the chat already uses
// moves the money. A provider is listed only when the server offers it.
import { useEffect, useState } from "react";
import { ArrowRight, BadgeCheck, GraduationCap, Loader2, Ticket, Wifi } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ApiError, billItems, quoteBill, type MobileBiller, type MobileBillItem } from "@/lib/api";
import { billBillersV2, validateBillV2 } from "@/lib/api-v2";
import {
  EXTRA_BILL_NOTES,
  EXTRA_BILL_TITLES,
  cleanBillId,
  customerIdHelp,
  customerIdLabel,
  extraBillApproval,
  localPhone,
  mustCheckId,
  offeredExtraCategories,
  takeBillPrefill,
  type ExtraBillApproval,
  type ExtraBillAsk,
  type ExtraBillCategory,
} from "@/lib/bills-extra";
import { naira } from "@/lib/chat-store";
import { blockingPending, pendingBlockText } from "@/lib/payment-reconcile";

const FIELD =
  "mt-2 h-12 w-full min-w-0 rounded-lg border border-input bg-card px-3 text-base outline-none focus:border-primary focus:ring-2 focus:ring-ring/20";
const ROW =
  "flex h-auto min-h-14 w-full items-center justify-between gap-3 rounded-none border-b border-border px-0 py-3 text-left";

const ICONS: Record<ExtraBillCategory, typeof Wifi> = {
  betting: Ticket,
  internet: Wifi,
  education: GraduationCap,
};

const errorText = (error: unknown, fallback: string) =>
  error instanceof ApiError && error.status !== 0 ? error.message : fallback;

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

export function BillsMorePanel({
  phone,
  onQuoted,
}: {
  phone: string;
  /** A quote is ready: open the approval sheet with it. */
  onQuoted: (approval: ExtraBillApproval) => void;
}) {
  const [ask] = useState<ExtraBillAsk | null>(() => takeBillPrefill());
  const [categories, setCategories] = useState<ExtraBillCategory[] | null>(null);
  const [category, setCategory] = useState<ExtraBillCategory | null>(ask?.category ?? null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    offeredExtraCategories()
      .then((list) => {
        if (active) setCategories(list);
      })
      .catch((e: unknown) => {
        if (active)
          setError(errorText(e, "Bills could not be loaded. Check your connection and try again."));
      });
    return () => {
      active = false;
    };
  }, [attempt]);

  if (error && !categories)
    return (
      <div className="space-y-2">
        <Notice title="Bills unavailable" text={`${error} Nothing was charged.`} />
        <Button
          className="h-12 w-full"
          onClick={() => {
            setError("");
            setAttempt((n) => n + 1);
          }}
        >
          Try again
        </Button>
      </div>
    );
  if (!categories) return <Loading label="Loading bills" />;
  if (category && categories.includes(category))
    return (
      <CategoryFlow
        key={category}
        category={category}
        phone={phone}
        ask={ask?.category === category ? ask : null}
        onQuoted={onQuoted}
        onBack={categories.length > 1 ? () => setCategory(null) : null}
      />
    );
  if (category && !categories.includes(category))
    return (
      <div className="space-y-4">
        <Notice
          title={`${EXTRA_BILL_TITLES[category]} is not available yet`}
          text={`${EXTRA_BILL_TITLES[category]} is not available on Nella yet. Nothing was charged.`}
        />
        {categories.length ? <CategoryList list={categories} onPick={setCategory} /> : null}
      </div>
    );
  if (!categories.length)
    return (
      <Notice
        title="Not available yet"
        text="Betting wallet funding, internet subscriptions and exam PINs are not available on Nella yet."
      />
    );
  return <CategoryList list={categories} onPick={setCategory} />;
}

function CategoryList({
  list,
  onPick,
}: {
  list: ExtraBillCategory[];
  onPick: (c: ExtraBillCategory) => void;
}) {
  return (
    <div className="divide-y divide-border">
      {list.map((c) => {
        const Icon = ICONS[c];
        return (
          <Button key={c} variant="ghost" className={ROW} onClick={() => onPick(c)}>
            <span className="flex min-w-0 items-center gap-3">
              <Icon className="h-5 w-5 shrink-0 text-primary" />
              <span className="truncate text-sm font-semibold">{EXTRA_BILL_TITLES[c]}</span>
            </span>
            <ArrowRight className="shrink-0" />
          </Button>
        );
      })}
    </div>
  );
}

type Step = "biller" | "item" | "id" | "amount";

function CategoryFlow({
  category,
  phone,
  ask,
  onQuoted,
  onBack,
}: {
  category: ExtraBillCategory;
  phone: string;
  ask: ExtraBillAsk | null;
  onQuoted: (approval: ExtraBillApproval) => void;
  onBack: (() => void) | null;
}) {
  const [billers, setBillers] = useState<MobileBiller[] | null>(null);
  const [biller, setBiller] = useState<MobileBiller | null>(null);
  const [items, setItems] = useState<MobileBillItem[]>([]);
  const [item, setItem] = useState<MobileBillItem | null>(null);
  const [step, setStep] = useState<Step>("biller");
  const [customerId, setCustomerId] = useState("");
  const [checkedName, setCheckedName] = useState("");
  const [amount, setAmount] = useState(ask?.amountMinor ? String(ask.amountMinor / 100) : "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [missing, setMissing] = useState("");

  const pickItem = (b: MobileBiller, it: MobileBillItem) => {
    setItem(it);
    setCheckedName("");
    setCustomerId(mustCheckId(category, b.name, it.name) ? "" : localPhone(phone));
    setStep("id");
  };

  const pickBiller = async (b: MobileBiller) => {
    setBiller(b);
    setError("");
    setBusy(true);
    try {
      const res = await billItems(b.id);
      setItems(res.items);
      if (res.items.length === 1) pickItem(b, res.items[0]!);
      else if (!res.items.length)
        setError(`${b.name} has nothing on sale right now. Try again later.`);
      else setStep("item");
    } catch (e: unknown) {
      setError(errorText(e, `${b.name} could not be loaded. Try again.`));
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    let active = true;
    billBillersV2(category)
      .then((list) => {
        if (!active) return;
        setBillers(list);
        const named = ask?.name ? list.find((b) => norm(b.name).includes(norm(ask.name))) : null;
        if (named) void pickBiller(named);
        else if (ask?.name) setMissing(ask.name);
        else if (list.length === 1) void pickBiller(list[0]!);
      })
      .catch((e: unknown) => {
        if (active) setError(errorText(e, "Providers could not be loaded. Try again."));
      });
    return () => {
      active = false;
    };
    // Loads once per category; pickBiller only reads state setters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [category]);

  const idLabel = biller && item ? customerIdLabel(category, biller.name, item.name) : "";
  const open = !!item && (!item.fixed || item.amountMinor <= 0);

  const checkId = async () => {
    if (!biller || !item) return;
    const id = cleanBillId(category, customerId);
    if (id.length < 3) {
      // "Sportybet user ID" keeps its capital; "Phone number…" reads as a sentence.
      setError(`Enter the ${/^Phone\b/.test(idLabel) ? `p${idLabel.slice(1)}` : idLabel}.`);
      return;
    }
    setCustomerId(id);
    setError("");
    if (!mustCheckId(category, biller.name, item.name)) {
      setStep("amount");
      return;
    }
    setBusy(true);
    try {
      const check = await validateBillV2({
        billerId: biller.id,
        paymentItem: item.code,
        customerId: id,
      });
      if (!check.ok) {
        setError(check.message);
        return;
      }
      setCheckedName(check.name);
      setStep("amount");
    } catch (e: unknown) {
      setError(errorText(e, "That ID could not be checked right now. Try again."));
    } finally {
      setBusy(false);
    }
  };

  const quote = async () => {
    if (!biller || !item) return;
    const amountMinor = open
      ? Math.round(Number(amount.replace(/[^\d.]/g, "")) * 100)
      : item.amountMinor;
    if (open && (!Number.isFinite(amountMinor) || amountMinor < 10_000)) {
      setError("Enter an amount of at least ₦100.");
      return;
    }
    // The chat's own guard (prepareApproval): a payment still being confirmed
    // blocks a new one, so the same top-up is never approved twice (audit 2,
    // app-bills-R1).
    const waiting = blockingPending(phone);
    if (waiting) {
      setError(pendingBlockText(waiting.reference));
      return;
    }
    setError("");
    setBusy(true);
    try {
      const q = await quoteBill({
        billerId: biller.id,
        paymentItem: item.code,
        itemName: item.name,
        customerId,
        ...(open ? { amountMinor } : {}),
      });
      if (!q.ok) {
        setError(q.message);
        return;
      }
      onQuoted(extraBillApproval(q, category, idLabel));
    } catch (e: unknown) {
      setError(errorText(e, "That purchase could not be priced. Nothing was charged — try again."));
    } finally {
      setBusy(false);
    }
  };

  if (!billers && !error) return <Loading label="Loading providers" />;
  if (billers && !billers.length)
    return (
      <Notice
        title={`${EXTRA_BILL_TITLES[category]} is not available yet`}
        text={`${EXTRA_BILL_TITLES[category]} is not available on Nella yet. Nothing was charged.`}
      />
    );

  return (
    <div className="space-y-4">
      <p className="text-xs leading-relaxed text-muted-foreground">{EXTRA_BILL_NOTES[category]}</p>

      {step === "biller" && billers ? (
        <div>
          {missing ? (
            <p className="mb-2 text-sm">
              {missing} is not available on Nella yet. These are — which one?
            </p>
          ) : (
            <p className="mb-1 text-sm font-semibold">Choose the provider</p>
          )}
          <div className="divide-y divide-border">
            {billers.map((b) => (
              <Button
                key={b.id}
                variant="ghost"
                className={ROW}
                disabled={busy}
                onClick={() => void pickBiller(b)}
              >
                <span className="truncate text-sm font-semibold">{b.name}</span>
                <ArrowRight className="shrink-0" />
              </Button>
            ))}
          </div>
          {busy && biller ? (
            <p role="status" className="mt-2 flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden />
              Loading {biller.name}…
            </p>
          ) : null}
        </div>
      ) : null}

      {step === "item" && biller ? (
        <div>
          <p className="mb-1 text-sm font-semibold">{biller.name} — what are you buying?</p>
          <div className="divide-y divide-border">
            {items.map((it) => (
              <Button
                key={it.code}
                variant="ghost"
                className={ROW}
                onClick={() => pickItem(biller, it)}
              >
                <span className="min-w-0 truncate text-sm font-semibold">{it.name}</span>
                <span className="shrink-0 text-sm text-muted-foreground">
                  {it.fixed && it.amountMinor > 0 ? naira(it.amountMinor / 100) : "Any amount"}
                </span>
              </Button>
            ))}
          </div>
        </div>
      ) : null}

      {(step === "id" || step === "amount") && biller && item ? (
        <div className="space-y-4">
          <div className="border-l-2 border-primary pl-3">
            <p className="text-sm font-bold">{biller.name}</p>
            {items.length > 1 ? <p className="text-xs text-muted-foreground">{item.name}</p> : null}
          </div>
          <label className="block text-sm font-semibold">
            {idLabel}
            <input
              className={FIELD}
              value={customerId}
              autoComplete="off"
              autoCapitalize="none"
              inputMode={
                category === "education" && !mustCheckId(category, biller.name, item.name)
                  ? "tel"
                  : "text"
              }
              disabled={busy || step === "amount"}
              onChange={(e) => {
                setCustomerId(e.target.value);
                setError("");
              }}
            />
            <span className="mt-1 block text-xs font-normal text-muted-foreground">
              {customerIdHelp(category, biller.name, item.name)}
            </span>
          </label>
          {step === "amount" && checkedName ? (
            <p className="flex items-center gap-2 text-sm">
              <BadgeCheck className="h-4 w-4 shrink-0 text-primary" />
              <span>
                Account name: <span className="font-semibold">{checkedName}</span>
              </span>
            </p>
          ) : null}
          {step === "amount" ? (
            open ? (
              <label className="block text-sm font-semibold">
                Amount (₦)
                <input
                  className={FIELD}
                  value={amount}
                  inputMode="decimal"
                  disabled={busy}
                  placeholder="e.g. 5000"
                  onChange={(e) => {
                    setAmount(e.target.value);
                    setError("");
                  }}
                />
                <span className="mt-1 block text-xs font-normal text-muted-foreground">
                  Any fee is shown before you approve.
                </span>
              </label>
            ) : (
              <p className="text-sm">
                Price: <span className="font-semibold">{naira(item.amountMinor / 100)}</span>
              </p>
            )
          ) : null}
        </div>
      ) : null}

      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}

      {step === "id" ? (
        <Button className="h-12 w-full" disabled={busy} onClick={() => void checkId()}>
          {busy ? "Checking…" : "Continue"}
          <ArrowRight />
        </Button>
      ) : null}
      {step === "amount" ? (
        <div className="space-y-2">
          <Button className="h-12 w-full" disabled={busy} onClick={() => void quote()}>
            {busy ? "Getting the price…" : "Review and approve"}
            <ArrowRight />
          </Button>
          <Button
            variant="ghost"
            className="h-11 w-full"
            disabled={busy}
            onClick={() => {
              setStep("id");
              setCheckedName("");
              setError("");
            }}
          >
            Change the ID
          </Button>
        </div>
      ) : null}
      {step !== "biller" && billers && billers.length > 1 ? (
        <Button
          variant="ghost"
          className="h-11 w-full"
          disabled={busy}
          onClick={() => {
            setStep("biller");
            setItem(null);
            setCheckedName("");
            setMissing("");
            setError("");
          }}
        >
          Choose another provider
        </Button>
      ) : null}
      {step === "biller" && onBack ? (
        <Button variant="ghost" className="h-11 w-full" onClick={onBack}>
          Back to all bills
        </Button>
      ) : null}
    </div>
  );
}

function Notice({ title, text }: { title: string; text: string }) {
  return (
    <div className="py-6 text-center">
      <h3 className="font-bold">{title}</h3>
      <p className="mx-auto mt-2 max-w-xs text-sm leading-relaxed text-muted-foreground">{text}</p>
    </div>
  );
}

function Loading({ label }: { label: string }) {
  return (
    <div role="status" aria-label={label} className="divide-y divide-border">
      {[0, 1, 2].map((i) => (
        <div key={i} className="py-4">
          <span className="block h-3.5 w-2/3 animate-pulse rounded-full bg-muted" />
        </div>
      ))}
    </div>
  );
}
