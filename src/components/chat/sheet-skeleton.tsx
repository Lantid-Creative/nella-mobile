// What a lazy sheet shows while its code arrives (30 Dec 2026). The profile,
// settings and "Raise my limit" sheets are separate chunks; with nothing as
// the Suspense fallback a tap showed no change for up to a second or more on
// a mid-range phone. This is the sheet's own shape, drawn at once, so the tap
// is answered in the same frame. No dialog, no focus trap: it is replaced by
// the real sheet as soon as that mounts, and it takes no input.

/** A bottom-sheet shaped placeholder with pulsing rows. */
export function SheetSkeleton({ label = "Opening" }: { label?: string }) {
  return (
    <div
      role="status"
      aria-label={label}
      data-testid="sheet-skeleton"
      className="fixed inset-0 z-50 flex items-end bg-black/40 sm:items-center sm:justify-center"
    >
      <div className="min-h-[60dvh] w-full rounded-t-3xl bg-background px-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-3 sm:min-h-0 sm:max-w-md sm:rounded-2xl sm:pt-6">
        <div className="mx-auto mb-5 h-1.5 w-10 rounded-full bg-muted sm:hidden" />
        <div className="h-6 w-40 animate-pulse rounded-lg bg-muted" />
        <div className="mt-2 h-4 w-56 max-w-full animate-pulse rounded-lg bg-muted/70" />
        <div className="mt-6 space-y-3">
          {[0, 1, 2, 3, 4].map((i) => (
            <div key={i} className="h-12 animate-pulse rounded-2xl bg-muted/70" />
          ))}
        </div>
      </div>
    </div>
  );
}
