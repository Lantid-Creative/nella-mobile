// The shared "nothing here" / "could not load" state for the menu screens.
// A screen that failed to load is never a dead end: pass `onRetry` and it
// shows a Try again button.
import { RotateCw, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";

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
