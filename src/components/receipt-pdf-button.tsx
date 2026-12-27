// "Download PDF" for one receipt (owner, 27 Dec 2026: "i clicked on my most
// recent transaction but i can not download the receipt from there").
import { useState } from "react";
import { FileDown, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { shareFile } from "@/components/cards/parts";
import { apiBlob, ApiError } from "@/lib/api";

export const receiptPdfPath = (reference: string) =>
  `/api/mobile/v1/receipt/pdf?reference=${encodeURIComponent(reference)}`;

export function ReceiptPdfButton({ reference }: { reference: string }) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  if (!reference) return null;
  const download = async () => {
    setBusy(true);
    setNote("");
    try {
      const pdf = await apiBlob(receiptPdfPath(reference));
      if (pdf.size < 200) throw new Error("empty");
      const result = await shareFile(pdf, `Nella-Receipt-${reference}.pdf`, "Nella receipt");
      if (result === "failed") setNote("Couldn’t save the PDF. Try again.");
    } catch (e: unknown) {
      setNote(
        e instanceof ApiError && e.message
          ? e.message
          : "Couldn’t get the PDF right now. Try again.",
      );
    } finally {
      setBusy(false);
    }
  };
  return (
    <div>
      <Button
        variant="outline"
        className="h-12 w-full rounded-full font-semibold"
        disabled={busy}
        onClick={() => void download()}
      >
        {busy ? <Loader2 className="animate-spin" /> : <FileDown />}
        {busy ? "Preparing PDF…" : "Download PDF receipt"}
      </Button>
      {note && <p className="mt-1 text-xs text-destructive">{note}</p>}
    </div>
  );
}
