// Recurring top-ups (28 Dec 2026): airtime or data bought automatically
// every week or month (src/lib/topups.ts). The list shows each one's next
// date; pause and cancel need no PIN, setting one up and resuming do — the
// PIN is typed here, in the same four boxes as every other approval, and goes
// only to the server.
import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  CalendarClock,
  Loader2,
  Pause,
  Play,
  Plus,
  Repeat as RepeatIcon,
  XCircle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { DigitBoxes } from "@/components/auth-fields";
import { LoadFailed } from "@/components/load-state";
import { useBackHandler } from "@/hooks/use-back-handler";
import { ContactButton } from "@/components/contact-button";
import { ActionButton, Notice, StatusChip, dateTime, money } from "@/components/cards/parts";
import {
  ApiError,
  billBillers,
  billItems,
  type MobileBiller,
  type MobileBillItem,
  type PublicUser,
} from "@/lib/api";
import {
  confirmTopup,
  defaultStart,
  lagosDate,
  listTopups,
  quoteTopup,
  resumeTopupQuote,
  startFromDate,
  stopTopup,
  takeTopupPrefill,
  type Repeat,
  type Topup,
  type TopupCategory,
  type TopupPrefill,
} from "@/lib/topups";
import { cn } from "@/lib/utils";

const FIELD =
  "mt-1 h-12 w-full min-w-0 rounded-lg border border-input bg-card px-3 text-base outline-none focus:border-primary focus:ring-2 focus:ring-ring/20";
const LABEL = "block text-sm font-semibold";

const words = (e: unknown, fallback: string) =>
  e instanceof ApiError && e.message ? e.message : fallback;

const localPhone = (p: string) => {
  const d = (p || "").replace(/\D/g, "");
  return d.startsWith("234") ? `0${d.slice(3)}` : d;
};

/** The shared four PIN boxes with their button; the PIN is cleared as soon as it is sent. */
function PinApprove({
  summary,
  busy,
  error,
  onApprove,
  onBack,
  onBusy,
}: {
  summary: string;
  busy: boolean;
  error: string;
  onApprove: (pin: string) => void;
  onBack: () => void;
  /** Told while the approval is with the server: the sheet must not close then. */
  onBusy?: ((busy: boolean) => void) | undefined;
}) {
  const [pin, setPin] = useState("");
  // Hardware back on the PIN step goes back to the form (which is kept), and
  // does nothing at all while the approval is in flight: closing then left the
  // customer never told whether the top-up was saved.
  useBackHandler(true, () => {
    if (!busy) onBack();
  });
  useEffect(() => {
    onBusy?.(busy);
    return () => onBusy?.(false);
    // onBusy is the sheet's stable lock setter.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [busy]);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!/^\d{4}$/.test(pin) || busy) return;
    const value = pin;
    setPin("");
    onApprove(value);
  };
  return (
    <form
      onSubmit={submit}
      className="space-y-3 rounded-2xl border border-primary/30 bg-primary/5 p-4"
    >
      <p className="whitespace-pre-line text-sm">{summary}</p>
      <p className="text-center text-sm font-semibold">Enter your 4-digit PIN</p>
      <DigitBoxes
        label="4-digit PIN"
        length={4}
        secret
        value={pin}
        disabled={busy}
        invalid={Boolean(error)}
        onChange={setPin}
      />
      {busy && (
        <p role="status" className="text-center text-xs text-muted-foreground">
          Saving. Keep this open…
        </p>
      )}
      {error && <Notice tone="error">{error}</Notice>}
      <div className="flex gap-2">
        <Button
          type="button"
          variant="outline"
          className="h-12 flex-1"
          onClick={onBack}
          disabled={busy}
        >
          Back
        </Button>
        <Button type="submit" className="h-12 flex-1" disabled={busy || pin.length !== 4}>
          {busy ? <Loader2 className="animate-spin" aria-label="Approving" /> : "Approve"}
        </Button>
      </div>
    </form>
  );
}

function TopupForm({
  user,
  prefill,
  onSaved,
  onCancel,
  onBusy,
}: {
  user: PublicUser;
  prefill: TopupPrefill | null;
  onSaved: (message: string) => void;
  onCancel: () => void;
  onBusy?: ((busy: boolean) => void) | undefined;
}) {
  const [category, setCategory] = useState<TopupCategory>(prefill?.category ?? "airtime");
  const [billers, setBillers] = useState<MobileBiller[] | null>(null);
  const [billerId, setBillerId] = useState("");
  const [items, setItems] = useState<MobileBillItem[]>([]);
  const [itemCode, setItemCode] = useState("");
  const [phone, setPhone] = useState(prefill?.phone ?? localPhone(user.phone));
  const [amount, setAmount] = useState(prefill?.amountNaira ? String(prefill.amountNaira) : "");
  const [repeat, setRepeat] = useState<Repeat>(prefill?.repeat ?? "weekly");
  const [day, setDay] = useState(lagosDate(defaultStart(Date.now(), prefill?.weekday)));
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [quote, setQuote] = useState<{ reference: string; summary: string } | null>(null);
  // The lists this form needs: a load that failed says so and can be tried
  // again (it used to sit on "Loading plans…" for ever).
  const [billersFailed, setBillersFailed] = useState(false);
  const [plansState, setPlansState] = useState<"loading" | "ready" | "failed">("loading");
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let live = true;
    setBillers(null);
    setBillersFailed(false);
    setBillerId("");
    setItems([]);
    setItemCode("");
    billBillers(category)
      .then((list) => {
        if (!live) return;
        setBillers(list);
        const want = prefill?.network;
        const match = want ? list.find((b) => b.name.toLowerCase().includes(want)) : undefined;
        if (match) setBillerId(match.id);
      })
      .catch((e: unknown) => {
        if (!live) return;
        setBillers([]);
        setBillersFailed(true);
        setError(words(e, "The networks could not be loaded right now."));
      });
    return () => {
      live = false;
    };
  }, [category, prefill?.network, reload]);

  useEffect(() => {
    if (!billerId) return;
    let live = true;
    setItems([]);
    setItemCode("");
    setPlansState("loading");
    billItems(billerId)
      .then((res) => {
        if (!live) return;
        setItems(res.items);
        setPlansState("ready");
        if (category === "airtime") {
          const open = res.items.find((i) => !i.fixed || i.amountMinor <= 0) ?? res.items[0];
          setItemCode(open?.code ?? "");
        } else if (prefill?.size) {
          const size = prefill.size.toUpperCase();
          const sized = res.items.filter((i) =>
            i.name.toUpperCase().replace(/\s+/g, "").includes(size),
          );
          const lasts = repeat === "monthly" ? /30\s*days?|month/i : /7\s*days?|week/i;
          const pick = sized.find((i) => lasts.test(i.name)) ?? sized[0];
          if (pick) setItemCode(pick.code);
        }
      })
      .catch((e: unknown) => {
        if (!live) return;
        setPlansState("failed");
        setError(words(e, "The plans could not be loaded right now."));
      });
    return () => {
      live = false;
    };
    // The repeat only picks the default plan once, when the plans arrive.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [billerId, category, reload]);
  const retryLists = () => {
    setError("");
    setReload((n) => n + 1);
  };

  const plans = items.filter((i) => i.fixed && i.amountMinor > 0);
  const item = items.find((i) => i.code === itemCode);

  const review = async (e: FormEvent) => {
    e.preventDefault();
    setError("");
    if (!billerId) return setError("Choose the network.");
    if (!/^0[789][01]\d{8}$/.test(localPhone(phone)))
      return setError("Enter the 11-digit phone number to top up.");
    if (category === "data" && !item) return setError("Choose the data plan.");
    const naira = Number(amount.replace(/,/g, ""));
    if (category === "airtime" && (!Number.isFinite(naira) || naira < 100))
      return setError("Enter the amount each time — at least ₦100.");
    const startAt = startFromDate(day);
    if (!startAt) return setError("Pick the day of the first top-up.");
    setBusy(true);
    try {
      const q = await quoteTopup({
        category,
        billerId,
        ...(itemCode ? { paymentItem: itemCode } : {}),
        ...(item ? { itemName: item.name } : {}),
        customerId: localPhone(phone),
        ...(category === "airtime" ? { amountNaira: naira } : {}),
        repeat,
        startAt,
      });
      if (!q.ok || !q.reference) setError(q.message || "That top-up couldn’t be priced right now.");
      else setQuote({ reference: q.reference, summary: q.summary || "" });
    } catch (e) {
      setError(words(e, "That top-up couldn’t be priced. Check your connection and try again."));
    } finally {
      setBusy(false);
    }
  };

  const approve = async (pin: string) => {
    if (!quote) return;
    setBusy(true);
    setError("");
    try {
      const res = await confirmTopup(quote.reference, pin);
      if (res.ok) onSaved(res.message);
      else if (res.retryable) setError(res.message);
      else {
        setQuote(null);
        setError(res.message);
      }
    } catch (e) {
      setError(words(e, "That top-up couldn’t be saved. Check your connection and try again."));
    } finally {
      setBusy(false);
    }
  };

  if (quote)
    return (
      <PinApprove
        summary={quote.summary}
        busy={busy}
        error={error}
        onApprove={(pin) => void approve(pin)}
        onBusy={onBusy}
        onBack={() => {
          setQuote(null);
          setError("");
        }}
      />
    );

  return (
    <form onSubmit={review} className="space-y-4 rounded-2xl border border-border p-4">
      <div
        className="grid grid-cols-2 gap-1 rounded-full bg-muted p-1"
        role="radiogroup"
        aria-label="What to top up"
      >
        {(["airtime", "data"] as const).map((c) => (
          <button
            key={c}
            type="button"
            role="radio"
            aria-checked={category === c}
            onClick={() => setCategory(c)}
            className={cn(
              "tap-44 h-10 rounded-full text-sm font-semibold capitalize",
              category === c ? "bg-background shadow-sm" : "text-muted-foreground",
            )}
          >
            {c}
          </button>
        ))}
      </div>
      <div>
        <label htmlFor="topup-network" className={LABEL}>
          Network
        </label>
        <select
          id="topup-network"
          className={FIELD}
          value={billerId}
          onChange={(e) => setBillerId(e.target.value)}
          disabled={billers === null}
        >
          <option value="">
            {billers === null
              ? "Loading…"
              : billersFailed
                ? "Networks did not load"
                : "Choose the network"}
          </option>
          {(billers ?? []).map((b) => (
            <option key={b.id} value={b.id}>
              {b.name}
            </option>
          ))}
        </select>
        {billersFailed && (
          <Button type="button" variant="outline" className="mt-2 h-11" onClick={retryLists}>
            Try again
          </Button>
        )}
      </div>
      {category === "data" && billerId && (
        <div>
          <label htmlFor="topup-plan" className={LABEL}>
            Data plan
          </label>
          <select
            id="topup-plan"
            className={FIELD}
            value={itemCode}
            onChange={(e) => setItemCode(e.target.value)}
          >
            <option value="">
              {plans.length
                ? "Choose the plan"
                : plansState === "loading"
                  ? "Loading plans…"
                  : plansState === "failed"
                    ? "Plans did not load"
                    : "No plans on sale right now"}
            </option>
            {plans.map((p) => (
              <option key={p.code} value={p.code}>
                {p.name} — {money(p.amountMinor)}
              </option>
            ))}
          </select>
          {plansState === "failed" ? (
            <Button type="button" variant="outline" className="mt-2 h-11" onClick={retryLists}>
              Try again
            </Button>
          ) : plansState === "ready" && !plans.length ? (
            <p className="mt-1 text-xs text-muted-foreground">
              This network has no data plans to buy right now. Choose another network.
            </p>
          ) : null}
        </div>
      )}
      <div>
        <label htmlFor="topup-phone" className={LABEL}>
          Phone number
        </label>
        <input
          id="topup-phone"
          className={FIELD}
          inputMode="tel"
          autoComplete="tel"
          placeholder="0803 123 4567"
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
        />
        <ContactButton onPick={(picked) => setPhone(picked)} />
      </div>
      {category === "airtime" && (
        <div>
          <label htmlFor="topup-amount" className={LABEL}>
            Amount each time (₦)
          </label>
          <input
            id="topup-amount"
            className={FIELD}
            inputMode="numeric"
            placeholder="1,000"
            value={amount}
            onChange={(e) => setAmount(e.target.value.replace(/[^\d,]/g, ""))}
          />
        </div>
      )}
      <div>
        <span className={LABEL}>How often</span>
        <div className="mt-1 grid grid-cols-2 gap-2" role="radiogroup" aria-label="How often">
          {(["weekly", "monthly"] as const).map((r) => (
            <button
              key={r}
              type="button"
              role="radio"
              aria-checked={repeat === r}
              onClick={() => setRepeat(r)}
              className={cn(
                "tap-44 h-11 rounded-lg border text-sm font-semibold capitalize",
                repeat === r ? "border-primary bg-primary/10 text-primary" : "border-input",
              )}
            >
              {r}
            </button>
          ))}
        </div>
      </div>
      <div>
        <label htmlFor="topup-start" className={LABEL}>
          First top-up (9:00 AM)
        </label>
        <input
          id="topup-start"
          type="date"
          className={FIELD}
          value={day}
          min={lagosDate(new Date().toISOString())}
          onChange={(e) => setDay(e.target.value)}
        />
        <p className="mt-1 text-xs text-muted-foreground">
          {repeat === "weekly"
            ? "Then the same day every week."
            : "Then the same date every month."}{" "}
          Nothing is bought until then.
        </p>
      </div>
      {error && <Notice tone="error">{error}</Notice>}
      <div className="flex gap-2">
        <Button type="button" variant="outline" className="h-12 flex-1" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" className="h-12 flex-1" disabled={busy}>
          {busy ? <Loader2 className="animate-spin" aria-label="Checking" /> : "Review"}
        </Button>
      </div>
    </form>
  );
}

function TopupRow({
  t,
  onChanged,
  onBusy,
}: {
  t: Topup;
  onChanged: (message: string, item?: Topup) => void;
  onBusy?: ((busy: boolean) => void) | undefined;
}) {
  const [busy, setBusy] = useState("");
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [resume, setResume] = useState<{ reference: string; summary: string } | null>(null);
  const [error, setError] = useState("");

  const stop = async (how: "pause" | "cancel") => {
    setBusy(how);
    setError("");
    try {
      const res = await stopTopup(t.id, how);
      if (res.ok) onChanged(res.message, res.item);
      else setError(res.message);
    } catch (e) {
      setError(words(e, "That didn’t work. Please try again."));
    } finally {
      setBusy("");
      setConfirmCancel(false);
    }
  };
  const startResume = async () => {
    setBusy("resume");
    setError("");
    try {
      const q = await resumeTopupQuote(t.id);
      if (q.ok && q.reference) setResume({ reference: q.reference, summary: q.summary || "" });
      else setError(q.message || "That top-up couldn’t be resumed.");
    } catch (e) {
      setError(words(e, "That top-up couldn’t be resumed."));
    } finally {
      setBusy("");
    }
  };
  const approveResume = async (pin: string) => {
    if (!resume) return;
    setBusy("approve");
    setError("");
    try {
      const res = await confirmTopup(resume.reference, pin);
      if (res.ok) {
        setResume(null);
        onChanged(res.message, res.item);
      } else {
        if (!res.retryable) setResume(null);
        setError(res.message);
      }
    } catch (e) {
      setError(words(e, "That top-up couldn’t be resumed."));
    } finally {
      setBusy("");
    }
  };

  const what =
    t.category === "data"
      ? `${t.billerName} data${t.itemName ? ` · ${t.itemName}` : ""}`
      : `${t.billerName} airtime`;
  return (
    <li className="rounded-2xl border border-border p-3">
      <div className="flex items-start gap-3">
        <RepeatIcon aria-hidden className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold">
            {money(t.amountKobo)} · {what}
          </p>
          <p className="text-xs text-muted-foreground">
            For {localPhone(t.customerId)} · {t.every}
          </p>
          {t.status === "active" ? (
            <p className="mt-1 flex items-center gap-1 text-xs font-semibold">
              <CalendarClock aria-hidden className="h-3.5 w-3.5 text-primary" />
              {t.retrying ? "Trying again" : "Next"}: {dateTime(t.nextRunAt)}
            </p>
          ) : null}
          {t.status === "paused" && t.pausedReason ? (
            <p className="mt-1 text-xs text-muted-foreground">{t.pausedReason}</p>
          ) : null}
          {t.lastOutcome === "failed" && t.lastResult ? (
            <p className="mt-1 text-xs text-destructive">Last time: {t.lastResult}</p>
          ) : null}
        </div>
        <StatusChip status={t.status === "active" ? "active" : "pending"} label={t.status} />
      </div>
      {resume ? (
        <div className="mt-3">
          <PinApprove
            summary={resume.summary}
            busy={busy === "approve"}
            error={error}
            onApprove={(pin) => void approveResume(pin)}
            onBusy={onBusy}
            onBack={() => {
              setResume(null);
              setError("");
            }}
          />
        </div>
      ) : confirmCancel ? (
        <div className="mt-3 flex items-center justify-between gap-2 rounded-xl bg-destructive/5 px-3 py-2 text-xs">
          <span>Cancel it? No more top-ups will be bought.</span>
          <span className="flex shrink-0 gap-1">
            <ActionButton
              variant="danger"
              busy={busy === "cancel"}
              onClick={() => void stop("cancel")}
            >
              Yes, cancel
            </ActionButton>
            <ActionButton variant="ghost" onClick={() => setConfirmCancel(false)}>
              Keep
            </ActionButton>
          </span>
        </div>
      ) : (
        <div className="mt-3 flex flex-wrap gap-2">
          {t.status === "active" ? (
            <ActionButton icon={Pause} busy={busy === "pause"} onClick={() => void stop("pause")}>
              Pause
            </ActionButton>
          ) : (
            <ActionButton
              icon={Play}
              variant="primary"
              busy={busy === "resume"}
              onClick={() => void startResume()}
            >
              Resume
            </ActionButton>
          )}
          <ActionButton icon={XCircle} variant="ghost" onClick={() => setConfirmCancel(true)}>
            Cancel
          </ActionButton>
        </div>
      )}
      {error && !resume && (
        <Notice tone="error" className="mt-2">
          {error}
        </Notice>
      )}
    </li>
  );
}

export function TopupsPanel({
  user,
  onBusy,
}: {
  user: PublicUser;
  /** True while an approval is with the server: the host sheet refuses to close. */
  onBusy?: ((busy: boolean) => void) | undefined;
}) {
  const [items, setItems] = useState<Topup[] | null>(null);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [prefill] = useState<TopupPrefill | null>(() => takeTopupPrefill());
  const [adding, setAdding] = useState(prefill !== null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [retrying, setRetrying] = useState(false);

  const load = useCallback(() => {
    let live = true;
    setRetrying(true);
    listTopups()
      .then((list) => {
        if (!live) return;
        setRetrying(false);
        setItems(list);
        setError("");
        setLoadFailed(false);
      })
      .catch((e: unknown) => {
        if (!live) return;
        setRetrying(false);
        setLoadFailed(true);
        setItems((old) => old ?? []);
        setError(words(e, "Your recurring top-ups could not be loaded right now."));
      });
    return () => {
      live = false;
    };
  }, []);
  useEffect(() => load(), [load]);

  if (items === null)
    return (
      <div className="flex h-40 items-center justify-center">
        <Loader2
          className="h-5 w-5 animate-spin text-muted-foreground"
          aria-label="Loading recurring top-ups"
        />
      </div>
    );

  return (
    <div className="space-y-4">
      {adding ? (
        <TopupForm
          user={user}
          prefill={prefill}
          onCancel={() => setAdding(false)}
          onBusy={onBusy}
          onSaved={(message) => {
            setAdding(false);
            setNote(message);
            load();
          }}
        />
      ) : (
        <Button className="h-12 w-full" onClick={() => setAdding(true)}>
          <Plus />
          New recurring top-up
        </Button>
      )}
      {/* A failed load is an error with "Try again": never "you have none". */}
      {loadFailed ? (
        <LoadFailed
          text={error || "Your recurring top-ups could not be loaded right now."}
          retrying={retrying}
          onRetry={load}
        />
      ) : error ? (
        <Notice tone="error">{error}</Notice>
      ) : null}
      {note && <p className="whitespace-pre-line text-sm font-semibold text-primary">{note}</p>}
      {items.length ? (
        <ul className="space-y-3">
          {items.map((t) => (
            <TopupRow
              key={t.id}
              t={t}
              onBusy={onBusy}
              onChanged={(message, item) => {
                setNote(message);
                if (item && item.status === "cancelled")
                  setItems((list) => (list ?? []).filter((x) => x.id !== t.id));
                else if (item)
                  setItems((list) => (list ?? []).map((x) => (x.id === t.id ? item : x)));
                else load();
              }}
            />
          ))}
        </ul>
      ) : adding || loadFailed ? null : (
        <p className="rounded-2xl border border-border p-4 text-sm text-muted-foreground">
          No recurring top-ups yet. Set one up and Nella buys your airtime or data every week or
          month — you can pause or cancel any time.
        </p>
      )}
    </div>
  );
}
