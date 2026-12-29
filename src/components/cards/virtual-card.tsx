// The Nella virtual card in chat: a real-looking card face that flips, the
// secret details on demand (approval → /card/reveal, 60 s, screenshots
// blocked, kept only in this component's state), and every card action.

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import nellaLogo from "@/assets/nella-footer-logo.png";
import "./nella-card.css";
import { StatementDownload } from "@/components/statement-download";
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  CircleAlert,
  CircleCheck,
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
  AppScreen,
  CardContext,
  CardTransactionsCard as CardTransactionsData,
  CardTxn,
  VirtualCardCard as VirtualCardData,
  VirtualCardInfo,
} from "@/lib/cards";
import { CARD_STYLES, resolveDesign, type CardEdition } from "@/lib/card-designs";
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
// Card face — the SAME card the WhatsApp card page draws
// (nella/src/components/card-face.tsx): Premium Curve / Minimal Signature,
// the real Nella logo and mark, the holder's name, Verve, CVV and PIN on the
// back, and the Christmas / New Year editions. Styles: ./nella-card.css.

const DOTS = "••••";

const groupPan = (pan: string) =>
  pan
    .replace(/\D/g, "")
    .replace(/(.{4})/g, "$1 ")
    .trim();

/** "1229" or "12/29" → "12/29"; anything else as given. */
const shortExpiry = (raw: string) => {
  const d = raw.replace(/\D/g, "");
  return d.length === 4 ? `${d.slice(0, 2)}/${d.slice(2)}` : raw;
};

const LOGO_MASK = `url("${nellaLogo}")`;

function ContactlessIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      aria-hidden="true"
    >
      <path d="M6 9.5a5 5 0 0 1 0 5M10 7a9 9 0 0 1 0 10M14 4.5a13 13 0 0 1 0 15M18 2.5a17 17 0 0 1 0 19" />
    </svg>
  );
}

const flake = (x: number, y: number, r: number, key: string): ReactNode => (
  <g
    key={key}
    transform={`translate(${x} ${y})`}
    stroke="oklch(0.98 0 0 / 0.85)"
    strokeWidth={r / 5}
    strokeLinecap="round"
  >
    {[0, 60, 120].map((a) => (
      <g key={a} transform={`rotate(${a})`}>
        <path
          d={`M0 ${-r}V${r}M${-r / 3} ${-r * 0.7}L0 ${-r * 0.45}L${r / 3} ${-r * 0.7}M${-r / 3} ${r * 0.7}L0 ${r * 0.45}L${r / 3} ${r * 0.7}`}
          fill="none"
        />
      </g>
    ))}
  </g>
);

const burst = (x: number, y: number, r: number, key: string): ReactNode => (
  <g
    key={key}
    transform={`translate(${x} ${y})`}
    stroke="oklch(0.84 0.14 85)"
    strokeLinecap="round"
  >
    {Array.from({ length: 16 }, (_, i) => (
      <path
        key={i}
        transform={`rotate(${i * 22.5})`}
        d={`M0 ${-r * 0.25}V${-r * (i % 2 ? 0.75 : 1)}`}
        strokeWidth={r / 22}
        opacity={i % 2 ? 0.6 : 0.95}
      />
    ))}
    <circle r={r / 14} fill="oklch(0.95 0.08 90)" stroke="none" />
  </g>
);

function Decoration({ edition, minimal }: { edition: CardEdition; minimal: boolean }) {
  if (edition === "newyear") {
    return (
      <>
        <svg className="nc-deco" viewBox="0 0 400 252" aria-hidden="true">
          {burst(205, 28, 30, "a")}
          {burst(40, 78, 26, "b")}
          {burst(378, 150, 20, "c")}
        </svg>
        <span className="nc-year" aria-hidden="true">
          {new Date().getFullYear() + (new Date().getMonth() >= 9 ? 1 : 0)}
        </span>
      </>
    );
  }
  return (
    <svg className="nc-deco" viewBox="0 0 400 252" aria-hidden="true">
      {flake(48, 92, 12, "a")}
      {flake(112, 84, 9, "b")}
      {flake(196, 82, 10, "c")}
      {minimal ? (
        flake(352, 96, 11, "d")
      ) : (
        <g fill="oklch(0.82 0.15 85)" stroke="oklch(0.62 0.13 75)" strokeWidth="1.2">
          <path d="M400 96L262 170l8 12L400 120z" opacity="0.9" />
          <path d="M318 122c-30-30-58-22-52-2s34 14 52 2z" />
          <path d="M318 122c14-40 44-44 50-24s-26 28-50 24z" />
          <path d="M318 122l-22 44 14-4 6 14 10-48z" />
          <circle cx="318" cy="122" r="9" />
        </g>
      )}
    </svg>
  );
}

function BrandMark({ brand }: { brand: string }) {
  const b = brand.toLowerCase();
  if (b.includes("master"))
    return (
      <span role="img" aria-label="Mastercard" className="relative flex h-7 w-11 items-center">
        <span className="absolute left-0 h-7 w-7 rounded-full bg-[#eb001b]" />
        <span className="absolute right-0 h-7 w-7 rounded-full bg-[#f79e1b] opacity-90 mix-blend-screen" />
      </span>
    );
  if (b.includes("visa"))
    return <span className="text-xl font-black italic tracking-tight">VISA</span>;
  // Nella cards are Verve — the same badge as the WhatsApp card page.
  return (
    <span className="nc-verve" role="img" aria-label="Verve">
      <i>V</i>erve
    </span>
  );
}

/** One hundredth of the card's width in px, so the card keeps its proportions at any size. */
function useCardUnit() {
  const ref = useRef<HTMLDivElement | null>(null);
  const [unit, setUnit] = useState(3.4);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const w = el.getBoundingClientRect().width;
      if (w > 0) setUnit(w / 100);
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return { ref, unit };
}

export function CardFace({
  card,
  design,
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
  const { ref, unit } = useCardUnit();
  const { style, variant } = resolveDesign(design);
  const frozen = card.status === "frozen";
  const side = flipped ? "back" : "front";
  const holder = (secrets?.holder || card.holder || "").trim();
  const expiry = secrets?.expiry
    ? shortExpiry(secrets.expiry)
    : card.expiry
      ? shortExpiry(card.expiry)
      : "";
  const copyable = (key: string, label: string, value: string | undefined, back: boolean) =>
    Boolean(onCopy && value && back === flipped);
  const tap = (key: string, label: string, value: string | undefined) => () => {
    if (onCopy && value) onCopy(key, value, `${label} copied`);
  };
  const field = (
    key: string,
    label: string,
    shown: string,
    value: string | undefined,
    opts: { back?: boolean; holder?: boolean } = {},
  ) => {
    const can = copyable(key, label, value, Boolean(opts.back));
    return (
      <button
        type="button"
        className={cn("nc-field", opts.holder && "nc-holder", copied === key && "bg-white/20")}
        onClick={tap(key, label, value)}
        disabled={!can}
        tabIndex={can ? 0 : -1}
        aria-label={can ? `Copy ${label.toLowerCase()}` : label}
      >
        {!opts.holder && <span>{label}</span>}
        <strong>{shown}</strong>
      </button>
    );
  };
  const panCan = copyable("pan", "Card number", secrets?.pan, false);

  return (
    <div
      ref={ref}
      className="nc"
      data-nc-tone={variant.tone}
      data-nc-style={style}
      data-side={side}
      style={{ "--nc-u": `${unit}px`, "--nc-logo": LOGO_MASK } as CSSProperties}
      aria-label={`Nella virtual debit card, ${variant.name}`}
    >
      <div className="nc-flip">
        {/* Front */}
        <div className="nc-side nc-front" aria-hidden={flipped}>
          <span className="nc-arc" />
          <span className="nc-mark" aria-hidden="true" />
          {variant.edition && (
            <Decoration edition={variant.edition} minimal={style === "minimal"} />
          )}
          {!compact && (
            <>
              <div className="nc-top">
                <img className="nc-logo" src={nellaLogo} alt="Nella" width={697} height={178} />
                <span className="nc-kind">
                  VIRTUAL DEBIT <ContactlessIcon />
                </span>
              </div>
              {holder
                ? field("holder", "Name", holder.toUpperCase(), holder, { holder: true })
                : null}
              <button
                type="button"
                className={cn("nc-number", copied === "pan" && "bg-white/20")}
                onClick={tap("pan", "Card number", secrets?.pan)}
                disabled={!panCan}
                tabIndex={panCan ? 0 : -1}
                aria-label={panCan ? "Copy card number" : "Card number"}
              >
                {secrets?.pan
                  ? groupPan(secrets.pan)
                  : `${DOTS} ${DOTS} ${DOTS} ${card.last4 || DOTS}`}
              </button>
              <div className="nc-row">
                <div className="nc-fields">
                  {field(
                    "expiry",
                    "Exp. date",
                    expiry || "••/••",
                    secrets?.expiry ? expiry : undefined,
                  )}
                </div>
                <BrandMark brand={card.brand} />
              </div>
            </>
          )}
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
        <div className="nc-side nc-back" aria-hidden={!flipped}>
          <span className="nc-arc" />
          <span className="nc-mark" aria-hidden="true" />
          {!compact && (
            <>
              <div className="nc-back-top">
                <span>Virtual debit card</span>
                <span>usenella.com</span>
              </div>
              <div className="nc-stripe" />
              <div className="nc-back-details">
                {field("cvv", "CVV", secrets?.cvv || "•••", secrets?.cvv, { back: true })}
                {field("pin", "PIN", secrets?.pin || DOTS, secrets?.pin, { back: true })}
              </div>
              <div className="nc-back-foot">
                <img className="nc-logo" src={nellaLogo} alt="" width={697} height={178} />
                <p>
                  <b>Help, any time</b>
                  <br />
                  Say “support” in your Nella chat
                  <br />
                  support@usenella.com
                </p>
              </div>
            </>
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
            <p className="text-xs text-muted-foreground">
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
    if (outcome.state === "failed" && outcome.failure) {
      // What happened, that nothing was charged, and the one thing to do —
      // as its own card, with the case number when the team already has it.
      ctx.post("", [outcome.failure]);
      await refresh();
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
      // The number is on the front (as on the WhatsApp card); one tap turns it to CVV and PIN.
      setFlipped(false);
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

  if (!card)
    return (
      <NoCard
        data={data}
        busy={busy === "issue"}
        error={error}
        onIssue={issue}
        onOpen={(screen) => {
          if (ctx.open?.(screen)) return;
          ctx.say(
            screen === "account"
              ? "Account details"
              : screen === "upgrade"
                ? "Upgrade my account"
                : "Talk to a person",
            "card",
          );
        }}
      />
    );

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
            <span className="text-xs font-bold tabular-nums">{left}</span>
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
          <p className="text-xs font-medium text-muted-foreground">Card balance</p>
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

/** What the button beside an unmet card requirement says. */
const CHECK_ACTION: Partial<Record<AppScreen, string>> = {
  account: "Add money",
  support: "Get help",
  upgrade: "Upgrade my account",
};

function NoCard({
  data,
  busy,
  error,
  onIssue,
  onOpen,
}: {
  data: VirtualCardData;
  busy: boolean;
  error: string;
  onIssue: () => void;
  onOpen: (screen: AppScreen) => void;
}) {
  const price = data.price;
  const checks = data.checks ?? [];
  const unmet = checks.some((c) => !c.ok);
  // The server's reason is one of the checklist hints when the list is shown.
  const reasonShown = checks.some((c) => !c.ok && c.hint === data.reason);
  return (
    <CardShell icon={CreditCard} title="Get a Nella virtual card" subtitle="Pay online in Naira">
      <div className="opacity-90">
        <CardFace
          card={{
            last4: "0000",
            expiry: "MM/YY",
            brand: "Verve",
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
      {checks.length > 0 && (
        <div className="mt-3">
          <p className="text-xs font-semibold text-muted-foreground">Before you approve</p>
          <ul className="mt-1.5 space-y-2" aria-label="What a card needs">
            {checks.map((check) => {
              const open = check.open;
              return (
                <li key={check.key} className="flex items-start gap-2 text-sm">
                  {check.ok ? (
                    <CircleCheck
                      aria-hidden
                      className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400"
                    />
                  ) : (
                    <CircleAlert
                      aria-hidden
                      className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400"
                    />
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold">
                      {check.label}
                      <span className="sr-only">{check.ok ? " — done" : " — still needed"}</span>
                    </p>
                    {!check.ok && check.hint && (
                      <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
                        {check.hint}
                      </p>
                    )}
                    {!check.ok && open && CHECK_ACTION[open] && (
                      <Button
                        type="button"
                        variant="outline"
                        className="mt-2 h-11 rounded-xl px-4 text-xs font-semibold"
                        onClick={() => onOpen(open)}
                      >
                        {CHECK_ACTION[open]}
                      </Button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}
      {!data.eligible && data.reason && !reasonShown && (
        <Notice className="mt-3">{data.reason}</Notice>
      )}
      {error && (
        <Notice tone="error" className="mt-3">
          {error}
        </Notice>
      )}
      <Button
        className="mt-3 h-11 w-full rounded-xl font-bold"
        disabled={!data.eligible || unmet || busy}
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
            list.length
              ? list
              : CARD_STYLES.flatMap((st) =>
                  st.variants.map((v) => ({ style: `${st.id}:${v.id}`, name: v.name })),
                ),
          );
      })
      .catch((e: unknown) => {
        if (active) setError(errorText(e, "Designs couldn’t load."));
      });
    return () => {
      active = false;
    };
  }, [open, current]);
  return (
    <Sheet open={open} onClose={onClose} title="Choose a design" locked={saving}>
      <CardFace card={card} design={picked} />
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
                "flex flex-col items-center gap-1 rounded-xl p-1 text-xs font-semibold capitalize focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                picked === d.style && "bg-primary/10 text-primary",
              )}
            >
              <span
                aria-hidden
                className={cn(
                  "block w-full rounded-md ring-offset-2 ring-offset-background",
                  picked === d.style && "ring-2 ring-primary",
                )}
              >
                <CardFace card={{ ...card, status: "active" }} design={d.style} compact />
              </span>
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
