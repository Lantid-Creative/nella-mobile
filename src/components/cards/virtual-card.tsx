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
import { ApiError, currentUser } from "@/lib/api";
import type {
  AppScreen,
  CardContext,
  CardIssueState,
  CardTransactionsCard as CardTransactionsData,
  CardTxn,
  FailureCard,
  VirtualCardCard as VirtualCardData,
  VirtualCardInfo,
} from "@/lib/cards";
import { CARD_STYLES, resolveDesign, type CardEdition } from "@/lib/card-designs";
import { setSecureScreen } from "@/lib/secure-screen";
import { balanceChanged } from "@/lib/money-requests";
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
  useLostAnswerCheck,
  type FlowOutcome,
} from "./parts";

// ---------------------------------------------------------------------------
// A creation whose answer was lost, and server words written for WhatsApp

/** How long the app keeps "Get my card" locked and re-reads the card after a lost answer. */
export const ISSUE_CONFIRM_MS = 120_000;
export const ISSUE_POLL_MS = 5_000;

/**
 * What this session knows about a card creation that did not plainly finish.
 * Kept outside the component so a second copy of the offer card (asking "my
 * card" again) is locked too, and dropped when the account changes.
 */
const issueMemory: { phone: string | null; unknownAt: number; local: CardIssueState | null } = {
  phone: null,
  unknownAt: 0,
  local: null,
};
function recallIssue() {
  const phone = currentUser()?.phone ?? null;
  if (issueMemory.phone !== phone) {
    issueMemory.phone = phone;
    issueMemory.unknownAt = 0;
    issueMemory.local = null;
  }
  return issueMemory;
}
/** Forget it (the card arrived, sign-out, tests). */
export function resetCardIssueMemory(): void {
  issueMemory.phone = null;
  issueMemory.unknownAt = 0;
  issueMemory.local = null;
}
const confirmingNow = () => {
  const at = recallIssue().unknownAt;
  return at > 0 && Date.now() - at < ISSUE_CONFIRM_MS;
};

/**
 * Card refusals are written once on the server, some of them for WhatsApp
 * ("Say unblock my card", 'reply "support"'). In the app the same thing is a
 * button, so the words name it.
 */
export function appCardWords(message: string): string {
  return (
    message
      .replace(
        /That card is blocked[^.]*\.\s*Say\s+["“”']?unblock my card["“”']?\s+first\.?/i,
        "This card is frozen. Unfreeze it first, then move the money.",
      )
      .replace(/Say\s+["“”']?unblock my card["“”']?\s+first\.?/i, "Unfreeze it first.")
      .replace(
        /Reply\s+["“”']get a card["“”']\s+in this chat to open the secure form\.?/i,
        "Tap Get my card to try again.",
      )
      // The menu item is "Help & support" (audit 2, app-card-savings-R5).
      .replace(/\breply\s+["“”']support["“”']/gi, (m) =>
        m.startsWith("R") ? "Open Help & support in your menu" : "open Help & support in your menu",
      )
  );
}

const HAS_CARD = /already have a Nella virtual card/i;
/** The bank's card system cannot print the name: only the team can fix it. */
const NAME_RULE = /hyphen or symbol in the name/i;
const MADE_AT_BANK = /created at the bank|card was created|being finished|almost ready/i;

const ISSUE_WORDS: Record<CardIssueState["state"], string> = {
  creating:
    "Your card is being confirmed. Please don’t try again: the card price is taken only if a card is made. Nella is checking for you…",
  confirming:
    "The bank has not confirmed your card yet, and our team is checking. Please don’t try again: the card price is taken only if a card is made.",
  finishing:
    "The bank has made your card and our team is finishing the setup. You won’t be charged again, and you don’t need to try again.",
  with_team:
    "The bank is not letting us create your card right now, and our team is fixing it. Nothing was charged. You don’t need to try again: we’ll tell you when your card can be made.",
};

/** The server's failure card for a creation, with a title that matches what it says. */
export function issueFailureCard(failure: FailureCard): FailureCard {
  const what = appCardWords(failure.what);
  if (!MADE_AT_BANK.test(failure.what)) return { ...failure, what };
  return {
    ...failure,
    what,
    title: /not created/i.test(failure.title) ? "Your card is almost ready" : failure.title,
    // The bank has the card: asking again could only make a second one.
    action:
      failure.action.kind === "retry"
        ? { kind: "open", label: "Get help", open: "support", say: "Talk to a person" }
        : failure.action,
  };
}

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
                Being finished…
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

export function CardTxnList({ items, query }: { items: CardTxn[]; query?: string }) {
  if (!items.length)
    return (
      <p className="py-3 text-center text-xs text-muted-foreground">
        {query?.trim() ? `No card payments match “${query.trim()}”.` : "No card payments yet."}
      </p>
    );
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
          <CardTxnList items={items} query={query} />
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
// Unfreeze with the PIN (owner decision, 31 Dec 2026)

/** Refusals about the PIN itself: the sheet asks again for it, as with a payment approval. */
const PIN_AGAIN = new Set(["wrong_pin", "invalid_pin", "invalid_approval", "pin_required"]);

export const UNFREEZE_UNCONFIRMED =
  "We couldn’t confirm that your card was unfrozen. Check your card again in a moment before trying again.";

export type UnfreezeOutcome =
  | { state: "done"; status: "active" | "frozen" }
  | { state: "cancelled" }
  | { state: "failed"; message: string; code?: string };

/** "2 tries left." when the server counts tries but its words don't say so. */
function withTries(message: string, res: unknown): string {
  const raw = res && typeof res === "object" ? (res as Record<string, unknown>) : {};
  const left = [raw["triesLeft"], raw["attemptsLeft"], raw["remaining"]].find(
    (v): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0,
  );
  if (left === undefined || /\b(?:tr(?:y|ies)|attempts?)\b/i.test(message)) return message;
  return `${message} ${left} ${left === 1 ? "try" : "tries"} left.`;
}

/**
 * Unfreezing asks for the 4-digit PIN in the same approval sheet payments use
 * (PIN only: the server checks `pin` on /card/freeze). A wrong PIN is asked
 * again in the sheet with the server's words; a locked PIN closes it and says
 * why, exactly as a card payment approval does. Freezing never asks.
 */
export async function unfreezeWithPin(
  ctx: CardContext,
  card: Pick<VirtualCardInfo, "brand" | "last4" | "id">,
): Promise<UnfreezeOutcome> {
  const box: { outcome: UnfreezeOutcome | null } = { outcome: null };
  const approval = await ctx.approve({
    purpose: "card_unfreeze",
    reference: card.id,
    title: "Unfreeze your card",
    lines: [{ label: "Card", value: `${card.brand} •••• ${card.last4}` }],
    pinOnly: true,
    working: "Unfreezing your card…",
    run: async (given) => {
      if (!("pin" in given) || !/^\d{4}$/.test(given.pin))
        return { again: "Enter your 4-digit PIN to unfreeze this card.", pinOnly: true };
      try {
        const res = await freezeCard(false, undefined, given.pin);
        if (res.ok) {
          box.outcome = { state: "done", status: res.status ?? "active" };
          return undefined;
        }
        const message = withTries(res.message || "That PIN is not correct.", res);
        if (res.code && PIN_AGAIN.has(res.code)) return { again: message };
        box.outcome = {
          state: "failed",
          message: res.message || "Your card couldn’t be unfrozen.",
          ...(res.code ? { code: res.code } : {}),
        };
      } catch (e: unknown) {
        if (e instanceof ApiError && PIN_AGAIN.has(e.code))
          return { again: e.message || "That PIN is not correct. Please try again." };
        box.outcome = {
          state: "failed",
          message:
            e instanceof ApiError && (e.status === 0 || e.status >= 500)
              ? UNFREEZE_UNCONFIRMED
              : errorText(e, "Your card couldn’t be unfrozen. Please try again."),
          ...(e instanceof ApiError && e.code ? { code: e.code } : {}),
        };
      }
      return undefined;
    },
  });
  if (box.outcome) return box.outcome;
  if (!approval) return { state: "cancelled" };
  // A chat whose sheet only hands the approval back (no `run`): send it from here once.
  if (!("pin" in approval)) return { state: "failed", message: "Enter your PIN to unfreeze." };
  try {
    const res = await freezeCard(false, undefined, approval.pin);
    if (res.ok) return { state: "done", status: res.status ?? "active" };
    return {
      state: "failed",
      message: withTries(res.message || "Your card couldn’t be unfrozen.", res),
      ...(res.code ? { code: res.code } : {}),
    };
  } catch (e: unknown) {
    return {
      state: "failed",
      message:
        e instanceof ApiError && (e.status === 0 || e.status >= 500)
          ? UNFREEZE_UNCONFIRMED
          : errorText(e, "Your card couldn’t be unfrozen. Please try again."),
    };
  }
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
  /** The approval sheet is up in place of the amount sheet. */
  const [approving, setApproving] = useState(false);
  /** A creation whose answer was lost: the button stays locked while the card is re-read. */
  const [confirming, setConfirming] = useState(confirmingNow);
  /** The re-reading ended without a card showing up. */
  const [checked, setChecked] = useState(false);
  /** What the last failure said about the team or a half-made card, until the server says it itself. */
  const [localIssue, setLocalIssue] = useState<CardIssueState | null>(() => recallIssue().local);
  /** The amount the customer said in chat ("fund my card 5000"), used once. */
  const [asked, setAsked] = useState(initial.ask ?? null);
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

  const refresh = async (): Promise<VirtualCardData | null> => {
    try {
      const next = await getCard();
      setData(next);
      return next;
    } catch {
      /* keep what we have */
      return null;
    }
  };

  // A fund or withdraw whose answer was lost (audit 2, app-card-savings-2):
  // Fund and Move to wallet stay locked while the card is read again.
  const moveBefore = useRef<number | null>(null);
  const [moveNote, setMoveNote] = useState("");
  const moveCheck = useLostAnswerCheck<VirtualCardData>({
    // Every card in the chat stays locked, not just this one.
    lockKey: "card",
    read: refresh,
    settled: (next) =>
      moveBefore.current !== null &&
      !!next.card &&
      next.card.balanceKnown !== false &&
      next.card.balanceKobo !== moveBefore.current,
    onEnd: (settled) => {
      // No "before" figure: the balance could not be read, so "hasn't changed" is not known.
      const hadBefore = moveBefore.current !== null;
      moveBefore.current = null;
      if (settled) {
        balanceChanged();
        setMoveNote("Your card balance has been updated.");
      } else
        setMoveNote(
          hadBefore
            ? "Nella checked for 2 minutes and your card balance hasn’t changed yet. Before trying again, look at your wallet: if the money hasn’t left it, nothing moved."
            : "Nella couldn’t read your card balance to confirm that move. Before trying again, look at your wallet: if the money hasn’t left it, nothing moved.",
        );
    },
  });

  const rememberIssue = (issue: CardIssueState | null) => {
    recallIssue().local = issue;
    setLocalIssue(issue);
  };
  const forgetIssue = () => {
    const memory = recallIssue();
    memory.unknownAt = 0;
    memory.local = null;
    setConfirming(false);
    setChecked(false);
    setLocalIssue(null);
  };

  const hasCard = card !== null;
  const serverIssue = data.issue?.state;
  // After a lost answer (or while the server says a creation is running) the
  // card is read again every few seconds, for a bounded time. No new quote is
  // asked for meanwhile: a second approval could make a second card.
  useEffect(() => {
    if (hasCard || !(confirming || serverIssue === "creating")) return;
    const startedAt = recallIssue().unknownAt || Date.now();
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      let next: VirtualCardData | null = null;
      try {
        next = await getCard();
      } catch {
        /* try again on the next round */
      }
      if (!active) return;
      if (next) setData(next);
      if (next?.card && next.card.status !== "terminated") {
        forgetIssue();
        setNote("Your card has been made.");
        balanceChanged();
        return;
      }
      if (Date.now() - startedAt >= ISSUE_CONFIRM_MS) {
        recallIssue().unknownAt = 0;
        setConfirming(false);
        setChecked(true);
        return;
      }
      timer = setTimeout(() => void tick(), ISSUE_POLL_MS);
    };
    timer = setTimeout(() => void tick(), ISSUE_POLL_MS);
    return () => {
      active = false;
      clearTimeout(timer);
    };
    // forgetIssue and ctx are stable enough for this timer: they set state only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasCard, confirming, serverIssue]);

  /** What a card creation ended as. An unknown answer is never an invitation to try again. */
  const settleIssue = async (outcome: FlowOutcome) => {
    if (outcome.state === "cancelled") return;
    if (outcome.state === "done") {
      forgetIssue();
      ctx.post(outcome.message);
      balanceChanged();
      await refresh();
      return;
    }
    if (outcome.state === "unknown") {
      recallIssue().unknownAt = Date.now();
      setChecked(false);
      setConfirming(true);
      return;
    }
    const text = outcome.failure?.what ?? outcome.message;
    if (outcome.code === "has_card" || HAS_CARD.test(text)) {
      // Not a failure to retry: show the card they have.
      const next = await refresh();
      if (next?.card && next.card.status !== "terminated") {
        forgetIssue();
        setNote("You already have a Nella card. Here it is.");
      } else setError(appCardWords(text));
      return;
    }
    if (outcome.failure) {
      // What happened, that nothing was charged, and the one thing to do —
      // as its own card, with the case number when the team already has it.
      const failure = issueFailureCard(outcome.failure);
      ctx.post("", [failure]);
      // Until the server says where it stands itself (GET /card `issue`), remember it here.
      const caseRef = failure.caseRef ? { caseRef: failure.caseRef } : {};
      if (outcome.code === "setup_pending" || MADE_AT_BANK.test(outcome.failure.what))
        rememberIssue({ state: "finishing", message: failure.what, ...caseRef });
      else if (outcome.code === "issue_unconfirmed" || failure.money === "checking")
        rememberIssue({ state: "confirming", message: failure.what, ...caseRef });
      else if (outcome.code === "with_team" || failure.action.kind === "fixing" || failure.caseRef)
        rememberIssue({ state: "with_team", message: failure.what, ...caseRef });
      await refresh();
      return;
    }
    setError(appCardWords(outcome.message));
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
      if (isRefusal(res)) throw new Error(appCardWords(res.message));
      const seconds = res.hideAfterSec > 0 ? Math.min(res.hideAfterSec, 120) : 60;
      setSecrets(res);
      setTotal(seconds);
      setLeft(seconds);
      // The number is on the front (as on the WhatsApp card); one tap turns it to CVV and PIN.
      setFlipped(false);
    } catch (e: unknown) {
      hide();
      setError(
        e instanceof ApiError && e.status >= 500
          ? "Card details couldn’t be shown just now. Please try again in a moment."
          : e instanceof Error && e.message
            ? e.message
            : "Card details couldn’t be shown. Please try again.",
      );
    } finally {
      setBusy("");
    }
  };

  // A double tap must never send two freeze or unfreeze requests: `busy` is
  // read from the last render, this ref is not.
  const freezing = useRef(false);

  /** Freezing is instant; unfreezing needs the PIN (owner decision, 31 Dec 2026). */
  const toggleFreeze = async () => {
    if (!card || busy || freezing.current) return;
    freezing.current = true;
    const next = card.status !== "frozen";
    setBusy("freeze");
    setError("");
    try {
      if (next) {
        const res = await freezeCard(true);
        if (!res.ok) throw new Error(res.message || "That didn’t work.");
        const status = res.status ?? "frozen";
        setData((d) => (d.card ? { ...d, card: { ...d.card, status } } : d));
        showToast("Card frozen");
        hide();
        return;
      }
      const outcome = await unfreezeWithPin(ctx, card);
      if (outcome.state === "cancelled") return;
      if (outcome.state === "failed") {
        setError(appCardWords(outcome.message));
        // A lost answer may still have unfrozen it: read the card, never assume.
        if (outcome.message === UNFREEZE_UNCONFIRMED) void refresh();
        return;
      }
      setData((d) => (d.card ? { ...d, card: { ...d.card, status: outcome.status } } : d));
      showToast("Card unfrozen");
    } catch (e: unknown) {
      setError(
        appCardWords(
          e instanceof Error && e.message ? e.message : errorText(e, "That didn’t work."),
        ),
      );
    } finally {
      freezing.current = false;
      setBusy("");
    }
  };

  const openScreen = (screen: AppScreen) => {
    if (ctx.open?.(screen)) return;
    ctx.say(
      screen === "account"
        ? "Account details"
        : screen === "upgrade"
          ? "Upgrade my account"
          : "Talk to a person",
      "card",
    );
  };

  // What stands between the customer and a new approval, the server's word first.
  const issueState: CardIssueState | null =
    data.issue ?? (confirming ? { state: "creating" } : localIssue);

  const issue = async () => {
    if (busy || issueState) return;
    setBusy("issue");
    setError("");
    setNote("");
    setChecked(false);
    try {
      const q = await getQuote(cardIssueQuote);
      if ("error" in q) {
        setError(appCardWords(q.error));
        // The reason may be a card that exists by now, or a creation in progress.
        void refresh();
        return;
      }
      const outcome = await approveAndExecute({
        ctx,
        quote: q.quote,
        purpose: "card_issue",
        title: "Get your Nella card",
        execute: cardIssueExecute,
        working: "Creating your card…",
        what: `the ${money(q.quote.totalKobo ?? data.price?.totalKobo ?? 100_000)} for your card`,
      });
      await settleIssue(outcome);
    } finally {
      setBusy("");
    }
  };

  const checkAgain = async () => {
    if (busy) return;
    setBusy("check");
    try {
      const next = await refresh();
      if (next?.card && next.card.status !== "terminated") forgetIssue();
      // The server was read and says nothing stands in the way any more: what
      // this phone remembered from the last failure is dropped (the server's
      // own state and its lock are what guard a second card). A lost answer
      // still being re-read is not dropped by a tap.
      else if (next && !next.issue && !confirming) rememberIssue(null);
    } finally {
      setBusy("");
    }
  };

  if (!card)
    return (
      <NoCard
        data={data}
        busy={busy === "issue"}
        checking={busy === "check"}
        error={error}
        issue={issueState}
        checked={checked}
        onIssue={() => void issue()}
        onCheck={() => void checkAgain()}
        onOpen={openScreen}
      />
    );

  const frozen = card.status === "frozen";
  const pending = card.status === "pending";
  const balanceKnown = card.balanceKnown !== false;
  const finishing = pending ? (data.issue ?? localIssue) : null;

  return (
    <CardShell
      icon={CreditCard}
      title="Your Nella card"
      subtitle={`${card.brand} virtual · ${card.currency}`}
      right={
        <div className="flex items-center gap-1">
          <StatusChip
            status={card.status}
            {...(pending ? { label: "Being finished", plain: true } : {})}
          />
          {!pending && (
            <button
              type="button"
              onClick={() => setFlipped((f) => !f)}
              aria-label={flipped ? "Show the front of the card" : "Flip the card"}
              className="tap-44 grid h-8 w-8 place-items-center rounded-full text-muted-foreground hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <RotateCw aria-hidden className="h-4 w-4" />
            </button>
          )}
        </div>
      }
    >
      <div
        onClick={(e) => {
          // Taps on the copyable values don't flip the card.
          if (!pending && !(e.target as HTMLElement).closest("button")) setFlipped((f) => !f);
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
            <p className="font-semibold">Tap a value to copy it</p>
            <p className="text-muted-foreground">They hide by themselves.</p>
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
        // Never read the number, expiry or CVV aloud: say only that they are on screen.
        <div className="sr-only" aria-live="polite">
          Your card details are showing for {total} seconds.
        </div>
      )}

      <div className="mt-3 flex items-end justify-between">
        <div>
          <p className="text-xs font-medium text-muted-foreground">Card balance</p>
          {balanceKnown ? (
            <p className="text-xl font-extrabold tabular-nums">{money(card.balanceKobo)}</p>
          ) : (
            <p className="text-sm font-bold">Unavailable just now</p>
          )}
        </div>
        {!secrets && !pending && (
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
      {!balanceKnown && !pending && (
        <Notice className="mt-2">
          The bank couldn’t give your card balance just now. Your money is safe. Tap Check again in
          a moment.
        </Notice>
      )}
      {frozen && (
        <Notice className="mt-2">
          This card is frozen: it can’t pay or be funded. You can still move its money back to your
          wallet.
        </Notice>
      )}
      {moveCheck.checking ? (
        <Notice className="mt-2">
          <RotateCw aria-hidden className="mr-1.5 inline h-3.5 w-3.5 animate-spin" />
          Checking your card balance. Please don’t try that move again meanwhile.
        </Notice>
      ) : moveNote ? (
        <Notice className="mt-2">{moveNote}</Notice>
      ) : null}

      {pending ? (
        // An unfinished card: nothing to fund, show or close. Only where it stands.
        <>
          <Notice className="mt-3">
            {appCardWords(finishing?.message || ISSUE_WORDS.finishing)}
            {finishing?.caseRef ? (
              <span className="mt-1 block font-semibold text-foreground">
                Case {finishing.caseRef}
              </span>
            ) : null}
          </Notice>
          <ActionRow className="mt-3">
            <ActionButton
              icon={RotateCw}
              busy={busy === "check"}
              disabled={!!busy && busy !== "check"}
              onClick={() => void checkAgain()}
            >
              Check again
            </ActionButton>
            <ActionButton onClick={() => openScreen("support")}>
              {finishing?.caseRef ? "View case" : "Get help"}
            </ActionButton>
          </ActionRow>
        </>
      ) : (
        <ActionRow className="mt-3">
          <ActionButton
            icon={moveCheck.checking ? RotateCw : ArrowDownToLine}
            disabled={frozen || !!busy || moveCheck.checking}
            onClick={() => setMode("fund")}
          >
            {moveCheck.checking ? "Checking…" : "Fund"}
          </ActionButton>
          <ActionButton
            icon={ArrowUpFromLine}
            // Money can always come back, frozen or not; an unread balance is not "nothing to move".
            disabled={!!busy || moveCheck.checking || (balanceKnown && card.balanceKobo <= 0)}
            onClick={() => setMode("withdraw")}
          >
            Move to wallet
          </ActionButton>
          <ActionButton
            icon={frozen ? Sun : Snowflake}
            busy={busy === "freeze"}
            disabled={!!busy && busy !== "freeze"}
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
          {!balanceKnown && (
            <ActionButton
              icon={RotateCw}
              busy={busy === "check"}
              disabled={!!busy && busy !== "check"}
              onClick={() => void checkAgain()}
            >
              Check again
            </ActionButton>
          )}
          <ActionButton
            icon={Trash2}
            variant="danger"
            disabled={!!busy}
            onClick={() => setMode("close")}
          >
            Close card
          </ActionButton>
        </ActionRow>
      )}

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
            ? balanceKnown
              ? `Up to ${money(card.balanceKobo)} can move back to your Nella wallet.`
              : "Money moves from the card back to your Nella wallet."
            : "Money moves from your Nella wallet to the card. No fee."
        }
        maxNaira={mode === "withdraw" && balanceKnown ? card.balanceKobo / 100 : undefined}
        submitLabel="Continue"
        covered={approving}
        initialNaira={asked && asked.action === mode ? asked.amountNaira : null}
        onSubmit={async (amountNaira) => {
          const withdraw = mode === "withdraw";
          const q = await getQuote(() =>
            withdraw ? cardWithdrawQuote(amountNaira) : cardFundQuote(amountNaira),
          );
          if ("error" in q) return appCardWords(q.error);
          // The amount sheet stays behind the approval sheet: Cancel comes back
          // to it with the amount still there, and a wrong PIN is asked again.
          setBusy("money");
          setApproving(true);
          setError("");
          setNote("");
          try {
            const sum = money(Math.round(amountNaira * 100));
            const outcome = await approveAndExecute({
              ctx,
              quote: q.quote,
              purpose: withdraw ? "card_withdraw" : "card_fund",
              title: withdraw ? "Move to wallet" : "Fund card",
              execute: withdraw ? cardWithdrawExecute : cardFundExecute,
              working: withdraw ? "Moving it to your wallet…" : "Funding your card…",
              instant: true,
              what: withdraw ? `the ${sum} going back to your wallet` : `the ${sum} for your card`,
            });
            if (outcome.state === "cancelled") return undefined;
            if (outcome.state === "failed" && !outcome.failure) {
              // Refused, nothing moved: said here, with the amount kept.
              void refresh();
              return appCardWords(outcome.message);
            }
            setMode(null);
            setAsked(null);
            setMoveNote("");
            if (outcome.state === "failed" && outcome.failure) ctx.post("", [outcome.failure]);
            else {
              // Done, or still being confirmed: both are said in the chat, neither as a failure.
              ctx.post(outcome.message);
              balanceChanged();
            }
            if (outcome.state === "unknown") {
              // Not confirmed: locked and re-read, never offered again at once.
              // An unread balance has no "before": the check then only waits.
              moveBefore.current = balanceKnown ? card.balanceKobo : null;
              moveCheck.start();
            }
            await refresh();
          } finally {
            setApproving(false);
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
              {
                label: "Back to wallet",
                value: balanceKnown ? money(card.balanceKobo) : "Whatever is on the card",
              },
            ],
            pinOnly: true,
          });
          if (!approval) return "";
          let swept: number | undefined;
          try {
            const res = await terminateCard(approval);
            if (!res.ok) return appCardWords(res.message || "The card couldn’t be closed.");
            swept = res.refundedKobo;
          } catch (e: unknown) {
            if (e instanceof ApiError && (e.status === 0 || e.status >= 500)) {
              // The answer was lost: the card may be closed. Read it again, never assume.
              void refresh();
              return "We couldn’t confirm that the card closed. Check your card in a minute before trying again.";
            }
            return errorText(e, "The card couldn’t be closed. Please try again.");
          }
          hide();
          setMode(null);
          // The server's own figure for what went back, when it sends one.
          const back = swept ?? (balanceKnown ? card.balanceKobo : 0);
          ctx.post(
            `Your card •••• ${card.last4} is closed.${back > 0 ? ` ${money(back)} goes back to your wallet.` : ""}`,
          );
          balanceChanged();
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
  checking,
  error,
  issue,
  checked,
  onIssue,
  onCheck,
  onOpen,
}: {
  data: VirtualCardData;
  busy: boolean;
  checking: boolean;
  error: string;
  /** A creation still being confirmed, finished or with the team: no new approval meanwhile. */
  issue: CardIssueState | null;
  /** The re-reading after a lost answer ended without a card. */
  checked: boolean;
  onIssue: () => void;
  onCheck: () => void;
  onOpen: (screen: AppScreen) => void;
}) {
  const price = data.price;
  const checks = issue ? [] : (data.checks ?? []);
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
      {price && price.totalKobo > 0 && (
        // One price, one line: what leaves the wallet, once.
        <dl className="mt-3 rounded-xl bg-muted px-3 py-1.5">
          <Row label="Card price, paid once">{money(price.totalKobo)}</Row>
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
                    {!check.ok && open && CHECK_ACTION[open] ? (
                      <Button
                        type="button"
                        variant="outline"
                        className="mt-2 h-11 rounded-xl px-4 text-xs font-semibold"
                        onClick={() => onOpen(open)}
                      >
                        {CHECK_ACTION[open]}
                      </Button>
                    ) : !check.ok && check.key === "identity" ? (
                      // Nothing the customer can fix alone: the team can.
                      <Button
                        type="button"
                        variant="outline"
                        className="mt-2 h-11 rounded-xl px-4 text-xs font-semibold"
                        onClick={() => onOpen("support")}
                      >
                        Get help
                      </Button>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}
      {!issue && !data.eligible && data.reason && !reasonShown && (
        <Notice className="mt-3">{data.reason}</Notice>
      )}
      {!issue && !data.eligible && data.reason && NAME_RULE.test(data.reason) && (
        // "Our team will fix it": the team is one tap away (audit 2, app-card-savings-1).
        <Button
          type="button"
          variant="outline"
          className="mt-3 h-11 w-full rounded-xl text-xs font-semibold"
          onClick={() => onOpen("support")}
        >
          Get help
        </Button>
      )}
      {error && (
        <Notice tone="error" className="mt-3">
          {error}
        </Notice>
      )}
      {issue ? (
        // No "Get my card" here: a second approval could make a second card.
        <>
          <Notice className="mt-3">
            {issue.state === "creating" && (
              <RotateCw aria-hidden className="mr-1.5 inline h-3.5 w-3.5 animate-spin" />
            )}
            {appCardWords(issue.message || ISSUE_WORDS[issue.state])}
            {issue.caseRef ? (
              <span className="mt-1 block font-semibold text-foreground">Case {issue.caseRef}</span>
            ) : null}
          </Notice>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              className="h-11 flex-1 rounded-xl text-xs font-semibold"
              disabled={checking}
              onClick={onCheck}
            >
              <RotateCw className={cn(checking && "animate-spin")} />
              {checking ? "Checking…" : "Check again"}
            </Button>
            {issue.state !== "creating" && (
              <Button
                type="button"
                variant="outline"
                className="h-11 flex-1 rounded-xl text-xs font-semibold"
                onClick={() => onOpen("support")}
              >
                {issue.caseRef ? "View case" : "Get help"}
              </Button>
            )}
          </div>
        </>
      ) : (
        <>
          {checked && (
            <Notice className="mt-3">
              Nella checked for 2 minutes and no new card has appeared. Before trying again, look at
              your balance: if the card price has not left your wallet, no card was made.
            </Notice>
          )}
          <Button
            className="mt-3 h-11 w-full rounded-xl font-bold"
            disabled={!data.eligible || unmet || busy}
            onClick={onIssue}
          >
            {busy ? <RotateCw className="animate-spin" /> : <CreditCard />}
            {busy ? "Getting the price…" : "Get my card"}
          </Button>
        </>
      )}
    </CardShell>
  );
}

/** Designs under their style ("Premium Curve", "Minimal Signature"), in the server's order. */
export function groupDesigns(designs: CardDesign[]): { name: string; items: CardDesign[] }[] {
  const groups: { name: string; items: CardDesign[] }[] = [];
  for (const d of designs) {
    const id = d.style.includes(":") ? d.style.split(":")[0] : "";
    const name = CARD_STYLES.find((s) => s.id === id)?.name ?? "";
    const group = groups.find((g) => g.name === name);
    if (group) group.items.push(d);
    else groups.push({ name, items: [d] });
  }
  return groups;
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
        <div role="radiogroup" aria-label="Card designs" className="mt-4 space-y-3">
          {groupDesigns(designs).map((group) => (
            <div key={group.name || "designs"}>
              {/* The style name tells "Classic Blue" (curve) from "Classic Blue" (minimal). */}
              {group.name && (
                <p className="mb-1.5 text-xs font-semibold text-muted-foreground">{group.name}</p>
              )}
              <div className="grid grid-cols-3 gap-2">
                {group.items.map((d) => (
                  <button
                    key={d.style}
                    type="button"
                    role="radio"
                    aria-checked={picked === d.style}
                    aria-label={group.name ? `${d.name}, ${group.name}` : d.name}
                    onClick={() => setPicked(d.style)}
                    className={cn(
                      "flex min-w-0 flex-col items-center gap-1 rounded-xl p-1.5 text-xs font-semibold capitalize focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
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
                    <span className="line-clamp-2 w-full text-center leading-tight [overflow-wrap:anywhere]">
                      {d.name}
                    </span>
                  </button>
                ))}
              </div>
            </div>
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
          {card.balanceKnown === false
            ? "Any money on the card returns to your Nella wallet. Subscriptions on this card will stop working."
            : card.balanceKobo > 0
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
