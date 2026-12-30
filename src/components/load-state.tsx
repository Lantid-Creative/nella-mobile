// The shared "nothing here" / "could not load" state for the menu screens.
// A screen that failed to load is never a dead end: pass `onRetry` and it
// shows a Try again button.
import { Loader2, RotateCw, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";

export function Empty({
  icon: Icon,
  title,
  text,
  onRetry,
  retrying = false,
}: {
  icon: LucideIcon;
  title: string;
  text: string;
  /** Set on a load failure: draws "Try again". */
  onRetry?: (() => void) | undefined;
  retrying?: boolean;
}) {
  return (
    <div className="py-6 text-center">
      <Icon className="mx-auto mb-3 h-8 w-8 text-primary" />
      <h3 className="font-bold">{title}</h3>
      <p className="mx-auto mt-2 max-w-xs text-sm leading-relaxed text-muted-foreground">{text}</p>
      {onRetry && <TryAgain onRetry={onRetry} busy={retrying} className="mt-4" />}
    </div>
  );
}

export function TryAgain({
  onRetry,
  busy = false,
  className = "",
}: {
  onRetry: () => void;
  busy?: boolean;
  className?: string;
}) {
  return (
    <Button
      variant="outline"
      className={`h-11 rounded-full px-5 ${className}`}
      disabled={busy}
      onClick={onRetry}
    >
      <RotateCw className={busy ? "animate-spin" : undefined} />
      {busy ? "Trying…" : "Try again"}
    </Button>
  );
}

/** Placeholder rows while a list loads, instead of a line of text. */
export function RowsSkeleton({ label }: { label: string }) {
  return (
    <div role="status" aria-label={label} className="divide-y divide-border">
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className="flex items-center justify-between gap-3 py-4">
          <span className="flex-1 space-y-2">
            <span className="block h-3.5 w-2/3 animate-pulse rounded-full bg-muted" />
            <span className="block h-3 w-1/3 animate-pulse rounded-full bg-muted" />
          </span>
          <span className="h-3.5 w-16 animate-pulse rounded-full bg-muted" />
        </div>
      ))}
    </div>
  );
}

/**
 * A failed load, said as a failure: the reason and "Try again". Never the
 * screen's "nothing here yet" words, which would read as "you have none".
 */
export function LoadFailed({
  text,
  onRetry,
  retrying = false,
  className = "",
}: {
  text: string;
  onRetry: () => void;
  retrying?: boolean;
  className?: string;
}) {
  return (
    <div role="alert" className={`py-6 text-center ${className}`}>
      <p className="mx-auto max-w-xs text-sm font-semibold leading-relaxed text-destructive">
        {text}
      </p>
      <TryAgain onRetry={onRetry} busy={retrying} className="mt-3" />
    </div>
  );
}

/**
 * "Working on it" as a bottom sheet, for the moment between a tap and the
 * approval sheet (looking a payment request up). It answers the tap at once,
 * cannot be dismissed, asks for nothing, and the approval sheet that follows
 * takes its place without sliding in again (`instant`).
 */
export function BusySheet({ text, note }: { text: string; note?: string }) {
  return (
    <Dialog open>
      <DialogContent
        showCloseButton={false}
        onEscapeKeyDown={(event) => event.preventDefault()}
        onPointerDownOutside={(event) => event.preventDefault()}
        onInteractOutside={(event) => event.preventDefault()}
        className="nella-approval left-0 top-auto bottom-0 translate-x-0 translate-y-0 rounded-t-3xl px-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-6 sm:bottom-auto sm:left-1/2 sm:top-1/2 sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-2xl"
      >
        <DialogTitle className="flex items-center gap-2 text-base">
          <Loader2 className="h-5 w-5 shrink-0 animate-spin text-primary" aria-hidden />
          <span role="status">{text}</span>
        </DialogTitle>
        <DialogDescription>
          {note || "Nothing has been paid. Your PIN comes next."}
        </DialogDescription>
      </DialogContent>
    </Dialog>
  );
}
