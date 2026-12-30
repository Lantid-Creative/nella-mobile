// The payment breakdown shown in the chat before approval. It lives in its
// own file so the chat's first paint does not load the menu screens with it.
import { Pencil } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { PaymentField } from "@/lib/chat-payments";
import type { ReceiptPreview } from "@/lib/app-provisions";
import { naira } from "@/lib/chat-store";

/** Rows shown for information: the name comes from the bank, the schedule from the request. */
const READ_ONLY_ROWS = ["Account name", "When", "Repeats"];

export function PaymentPreviewCard({
  receipt,
  onEdit,
}: {
  receipt: ReceiptPreview;
  onEdit?: ((field: PaymentField) => void) | undefined;
}) {
  const fieldFor = (key: string): PaymentField =>
    key === "Bank" || key === "Provider"
      ? "provider"
      : key === "Narration"
        ? "narration"
        : key === "Plan / package" || key === "Meter type"
          ? "plan"
          : "destination";
  return (
    <div className="rounded-lg border border-border bg-card p-4">
      <p className="text-xs font-bold text-muted-foreground">PAYMENT BREAKDOWN</p>
      <h3 className="mt-2 text-sm font-semibold">{receipt.title}</h3>
      <div className="mt-1 flex items-center justify-between gap-2">
        <p className="min-w-0 break-all text-2xl font-extrabold">{naira(receipt.amount)}</p>
        {onEdit && (
          <Button
            variant="ghost"
            size="icon"
            aria-label="Edit amount"
            title="Edit amount"
            className="h-11 w-11 shrink-0"
            onClick={() => onEdit("amount")}
          >
            <Pencil className="h-4 w-4" />
          </Button>
        )}
      </div>
      <dl className="mt-3 space-y-2 text-xs">
        {receipt.rows
          .filter(([key]) =>
            [
              "Recipient account",
              // Nella to Nella: the phone being paid, with its own pencil.
              "Recipient phone",
              "Phone number",
              "Meter number",
              "Smartcard number",
              "Bank",
              "Provider",
              "Narration",
              "Plan / package",
              "Meter type",
              "Account name",
              // A scheduled or repeating transfer says so before it is approved.
              "When",
              "Repeats",
            ].includes(key),
          )
          .map(([key, value]) => (
            <div key={key} className="flex items-center justify-between gap-3">
              <dt className="text-muted-foreground">{key}</dt>
              <dd className="flex min-w-0 items-center gap-1 text-right font-semibold">
                {/* Words wrap between words; only a long number breaks inside. */}
                <span className="min-w-0 [overflow-wrap:anywhere]">{value}</span>
                {onEdit && !READ_ONLY_ROWS.includes(key) && (
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-11 w-11 shrink-0"
                    aria-label={`Edit ${key.toLowerCase()}`}
                    title={`Edit ${key.toLowerCase()}`}
                    onClick={() => onEdit(fieldFor(key))}
                  >
                    <Pencil className="h-4 w-4" />
                  </Button>
                )}
              </dd>
            </div>
          ))}
      </dl>
      <p className="mt-3 text-xs text-muted-foreground">
        {onEdit
          ? "Not sent · No money has moved."
          : // An older breakdown sits above "Paid" or "Cancelled": it is never the result.
            "Breakdown before approval · not a receipt."}
      </p>
    </div>
  );
}
