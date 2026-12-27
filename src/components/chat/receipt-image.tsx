// The receipt after a payment is Nella's receipt picture — the same one
// WhatsApp sends (owner, Dec 2026). The server draws it from the customer's
// own record (GET /receipt/image); the app shows it and shares the file.
// While it loads, or if it cannot be fetched, the plain receipt (`fallback`)
// is shown instead, so the customer always has their reference.
import { useEffect, useState, type ReactNode } from "react";
import { Check, Copy, Loader2, Share2 } from "lucide-react";
import { apiBlob } from "@/lib/api";
import { shareFile, Toast, useCopy } from "@/components/cards/parts";
import { Button } from "@/components/ui/button";

export const receiptImagePath = (reference: string) =>
  `/api/mobile/v1/receipt/image?reference=${encodeURIComponent(reference)}`;

export function ReceiptImage({
  reference,
  fallback,
  token,
}: {
  reference: string;
  fallback: ReactNode;
  /** A prepaid meter token, copied with one tap (it is typed into the meter). */
  token?: string | undefined;
}) {
  const { copied, copy, toast } = useCopy();
  const [image, setImage] = useState<{ url: string; blob: Blob } | "failed" | null>(null);
  const [sharing, setSharing] = useState(false);
  const [note, setNote] = useState("");

  useEffect(() => {
    let live = true;
    let url = "";
    apiBlob(receiptImagePath(reference))
      .then((blob) => {
        if (!live) return;
        if (!blob.type.startsWith("image/") || blob.size < 100) throw new Error("not an image");
        url = URL.createObjectURL(blob);
        setImage({ url, blob });
      })
      .catch(() => {
        if (live) setImage("failed");
      });
    return () => {
      live = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [reference]);

  if (image === "failed") return <>{fallback}</>;
  if (image === null) {
    return (
      <div className="relative">
        {fallback}
        <span className="absolute right-4 top-4 flex items-center gap-1.5 text-[11px] font-semibold text-muted-foreground">
          <Loader2 className="h-3.5 w-3.5 animate-spin" /> Getting your receipt…
        </span>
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
      />
      {token ? (
        <div className="mx-3 mt-3 flex items-center gap-2 rounded-2xl bg-secondary px-3 py-2">
          <div className="min-w-0 flex-1">
            <p className="text-[11px] font-semibold text-muted-foreground">Meter token</p>
            <p className="selectable break-words font-mono text-sm font-bold tracking-wider">
              {token}
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            className="h-11 shrink-0 rounded-full px-4 font-semibold"
            onClick={() => void copy("token", token, "Token copied")}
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
