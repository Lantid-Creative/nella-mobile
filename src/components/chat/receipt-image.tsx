// The receipt after a payment is Nella's receipt picture — the same one
// WhatsApp sends (owner, Dec 2026). The server draws it from the customer's
// own record (GET /receipt/image); the app shows it and shares the file.
// While it loads, or if it cannot be fetched, the plain receipt (`fallback`)
// is shown instead, so the customer always has their reference.
import { useEffect, useState, type ReactNode } from "react";
import { Check, Copy, Loader2, RotateCw, Share2 } from "lucide-react";
import { apiBlob } from "@/lib/api";
import { groupToken } from "@/lib/bill-items";
import { shareFile, Toast, useCopy } from "@/components/cards/parts";
import { Button } from "@/components/ui/button";

/** How long before the one automatic second try for the picture. */
export const RETRY_MS = 2500;

export const receiptImagePath = (reference: string) =>
  `/api/mobile/v1/receipt/image?reference=${encodeURIComponent(reference)}`;

type Loaded = { url: string; blob: Blob };

// The few receipt pictures of this session, in memory only. The chat asks for
// a picture the moment a payment succeeds (`preloadReceiptImage`), so it is
// already on its way when the card is drawn, and a card that is redrawn (its
// rows are filled in from the server a moment later) does not fetch it twice.
const KEEP = 6;
const loading = new Map<string, Promise<Loaded>>();
const loaded = new Map<string, Loaded>();

function receiptPicture(reference: string): Promise<Loaded> {
  const known = loading.get(reference);
  if (known) return known;
  const run = apiBlob(receiptImagePath(reference)).then((blob) => {
    if (!blob.type.startsWith("image/") || blob.size < 100) throw new Error("not an image");
    const picture = { url: URL.createObjectURL(blob), blob };
    loaded.set(reference, picture);
    for (const old of [...loaded.keys()].slice(0, Math.max(0, loaded.size - KEEP))) {
      URL.revokeObjectURL(loaded.get(old)!.url);
      loaded.delete(old);
      loading.delete(old);
    }
    return picture;
  });
  loading.set(reference, run);
  // A failed try is not remembered: the next one asks the server again.
  run.catch(() => {
    if (loading.get(reference) === run) loading.delete(reference);
  });
  return run;
}

/** Start fetching a receipt's picture before its card is on screen. */
export function preloadReceiptImage(reference: string): void {
  void receiptPicture(reference).catch(() => undefined);
}

/** Tests: forget every picture. */
export function forgetReceiptImages(): void {
  loading.clear();
  loaded.clear();
}

export function ReceiptImage({
  reference,
  fallback,
  token,
  tokenLabel = "Meter token",
}: {
  reference: string;
  fallback: ReactNode;
  /** A prepaid meter token, copied with one tap (it is typed into the meter). */
  token?: string | undefined;
  /** What the code is: "Meter token", or "PIN" for an exam PIN. */
  tokenLabel?: string | undefined;
}) {
  const { copied, copy, toast } = useCopy();
  const [image, setImage] = useState<Loaded | "failed" | null>(() => loaded.get(reference) ?? null);
  const [sharing, setSharing] = useState(false);
  const [note, setNote] = useState("");
  // Bumped by "Get the receipt picture" after a failed try.
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    let again: ReturnType<typeof setTimeout> | undefined;
    // The card is drawn the moment a payment succeeds, so the picture may be
    // asked for a beat before the server has it: one quiet second try.
    const load = (retry: boolean) => {
      receiptPicture(reference)
        .then((picture) => {
          if (live) setImage(picture);
        })
        .catch(() => {
          if (!live) return;
          if (retry) again = setTimeout(() => load(false), RETRY_MS);
          else setImage("failed");
        });
    };
    load(true);
    return () => {
      live = false;
      if (again !== undefined) clearTimeout(again);
    };
  }, [reference, attempt]);

  if (image === "failed")
    return (
      <div className="space-y-2">
        {fallback}
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            className="h-11 rounded-full px-4 font-semibold"
            onClick={() => {
              setImage(null);
              setAttempt((n) => n + 1);
            }}
          >
            <RotateCw /> Get the receipt picture
          </Button>
          <Button
            type="button"
            variant="outline"
            className="h-11 rounded-full px-4 font-semibold"
            onClick={() => void copy("reference", reference, "Reference copied")}
          >
            {copied === "reference" ? <Check /> : <Copy />}
            {copied === "reference" ? "Copied" : "Copy reference"}
          </Button>
        </div>
        <Toast message={toast} />
      </div>
    );
  if (image === null) {
    return (
      <div>
        {fallback}
        {/* Its own line under the card: on top of it, it covered a long title at 360 px. */}
        <p
          role="status"
          className="mt-1.5 flex items-center gap-1.5 px-1 text-xs font-semibold text-muted-foreground"
        >
          <Loader2 className="h-3.5 w-3.5 animate-spin" /> Getting your receipt…
        </p>
      </div>
    );
  }

  const share = async () => {
    setSharing(true);
    setNote("");
    try {
      const result = await shareFile(image.blob, `Nella-Receipt-${reference}.png`, "Nella receipt");
      if (result === "failed") setNote("Couldn’t share the receipt. Try again.");
    } finally {
      setSharing(false);
    }
  };

  return (
    <figure className="message-enter overflow-hidden rounded-[28px] border border-border bg-card">
      <img
        src={image.url}
        alt={`Nella receipt ${reference}`}
        className="block h-auto w-full bg-white"
        draggable={false}
        // A picture the phone cannot draw: the plain receipt, never a broken image.
        onError={() => {
          loaded.delete(reference);
          loading.delete(reference);
          setImage("failed");
        }}
      />
      {token ? (
        <div className="mx-3 mt-3 flex items-center gap-2 rounded-2xl bg-secondary px-3 py-2">
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold text-muted-foreground">{tokenLabel}</p>
            <p className="selectable break-words font-mono text-sm font-bold tracking-wider">
              {groupToken(token)}
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            className="h-11 shrink-0 rounded-full px-4 font-semibold"
            onClick={() => void copy("token", token, `${tokenLabel} copied`)}
          >
            {copied === "token" ? <Check /> : <Copy />}
            {copied === "token" ? "Copied" : "Copy"}
          </Button>
        </div>
      ) : null}
      <figcaption className="flex items-center gap-2 p-3">
        <Button
          type="button"
          className="h-11 flex-1 rounded-full font-bold"
          disabled={sharing}
          onClick={() => void share()}
        >
          {sharing ? <Loader2 className="animate-spin" /> : <Share2 />} Share receipt
        </Button>
      </figcaption>
      {note && <p className="px-4 pb-3 text-xs text-destructive">{note}</p>}
      <Toast message={toast} />
    </figure>
  );
}
