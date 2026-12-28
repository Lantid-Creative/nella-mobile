// The Nella virtual card in chat: a real-looking card face that flips, the
// secret details on demand (approval → /card/reveal, 60 s, screenshots
// blocked, kept only in this component's state), and every card action.

import { useCallback, useEffect, useRef, useState } from "react";
import { StatementDownload } from "@/components/statement-download";
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  CreditCard,
  Eye,
  EyeOff,
  Palette,
  ReceiptText,
  RotateCw,
  Search,
  Snowflake,
  Sun,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  cardDesigns,
  cardFundExecute,
  cardFundQuote,
  cardIssueExecute,
  cardIssueQuote,
  cardTransactions,
  cardWithdrawExecute,
  cardWithdrawQuote,
  freezeCard,
  getCard,
  isRefusal,
  revealCard,
  setCardDesign,
  terminateCard,
  type CardDesign,
  type CardSecrets,
} from "@/lib/api-v2";
import type {
  CardContext,
  CardTransactionsCard as CardTransactionsData,
  CardTxn,
  VirtualCardCard as VirtualCardData,
  VirtualCardInfo,
} from "@/lib/cards";
import { setSecureScreen } from "@/lib/secure-screen";
import { cn } from "@/lib/utils";
import {
  ActionButton,
  ActionRow,
  AmountSheet,
  CardShell,
  FIELD,
  Notice,
  ProgressRing,
  Row,
  Sheet,
  SkeletonLines,
  StatusChip,
  Toast,
  approveAndExecute,
  clearSecretFromClipboardLater,
  dateTime,
  errorText,
  getQuote,
  money,
  useCopy,
  type FlowOutcome,
} from "./parts";

// ---------------------------------------------------------------------------
// Card face

const STYLES: Record<string, string> = {
  midnight: "linear-gradient(135deg, #1b2140 0%, #2c3470 45%, #0c1024 100%)",
  nella: "linear-gradient(135deg, #3b5bff 0%, #5b3df5 55%, #23125f 100%)",
  ocean: "linear-gradient(135deg, #0ea5b7 0%, #1d6fd6 55%, #0b2d63 100%)",
  sunset: "linear-gradient(135deg, #ff8a4c 0%, #e8455d 50%, #6b1d5c 100%)",
  forest: "linear-gradient(135deg, #2bb673 0%, #13795b 55%, #0a3a2f 100%)",
  gold: "linear-gradient(135deg, #f3d28a 0%, #c99a3b 50%, #6b4a12 100%)",
  rose: "linear-gradient(135deg, #f7a8c4 0%, #d9467f 55%, #5c1438 100%)",
  graphite: "linear-gradient(135deg, #60656f 0%, #2b2f36 55%, #0f1114 100%)",
};

export function cardBackground(design: string, colors?: string[]): string {
  if (colors && colors.length >= 2) return `linear-gradient(135deg, ${colors.join(", ")})`;
  // The server names a design "style:variant" (e.g. "curve:sunset"); the variant picks the colours.
  const key = (design || "").toLowerCase();
  return STYLES[key] ?? STYLES[key.split(":").pop() ?? ""] ?? STYLES["nella"]!;
}

const groupPan = (pan: string) =>
  pan
    .replace(/\D/g, "")
    .replace(/(.{4})/g, "$1 ")
    .trim();

function Chip() {
  return (
    <svg aria-hidden viewBox="0 0 40 30" className="h-7 w-9">
      <defs>
        <linearGradient id="nella-chip" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#f6e3a1" />
          <stop offset="0.5" stopColor="#d4b25a" />
          <stop offset="1" stopColor="#a98330" />
        </linearGradient>
      </defs>
      <rect x="0.5" y="0.5" width="39" height="29" rx="5" fill="url(#nella-chip)" />
      <path
        d="M0 10h12M0 20h12M28 10h12M28 20h12M12 0v30M28 0v30M12 15h16"
        stroke="#7a5a18"
        strokeOpacity="0.45"
        strokeWidth="1"
        fill="none"
      />
    </svg>
  );
}

function Contactless() {
  return (
    <svg aria-hidden viewBox="0 0 24 24" className="h-6 w-6 rotate-90 opacity-90" fill="none">
      {[4, 8, 12].map((r) => (
        <path
          key={r}
          d={`M${12 - r * 0.7} ${18 - r * 0.2}a${r} ${r} 0 0 1 ${r * 1.4} 0`}
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
        />
      ))}
    </svg>
  );
}

function BrandMark({ brand }: { brand: string }) {
  const b = brand.toLowerCase();
  if (b.includes("master"))
    return (
      <span role="img" aria-label="Mastercard" className="relative flex h-7 w-11 items-center">
        <span className="absolute left-0 h-7 w-7 rounded-full bg-[#eb001b]" />
        <span className="absolute right-0 h-7 w-7 rounded-full bg-[#f79e1b] mix-blend-screen opacity-90" />
      </span>
    );
  if (b.includes("visa"))
    return <span className="text-xl font-black italic tracking-tight">VISA</span>;
  return <span className="text-sm font-extrabold tracking-wide">{brand.toUpperCase()}</span>;
}

export function CardFace({
  card,
  design,
  colors,
  flipped = false,
  secrets,
  onCopy,
  copied,
  compact,
}: {
  card: Pick<VirtualCardInfo, "last4" | "expiry" | "brand" | "holder" | "status">;
  design: string;
  colors?: string[] | undefined;
  flipped?: boolean;
  secrets?: CardSecrets | null;
  onCopy?: (key: string, value: string, message: string) => void;
  copied?: string;
  compact?: boolean;
}) {
  const frozen = card.status === "frozen";
  const face =
    "absolute inset-0 overflow-hidden rounded-2xl text-white shadow-[0_18px_40px_-18px_rgb(15_20_60/0.7)] [backface-visibility:hidden]";
  const sheen = (
    <>
      <span
        aria-hidden
        className="absolute -right-10 -top-16 h-44 w-44 rounded-full bg-white/10 blur-[1px]"
      />
      <span
        aria-hidden
        className="absolute -bottom-20 -left-8 h-48 w-48 rounded-full bg-black/10"
      />
    </>
  );
  const secret = (key: string, label: string, value: string, className?: string) => (
    <button
      type="button"
      onClick={() => onCopy?.(key, value, `${label} copied`)}
      aria-label={`Copy ${label.toLowerCase()}`}
      className={cn(
        "rounded-md px-1 text-left font-mono tabular-nums tracking-wider transition-colors hover:bg-white/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70",
        copied === key && "bg-white/20",
        className,
      )}
    >
      {value}
    </button>
  );
  return (
    <div className={cn("[perspective:1200px]", compact ? "w-full" : "w-full")}>
      <div
        className="relative aspect-[1.586] w-full transition-transform duration-700 ease-[cubic-bezier(.2,.8,.2,1)] [transform-style:preserve-3d] motion-reduce:transition-none"
        style={{ transform: flipped ? "rotateY(180deg)" : "none" }}
      >
        {/* Front */}
        <div className={face} style={{ background: cardBackground(design, colors) }}>
          {sheen}
          <div
            className={cn(
              "relative flex h-full flex-col justify-between",
              compact ? "p-2.5" : "p-4",
            )}
          >
            <div className="flex items-start justify-between">
              <span
                className={cn(
                  "font-extrabold tracking-tight",
                  compact ? "text-[10px]" : "text-base",
                )}
              >
                nella
              </span>
              {!compact && <Contactless />}
            </div>
            {!compact && <Chip />}
            <div>
              <p
                className={cn(
                  "font-mono tabular-nums tracking-[0.18em] opacity-95",
                  compact ? "text-[9px]" : "text-[15px]",
                )}
              >
                •••• •••• •••• {card.last4}
              </p>
              {!compact && (
                <div className="mt-2 flex items-end justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-[9px] uppercase tracking-widest opacity-70">Card holder</p>
                    <p className="truncate text-xs font-semibold uppercase tracking-wide">
                      {card.holder}
                    </p>
                  </div>
                  <div className="shrink-0">
                    <p className="text-[9px] uppercase tracking-widest opacity-70">Expires</p>
                    <p className="font-mono text-xs font-semibold">{card.expiry}</p>
                  </div>
                  <BrandMark brand={card.brand} />
                </div>
              )}
            </div>
          </div>
          {frozen && (
            <div className="absolute inset-0 grid place-items-center bg-sky-100/35 backdrop-blur-[3px]">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-white/85 px-3 py-1 text-xs font-bold text-sky-800 shadow">
                <Snowflake aria-hidden className="h-3.5 w-3.5" /> Frozen
              </span>
            </div>
          )}
          {card.status === "pending" && (
            <div className="absolute inset-0 grid place-items-center bg-black/30 backdrop-blur-[2px]">
              <span className="rounded-full bg-white/85 px-3 py-1 text-xs font-bold text-slate-800">
                Being created…
              </span>
            </div>
          )}
        </div>
        {/* Back */}
        <div
          className={face}
          style={{ background: cardBackground(design, colors), transform: "rotateY(180deg)" }}
          aria-hidden={!flipped}
        >
          {sheen}
          <div aria-hidden className="relative mt-5 h-9 w-full bg-black/70" />
          {secrets ? (
            <div className="relative space-y-2 px-4 pt-3">
              <div>
                <p className="text-[9px] uppercase tracking-widest opacity-70">Card number</p>
                {secret("pan", "Card number", groupPan(secrets.pan), "text-[15px] -ml-1")}
              </div>
              <div className="flex gap-6">
                <div>
                  <p className="text-[9px] uppercase tracking-widest opacity-70">Expiry</p>
                  {secret("expiry", "Expiry", secrets.expiry, "text-sm -ml-1")}
                </div>
                <div>
                  <p className="text-[9px] uppercase tracking-widest opacity-70">CVV</p>
                  {secret("cvv", "CVV", secrets.cvv, "text-sm -ml-1")}
                </div>
              </div>
              <p className="truncate text-[11px] font-semibold uppercase tracking-wide opacity-90">
                {secrets.holder}
              </p>
            </div>
          ) : (
            <div className="relative px-4 pt-3 text-xs opacity-85">
              <div className="flex h-8 items-center justify-end rounded bg-white/85 pr-3 font-mono text-slate-700">
                •••
              </div>
              <p className="mt-3">Tap “Show details” to see the full number and CVV.</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Transactions list (shared with CardTransactionsCard)

export function CardTxnList({ items }: { items: CardTxn[] }) {
  if (!items.length)
    return <p className="py-3 text-center text-xs text-muted-foreground">No card payments yet.</p>;
  return (
    <ul className="divide-y divide-border">
      {items.map((t) => (
        <li key={t.id} className="flex items-center gap-3 py-2.5">
          <span
            aria-hidden
            className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-muted text-xs font-bold"
          >
            {t.merchant.slice(0, 1).toUpperCase()}
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold">{t.merchant}</p>
            <p className="text-[11px] text-muted-foreground">
              {dateTime(t.at)}
              {t.status && t.status !== "success" ? ` · ${t.status}` : ""}
            </p>
          </div>
          <span
            className={cn(
              "shrink-0 text-sm font-bold tabular-nums",
              t.direction === "credit" && "text-emerald-600 dark:text-emerald-400",
            )}
          >
            {t.direction === "credit" ? "+" : "−"}
            {money(t.amountKobo)}
          </span>
        </li>
      ))}
    </ul>
  );
}

function useCardTxnSearch(initial: CardTxn[] | null, initialQuery = "") {
  const [query, setQuery] = useState(initialQuery);
  const [items, setItems] = useState<CardTxn[] | null>(initial);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const first = useRef(initial !== null);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    let active = true;
    setLoading(true);
    const timer = setTimeout(() => {
      cardTransactions(query.trim() || undefined)
        .then((list) => {
          if (!active) return;
          setItems(list);
          setError("");
        })
        .catch((e: unknown) => {
          if (active) setError(errorText(e, "Card payments couldn’t load."));
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    }, 300);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [query]);
  return { query, setQuery, items, error, loading };
}

function TxnSearch({
  initial,
  initialQuery,
}: {
  initial: CardTxn[] | null;
  initialQuery?: string;
}) {
  const { query, setQuery, items, error, loading } = useCardTxnSearch(initial, initialQuery);
  return (
    <div className="space-y-2">
      <label className="relative block">
        <span className="sr-only">Search card payments</span>
        <Search
          aria-hidden
          className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
        />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          type="search"
          enterKeyHint="search"
          placeholder="Search, e.g. netflix"
          className="h-10 w-full rounded-full border border-input bg-background pl-9 pr-3 text-base outline-none focus:border-primary focus:ring-2 focus:ring-ring/25"
        />
      </label>
      {error ? (
        <Notice tone="error">{error}</Notice>
      ) : items === null || (loading && !items.length) ? (
        <SkeletonLines />
      ) : (
        <div className={cn(loading && "opacity-60 transition-opacity")}>
          <CardTxnList items={items} />
        </div>
      )}
    </div>
  );
}

export function CardTransactionsCard({ card }: { card: CardTransactionsData; ctx: CardContext }) {
  return (
    <CardShell
      icon={ReceiptText}
      title="Card payments"
      subtitle={card.query ? `“${card.query}”` : `${card.items.length} recent`}
    >
      <TxnSearch initial={card.items} initialQuery={card.query ?? ""} />
    </CardShell>
  );
}

// ---------------------------------------------------------------------------
// The card

type Mode = "fund" | "withdraw" | "design" | "close" | null;

export function VirtualCardCard({
  card: initial,
  ctx,
}: {
  card: VirtualCardData;
  ctx: CardContext;
}) {
  const [data, setData] = useState<VirtualCardData>(initial);
  const [secrets, setSecrets] = useState<CardSecrets | null>(null);
  const [left, setLeft] = useState(0);
  const [total, setTotal] = useState(60);
  const [flipped, setFlipped] = useState(false);
  const [mode, setMode] = useState<Mode>(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [showTxns, setShowTxns] = useState(false);
  const { copied, copy, toast, showToast } = useCopy();
  // Card number, CVV and PIN: copied for a minute only.
  const copySecret = useCallback(
    async (key: string, value: string, message: string) => {
      if (await copy(key, value, message)) clearSecretFromClipboardLater();
    },
    [copy],
  );

  useEffect(() => setData(initial), [initial]);

  const card = data.card && data.card.status !== "terminated" ? data.card : null;

  const hide = useCallback(() => {
    setSecrets(null);
    setLeft(0);
    setFlipped(false);
  }, []);

  // Countdown, then hide.
  useEffect(() => {
    if (!secrets) return;
    const timer = setInterval(() => {
      setLeft((s) => {
        if (s <= 1) {
          clearInterval(timer);
          return 0;
        }
        return s - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [secrets]);
  useEffect(() => {
    if (secrets && left === 0) hide();
  }, [left, secrets, hide]);

  // Leaving the app or the card going away hides the details.
  useEffect(() => {
    if (!secrets) return;
    const onVisibility = () => {
      if (document.hidden) hide();
    };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", hide);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", hide);
    };
  }, [secrets, hide]);

  const refresh = async () => {
    try {
      setData(await getCard());
    } catch {
      /* keep what we have */
    }
  };

  const settle = async (outcome: FlowOutcome, after?: () => Promise<void>) => {
    if (outcome.state === "cancelled") return;
    if (outcome.state === "done") {
      ctx.post(outcome.message);
      if (after) await after();
      else await refresh();
      return;
    }
    setError(outcome.message);
  };

  const reveal = async () => {
    if (!card || busy) return;
    setError("");
    const approval = await ctx.approve({
      purpose: "card_reveal",
      reference: card.id,
      title: "Show card details",
      lines: [
        { label: "Card", value: `${card.brand} •••• ${card.last4}` },
        { label: "Shown for", value: "60 seconds" },
      ],
    });
    if (!approval) return;
    setBusy("reveal");
    try {
      // Make sure screenshots are blocked before anything secret reaches the
      // screen. The app keeps this protection on by default (secure-screen.ts),
      // so it is never lifted afterwards: false would unprotect every screen.
      await setSecureScreen(true);
      const res = await revealCard(approval);
      if (isRefusal(res)) throw new Error(res.message);
      const seconds = res.hideAfterSec > 0 ? Math.min(res.hideAfterSec, 120) : 60;
      setSecrets(res);
      setTotal(seconds);
      setLeft(seconds);
      setFlipped(true);
    } catch (e: unknown) {
      hide();
      setError(
        e instanceof Error && e.message
          ? e.message
          : "Card details couldn’t be shown. Please try again.",
      );
    } finally {
      setBusy("");
    }
  };

  const toggleFreeze = async () => {
    if (!card || busy) return;
    const next = card.status !== "frozen";
    setBusy("freeze");
    setError("");
    try {
      const res = await freezeCard(next);
      if (!res.ok) throw new Error(res.message || "That didn’t work.");
      const status = res.status ?? (next ? "frozen" : "active");
      setData((d) => (d.card ? { ...d, card: { ...d.card, status } } : d));
      showToast(next ? "Card frozen" : "Card unfrozen");
      if (next) hide();
    } catch (e: unknown) {
      setError(e instanceof Error && e.message ? e.message : errorText(e, "That didn’t work."));
    } finally {
      setBusy("");
    }
  };

  const issue = async () => {
    if (busy) return;
    setBusy("issue");
    setError("");
    try {
      const q = await getQuote(cardIssueQuote);
      if ("error" in q) {
        setError(q.error);
        return;
      }
      const outcome = await approveAndExecute({
        ctx,
        quote: q.quote,
        purpose: "card_issue",
        title: "Get your Nella card",
        execute: cardIssueExecute,
      });
      await settle(outcome);
    } finally {
      setBusy("");
    }
  };

  if (!card) return <NoCard data={data} busy={busy === "issue"} error={error} onIssue={issue} />;

  const frozen = card.status === "frozen";
  const pending = card.status === "pending";

  return (
    <CardShell
      icon={CreditCard}
      title="Your Nella card"
      subtitle={`${card.brand} virtual · ${card.currency}`}
      right={
        <div className="flex items-center gap-1">
          <StatusChip status={card.status} />
          <button
            type="button"
            onClick={() => setFlipped((f) => !f)}
            aria-label={flipped ? "Show the front of the card" : "Flip the card"}
            className="tap-44 grid h-8 w-8 place-items-center rounded-full text-muted-foreground hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <RotateCw aria-hidden className="h-4 w-4" />
          </button>
        </div>
      }
    >
      <div
        onClick={(e) => {
          // Taps on the copyable values don't flip the card.
          if (!(e.target as HTMLElement).closest("button")) setFlipped((f) => !f);
        }}
        className="block w-full cursor-pointer select-none"
      >
        <CardFace
          card={card}
          design={data.card?.design ?? "nella"}
          flipped={flipped}
          secrets={secrets}
          copied={copied}
          onCopy={(key, value, message) => void copySecret(key, value, message)}
        />
      </div>

      {secrets && (
        <div className="mt-3 flex items-center gap-3 rounded-xl bg-muted px-3 py-2">
          <ProgressRing
            value={left / total}
            size={36}
            stroke={3}
            label={`Hides in ${left} seconds`}
          >
            <span className="text-[11px] font-bold tabular-nums">{left}</span>
          </ProgressRing>
          <div className="min-w-0 flex-1 text-xs">
            <p className="font-semibold">Details hide automatically</p>
            <p className="text-muted-foreground">
              Tap a value to copy it for a minute. Keep these details private.
            </p>
          </div>
          <Button variant="ghost" size="sm" className="h-8 rounded-full" onClick={hide}>
            <EyeOff /> Hide
          </Button>
        </div>
      )}
      {secrets?.pin && (
        <div className="mt-2 flex items-center justify-between rounded-xl border border-border px-3 py-2 text-sm">
          <span className="text-muted-foreground">Card PIN</span>
          <button
            type="button"
            aria-label="Copy card PIN"
            onClick={() => void copySecret("pin", secrets.pin ?? "", "PIN copied")}
            className="rounded-md px-1 font-mono font-bold tracking-[0.3em] hover:bg-accent"
          >
            {secrets.pin}
          </button>
        </div>
      )}
      {secrets && (
        <div className="sr-only" aria-live="polite">
          Card number {groupPan(secrets.pan)}, expiry {secrets.expiry}, CVV {secrets.cvv}
        </div>
      )}

      <div className="mt-3 flex items-end justify-between">
        <div>
          <p className="text-[11px] font-medium text-muted-foreground">Card balance</p>
          <p className="text-xl font-extrabold tabular-nums">{money(card.balanceKobo)}</p>
        </div>
        {!secrets && (
          <ActionButton
            icon={Eye}
            variant="primary"
            busy={busy === "reveal"}
            disabled={frozen || pending || !!busy}
            onClick={() => void reveal()}
          >
            Show details
          </ActionButton>
        )}
      </div>

      <Toast message={toast} />
      {note && (
        <Notice tone="success" className="mt-2">
          {note}
        </Notice>
      )}
      {error && (
        <Notice tone="error" className="mt-2">
          {error}
        </Notice>
      )}

      <ActionRow className="mt-3">
        <ActionButton
          icon={ArrowDownToLine}
          disabled={pending || frozen || !!busy}
          onClick={() => setMode("fund")}
        >
          Fund
        </ActionButton>
        <ActionButton
          icon={ArrowUpFromLine}
          disabled={pending || !!busy || card.balanceKobo <= 0}
          onClick={() => setMode("withdraw")}
        >
          Move to wallet
        </ActionButton>
        <ActionButton
          icon={frozen ? Sun : Snowflake}
          busy={busy === "freeze"}
          disabled={pending || (!!busy && busy !== "freeze")}
          onClick={() => void toggleFreeze()}
        >
          {frozen ? "Unfreeze" : "Freeze"}
        </ActionButton>
        <ActionButton icon={Palette} disabled={!!busy} onClick={() => setMode("design")}>
          Design
        </ActionButton>
        <ActionButton
          icon={ReceiptText}
          onClick={() => setShowTxns((s) => !s)}
          label={showTxns ? "Hide card payments" : "Show card payments"}
        >
          Transactions
        </ActionButton>
        <ActionButton
          icon={Trash2}
          variant="danger"
          disabled={!!busy}
          onClick={() => setMode("close")}
        >
          Close card
        </ActionButton>
      </ActionRow>

      {showTxns && (
        <div className="mt-3 border-t border-border pt-3">
          <TxnSearch initial={null} />
          <div className="mt-3">
            <StatementDownload kind="card" />
          </div>
        </div>
      )}

      <AmountSheet
        open={mode === "fund" || mode === "withdraw"}
        onClose={() => setMode(null)}
        title={mode === "withdraw" ? "Move money to your wallet" : "Fund your card"}
        description={
          mode === "withdraw"
            ? `Up to ${money(card.balanceKobo)} can move back to your Nella wallet.`
            : "Money moves from your Nella wallet to the card."
        }
        maxNaira={mode === "withdraw" ? card.balanceKobo / 100 : undefined}
        submitLabel="Continue"
        onSubmit={async (amountNaira) => {
          const withdraw = mode === "withdraw";
          const q = await getQuote(() =>
            withdraw ? cardWithdrawQuote(amountNaira) : cardFundQuote(amountNaira),
          );
          if ("error" in q) return q.error;
          setMode(null);
          setBusy("money");
          setError("");
          setNote("");
          try {
            const outcome = await approveAndExecute({
              ctx,
              quote: q.quote,
              purpose: withdraw ? "card_withdraw" : "card_fund",
              title: withdraw ? "Move to wallet" : "Fund card",
              execute: withdraw ? cardWithdrawExecute : cardFundExecute,
            });
            await settle(outcome);
          } finally {
            setBusy("");
          }
          return undefined;
        }}
      />

      <DesignSheet
        open={mode === "design"}
        onClose={() => setMode(null)}
        card={card}
        current={data.card?.design ?? "nella"}
        onSaved={(style) => {
          setData((d) => (d.card ? { ...d, card: { ...d.card, design: style } } : d));
          setMode(null);
          showToast("Design updated");
        }}
      />

      <CloseSheet
        open={mode === "close"}
        onClose={() => setMode(null)}
        card={card}
        onConfirm={async () => {
          const approval = await ctx.approve({
            purpose: "card_terminate",
            reference: card.id,
            title: "Close your card",
            lines: [
              { label: "Card", value: `•••• ${card.last4}` },
              { label: "Back to wallet", value: money(card.balanceKobo) },
            ],
            pinOnly: true,
          });
          if (!approval) return "";
          try {
            const res = await terminateCard(approval);
            if (!res.ok) return res.message || "The card couldn’t be closed.";
          } catch (e: unknown) {
            return errorText(e, "The card couldn’t be closed. Please try again.");
          }
          hide();
          setMode(null);
          ctx.post(
            `Your card •••• ${card.last4} is closed. ${money(card.balanceKobo)} goes back to your wallet.`,
          );
          await refresh().then(() =>
            setData((d) => (d.card?.id === card.id ? { ...d, card: null } : d)),
          );
          return undefined;
        }}
      />
    </CardShell>
  );
}

function NoCard({
  data,
  busy,
  error,
  onIssue,
}: {
  data: VirtualCardData;
  busy: boolean;
  error: string;
  onIssue: () => void;
}) {
  const price = data.price;
  return (
    <CardShell icon={CreditCard} title="Get a Nella virtual card" subtitle="Pay online in Naira">
      <div className="opacity-90">
        <CardFace
          card={{
            last4: "0000",
            expiry: "MM/YY",
            brand: "Mastercard",
            holder: "Your name",
            status: "active",
          }}
          design="nella"
        />
      </div>
      <ul className="mt-3 space-y-1 text-xs text-muted-foreground">
        <li>• Netflix, Spotify, Apple, Jumia and most online stores</li>
        <li>• Freeze it any time; only you can see the details</li>
      </ul>
      {price && (
        <dl className="mt-3 rounded-xl bg-muted px-3 py-1.5">
          <Row label="Card fee">{money(price.feeKobo)}</Row>
          <Row label="Bank fee">{money(price.bankFeeKobo)}</Row>
          <div className="border-t border-border" />
          <Row label="Total">{money(price.totalKobo)}</Row>
        </dl>
      )}
      {!data.eligible && data.reason && <Notice className="mt-3">{data.reason}</Notice>}
      {error && (
        <Notice tone="error" className="mt-3">
          {error}
        </Notice>
      )}
      <Button
        className="mt-3 h-11 w-full rounded-xl font-bold"
        disabled={!data.eligible || busy}
        onClick={onIssue}
      >
        {busy ? <RotateCw className="animate-spin" /> : <CreditCard />}
        {busy ? "Preparing…" : "Get my card"}
      </Button>
    </CardShell>
  );
}

function DesignSheet({
  open,
  onClose,
  card,
  current,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  card: VirtualCardInfo;
  current: string;
  onSaved: (style: string) => void;
}) {
  const [designs, setDesigns] = useState<CardDesign[] | null>(null);
  const [picked, setPicked] = useState(current);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (!open) return;
    setPicked(current);
    setError("");
    let active = true;
    cardDesigns()
      .then((list) => {
        if (active)
          setDesigns(
            list.length ? list : Object.keys(STYLES).map((style) => ({ style, name: style })),
          );
      })
      .catch((e: unknown) => {
        if (active) setError(errorText(e, "Designs couldn’t load."));
      });
    return () => {
      active = false;
    };
  }, [open, current]);
  const pickedDesign = designs?.find((d) => d.style === picked);
  return (
    <Sheet open={open} onClose={onClose} title="Choose a design" locked={saving}>
      <CardFace card={card} design={picked} colors={pickedDesign?.colors} />
      {designs === null && !error && (
        <div className="mt-4">
          <SkeletonLines />
        </div>
      )}
      {designs && (
        <div role="radiogroup" aria-label="Card designs" className="mt-4 grid grid-cols-4 gap-2">
          {designs.map((d) => (
            <button
              key={d.style}
              type="button"
              role="radio"
              aria-checked={picked === d.style}
              onClick={() => setPicked(d.style)}
              className={cn(
                "flex flex-col items-center gap-1 rounded-xl p-1 text-[11px] font-semibold capitalize focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                picked === d.style && "bg-primary/10 text-primary",
              )}
            >
              <span
                aria-hidden
                className={cn(
                  "aspect-[1.586] w-full rounded-md ring-offset-2 ring-offset-background",
                  picked === d.style && "ring-2 ring-primary",
                )}
                style={{ background: cardBackground(d.style, d.colors) }}
              />
              <span className="truncate">{d.name}</span>
            </button>
          ))}
        </div>
      )}
      {error && (
        <Notice tone="error" className="mt-3">
          {error}
        </Notice>
      )}
      <Button
        className="mt-4 h-12 w-full rounded-xl font-bold"
        disabled={saving || picked === current}
        onClick={() => {
          setSaving(true);
          setError("");
          setCardDesign(picked)
            .then((res) => {
              if (res.ok) onSaved(picked);
              else setError(res.message || "That design couldn’t be saved.");
            })
            .catch((e: unknown) => setError(errorText(e, "That design couldn’t be saved.")))
            .finally(() => setSaving(false));
        }}
      >
        {saving ? "Saving…" : "Use this design"}
      </Button>
    </Sheet>
  );
}

function CloseSheet({
  open,
  onClose,
  card,
  onConfirm,
}: {
  open: boolean;
  onClose: () => void;
  card: VirtualCardInfo;
  onConfirm: () => Promise<string | undefined>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [typed, setTyped] = useState("");
  useEffect(() => {
    if (open) {
      setError("");
      setTyped("");
    }
  }, [open]);
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={`Close card •••• ${card.last4}?`}
      description="This can’t be undone."
      locked={busy}
    >
      <div className="space-y-3 text-sm">
        <Notice tone="error">
          {card.balanceKobo > 0
            ? `${money(card.balanceKobo)} on the card returns to your Nella wallet. Subscriptions on this card will stop working.`
            : "Subscriptions on this card will stop working."}
        </Notice>
        <label className="block text-xs font-semibold">
          Type CLOSE to confirm
          <input
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            autoCapitalize="characters"
            className={cn(FIELD, "mt-1.5")}
          />
        </label>
        {error && <Notice tone="error">{error}</Notice>}
        <Button
          variant="destructive"
          className="h-12 w-full rounded-xl font-bold"
          disabled={busy || typed.trim().toUpperCase() !== "CLOSE"}
          onClick={() => {
            setBusy(true);
            setError("");
            onConfirm()
              .then((message) => {
                if (message) setError(message);
              })
              .finally(() => setBusy(false));
          }}
        >
          {busy ? "Closing…" : "Close card with PIN"}
        </Button>
      </div>
    </Sheet>
  );
}
