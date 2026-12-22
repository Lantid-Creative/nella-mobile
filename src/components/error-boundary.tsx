// When something on screen fails to draw (Dec 2026).
//
// `ErrorBoundary` keeps a failure local: one broken card, sheet section or
// panel shows a small "Couldn’t show this. Tap to retry" tile in place, and
// the rest of the app keeps working. `AppErrorScreen` is the full-screen
// version the root route uses when nothing smaller caught it (and for 404):
// a native-looking screen in the auth/splash style, never a web error page.

import { Component, type ErrorInfo, type ReactNode } from "react";
import { AlertCircle, RotateCw } from "lucide-react";
import { useRouter } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { NellaMascot } from "@/components/nella-mascot";
import { currentUser, initSession } from "@/lib/api";
import { reloadOnceForChunkError } from "@/lib/chunk-reload";
import { reportLovableError } from "@/lib/lovable-error-reporting";
import { cn } from "@/lib/utils";

// ---------------------------------------------------------------------------
// Scoped boundary

type BoundaryProps = {
  /** Where this boundary sits, for error reports ("chat_card:savings"). */
  name: string;
  children: ReactNode;
  /** When this value changes, a failed boundary tries again by itself. */
  resetKey?: unknown;
  /** Shown in the fallback tile. */
  title?: string;
  /** "card" sits in the chat column; "panel" fills a sheet or panel. */
  variant?: "card" | "panel" | "inline";
  className?: string;
  /** A custom fallback instead of the tile (full-screen overlays). */
  fallback?: (retry: () => void) => ReactNode;
  /** Told once per failure, after it is reported. */
  onError?: (error: unknown) => void;
};

type BoundaryState = { error: unknown; attempt: number; resetKey: unknown };

export class ErrorBoundary extends Component<BoundaryProps, BoundaryState> {
  override state: BoundaryState = { error: null, attempt: 0, resetKey: this.props.resetKey };

  static getDerivedStateFromError(error: unknown): Partial<BoundaryState> {
    return { error: error ?? new Error("Unknown render error") };
  }

  static getDerivedStateFromProps(
    props: BoundaryProps,
    state: BoundaryState,
  ): Partial<BoundaryState> | null {
    if (Object.is(props.resetKey, state.resetKey)) return null;
    return { resetKey: props.resetKey, error: null, attempt: state.attempt + 1 };
  }

  override componentDidCatch(error: unknown, info: ErrorInfo): void {
    if (reloadOnceForChunkError(error)) return;
    console.error(error);
    reportLovableError(error, {
      boundary: this.props.name,
      componentStack: info.componentStack ?? undefined,
    });
    this.props.onError?.(error);
  }

  retry = () => this.setState((s) => ({ error: null, attempt: s.attempt + 1 }));

  override render() {
    if (this.state.error) {
      if (this.props.fallback) return this.props.fallback(this.retry);
      return (
        <InlineErrorFallback
          title={this.props.title}
          variant={this.props.variant ?? "card"}
          className={this.props.className}
          onRetry={this.retry}
        />
      );
    }
    // A new key remounts the children, so a retry starts from fresh state.
    return <BoundaryChildren key={this.state.attempt}>{this.props.children}</BoundaryChildren>;
  }
}

function BoundaryChildren({ children }: { children: ReactNode }) {
  return <>{children}</>;
}

export function InlineErrorFallback({
  title,
  variant = "card",
  className,
  onRetry,
}: {
  title?: string | undefined;
  variant?: "card" | "panel" | "inline";
  className?: string | undefined;
  onRetry: () => void;
}) {
  return (
    <button
      type="button"
      role="alert"
      onClick={onRetry}
      data-testid="inline-error"
      className={cn(
        "flex w-full items-center gap-3 rounded-2xl border border-border bg-card text-left text-card-foreground transition-transform active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        variant === "card" && "min-h-16 max-w-[22rem] px-4 py-3",
        variant === "panel" && "min-h-24 flex-col justify-center gap-2 px-6 py-6 text-center",
        variant === "inline" && "min-h-12 px-3 py-2",
        className,
      )}
    >
      <span
        aria-hidden
        className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-destructive/10 text-destructive"
      >
        <AlertCircle className="h-[18px] w-[18px]" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-bold leading-tight">
          {title ?? "Couldn’t show this."}
        </span>
        <span className="mt-0.5 flex items-center gap-1 text-xs text-muted-foreground">
          <RotateCw aria-hidden className="h-3 w-3" />
          Tap to retry
        </span>
      </span>
    </button>
  );
}

// ---------------------------------------------------------------------------
// Full-screen error and 404

/** Where "go home" leads: chat when signed in, otherwise sign-in. Never the splash. */
export function homePath(): "/chat" | "/auth" {
  try {
    return currentUser() ? "/chat" : "/auth";
  } catch {
    return "/auth";
  }
}

export function AppErrorScreen({
  kind = "error",
  onRetry,
}: {
  kind?: "error" | "not_found";
  /** Try again in place. Not offered on the 404 screen. */
  onRetry?: () => void;
}) {
  const router = useRouter();
  // The session loads from secure storage asynchronously: decide on tap, in-app.
  const goHome = () => {
    void initSession()
      .catch(() => undefined)
      .then(() => router.navigate({ to: homePath(), replace: true }));
  };
  const notFound = kind === "not_found";
  const title = notFound ? "This screen isn’t here" : "Something went wrong";
  const bubble = notFound
    ? "Hmm, I can’t find that screen."
    : "Sorry — part of this screen didn’t load properly.";
  const body = notFound
    ? "It may have moved, or the link is out of date. Let’s get you back."
    : "Try again, or go back and carry on. If you were in the middle of a payment, check your activity before trying it again.";

  return (
    <main
      role={notFound ? "main" : "alert"}
      data-testid={notFound ? "app-not-found" : "app-error"}
      className="auth-surface fixed inset-0 z-[60] flex min-h-dvh flex-col overflow-y-auto"
    >
      <section className="splash-surface relative overflow-hidden px-6 pb-16 pt-[max(1rem,env(safe-area-inset-top))] text-white">
        <div
          aria-hidden
          className="pointer-events-none absolute -right-16 -top-20 h-64 w-64 rounded-full bg-orb opacity-50 blur-2xl"
        />
        <div className="relative mt-10 flex items-end gap-3">
          <NellaMascot className="h-28 w-28 shrink-0 drop-shadow-[0_14px_30px_rgb(0_0_0/35%)]" />
          <p className="step-enter mb-4 rounded-2xl rounded-bl-md bg-white/12 px-4 py-3 text-sm font-medium leading-relaxed text-white backdrop-blur">
            {bubble}
          </p>
        </div>
      </section>

      <section className="relative -mt-9 flex flex-1 flex-col rounded-t-[32px] bg-background px-6 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-7 shadow-[0_-12px_40px_-24px_rgb(0_0_0/45%)]">
        <div className="mx-auto flex w-full max-w-sm flex-1 flex-col">
          <h1 className="text-[26px] font-extrabold leading-tight tracking-tight text-foreground">
            {title}
          </h1>
          <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{body}</p>
          <div className="mt-auto space-y-3 pt-8">
            {onRetry && (
              <Button
                size="none"
                className="h-14 w-full rounded-2xl text-base font-bold"
                onClick={onRetry}
              >
                <RotateCw />
                Try again
              </Button>
            )}
            <Button
              size="none"
              variant={onRetry ? "outline" : "default"}
              className="h-14 w-full rounded-2xl text-base font-bold"
              onClick={goHome}
            >
              Back to Nella
            </Button>
          </div>
        </div>
      </section>
    </main>
  );
}

/**
 * The fallback for a full-screen overlay (camera, photo review): a dark
 * screen that still offers a way out, so a failure never traps the customer.
 */
export function OverlayErrorFallback({
  title,
  text,
  onRetry,
  actionLabel,
  onAction,
  onClose,
}: {
  title: string;
  text: string;
  onRetry: () => void;
  actionLabel?: string;
  onAction?: () => void;
  onClose: () => void;
}) {
  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-label={title}
      data-testid="overlay-error"
      className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-3 bg-black px-8 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-[max(1.5rem,env(safe-area-inset-top))] text-center text-white"
    >
      <span aria-hidden className="grid h-12 w-12 place-items-center rounded-2xl bg-white/10">
        <AlertCircle className="h-6 w-6" />
      </span>
      <p className="text-lg font-bold">{title}</p>
      <p className="max-w-xs text-sm text-white/70">{text}</p>
      <div className="mt-4 w-full max-w-xs space-y-3">
        <Button
          size="none"
          className="h-14 w-full rounded-2xl text-base font-bold"
          onClick={onAction ?? onRetry}
        >
          {actionLabel ?? "Try again"}
        </Button>
        <Button
          size="none"
          variant="plain"
          className="h-12 w-full rounded-2xl text-base font-semibold text-white/80 hover:bg-white/10"
          onClick={onClose}
        >
          Close
        </Button>
      </div>
    </div>
  );
}
