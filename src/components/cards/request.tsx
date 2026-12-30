import { useEffect, useState } from "react";
import { HandCoins, QrCode as QrIcon, Share2, Users, XCircle } from "lucide-react";
import { cancelRequest } from "@/lib/api-v2";
import type { CardContext, PaymentRequest, RequestCard as RequestData } from "@/lib/cards";
import { cn } from "@/lib/utils";
import {
  ActionButton,
  ActionRow,
  Bar,
  CardShell,
  CopyButton,
  Notice,
  QrCode,
  StatusChip,
  Toast,
  dateTime,
  initials,
  money,
  shareText,
  useCopy,
} from "./parts";

function shareMessage(r: PaymentRequest) {
  return `Please pay me ${money(r.amountKobo)}${r.note ? ` for ${r.note}` : ""} with Nella:`;
}

export function RequestCard({ card, ctx }: { card: RequestData; ctx: CardContext }) {
  const [requests, setRequests] = useState(card.requests);
  const [qr, setQr] = useState<string | null>(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  // The link stops working for good, so cancelling asks once more.
  const [confirming, setConfirming] = useState(false);
  const { copied, copy, toast, showToast } = useCopy();
  useEffect(() => setRequests(card.requests), [card.requests]);

  const split = card.split;
  const paid = requests.filter((r) => r.status === "paid");
  const paidKobo = paid.reduce((sum, r) => sum + r.amountKobo, 0);
  const single = !split && requests.length === 1 ? requests[0] : null;

  const share = async (r: PaymentRequest) => {
    const result = await shareText(shareMessage(r), "Nella payment request", r.link);
    if (result === "copied") showToast("Link copied");
    else if (result === "failed") showToast("Couldn’t share — copy the link instead");
  };

  // "Remind unpaid": one message to share with every unpaid link in it. (It
  // used to send a chat phrase nothing on the server answers.)
  const remindUnpaid = async () => {
    const open = requests.filter((r) => r.status === "open");
    if (!open.length) return;
    const lines = open.map(
      (r) => `${r.payerName || r.payerPhone || "Your share"}: ${money(r.amountKobo)} ${r.link}`,
    );
    const note = open[0]?.note ? ` for ${open[0].note}` : "";
    const result = await shareText(
      `A reminder to pay your share${note} with Nella:\n${lines.join("\n")}`,
      "Nella payment reminder",
    );
    if (result === "copied") showToast("Reminder copied");
    else if (result === "failed") showToast("Couldn’t share. Share each person’s link instead.");
  };

  const cancel = async (r: PaymentRequest) => {
    if (busy) return;
    setBusy(r.id);
    setError("");
    try {
      const res = await cancelRequest(r.id);
      if (!res.ok) throw new Error(res.message || "That request couldn’t be cancelled.");
      setRequests((list) => list.map((x) => (x.id === r.id ? { ...x, status: "cancelled" } : x)));
      setConfirming(false);
      showToast("Request cancelled");
    } catch (e: unknown) {
      setError(e instanceof Error && e.message ? e.message : "That request couldn’t be cancelled.");
    } finally {
      setBusy("");
    }
  };

  return (
    <CardShell
      icon={split ? Users : HandCoins}
      title={split ? "Split bill" : "Payment request"}
      subtitle={
        split
          ? `${money(split.totalKobo)} between ${split.people} people`
          : single
            ? `Created ${dateTime(single.createdAt)}`
            : `${requests.length} requests`
      }
      right={
        single ? (
          <StatusChip status={single.status} {...(single.declined ? { label: "declined" } : {})} />
        ) : undefined
      }
    >
      {single && (
        <>
          <p className="text-[28px] font-extrabold leading-tight tracking-tight tabular-nums">
            {money(single.amountKobo)}
          </p>
          {single.note && <p className="mt-0.5 text-sm text-muted-foreground">“{single.note}”</p>}
          {single.status === "paid" && (
            <Notice tone="success" className="mt-2">
              Paid{single.payerName ? ` by ${single.payerName}` : ""}
              {single.paidAt ? ` · ${dateTime(single.paidAt)}` : ""}
            </Notice>
          )}
          {single.status === "open" && (
            <div className="mt-3 flex items-center gap-2 rounded-xl bg-muted px-3 py-2">
              <p className="min-w-0 flex-1 truncate font-mono text-xs">{single.link}</p>
              <CopyButton
                copied={copied === single.id}
                label="Copy payment link"
                onCopy={() => void copy(single.id, single.link, "Link copied")}
              />
            </div>
          )}
        </>
      )}

      {split && (
        <>
          <div className="flex items-baseline justify-between text-sm">
            <span className="font-semibold">
              {paid.length} of {requests.length} paid
            </span>
            <span className="tabular-nums text-muted-foreground">
              {money(paidKobo)} of {money(split.totalKobo)}
            </span>
          </div>
          <div className="mt-1.5">
            <Bar value={split.totalKobo ? paidKobo / split.totalKobo : 0} />
          </div>
        </>
      )}

      {(split || !single) && (
        <ul className="mt-3 divide-y divide-border">
          {requests.map((r) => (
            <li key={r.id} className="flex items-center gap-3 py-2">
              <span
                aria-hidden
                className={cn(
                  "grid h-8 w-8 shrink-0 place-items-center rounded-full text-xs font-bold",
                  r.status === "paid"
                    ? "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300"
                    : "bg-muted",
                )}
              >
                {initials(r.payerName || r.payerPhone || r.note || "?")}
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold">
                  {r.payerName || r.payerPhone || r.note || "Anyone with the link"}
                </p>
                <p className="text-xs tabular-nums text-muted-foreground">
                  {money(r.amountKobo)}
                  {r.paidAt ? ` · paid ${dateTime(r.paidAt)}` : ""}
                </p>
              </div>
              <StatusChip status={r.status} {...(r.declined ? { label: "declined" } : {})} />
              {r.status === "open" && (
                <button
                  type="button"
                  aria-label={`Share request for ${r.payerName || r.payerPhone || "this person"}`}
                  onClick={() => void share(r)}
                  className="tap-44 grid h-8 w-8 place-items-center rounded-full text-muted-foreground hover:bg-accent"
                >
                  <Share2 aria-hidden className="h-3.5 w-3.5" />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}

      {single && qr === single.id && single.status === "open" && (
        <div className="animate-in fade-in zoom-in-95 mt-3 flex flex-col items-center gap-1.5">
          <QrCode value={single.link} label={`QR code to pay ${money(single.amountKobo)}`} />
          <p className="text-xs text-muted-foreground">Scan with any phone camera to pay</p>
        </div>
      )}

      <Toast message={toast} />
      {error && (
        <Notice tone="error" className="mt-2">
          {error}
        </Notice>
      )}

      {single?.status === "open" && confirming && (
        <div className="mt-3 flex items-center justify-between gap-2 rounded-xl bg-destructive/5 px-3 py-2 text-xs">
          <span>Cancel this request? The link stops working.</span>
          <span className="flex shrink-0 gap-1">
            <ActionButton
              variant="danger"
              busy={busy === single.id}
              onClick={() => void cancel(single)}
            >
              Yes, cancel
            </ActionButton>
            <ActionButton variant="ghost" onClick={() => setConfirming(false)}>
              Keep
            </ActionButton>
          </span>
        </div>
      )}
      {single?.status === "open" && !confirming && (
        <ActionRow className="mt-3">
          <ActionButton icon={Share2} variant="primary" onClick={() => void share(single)}>
            Share link
          </ActionButton>
          <ActionButton
            icon={QrIcon}
            onClick={() => setQr(qr === single.id ? null : single.id)}
            label={qr === single.id ? "Hide QR code" : "Show QR code"}
          >
            QR code
          </ActionButton>
          <ActionButton icon={XCircle} variant="ghost" onClick={() => setConfirming(true)}>
            Cancel
          </ActionButton>
        </ActionRow>
      )}
      {split && requests.some((r) => r.status === "open") && (
        <ActionRow className="mt-3">
          <ActionButton icon={Share2} variant="primary" onClick={() => void remindUnpaid()}>
            Remind unpaid
          </ActionButton>
        </ActionRow>
      )}
    </CardShell>
  );
}
