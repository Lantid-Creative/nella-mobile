import type { ComponentProps } from "react";
import { Check, Copy, ReceiptText } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PaymentPreviewCard } from "@/components/payment-preview-card";
import { naira, type Card, type ChatMsg } from "@/lib/chat-store";
import { groupToken, receiptToken } from "@/lib/bill-items";
import { Toast, useCopy } from "@/components/cards/parts";
import { ReceiptImage } from "./receipt-image";

/** One message's body: quote, media, text and any card. */
export function MessageContent({
  m,
  account,
  onEditPreview,
}: {
  m: ChatMsg;
  account: { accountNumber: string | null; bankName: string };
  /** Only for the latest preview while it is under review. */
  onEditPreview: ComponentProps<typeof PaymentPreviewCard>["onEdit"];
}) {
  return (
    <div className="space-y-2">
      {m.replyTo && (
        <Button
          variant="plain"
          size="none"
          onClick={() =>
            document
              .getElementById(`msg-${m.replyTo?.id}`)
              ?.scrollIntoView({ behavior: "smooth", block: "center" })
          }
          className={`block h-auto w-full whitespace-normal rounded-xl border-l-4 border-primary bg-muted px-3 py-2 text-left text-xs text-muted-foreground`}
        >
          <span className="block font-semibold text-foreground">
            {m.replyTo.role === "user" ? "You" : "Nella"}
          </span>
          <span className="line-clamp-2 break-words">{m.replyTo.text}</span>
        </Button>
      )}
      {m.media?.kind === "image" && (
        <div className="glass overflow-hidden rounded-[20px] border border-border p-2">
          {m.media.previewUrl ? (
            <img
              src={m.media.previewUrl}
              alt="Payment photo"
              className="max-h-56 max-w-full rounded-xl object-contain"
            />
          ) : (
            <p className="px-2 py-4 text-sm text-muted-foreground">
              This photo is no longer available on this device.
            </p>
          )}
          <p className="px-1 pt-1 text-xs text-muted-foreground">Photo attached</p>
        </div>
      )}
      {m.media?.kind === "audio" && (
        <div className="glass rounded-[20px] border border-border p-3">
          {m.media.previewUrl ? (
            <audio
              controls
              src={m.media.previewUrl}
              className="max-w-full"
              aria-label="Voice note"
            />
          ) : (
            <p className="text-sm text-muted-foreground">
              This voice note is no longer available on this device.
            </p>
          )}
          <p className="pt-1 text-xs text-muted-foreground">Voice note</p>
        </div>
      )}
      {m.text && (
        <div
          className={`whitespace-pre-wrap break-words text-[15px] leading-relaxed ${m.role === "user" ? "rounded-[20px] rounded-br-[4px] bg-primary px-4 py-3 text-primary-foreground" : "rounded-[20px] rounded-bl-[6px] border border-border bg-card px-4 py-3 text-foreground"}`}
        >
          {m.text}
        </div>
      )}
      {m.card?.kind === "balance" && (
        <div className="rounded-[28px] bg-primary p-5 text-primary-foreground shadow-glow">
          <p className="text-xs opacity-80">Nella wallet balance</p>
          <p className="mt-1 break-all text-2xl font-extrabold tabular-nums">{m.card.amount}</p>
          {account.accountNumber && (
            <p className="mt-2 text-xs opacity-80">
              {account.bankName} · {account.accountNumber}
            </p>
          )}
        </div>
      )}
      {m.card?.kind === "preview" && (
        <PaymentPreviewCard receipt={m.card.preview} onEdit={onEditPreview} />
      )}
      {m.card?.kind === "receipt" && <ReceiptMessage card={m.card} />}
    </div>
  );
}

/** A receipt after a payment: the WhatsApp receipt picture, or its plain details. */
function ReceiptMessage({ card }: { card: Extract<Card, { kind: "receipt" }> }) {
  const { copied, copy, toast } = useCopy();
  // A prepaid meter token is typed into the meter: keep it one tap away, on
  // the plain receipt and under the receipt picture alike.
  const token = receiptToken(card.rows);
  const plain = (
    <div className="rounded-[28px] bg-card p-5 text-card-foreground">
      <div className="flex items-center gap-2 text-sm font-bold">
        <ReceiptText className="h-4 w-4 text-primary" />
        {card.title}
      </div>
      <p className="mt-2 break-all text-2xl font-extrabold tabular-nums">{naira(card.amount)}</p>
      <dl className="mt-3 space-y-2 text-sm">
        {card.rows
          // The token is shown once, in its Copy box below (audit 2, app-bills-9).
          .filter(([, value]) => !token || value !== token.value)
          .map(([key, value]) => (
            <Row key={key} k={rowLabel(key, value, token)} v={rowValue(key, value)} />
          ))}
      </dl>
      {token ? (
        <div className="mt-3 flex items-center gap-2 rounded-2xl bg-secondary px-3 py-2">
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold text-muted-foreground">{token.label}</p>
            <p className="selectable break-words font-mono text-sm font-bold tracking-wider">
              {groupToken(token.value)}
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            className="h-11 shrink-0 rounded-full px-4 font-semibold"
            onClick={() => void copy("token", token.value, `${token.label} copied`)}
          >
            {copied === "token" ? <Check /> : <Copy />}
            {copied === "token" ? "Copied" : "Copy"}
          </Button>
        </div>
      ) : null}
      <Toast message={toast} />
    </div>
  );
  return card.reference ? (
    <ReceiptImage
      reference={card.reference}
      fallback={plain}
      token={token?.value}
      tokenLabel={token?.label}
    />
  ) : (
    plain
  );
}

/** An electricity token sent under the old "Session ID" label is shown as what it is. */
function rowLabel(key: string, value: string, token: { value: string } | null): string {
  return key === "Session ID" && token?.value === value ? "Token" : key;
}

/** The server's own status words, said plainly. */
function rowValue(key: string, value: string): string {
  if (key !== "Status") return value;
  return STATUS_WORDS[value.trim().toUpperCase()] ?? value;
}

/** Status codes a receipt opened from Activity can carry (audit 2, app-bills-10). */
const STATUS_WORDS: Record<string, string> = {
  PENDING_TOKEN: "Paid — token on its way",
  BILL_UNKNOWN: "Being confirmed",
  SWEEP_UNKNOWN: "Being confirmed",
  PROCESSING: "Being confirmed",
  UNCONFIRMED: "Being confirmed",
  PENDING: "Being confirmed",
  NEEDS_REFUND: "Money being returned",
  REFUND_PENDING: "Money being returned",
  REFUNDED: "Refunded",
  FAILED: "Failed",
  SUCCESS: "Successful",
  SENT: "Successful",
};

function Row({ k, v }: { k: string; v: string }) {
  return (
    <div className="flex justify-between gap-4">
      <dt className="text-muted-foreground">{k}</dt>
      <dd className="min-w-0 break-words text-right font-semibold text-foreground">
        <KeepDigits text={v} />
      </dd>
    </div>
  );
}

/**
 * An account or meter number is never split across lines ("012345678 / 9"
 * at 360 px): each long run of digits stays on one line, and the words around
 * it wrap normally.
 */
export function KeepDigits({ text }: { text: string }) {
  const parts = text.split(/(\d{4,})/);
  if (parts.length === 1) return <>{text}</>;
  return (
    <>
      {parts.map((part, i) =>
        // A very long run (a 30-digit session ID) may still wrap rather than overflow.
        i % 2 === 1 && part.length <= 13 ? (
          <span key={i} className="whitespace-nowrap tabular-nums">
            {part}
          </span>
        ) : (
          part
        ),
      )}
    </>
  );
}
