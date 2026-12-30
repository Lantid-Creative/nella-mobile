// Scheduled payments, statements and saved payees.

import { useEffect, useState } from "react";
import {
  CalendarClock,
  Check,
  FileDown,
  FileText,
  Pencil,
  Repeat,
  Send,
  Trash2,
  Users,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  cancelScheduled,
  deletePayee,
  renamePayee,
  statement as fetchStatement,
  statementPdf,
} from "@/lib/api-v2";
import type {
  CardContext,
  PayeesCard as PayeesData,
  ScheduledCard as ScheduledData,
  StatementCard as StatementData,
} from "@/lib/cards";
import { cn } from "@/lib/utils";
import { announcePayeesChanged } from "@/lib/payee-events";
import {
  ActionButton,
  ActionRow,
  CardShell,
  FIELD,
  Notice,
  StatusChip,
  Toast,
  dateTime,
  errorText,
  initials,
  longDate,
  money,
  shareFile,
  shareText,
  timeUntil,
  useToast,
} from "./parts";

// ---------------------------------------------------------------------------
// Scheduled

export function ScheduledCard({ card, ctx }: { card: ScheduledData; ctx: CardContext }) {
  const [items, setItems] = useState(card.items);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [now, setNow] = useState(() => Date.now());
  const [toast, showToast] = useToast();
  useEffect(() => setItems(card.items), [card.items]);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);

  const cancel = async (id: string) => {
    setBusy(id);
    setError("");
    try {
      const res = await cancelScheduled(id);
      if (!res.ok) throw new Error(res.message || "That couldn’t be cancelled.");
      setItems((list) => list.map((i) => (i.id === id ? { ...i, status: "cancelled" } : i)));
      setConfirming(null);
      showToast("Cancelled — nothing will be sent");
    } catch (e: unknown) {
      setError(e instanceof Error && e.message ? e.message : "That couldn’t be cancelled.");
    } finally {
      setBusy("");
    }
  };

  const upcoming = items.filter((i) => i.status === "scheduled").length;

  return (
    <CardShell
      icon={CalendarClock}
      title="Scheduled payments"
      subtitle={upcoming ? `${upcoming} coming up` : "Nothing coming up"}
    >
      {items.length === 0 ? (
        <Notice>Say “send ₦5,000 to Ada every Friday” to schedule one.</Notice>
      ) : (
        <ul className="divide-y divide-border">
          {items.map((i) => (
            <li key={i.id} className="py-2.5">
              <div className="flex items-center gap-3">
                <span
                  aria-hidden
                  className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-primary/10 text-xs font-bold text-primary"
                >
                  {initials(i.recipient)}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold">{i.recipient}</p>
                  <p className="flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground">
                    <span>{dateTime(i.at)}</span>
                    {i.status === "scheduled" && (
                      <span className="font-semibold text-primary">{timeUntil(i.at, now)}</span>
                    )}
                    {i.repeat && (
                      <span className="inline-flex items-center gap-0.5 rounded-full bg-muted px-1.5 font-semibold capitalize">
                        <Repeat aria-hidden className="h-3 w-3" />
                        {i.repeat}
                      </span>
                    )}
                  </p>
                </div>
                <div className="shrink-0 text-right">
                  <p className="text-sm font-bold tabular-nums">{money(i.amountKobo)}</p>
                  <StatusChip status={i.status} />
                </div>
              </div>
              {i.status === "scheduled" &&
                (confirming === i.id ? (
                  <div className="mt-2 flex items-center justify-between gap-2 rounded-xl bg-destructive/5 px-3 py-2 text-xs">
                    <span>
                      Cancel {i.repeat ? "all future payments" : "this payment"} to {i.recipient}?
                    </span>
                    <span className="flex shrink-0 gap-1">
                      <ActionButton
                        variant="danger"
                        busy={busy === i.id}
                        onClick={() => void cancel(i.id)}
                      >
                        Yes, cancel
                      </ActionButton>
                      <ActionButton variant="ghost" onClick={() => setConfirming(null)}>
                        Keep
                      </ActionButton>
                    </span>
                  </div>
                ) : (
                  <div className="mt-1.5 flex justify-end">
                    <button
                      type="button"
                      onClick={() => setConfirming(i.id)}
                      className="tap-44 rounded-full px-2 py-1 text-xs font-semibold text-destructive hover:bg-destructive/5"
                    >
                      Cancel
                    </button>
                  </div>
                ))}
            </li>
          ))}
        </ul>
      )}
      <Toast message={toast} />
      {error && (
        <Notice tone="error" className="mt-2">
          {error}
        </Notice>
      )}
      <ActionRow className="mt-3">
        <ActionButton icon={CalendarClock} onClick={() => ctx.say("schedule a payment")}>
          Schedule a payment
        </ActionButton>
      </ActionRow>
    </CardShell>
  );
}

// ---------------------------------------------------------------------------
// Statement

const iso = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

function ranges(now = new Date()) {
  const y = now.getFullYear();
  const m = now.getMonth();
  return [
    { id: "this", label: "This month", from: iso(new Date(y, m, 1)), to: iso(now) },
    {
      id: "last",
      label: "Last month",
      from: iso(new Date(y, m - 1, 1)),
      to: iso(new Date(y, m, 0)),
    },
    { id: "3m", label: "3 months", from: iso(new Date(y, m - 2, 1)), to: iso(now) },
    { id: "6m", label: "6 months", from: iso(new Date(y, m - 5, 1)), to: iso(now) },
  ];
}

export function StatementCard({ card }: { card: StatementData; ctx: CardContext }) {
  const [data, setData] = useState(card);
  const [custom, setCustom] = useState(false);
  const [from, setFrom] = useState(card.from);
  const [to, setTo] = useState(card.to);
  const [loading, setLoading] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [error, setError] = useState("");
  const [toast, showToast] = useToast();
  useEffect(() => setData(card), [card]);

  const load = (f: string, t: string) => {
    if (!f || !t || f > t) {
      setError("Pick a start date before the end date.");
      return;
    }
    setLoading(true);
    setError("");
    fetchStatement(f, t)
      .then((next) => {
        setData(next);
        setFrom(next.from);
        setTo(next.to);
      })
      .catch((e: unknown) => setError(errorText(e, "That statement couldn’t load.")))
      .finally(() => setLoading(false));
  };

  const share = async () => {
    setSharing(true);
    setError("");
    try {
      const pdf = await statementPdf(data.from, data.to);
      const result = await shareFile(
        pdf,
        `nella-statement-${data.from}-to-${data.to}.pdf`,
        "Nella statement",
      );
      if (result === "failed") setError("The PDF couldn’t be shared.");
    } catch (e: unknown) {
      // No PDF available: share the summary instead, and say so.
      const text = [
        `Nella statement ${longDate(data.from)} – ${longDate(data.to)}`,
        `Opening balance: ${money(data.openingKobo)}`,
        `Money in: ${money(data.totalInKobo)}`,
        `Money out: ${money(data.totalOutKobo)}`,
        `Closing balance: ${money(data.closingKobo)}`,
        `${data.count} transactions`,
      ].join("\n");
      const result = await shareText(text, "Nella statement");
      setError(errorText(e, "The PDF couldn’t be downloaded."));
      if (result === "copied") showToast("Summary copied instead");
    } finally {
      setSharing(false);
    }
  };

  const active = ranges().find((r) => r.from === data.from && r.to === data.to)?.id;

  return (
    <CardShell
      icon={FileText}
      title="Statement"
      subtitle={`${longDate(data.from)} – ${longDate(data.to)}`}
    >
      <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Period">
        {ranges().map((r) => (
          <button
            key={r.id}
            type="button"
            role="radio"
            aria-checked={active === r.id && !custom}
            disabled={loading}
            onClick={() => {
              setCustom(false);
              load(r.from, r.to);
            }}
            className={cn(
              "tap-44 rounded-full border px-2.5 py-1 text-xs font-semibold",
              active === r.id && !custom
                ? "border-primary bg-primary/10 text-primary"
                : "border-border hover:bg-accent",
            )}
          >
            {r.label}
          </button>
        ))}
        <button
          type="button"
          role="radio"
          aria-checked={custom}
          onClick={() => setCustom((c) => !c)}
          className={cn(
            "tap-44 rounded-full border px-2.5 py-1 text-xs font-semibold",
            custom ? "border-primary bg-primary/10 text-primary" : "border-border hover:bg-accent",
          )}
        >
          Custom
        </button>
      </div>
      {custom && (
        <form
          // Two dates side by side, "Show" under them: three across left each date
          // too narrow on a 360px phone and the year ran under the calendar icon.
          className="mt-2 grid grid-cols-2 items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            load(from, to);
          }}
        >
          <label className="min-w-0 text-xs font-semibold">
            From
            <input
              type="date"
              value={from}
              max={to}
              onChange={(e) => setFrom(e.target.value)}
              className={cn(FIELD, "mt-1 h-11 px-2 text-base")}
            />
          </label>
          <label className="min-w-0 text-xs font-semibold">
            To
            <input
              type="date"
              value={to}
              min={from}
              onChange={(e) => setTo(e.target.value)}
              className={cn(FIELD, "mt-1 h-11 px-2 text-base")}
            />
          </label>
          <Button type="submit" className="col-span-2 h-11 rounded-xl" disabled={loading}>
            Show these dates
          </Button>
        </form>
      )}

      <dl className={cn("mt-3 grid grid-cols-2 gap-2 transition-opacity", loading && "opacity-50")}>
        {(
          [
            ["Opening", data.openingKobo, ""],
            ["Closing", data.closingKobo, ""],
            ["Money in", data.totalInKobo, "text-emerald-600 dark:text-emerald-400"],
            ["Money out", data.totalOutKobo, ""],
          ] as const
        ).map(([label, kobo, tone]) => (
          <div key={label} className="rounded-xl bg-muted/70 px-3 py-2">
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd className={cn("text-base font-extrabold tabular-nums", tone)}>{money(kobo)}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-1.5 text-xs text-muted-foreground">
        {data.count} transaction{data.count === 1 ? "" : "s"}
      </p>
      <Toast message={toast} />
      {error && (
        <Notice tone="error" className="mt-2">
          {error}
        </Notice>
      )}
      <ActionRow className="mt-3">
        <ActionButton
          icon={FileDown}
          variant="primary"
          busy={sharing}
          disabled={loading}
          onClick={() => void share()}
        >
          Share PDF
        </ActionButton>
      </ActionRow>
    </CardShell>
  );
}

// ---------------------------------------------------------------------------
// Payees

export function PayeesCard({ card, ctx }: { card: PayeesData; ctx: CardContext }) {
  const [items, setItems] = useState(card.items);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [deleting, setDeleting] = useState<string | null>(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [toast, showToast] = useToast();
  useEffect(() => setItems(card.items), [card.items]);

  const rename = async (id: string) => {
    const next = name.trim();
    if (!next) return;
    setBusy(id);
    setError("");
    try {
      const res = await renamePayee(id, next);
      if (!res.ok) throw new Error(res.message || "Couldn’t rename.");
      setItems((list) => list.map((p) => (p.id === id ? { ...p, name: next } : p)));
      setRenaming(null);
      announcePayeesChanged();
      showToast("Renamed");
    } catch (e: unknown) {
      setError(e instanceof Error && e.message ? e.message : "Couldn’t rename.");
    } finally {
      setBusy("");
    }
  };

  const remove = async (id: string) => {
    setBusy(id);
    setError("");
    try {
      const res = await deletePayee(id);
      if (!res.ok) throw new Error(res.message || "Couldn’t remove.");
      setItems((list) => list.filter((p) => p.id !== id));
      setDeleting(null);
      announcePayeesChanged();
      showToast("Removed");
    } catch (e: unknown) {
      setError(e instanceof Error && e.message ? e.message : "Couldn’t remove.");
    } finally {
      setBusy("");
    }
  };

  return (
    <CardShell icon={Users} title="Saved payees" subtitle={`${items.length} saved`}>
      {items.length === 0 ? (
        <Notice>People you pay are saved here after your first transfer.</Notice>
      ) : (
        <ul className="divide-y divide-border">
          {items.map((p) => (
            <li key={p.id} className="py-2">
              {renaming === p.id ? (
                <form
                  className="flex items-center gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void rename(p.id);
                  }}
                >
                  <label className="min-w-0 flex-1">
                    <span className="sr-only">New name for {p.name}</span>
                    <input
                      autoFocus
                      maxLength={60}
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      className={cn(FIELD, "h-11 text-base")}
                    />
                  </label>
                  <Button
                    type="submit"
                    size="icon"
                    className="h-10 w-10 rounded-full"
                    aria-label="Save name"
                    disabled={busy === p.id || !name.trim()}
                  >
                    <Check />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-10 w-10 rounded-full"
                    aria-label="Cancel"
                    onClick={() => setRenaming(null)}
                  >
                    <X />
                  </Button>
                </form>
              ) : (
                <div className="flex items-center gap-3">
                  <span
                    aria-hidden
                    className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-primary/10 text-xs font-bold text-primary"
                  >
                    {initials(p.name)}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold">{p.name}</p>
                    <p className="truncate text-xs text-muted-foreground">
                      {p.bankName} · {p.accountNumberMasked}
                    </p>
                  </div>
                  <button
                    type="button"
                    aria-label={`Pay ${p.name}`}
                    onClick={() => ctx.say(`send money to ${p.name}`)}
                    className="tap-44 inline-flex h-8 items-center gap-1 rounded-full bg-primary px-3 text-xs font-bold text-primary-foreground hover:bg-primary/90"
                  >
                    <Send aria-hidden className="h-3 w-3" /> Pay
                  </button>
                  <button
                    type="button"
                    aria-label={`Rename ${p.name}`}
                    onClick={() => {
                      setRenaming(p.id);
                      setName(p.name);
                      setDeleting(null);
                    }}
                    className="tap-44 grid h-8 w-8 place-items-center rounded-full text-muted-foreground hover:bg-accent"
                  >
                    <Pencil aria-hidden className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    aria-label={`Remove ${p.name}`}
                    onClick={() => setDeleting(deleting === p.id ? null : p.id)}
                    className="tap-44 grid h-8 w-8 place-items-center rounded-full text-muted-foreground hover:bg-accent hover:text-destructive"
                  >
                    <Trash2 aria-hidden className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
              {deleting === p.id && (
                <div className="mt-2 flex items-center justify-between gap-2 rounded-xl bg-destructive/5 px-3 py-2 text-xs">
                  <span>Remove {p.name} from saved payees?</span>
                  {/* Keep first, as on Beneficiaries and Budgets (app-money-views-12). */}
                  <span className="flex shrink-0 gap-1">
                    <ActionButton variant="ghost" onClick={() => setDeleting(null)}>
                      Keep
                    </ActionButton>
                    <ActionButton
                      variant="danger"
                      busy={busy === p.id}
                      onClick={() => void remove(p.id)}
                    >
                      Remove
                    </ActionButton>
                  </span>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      <Toast message={toast} />
      {error && (
        <Notice tone="error" className="mt-2">
          {error}
        </Notice>
      )}
    </CardShell>
  );
}
