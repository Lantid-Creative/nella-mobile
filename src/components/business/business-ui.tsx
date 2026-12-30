import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowLeft, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { formatPhone } from "@/lib/mobile-ux";
import { banks, type Bank } from "@/lib/api";

/** An app screen: a top bar under the status bar, the content scrolling below. */
export function BizScreen({
  title,
  subtitle,
  onBack,
  backLabel = "Back",
  right,
  footer,
  center,
  children,
}: {
  title: string;
  subtitle?: string;
  /** Replaces the title in the middle of the bar (the account switcher). */
  center?: ReactNode;
  onBack?: () => void;
  backLabel?: string;
  right?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="flex min-h-dvh flex-col bg-background text-foreground">
      <header className="sticky top-0 z-20 border-b border-border bg-background/95 pt-[env(safe-area-inset-top)] backdrop-blur">
        <div className="mx-auto grid h-14 w-full max-w-2xl grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-1 px-2">
          {onBack ? (
            <Button
              variant="ghost"
              size="icon"
              className="h-11 w-11 rounded-full"
              aria-label={backLabel}
              onClick={onBack}
            >
              <ArrowLeft className="size-5!" />
            </Button>
          ) : (
            <span className="w-11" />
          )}
          {center ?? (
            <div className="min-w-0 text-center">
              <p className="truncate text-base font-bold">{title}</p>
              {subtitle ? (
                <p className="truncate text-xs text-muted-foreground">{subtitle}</p>
              ) : null}
            </div>
          )}
          <div className="flex min-w-11 justify-end">{right}</div>
        </div>
      </header>
      <main
        className={cn(
          "mx-auto w-full max-w-2xl flex-1 px-4 pt-4",
          footer ? "pb-4" : "pb-[calc(1.5rem+env(safe-area-inset-bottom))]",
        )}
      >
        {children}
      </main>
      {footer}
    </div>
  );
}

export function BizCard({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <div className={cn("rounded-2xl border border-border bg-card p-4", className)}>{children}</div>
  );
}

export function BizButton({
  children,
  busy,
  variant = "default",
  className,
  disabled,
  ...props
}: React.ComponentProps<typeof Button> & { busy?: boolean }) {
  // `disabled` is set AFTER the spread: a caller's own `disabled={!ready}`
  // must never switch a busy button back on (a second tap is a second
  // withdrawal, payroll run, refund or invoice).
  return (
    <Button
      variant={variant}
      {...props}
      className={cn(
        "h-12 w-full rounded-2xl text-[15px] font-bold transition-transform active:scale-[0.98] active:brightness-95",
        className,
      )}
      disabled={Boolean(busy || disabled)}
      aria-busy={busy || undefined}
    >
      {busy ? <Loader2 className="animate-spin" /> : null}
      {children}
    </Button>
  );
}

/** A labelled field: tapping the label focuses the input. */
export function BizField({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string | undefined;
  children: ReactNode;
}) {
  return (
    <label className="block space-y-1.5">
      <span className="block text-sm font-semibold">{label}</span>
      {children}
      {hint ? <span className="block text-xs text-muted-foreground">{hint}</span> : null}
    </label>
  );
}

export const inputClass =
  "h-12 w-full rounded-xl border border-input bg-background px-3 text-base outline-none focus-visible:ring-2 focus-visible:ring-ring";

export function BizError({
  text,
  onRetry,
  retrying,
}: {
  text: string | null;
  /** A failed load offers "Try again" beside its message. */
  onRetry?: (() => void) | undefined;
  retrying?: boolean | undefined;
}) {
  if (!text) return null;
  return (
    <div role="alert" className="rounded-xl bg-destructive/10 px-3 py-2 text-sm text-destructive">
      <p>{text}</p>
      {onRetry ? (
        <Button
          variant="outline"
          size="sm"
          className="mt-2 h-11 rounded-xl border-destructive/30 bg-background text-foreground"
          disabled={retrying}
          onClick={onRetry}
        >
          {retrying ? <Loader2 className="animate-spin" /> : null}
          Try again
        </Button>
      ) : null}
    </div>
  );
}

export function BizEmpty({ title, text }: { title: string; text?: string }) {
  return (
    <div className="rounded-2xl border border-dashed border-border px-4 py-8 text-center">
      <p className="text-sm font-semibold">{title}</p>
      {text ? <p className="mt-1 text-xs text-muted-foreground">{text}</p> : null}
    </div>
  );
}

export function BizLoading() {
  return (
    <div className="flex justify-center py-10 text-muted-foreground" aria-label="Loading">
      <Loader2 className="size-6 animate-spin" />
    </div>
  );
}

/** "Something went wrong" words from any thrown value. */
export function errorWords(
  e: unknown,
  fallback = "Something went wrong. Please try again.",
): string {
  return e instanceof Error && e.message ? e.message : fallback;
}

/** A Nigerian number as people read it, "+234 803 123 4567"; anything else as it came. */
export function phoneWords(raw: string | null | undefined): string {
  const s = String(raw || "").trim();
  const d = s.replace(/\D/g, "");
  return /^(?:234|0)?[789][01]\d{8}$/.test(d) ? `+234 ${formatPhone(d)}` : s;
}

/** Lagos-time date and time for a list row. */
export function whenLagos(
  iso: string,
  opts: Intl.DateTimeFormatOptions = {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  },
): string {
  try {
    return new Date(iso).toLocaleString("en-NG", { timeZone: "Africa/Lagos", ...opts });
  } catch {
    return iso;
  }
}

/**
 * One request at a time for a money action: a second call while the first is
 * still out gets the SAME promise, so a double tap (or two taps inside one
 * frame, before the button has greyed out) never sends it twice.
 */
export function useSingleFlight<A extends unknown[], T>(
  fn: (...args: A) => Promise<T>,
): (...args: A) => Promise<T> {
  const live = useRef<Promise<T> | null>(null);
  const latest = useRef(fn);
  latest.current = fn;
  return useCallback((...args: A) => {
    if (live.current) return live.current;
    const p = latest.current(...args).finally(() => {
      live.current = null;
    });
    live.current = p;
    return p;
  }, []);
}

/** The bank list for a picker: a failed load is said, with a way to try again. */
export function useBankList(open: boolean): {
  list: Bank[];
  loading: boolean;
  failed: boolean;
  retry: () => void;
} {
  const [list, setList] = useState<Bank[]>([]);
  const [state, setState] = useState<"idle" | "loading" | "failed">("idle");
  const [attempt, setAttempt] = useState(0);
  const have = list.length > 0;
  useEffect(() => {
    if (!open || have) return;
    let live = true;
    setState("loading");
    void banks()
      .then((l) => {
        if (!live) return;
        setList(l);
        setState(l.length ? "idle" : "failed");
      })
      .catch(() => {
        if (live) setState("failed");
      });
    return () => {
      live = false;
    };
  }, [open, have, attempt]);
  return {
    list,
    loading: state === "loading",
    failed: state === "failed" && !have,
    retry: () => setAttempt((n) => n + 1),
  };
}

/** Under a bank picker whose list did not load. */
export function BankListError({ failed, onRetry }: { failed: boolean; onRetry: () => void }) {
  if (!failed) return null;
  return (
    <span role="alert" className="flex items-center justify-between gap-2 text-xs text-destructive">
      The list of banks did not load.
      <button
        type="button"
        className="min-h-11 shrink-0 px-2 font-semibold underline"
        onClick={(e) => {
          e.preventDefault();
          onRetry();
        }}
      >
        Try again
      </button>
    </span>
  );
}
