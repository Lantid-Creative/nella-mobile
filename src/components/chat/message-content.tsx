import type { ComponentProps } from "react";
import { ReceiptText } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PaymentPreviewCard } from "@/components/nella-services";
import { naira, type ApprovalCard, type ChatMsg } from "@/lib/chat-store";

const NARRATIONS = ["Rent", "Food", "Family", "Business"];

/** One message's body: quote, media, text and any card. */
export function MessageContent({
  m,
  account,
  onEditPreview,
  onPickNarration,
  onCancelApproval,
  onReviewApproval,
}: {
  m: ChatMsg;
  account: { accountNumber: string | null; bankName: string };
  /** Only for the latest preview while it is under review. */
  onEditPreview: ComponentProps<typeof PaymentPreviewCard>["onEdit"];
  onPickNarration: (msgId: string, pending: ApprovalCard, choice: string | null) => void;
  onCancelApproval: (msgId: string) => void;
  onReviewApproval: (card: ApprovalCard) => void;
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
          <p className="px-1 pt-1 text-[11px] text-muted-foreground">Photo attached</p>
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
          <p className="pt-1 text-[11px] text-muted-foreground">Voice note</p>
        </div>
      )}
      {m.text && (
        <div
          className={`whitespace-pre-wrap break-words text-[15px] leading-relaxed ${m.role === "user" ? "rounded-[20px] rounded-br-[4px] bg-primary px-4 py-3 text-primary-foreground" : "px-1 py-1 text-foreground"}`}
        >
          {m.text}
        </div>
      )}
      {m.card?.kind === "balance" && (
        <div className="rounded-[28px] bg-primary p-5 text-primary-foreground shadow-glow">
          <p className="text-xs opacity-80">Nella wallet balance</p>
          <p className="mt-1 break-all text-2xl font-extrabold tabular-nums">{m.card.amount}</p>
          {account.accountNumber && (
            <p className="mt-2 text-[11px] opacity-80">
              {account.bankName} · {account.accountNumber}
            </p>
          )}
        </div>
      )}
      {m.card?.kind === "preview" && (
        <PaymentPreviewCard receipt={m.card.preview} onEdit={onEditPreview} />
      )}
      {m.card?.kind === "narration" &&
        !m.card.done &&
        (() => {
          const c = m.card;
          return (
            <div className="flex flex-wrap gap-2">
              {NARRATIONS.map((n) => (
                <Button
                  variant="plain"
                  size="none"
                  key={n}
                  onClick={() => onPickNarration(m.id, c.pending, n)}
                  className="glass rounded-full border border-border px-4 py-2 text-sm font-semibold hover:bg-accent"
                >
                  {n}
                </Button>
              ))}
              <Button
                variant="plain"
                size="none"
                onClick={() => onPickNarration(m.id, c.pending, null)}
                className="rounded-full px-4 py-2 text-sm text-muted-foreground hover:bg-accent"
              >
                Skip
              </Button>
            </div>
          );
        })()}
      {m.card?.kind === "approval" && (
        <div className="glass rounded-[28px] border border-border p-5">
          <p className="mb-3 rounded-lg bg-muted px-3 py-2 text-[11px] font-semibold leading-relaxed text-foreground">
            Check these details, then continue to the live quote and your PIN. Nothing has been
            sent.
          </p>
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            {m.card.service === "transfer"
              ? "Send money"
              : m.card.service === "airtime"
                ? "Buy airtime"
                : "Buy data"}
          </p>
          <p className="mt-1 break-all text-2xl font-extrabold tabular-nums text-foreground">
            {naira(m.card.amount)}
          </p>
          <dl className="mt-4 space-y-2 text-sm">
            <Row
              k={m.card.service === "transfer" ? "Account number" : "Phone number"}
              v={m.card.account}
            />
            <Row k={m.card.service === "transfer" ? "Bank" : "Network"} v={m.card.bank} />
            {m.card.narration && <Row k="For" v={m.card.narration} />}
          </dl>
          {m.card.status === "pending" ? (
            <div className="mt-4 grid grid-cols-2 gap-2">
              <Button
                variant="plain"
                size="none"
                onClick={() => onCancelApproval(m.id)}
                className="min-h-11 rounded-xl border border-border py-2.5 text-sm font-semibold hover:bg-accent"
              >
                Cancel
              </Button>
              <Button
                variant="plain"
                size="none"
                type="button"
                onClick={() => {
                  const card = m.card;
                  if (card?.kind !== "approval") return;
                  onReviewApproval(card);
                }}
                className="min-h-11 rounded-xl bg-primary py-2.5 text-sm font-bold text-primary-foreground"
              >
                Review &amp; pay
              </Button>
            </div>
          ) : (
            <p className="mt-4 text-sm font-medium text-foreground">
              {m.card.status === "approved"
                ? "Status unavailable · check your account before retrying"
                : "Cancelled"}
            </p>
          )}
        </div>
      )}
      {m.card?.kind === "receipt" && (
        <div className="rounded-[28px] bg-card p-5 text-card-foreground">
          <div className="flex items-center gap-2 text-sm font-bold">
            <ReceiptText className="h-4 w-4 text-primary" />
            {m.card.title}
          </div>
          <p className="mt-2 break-all text-2xl font-extrabold tabular-nums">
            {naira(m.card.amount)}
          </p>
          <dl className="mt-3 space-y-2 text-sm">
            {m.card.rows.map(([key, value]) => (
              <Row key={key} k={key} v={value} />
            ))}
          </dl>
        </div>
      )}
    </div>
  );
}

function Row({ k, v }: { k: string; v: string }) {
  return (
    <div className="flex justify-between gap-4">
      <dt className="text-muted-foreground">{k}</dt>
      <dd className="min-w-0 break-all text-right font-semibold text-foreground">{v}</dd>
    </div>
  );
}
