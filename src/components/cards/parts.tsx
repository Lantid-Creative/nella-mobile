// Shared pieces for chat cards: the shell, action buttons, sheets, copy and
// share helpers, progress rings, QR codes and the approve-then-execute flow.
//
// Money rule: a card never shows money as moved until the server says so.
// `approveAndExecute` turns a server quote into an approval request (the
// approval sheet owns the PIN / biometrics) and then the execute call.

import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ComponentType,
  type FormEvent,
  type ReactNode,
} from "react";
import { Check, Copy, Loader2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  SheetGrabber,
  useSheetDrag,
} from "@/components/ui/dialog";
import { ApiError, currentUser, type ExecuteResult } from "@/lib/api";
import { isRefusal, type Quote, type QuoteResult } from "@/lib/api-v2";
import type { ApprovalPurpose, Approval, CardContext, FailureCard } from "@/lib/cards";
import { normalizeCard } from "@/lib/card-normalize";
import { naira } from "@/lib/chat-store";
import { cn } from "@/lib/utils";
import { shareFileNative, shareTextNative } from "@/lib/native-share";
import { encodeQr } from "./qr";

// ---------------------------------------------------------------------------
// Formatting

/** ₦5,000 for whole Naira, ₦5,000.50 otherwise. Amounts arrive in kobo. */
export function money(kobo: number): string {
  if (!Number.isFinite(kobo)) return "₦—";
  if (kobo % 100 === 0) {
    const sign = kobo < 0 ? "-" : "";
    return `${sign}₦${Math.abs(kobo / 100).toLocaleString("en-NG")}`;
  }
  return naira(kobo / 100);
}

export const errorText = (error: unknown, fallback: string): string =>
  error instanceof ApiError ? error.message : fallback;

function toDate(iso: string): Date | null {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function shortDate(iso: string): string {
  const d = toDate(iso);
  return d ? d.toLocaleDateString("en-NG", { day: "numeric", month: "short" }) : iso;
}

export function longDate(iso: string): string {
  const d = toDate(iso);
  return d
    ? d.toLocaleDateString("en-NG", { day: "numeric", month: "short", year: "numeric" })
    : iso;
}

export function dateTime(iso: string): string {
  const d = toDate(iso);
  return d
    ? d.toLocaleString("en-NG", {
        day: "numeric",
        month: "short",
        hour: "numeric",
        minute: "2-digit",
      })
    : iso;
}

/** "in 2d 4h", "in 35m", "now" — for scheduled payments. */
export function timeUntil(iso: string, now = Date.now()): string {
  const d = toDate(iso);
  if (!d) return "";
  const ms = d.getTime() - now;
  if (ms <= 0) return "due now";
  const minutes = Math.round(ms / 60_000);
  if (minutes < 60) return `in ${Math.max(1, minutes)}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `in ${hours}h ${minutes % 60}m`;
  const days = Math.floor(hours / 24);
  return `in ${days}d ${hours % 24}h`;
}

export const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("") || "?";

/** Whole Naira typed by the customer ("5,000" / "5000.50") → number, or null. */
export function parseNaira(input: string): number | null {
  const cleaned = input.replace(/[₦,\s]/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return null;
  const value = Number(cleaned);
  return value > 0 ? value : null;
}

// ---------------------------------------------------------------------------
// Shell and actions

export function CardShell({
  icon: Icon,
  title,
  subtitle,
  right,
  children,
  footer,
  className,
  tone = "default",
}: {
  icon?: ComponentType<{ className?: string }>;
  title: string;
  subtitle?: ReactNode;
  right?: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
  className?: string;
  tone?: "default" | "danger";
}) {
  const id = useId();
  return (
    <section
      aria-labelledby={id}
      className={cn(
        "message-enter w-full max-w-[22rem] overflow-hidden rounded-2xl border border-border bg-card text-card-foreground shadow-[0_1px_2px_rgb(0_0_0/0.04),0_8px_24px_-16px_rgb(0_0_0/0.25)]",
        tone === "danger" && "border-destructive/40",
        className,
      )}
    >
      <header className="flex items-center gap-3 px-4 pt-4">
        {Icon && (
          <span
            aria-hidden
            className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary"
          >
            <Icon className="h-[18px] w-[18px]" />
          </span>
        )}
        <div className="min-w-0 flex-1">
          <h3 id={id} className="line-clamp-2 text-sm font-bold leading-tight">
            {title}
          </h3>
          {subtitle && (
            <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">{subtitle}</p>
          )}
        </div>
        {right}
      </header>
      <div className="px-4 pb-4 pt-3">{children}</div>
      {footer && <div className="border-t border-border px-3 py-2.5">{footer}</div>}
    </section>
  );
}

export function ActionRow({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("flex flex-wrap gap-2", className)}>{children}</div>;
}

export function ActionButton({
  icon: Icon,
  children,
  onClick,
  busy,
  disabled,
  variant = "outline",
  className,
  label,
}: {
  icon?: ComponentType<{ className?: string }>;
  children: ReactNode;
  onClick?: () => void;
  busy?: boolean;
  disabled?: boolean;
  variant?: "primary" | "outline" | "danger" | "ghost";
  className?: string;
  label?: string;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-busy={busy || undefined}
      disabled={disabled || busy}
      onClick={onClick}
      className={cn(
        "tap-44 inline-flex h-9 min-w-0 items-center justify-center gap-1.5 rounded-full px-3.5 text-xs font-semibold transition-[transform,background-color,opacity] active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        variant === "primary" && "bg-primary text-primary-foreground shadow-sm hover:bg-primary/90",
        variant === "outline" && "border border-border bg-background hover:bg-accent",
        variant === "danger" &&
          "border border-destructive/30 bg-destructive/5 text-destructive hover:bg-destructive/10",
        variant === "ghost" && "text-muted-foreground hover:bg-accent hover:text-foreground",
        className,
      )}
    >
      {busy ? (
        <Loader2 aria-hidden className="h-3.5 w-3.5 animate-spin" />
      ) : (
        Icon && <Icon aria-hidden className="h-3.5 w-3.5 shrink-0" />
      )}
      <span className="truncate">{children}</span>
    </button>
  );
}

const CHIP_TONES = {
  good: "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300",
  warn: "bg-amber-500/15 text-amber-700 dark:text-amber-300",
  bad: "bg-destructive/12 text-destructive",
  muted: "bg-muted text-muted-foreground",
  info: "bg-primary/10 text-primary",
} as const;

const STATUS_TONE: Record<string, keyof typeof CHIP_TONES> = {
  success: "good",
  paid: "good",
  sent: "good",
  active: "good",
  resolved: "good",
  pending: "warn",
  scheduled: "info",
  open: "info",
  processing: "warn",
  frozen: "info",
  failed: "bad",
  cancelled: "muted",
  expired: "muted",
  reversed: "muted",
  terminated: "muted",
};

export function StatusChip({
  status,
  label,
  plain,
}: {
  status: string;
  label?: string;
  /** The label is already written as it should read ("Being checked"). */
  plain?: boolean;
}) {
  const tone = STATUS_TONE[status] ?? "muted";
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-xs font-semibold",
        !plain && "capitalize",
        CHIP_TONES[tone],
      )}
    >
      {label ?? status}
    </span>
  );
}

export function Notice({
  tone = "info",
  children,
  className,
}: {
  tone?: "info" | "error" | "success";
  children: ReactNode;
  className?: string;
}) {
  return (
    <p
      role={tone === "error" ? "alert" : "status"}
      className={cn(
        "rounded-xl px-3 py-2 text-xs leading-relaxed",
        tone === "error" && "bg-destructive/10 text-destructive",
        tone === "success" && "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
        tone === "info" && "bg-muted text-muted-foreground",
        className,
      )}
    >
      {children}
    </p>
  );
}

export function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3 py-1.5 text-sm">
      <dt className="shrink-0 text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-words text-right font-semibold">{children}</dd>
    </div>
  );
}

export function SkeletonLines({ lines = 3 }: { lines?: number }) {
  return (
    <div aria-hidden className="space-y-2">
      {Array.from({ length: lines }, (_, i) => (
        <div
          key={i}
          className="h-3 animate-pulse rounded-full bg-muted"
          style={{ width: `${90 - i * 18}%` }}
        />
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Copy, share and toast

/** A small "Copied" toast inside the card; announced to screen readers. */
export function Toast({ message }: { message: string }) {
  return (
    <div aria-live="polite" className="pointer-events-none flex justify-center">
      {message && (
        <span className="animate-in fade-in slide-in-from-bottom-1 mt-2 inline-flex items-center gap-1.5 rounded-full bg-foreground px-3 py-1 text-xs font-semibold text-background shadow">
          <Check aria-hidden className="h-3.5 w-3.5" />
          {message}
        </span>
      )}
    </div>
  );
}

export function useToast(): [string, (message: string) => void] {
  const [message, setMessage] = useState("");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );
  const show = useCallback((next: string) => {
    if (timer.current) clearTimeout(timer.current);
    setMessage(next);
    timer.current = setTimeout(() => setMessage(""), 1800);
  }, []);
  return [message, show];
}

/** How often, and for how long, a money move whose answer was lost is re-read. */
export const MOVE_POLL_MS = 5_000;
export const MOVE_CHECK_MS = 2 * 60_000;

/**
 * After a lost answer on a card or savings move (audit 2, app-card-savings-2):
 * the same action stays locked ("Checking…") while the server's figures are
 * read again every 5 seconds, for up to 2 minutes. A second tap could move
 * the customer's money a second time; the move itself is never sent again.
 * `settled` says when the figures show the move; `onEnd` is told whether they did.
 */
export function useLostAnswerCheck<T>(opts: {
  read: () => Promise<T | null>;
  settled: (next: T) => boolean;
  onEnd: (settled: boolean) => void;
  /**
   * The money the move is about ("card", "savings"). Every card of that kind
   * in the chat stays locked while one of them checks: "fund my card" asked
   * again draws a new card, and its Fund must not move the money a second
   * time (review2 app-money-flows-3).
   */
  lockKey?: string;
}): { checking: boolean; start: () => void } {
  const [checking, setChecking] = useState(false);
  // Scoped to the signed-in account: another customer signing in on this
  // phone within the 2 minutes is not told their card is being checked.
  const key = opts.lockKey ? `${currentUser()?.phone ?? ""}:${opts.lockKey}` : undefined;
  const [elsewhere, setElsewhere] = useState(() => (key ? lostMoveActive(key) : false));
  const latest = useRef(opts);
  /** This card started the lock now held (its own check reads the figures). */
  const ranHere = useRef(false);
  useEffect(() => {
    latest.current = opts;
  });
  useEffect(() => {
    if (!key || typeof window === "undefined") return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let was = false;
    const sync = () => {
      clearTimeout(timer);
      const active = lostMoveActive(key);
      setElsewhere(active);
      // Another card's lock lifted: this card's figures are from before the
      // move, so they are read again. A stale balance under an enabled Fund
      // reads as "nothing moved" and invites the same move twice (review3
      // money). The card that ran the check has just read them itself.
      if (was && !active) {
        if (!ranHere.current) void Promise.resolve(latest.current.read()).catch(() => null);
        ranHere.current = false;
      }
      was = active;
      // Its 2 minutes run out even if the card that started it is gone.
      if (active) timer = setTimeout(sync, Math.max(0, (lostMoves.get(key) ?? 0) - Date.now()));
    };
    sync();
    window.addEventListener(LOST_MOVES_EVENT, sync);
    return () => {
      clearTimeout(timer);
      window.removeEventListener(LOST_MOVES_EVENT, sync);
    };
  }, [key]);
  useEffect(() => {
    if (!checking) return;
    const end = () => {
      if (!key) return;
      lostMoves.delete(key);
      window.dispatchEvent(new Event(LOST_MOVES_EVENT));
    };
    const startedAt = Date.now();
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      let next: T | null = null;
      try {
        next = await latest.current.read();
      } catch {
        /* try again on the next round */
      }
      if (!active) return;
      if (next !== null && latest.current.settled(next)) {
        setChecking(false);
        end();
        latest.current.onEnd(true);
        return;
      }
      if (Date.now() - startedAt >= MOVE_CHECK_MS) {
        setChecking(false);
        end();
        latest.current.onEnd(false);
        return;
      }
      timer = setTimeout(() => void tick(), MOVE_POLL_MS);
    };
    timer = setTimeout(() => void tick(), MOVE_POLL_MS);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [checking, key]);
  const start = useCallback(() => {
    if (key && typeof window !== "undefined") {
      ranHere.current = true;
      lostMoves.set(key, Date.now() + MOVE_CHECK_MS);
      window.dispatchEvent(new Event(LOST_MOVES_EVENT));
    }
    setChecking(true);
  }, [key]);
  return { checking: checking || elsewhere, start };
}

/** Moves still being checked after a lost answer, by lock key: until when. */
const lostMoves = new Map<string, number>();
const LOST_MOVES_EVENT = "nella-lost-move";
const lostMoveActive = (key: string) => (lostMoves.get(key) ?? 0) > Date.now();
/** Tests only. */
export function __resetLostMovesForTests(): void {
  lostMoves.clear();
}

/** This account's key for one kind of money ("crypto-send"). */
const accountLockKey = (lockKey: string) => `${currentUser()?.phone ?? ""}:${lockKey}`;

/**
 * Lock every card of this kind while one move is asked about (a crypto send
 * whose answer was lost: coins cannot come back, review3 app-2). Released by
 * the returned function, or on its own after `ms`.
 */
export function holdLostMove(lockKey: string, ms: number): () => void {
  if (typeof window === "undefined") return () => {};
  const key = accountLockKey(lockKey);
  const until = Date.now() + ms;
  lostMoves.set(key, until);
  window.dispatchEvent(new Event(LOST_MOVES_EVENT));
  return () => {
    // Only its own hold: a later one is left alone.
    if (lostMoves.get(key) !== until) return;
    lostMoves.delete(key);
    window.dispatchEvent(new Event(LOST_MOVES_EVENT));
  };
}

/** Is a move of this kind being asked about anywhere in the chat (holdLostMove)? */
export function useLostMoveActive(lockKey: string): boolean {
  const key = accountLockKey(lockKey);
  const [active, setActive] = useState(() => lostMoveActive(key));
  useEffect(() => {
    if (typeof window === "undefined") return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const sync = () => {
      clearTimeout(timer);
      const on = lostMoveActive(key);
      setActive(on);
      if (on) timer = setTimeout(sync, Math.max(0, (lostMoves.get(key) ?? 0) - Date.now()));
    };
    sync();
    window.addEventListener(LOST_MOVES_EVENT, sync);
    return () => {
      clearTimeout(timer);
      window.removeEventListener(LOST_MOVES_EVENT, sync);
    };
  }, [key]);
  return active;
}

export async function copyText(value: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(value);
    return true;
  } catch {
    return false;
  }
}

/** How long a copied card secret (number, CVV, PIN) stays on the clipboard. */
export const SECRET_CLIPBOARD_MS = 60_000;

let secretClipboardTimer: ReturnType<typeof setTimeout> | null = null;

/**
 * Wipe a copied card secret from the clipboard after a minute: other apps,
 * keyboards and clipboard history can read whatever stays there. Not read
 * back first (on iPhone that shows a paste prompt), so a newer copy within
 * the minute is cleared too, as password managers do. Keeps running after
 * the card closes.
 */
export function clearSecretFromClipboardLater(ms = SECRET_CLIPBOARD_MS): void {
  if (secretClipboardTimer) clearTimeout(secretClipboardTimer);
  secretClipboardTimer = setTimeout(() => {
    secretClipboardTimer = null;
    void copyText("");
  }, ms);
}

export function useCopy() {
  const [toast, showToast] = useToast();
  const [copied, setCopied] = useState("");
  const copy = useCallback(
    async (key: string, value: string, message = "Copied") => {
      const ok = await copyText(value);
      if (ok) {
        setCopied(key);
        showToast(message);
        setTimeout(() => setCopied((current) => (current === key ? "" : current)), 1800);
      } else showToast("Couldn’t copy — long-press to select");
      return ok;
    },
    [showToast],
  );
  return { copied, copy, toast, showToast };
}

export function CopyButton({
  copied,
  onCopy,
  label,
  className,
}: {
  copied: boolean;
  onCopy: () => void;
  label: string;
  className?: string;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onCopy}
      className={cn(
        "tap-44 grid h-8 w-8 shrink-0 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        className,
      )}
    >
      {copied ? (
        <Check aria-hidden className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
      ) : (
        <Copy aria-hidden className="h-4 w-4" />
      )}
    </button>
  );
}

export type ShareResult = "shared" | "copied" | "cancelled" | "failed";

/** The system share sheet where there is one; otherwise copy the text. */
export async function shareText(text: string, title?: string, url?: string): Promise<ShareResult> {
  // The installed app: the system share sheet (WhatsApp, SMS, Gmail…).
  const native = await shareTextNative(text, title, url);
  if (native === "shared" || native === "cancelled") return native;
  if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
    try {
      await navigator.share({ text, ...(title ? { title } : {}), ...(url ? { url } : {}) });
      return "shared";
    } catch (e: unknown) {
      if (e instanceof DOMException && e.name === "AbortError") return "cancelled";
    }
  }
  return (await copyText(url ? `${text}\n${url}` : text)) ? "copied" : "failed";
}

/** Share a file (PDF, PNG); falls back to a download in the browser build. */
export async function shareFile(blob: Blob, filename: string, title: string): Promise<ShareResult> {
  // The installed app: the system share sheet (Android's WebView has no Web Share).
  const native = await shareFileNative(blob, filename, title);
  if (native) return native;
  const file = new File([blob], filename, { type: blob.type });
  if (
    typeof navigator !== "undefined" &&
    typeof navigator.share === "function" &&
    typeof navigator.canShare === "function" &&
    navigator.canShare({ files: [file] })
  ) {
    try {
      await navigator.share({ files: [file], title });
      return "shared";
    } catch (e: unknown) {
      if (e instanceof DOMException && e.name === "AbortError") return "cancelled";
    }
  }
  try {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30_000);
    return "shared";
  } catch {
    return "failed";
  }
}

// ---------------------------------------------------------------------------
// Sheets

export function Sheet({
  open,
  onClose,
  title,
  description,
  children,
  locked,
  covered,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string | undefined;
  children: ReactNode;
  /** While true (a request in flight) the sheet can't be dismissed. */
  locked?: boolean;
  /**
   * The approval sheet is up in its place. The sheet stays mounted, with what
   * the customer typed, so Cancel or a refused PIN brings them back to it.
   */
  covered?: boolean;
}) {
  const drag = useSheetDrag();
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next && !locked && !covered) onClose();
      }}
    >
      <DialogContent
        showCloseButton={false}
        className={cn(
          "nella-sheet left-0 top-auto flex max-h-[calc(var(--app-height,100dvh)-1rem)] flex-col gap-0 overflow-hidden translate-x-0 translate-y-0 rounded-t-3xl p-0 sm:left-1/2 sm:max-w-md sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-2xl",
          covered && "invisible",
        )}
      >
        <SheetGrabber />
        <header {...drag} className="flex items-start gap-3 px-5 pb-2 pt-2 sm:pt-4">
          <div className="min-w-0 flex-1">
            <DialogTitle className="text-base font-bold leading-snug">{title}</DialogTitle>
            <DialogDescription
              className={description ? "mt-1 text-xs text-muted-foreground" : "sr-only"}
            >
              {description ?? title}
            </DialogDescription>
          </div>
          <Button
            variant="ghost"
            size="icon"
            className="-mr-2.5 h-11 w-11 rounded-full"
            aria-label="Close"
            disabled={locked}
            onClick={onClose}
          >
            <X />
          </Button>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-1">
          {children}
        </div>
      </DialogContent>
    </Dialog>
  );
}

export const FIELD =
  "h-12 w-full min-w-0 rounded-xl border border-input bg-background px-3 text-base outline-none transition-shadow focus:border-primary focus:ring-2 focus:ring-ring/25";

/**
 * Amount entry in a small sheet. `onSubmit` gets whole Naira and resolves to
 * an error message to show, or nothing when the step succeeded.
 */
export function AmountSheet({
  open,
  onClose,
  title,
  description,
  submitLabel,
  quick = [1000, 5000, 10000, 20000],
  maxNaira,
  hint,
  onSubmit,
  children,
  onAmountChange,
  initialNaira,
  covered,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string | undefined;
  submitLabel: string;
  quick?: number[];
  maxNaira?: number | undefined;
  hint?: ReactNode;
  onSubmit: (amountNaira: number) => Promise<string | undefined>;
  children?: ReactNode;
  onAmountChange?: (amountNaira: number | null) => void;
  /** The amount the customer already said ("fund my card 5000"): filled in, still theirs to change. */
  initialNaira?: number | null | undefined;
  /** The approval sheet is up in this sheet's place (see `Sheet`). */
  covered?: boolean;
}) {
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const inputId = useId();
  useEffect(() => {
    if (open) {
      setText(initialNaira && initialNaira > 0 ? initialNaira.toLocaleString("en-NG") : "");
      setError("");
      setBusy(false);
    }
    // Only when the sheet opens: a later change of the prop never overwrites typing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  const amount = parseNaira(text);
  const over = amount !== null && maxNaira !== undefined && amount > maxNaira;
  useEffect(() => {
    onAmountChange?.(amount);
  }, [amount, onAmountChange]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy || amount === null || over) return;
    setBusy(true);
    setError("");
    try {
      const message = await onSubmit(amount);
      if (message) setError(message);
    } catch (e: unknown) {
      setError(errorText(e, "That didn’t go through. Please try again."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={title}
      description={description}
      locked={busy}
      {...(covered ? { covered: true } : {})}
    >
      <form onSubmit={(e) => void submit(e)} className="space-y-4">
        <label htmlFor={inputId} className="sr-only">
          Amount in Naira
        </label>
        <div className="flex items-baseline gap-1 rounded-2xl bg-muted px-4 py-4 focus-within:ring-2 focus-within:ring-ring/30">
          <span aria-hidden className="text-2xl font-bold text-muted-foreground">
            ₦
          </span>
          <input
            id={inputId}
            autoFocus
            inputMode="decimal"
            autoComplete="off"
            enterKeyHint="done"
            placeholder="0"
            value={text}
            onChange={(e) => setText(e.target.value.replace(/[^\d.,]/g, ""))}
            className="w-full min-w-0 bg-transparent text-3xl font-extrabold tabular-nums outline-none placeholder:text-muted-foreground/50"
          />
        </div>
        {quick.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {quick.map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => setText(q.toLocaleString("en-NG"))}
                className="h-10 rounded-full border border-border px-3.5 text-sm font-semibold tabular-nums hover:bg-accent"
              >
                {money(q * 100)}
              </button>
            ))}
          </div>
        )}
        {children}
        {over && <Notice tone="error">That’s more than {money((maxNaira ?? 0) * 100)}.</Notice>}
        {hint && !over && <div className="text-xs text-muted-foreground">{hint}</div>}
        {error && <Notice tone="error">{error}</Notice>}
        <Button
          type="submit"
          className="h-12 w-full rounded-xl text-sm font-bold"
          disabled={busy || amount === null || over}
        >
          {busy && <Loader2 className="animate-spin" />}
          {busy ? "Getting a quote…" : submitLabel}
        </Button>
      </form>
    </Sheet>
  );
}

// ---------------------------------------------------------------------------
// Visuals

export function ProgressRing({
  value,
  size = 44,
  stroke = 4,
  children,
  label,
  className,
}: {
  value: number;
  size?: number;
  stroke?: number;
  children?: ReactNode;
  label?: string;
  className?: string;
}) {
  const clamped = Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0));
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  return (
    <span
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      className={cn("relative inline-grid shrink-0 place-items-center", className)}
      style={{ width: size, height: size }}
    >
      <svg width={size} height={size} className="-rotate-90">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          strokeWidth={stroke}
          className="stroke-muted"
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - clamped)}
          className="stroke-primary transition-[stroke-dashoffset] duration-700 ease-out"
        />
      </svg>
      {children && <span className="absolute inset-0 grid place-items-center">{children}</span>}
    </span>
  );
}

export function Bar({
  value,
  tone = "primary",
}: {
  value: number;
  tone?: "primary" | "warn" | "bad";
}) {
  const pct = Math.max(0, Math.min(100, value * 100));
  return (
    <div aria-hidden className="h-2 w-full overflow-hidden rounded-full bg-muted">
      <div
        className={cn(
          "h-full rounded-full transition-[width] duration-700 ease-out",
          tone === "primary" && "bg-primary",
          tone === "warn" && "bg-amber-500",
          tone === "bad" && "bg-destructive",
        )}
        style={{ width: `${pct}%` }}
      />
    </div>
  );
}

/** A QR code drawn as one SVG path, dark on white so every scanner reads it. */
export function QrCode({
  value,
  size = 168,
  label,
}: {
  value: string;
  size?: number;
  label: string;
}) {
  const path = useMemo(() => {
    try {
      const grid = encodeQr(value);
      let d = "";
      grid.forEach((row, y) =>
        row.forEach((dark, x) => {
          if (dark) d += `M${x + 4} ${y + 4}h1v1h-1z`;
        }),
      );
      return { d, n: grid.length + 8 };
    } catch {
      return null;
    }
  }, [value]);
  if (!path) return null;
  return (
    <svg
      role="img"
      aria-label={label}
      viewBox={`0 0 ${path.n} ${path.n}`}
      width={size}
      height={size}
      shapeRendering="crispEdges"
      className="rounded-xl bg-white"
    >
      <path d={path.d} fill="#0b1020" />
    </svg>
  );
}

// ---------------------------------------------------------------------------
// Approve → execute

export type FlowOutcome =
  | { state: "done"; message: string }
  | { state: "cancelled" }
  /** `failure`: the server's own failure card (what happened, did money move, what to do). */
  | { state: "failed"; message: string; failure?: FailureCard; code?: string }
  /** `answered`: the server itself said "still being confirmed" (not a lost connection). */
  | { state: "unknown"; message: string; answered?: boolean };

/** The failure card a refusal carries, when the server sent one this build can draw. */
function failureOf(res: unknown): { failure?: FailureCard } {
  const raw = res && typeof res === "object" ? (res as { failure?: unknown }).failure : null;
  const card = raw ? normalizeCard(raw, "failure") : null;
  return card?.kind === "failure" ? { failure: card } : {};
}

export const UNCONFIRMED =
  "We couldn’t confirm this yet, so please don’t send it again. Check your balance and activity in a minute: if it went through, you’ll see it there.";

/** The same, naming the money: "the ₦5,000 for your card". */
export const unconfirmedFor = (what: string) =>
  `We couldn’t confirm ${what} yet, so please don’t send it again. Check your balance and activity in a minute: if it went through, you’ll see it there.`;

/**
 * The server's summary as rows. Text arrives as lines ("Fee: none", "From
 * your Nella wallet."): a short "Label: value" line becomes a row, a sentence
 * stays a sentence (empty label; the sheet shows it left-aligned).
 */
export function quoteLines(quote: Quote): { label: string; value: string }[] {
  const lines: { label: string; value: string }[] = [];
  if (Array.isArray(quote.summary)) lines.push(...quote.summary);
  else if (quote.summary) {
    for (const raw of quote.summary.split(/\r?\n/)) {
      const text = raw.trim();
      if (!text) continue;
      const row = /^([^:]{2,28}):\s+(\S.*)$/.exec(text);
      if (row && !lines.some((l) => l.label === row[1]))
        lines.push({ label: row[1] ?? "", value: row[2] ?? "" });
      else lines.push({ label: "", value: text });
    }
  }
  if (typeof quote.totalKobo === "number" && !lines.some((l) => /total/i.test(l.label)))
    lines.push({ label: "Total", value: money(quote.totalKobo) });
  else if (typeof quote.amountKobo === "number" && quote.amountKobo > 0) {
    // An amount row, unless the server's own words already state the figure.
    const figure = Math.floor(quote.amountKobo / 100).toLocaleString("en-NG");
    if (
      !lines.some((l) => /amount|total/i.test(l.label) || `${l.label} ${l.value}`.includes(figure))
    )
      lines.unshift({ label: "Amount", value: money(quote.amountKobo) });
  }
  return lines;
}

/** A quote, or the refusal's words for the sheet to show. */
export async function getQuote(
  load: () => Promise<QuoteResult>,
): Promise<{ quote: Quote } | { error: string }> {
  try {
    const res = await load();
    if (isRefusal(res)) return { error: res.message || "Nella couldn’t prepare that." };
    if (!res.reference) return { error: "Nella couldn’t prepare that. Please try again." };
    return { quote: res };
  } catch (e: unknown) {
    // A server fault is said in words, with the one thing that matters: nothing was charged.
    if (e instanceof ApiError && e.status >= 500)
      return {
        error:
          "Nella couldn’t prepare that just now, so nothing was charged. Please try again in a moment.",
      };
    return { error: errorText(e, "Nella couldn’t prepare that. Please try again.") };
  }
}

export async function approveAndExecute(opts: {
  ctx: CardContext;
  quote: Quote;
  purpose: ApprovalPurpose;
  title: string;
  execute: (reference: string, approval: Approval) => Promise<ExecuteResult>;
  pinOnly?: boolean;
  /** What the approval sheet says while the server works: "Funding your card…". */
  working?: string;
  /** The approval sheet takes over from a sheet that is already up. */
  instant?: boolean;
  /** Names the money in the "couldn't confirm" words: "the ₦5,000 for your card". */
  what?: string;
}): Promise<FlowOutcome> {
  const { ctx, quote, purpose, title, execute } = opts;
  const amountKobo = quote.totalKobo ?? quote.amountKobo;
  const unconfirmed = opts.what ? unconfirmedFor(opts.what) : UNCONFIRMED;
  type Again = { again: string; pinOnly?: boolean };

  /** One execute call for this quote, read. Never repeated on its own. */
  const attempt = async (approval: Approval): Promise<FlowOutcome | Again> => {
    let res: ExecuteResult;
    try {
      res = await execute(quote.reference, approval);
    } catch (e: unknown) {
      if (e instanceof ApiError && (e.status === 0 || e.status >= 500))
        return { state: "unknown", message: unconfirmed };
      return { state: "failed", message: errorText(e, "That didn’t go through.") };
    }
    if (res.ok) return { state: "done", message: res.message || "Done." };
    const byPin = "pin" in approval;
    // Above the biometric limit: the same quote, approved with the PIN.
    if (res.code === "pin_required" && !byPin) return { again: res.message || "", pinOnly: true };
    // A wrong PIN: the server keeps the quote, so the same reference is asked again.
    if (res.code === "wrong_pin" || res.code === "invalid_approval")
      return {
        again: res.message || "That PIN is not correct. Please try again.",
        ...(byPin ? {} : { pinOnly: true }),
      };
    const status = (res.status || "").toUpperCase();
    if (res.code === "already_processed") {
      if (status === "SENT" || status === "SUCCESS")
        return { state: "done", message: res.message || "Done." };
      if (status === "FAILED" || status === "REFUNDED")
        return { state: "failed", message: res.message };
      return { state: "unknown", message: res.message || unconfirmed, answered: true };
    }
    // The server itself says the outcome is not known yet: never shown as failed.
    if (
      status === "UNKNOWN" ||
      status === "PROCESSING" ||
      res.code === "unknown" ||
      res.code === "processing" ||
      res.code === "in_progress" ||
      res.code === "issue_in_progress"
    )
      return { state: "unknown", message: res.message || unconfirmed, answered: true };
    return {
      state: "failed",
      message: res.message || "That didn’t go through.",
      ...(res.code ? { code: res.code } : {}),
      ...failureOf(res),
    };
  };

  // The approval sheet sends it and stays open meanwhile (`run`). A chat that
  // only hands back the approval (older sheet, tests) is sent from here.
  const box: { ran: boolean; outcome: FlowOutcome | null } = { ran: false, outcome: null };
  const ask = (pinOnly: boolean) =>
    ctx.approve({
      purpose,
      reference: quote.reference,
      ...(typeof amountKobo === "number" ? { amountKobo } : {}),
      title,
      lines: quoteLines(quote),
      ...(pinOnly ? { pinOnly: true } : {}),
      ...(opts.working ? { working: opts.working } : {}),
      ...(opts.instant ? { instant: true } : {}),
      run: async (approval) => {
        box.ran = true;
        const result = await attempt(approval);
        if ("again" in result) return result;
        box.outcome = result;
        return undefined;
      },
    });
  let pinOnly = !!opts.pinOnly;
  for (let round = 0; round < 2; round += 1) {
    const approval = await ask(pinOnly);
    if (box.outcome) return box.outcome;
    if (!approval) return { state: "cancelled" };
    // Sent by the sheet but no answer recorded: say "not confirmed", never send twice.
    if (box.ran) return { state: "unknown", message: unconfirmed };
    const result = await attempt(approval);
    if (!("again" in result)) return result;
    if (result.pinOnly && !pinOnly) {
      pinOnly = true;
      continue;
    }
    return { state: "failed", message: result.again || "That didn’t go through." };
  }
  return { state: "failed", message: "That didn’t go through." };
}
