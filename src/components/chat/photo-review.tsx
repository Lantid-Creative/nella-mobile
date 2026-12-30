import { useState } from "react";
import { ArrowUp, Camera, ScanLine, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useBackHandler } from "@/hooks/use-back-handler";
import { ErrorBoundary, OverlayErrorFallback } from "@/components/error-boundary";

/**
 * A snapped photo before it goes to Nella: full screen, an optional caption
 * ("pay this", "send 5k to him"), retake or discard. Sending only asks Nella
 * to read it — whatever it finds becomes a payment draft for review.
 */
type PhotoReviewProps = {
  url: string;
  busy: boolean;
  /** Why the last try failed (unreadable photo, offline): shown here, on top of the chat. */
  error?: string | undefined;
  onSend: (caption: string) => void;
  onRetake: () => void;
  onDiscard: () => void;
};

export function PhotoReview(props: PhotoReviewProps) {
  return (
    <ErrorBoundary
      name="photo_review"
      resetKey={props.url}
      fallback={(retry) => (
        <OverlayErrorFallback
          title="Couldn’t show this photo"
          text="Nothing was sent. Take it again, or close and type the details instead."
          actionLabel="Retake photo"
          onAction={props.onRetake}
          onRetry={retry}
          onClose={props.onDiscard}
        />
      )}
    >
      <PhotoReviewView {...props} />
    </ErrorBoundary>
  );
}

function PhotoReviewView({ url, busy, error, onSend, onRetake, onDiscard }: PhotoReviewProps) {
  const [caption, setCaption] = useState("");
  // Android back (and Escape) discards the photo — also while Nella is
  // reading it: the read is dropped, and its late answer never opens a payment.
  useBackHandler(true, onDiscard);
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Send photo to Nella"
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          onDiscard();
        }
      }}
      className="photo-review screen-up fixed left-0 right-0 z-50 flex flex-col bg-foreground text-background"
    >
      <div className="flex items-center justify-between px-2 pt-[max(0.5rem,env(safe-area-inset-top))]">
        <Button
          variant="plain"
          size="none"
          type="button"
          onClick={onDiscard}
          aria-label="Discard photo"
          className="h-11 w-11 rounded-full hover:bg-background/10"
        >
          <X className="h-6 w-6" />
        </Button>
        <Button
          variant="plain"
          size="none"
          type="button"
          onClick={onRetake}
          // Not while Nella is reading this photo: its answer would land on the next one.
          disabled={busy}
          className="h-11 rounded-full px-4 text-sm font-semibold hover:bg-background/10 disabled:opacity-50"
        >
          <Camera className="h-5 w-5" />
          Retake
        </Button>
      </div>
      <div className="relative flex min-h-0 flex-1 items-center justify-center p-2">
        <img src={url} alt="Photo to send" className="max-h-full max-w-full object-contain" />
        {busy && (
          <div className="nc-scan pointer-events-none absolute inset-2" aria-hidden>
            <span className="nc-scan-line" />
          </div>
        )}
      </div>
      {error && !busy && (
        <p
          role="alert"
          className="mx-3 mb-2 rounded-2xl bg-background px-4 py-3 text-sm font-semibold text-foreground"
        >
          {error} Nothing was sent. Tap Retake, or send it again.
        </p>
      )}
      <p className="flex items-center justify-center gap-1.5 px-4 pb-1 text-center text-xs text-background/70">
        <ScanLine className="h-3.5 w-3.5" />
        {busy
          ? "Reading the details…"
          : "Nella reads the amount, account and bank. You review everything before paying."}
      </p>
      <form
        className="flex items-end gap-2 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-2"
        onSubmit={(event) => {
          event.preventDefault();
          if (!busy) onSend(caption.trim());
        }}
      >
        <input
          value={caption}
          onChange={(e) => setCaption(e.target.value.slice(0, 200))}
          placeholder="Add a note, e.g. “pay this bill”"
          aria-label="Add a note"
          enterKeyHint="send"
          disabled={busy}
          className="h-12 min-w-0 flex-1 rounded-full bg-background/15 px-4 text-base text-background placeholder:text-background/60 outline-none focus-visible:ring-2 focus-visible:ring-ring"
        />
        <Button
          type="submit"
          size="none"
          disabled={busy}
          aria-label="Send photo to Nella"
          className="h-12 w-12 shrink-0 rounded-full"
        >
          <ArrowUp className="h-5 w-5" />
        </Button>
      </form>
    </div>
  );
}
