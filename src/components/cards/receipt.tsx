import { useState } from "react";
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  ChevronDown,
  ReceiptText,
  Repeat2,
  Share2,
} from "lucide-react";
import type {
  CardContext,
  ReceiptCard as ReceiptData,
  ReceiptLine,
  ReceiptsCard as ReceiptsData,
} from "@/lib/cards";
import { apiBlob } from "@/lib/api";
import { cn } from "@/lib/utils";
import { receiptImagePath } from "@/components/chat/receipt-image";
import {
  ActionButton,
  ActionRow,
  CardShell,
  CopyButton,
  Row,
  StatusChip,
  Toast,
  dateTime,
  money,
  shareFile,
  shareText,
  useCopy,
} from "./parts";

type FullReceipt = ReceiptData["receipt"];

const KIND_LABEL: Record<NonNullable<ReceiptLine["kind"]>, string> = {
  transfer: "Transfer",
  bill: "Bill payment",
  card: "Card",
  savings: "Savings",
  nella: "Nella transfer",
};

function receiptRows(r: FullReceipt): [string, string][] {
  const rows: [string, string][] = [[r.direction === "in" ? "From" : "To", r.counterparty]];
  if (r.bankName) rows.push(["Bank", r.bankName]);
  if (r.narration) rows.push(["Narration", r.narration]);
  if (r.feeKobo) rows.push(["Fee", money(r.feeKobo)]);
  if (r.units) rows.push(["Units", r.units]);
  if (r.token) rows.push(["Token", r.token]);
  rows.push(["Date", dateTime(r.at)]);
  rows.push(["Status", r.status]);
  rows.push(["Reference", r.reference]);
  return rows;
}

function receiptText(r: FullReceipt): string {
  return [
    `Nella receipt — ${r.direction === "in" ? "money received" : "payment"}`,
    `Amount: ${money(r.amountKobo)}`,
    ...receiptRows(r).map(([k, v]) => `${k}: ${v}`),
    "Nella · usenella.com",
  ].join("\n");
}

/**
 * The receipt picture to share: Nella's own receipt from the server (the same
 * one WhatsApp sends, seasonal editions included) when it has one for this
 * reference; otherwise drawn here in the same colours.
 */
async function receiptImage(r: FullReceipt): Promise<Blob | null> {
  if (r.direction === "out" && r.reference) {
    try {
      const blob = await apiBlob(receiptImagePath(r.reference));
      if (blob.type.startsWith("image/") && blob.size >= 100) return blob;
    } catch {
      // No picture for this one (or offline): drawn below.
    }
  }
  return drawnReceipt(r);
}

/** The receipt drawn on the phone as a PNG. Null where canvas isn't available. */
async function drawnReceipt(r: FullReceipt): Promise<Blob | null> {
  try {
    const rows = receiptRows(r);
    const scale = 2;
    const w = 360;
    const h = 236 + rows.length * 34;
    const canvas = document.createElement("canvas");
    canvas.width = w * scale;
    canvas.height = h * scale;
    const g = canvas.getContext("2d");
    if (!g) return null;
    g.scale(scale, scale);
    g.fillStyle = "#ffffff";
    g.fillRect(0, 0, w, h);
    // Nella's colours: navy to royal to brand blue.
    const grad = g.createLinearGradient(0, 0, w, 0);
    grad.addColorStop(0, "#031A5F");
    grad.addColorStop(0.62, "#0D45B2");
    grad.addColorStop(1, "#1461F7");
    g.fillStyle = grad;
    g.fillRect(0, 0, w, 132);
    g.fillStyle = "#ffffff";
    g.font = "800 20px 'Plus Jakarta Sans', system-ui, sans-serif";
    g.fillText("Nella.", 20, 38);
    g.font = "600 12px system-ui, sans-serif";
    g.textAlign = "right";
    g.fillText("Transaction receipt", w - 20, 37);
    g.textAlign = "left";
    g.fillStyle = "#F6C453";
    g.font = "700 11px system-ui, sans-serif";
    g.fillText(r.direction === "in" ? "MONEY RECEIVED" : "MONEY SENT", 20, 72);
    g.fillStyle = "#ffffff";
    g.font = "800 28px system-ui, sans-serif";
    g.fillText(money(r.amountKobo), 20, 108);
    let y = 172;
    rows.forEach(([k, v]) => {
      g.fillStyle = "#6b7280";
      g.textAlign = "left";
      g.font = "500 12px system-ui, sans-serif";
      g.fillText(k, 20, y);
      g.fillStyle = "#1f2433";
      g.textAlign = "right";
      g.font = "700 12px system-ui, sans-serif";
      const value = v.length > 34 ? `${v.slice(0, 33)}…` : v;
      g.fillText(value, w - 20, y);
      g.strokeStyle = "#eef0f4";
      g.beginPath();
      g.moveTo(20, y + 12);
      g.lineTo(w - 20, y + 12);
      g.stroke();
      y += 34;
    });
    g.textAlign = "center";
    g.fillStyle = "#727989";
    g.font = "500 9px system-ui, sans-serif";
    g.fillText("Nella is jointly owned by Lantid Creative LTD and", w / 2, h - 40);
    g.fillText("Harrena Africa Synergy LTD · usenella.com", w / 2, h - 27);
    return await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  } catch {
    return null;
  }
}

function DirectionIcon({ direction }: { direction: "in" | "out" }) {
  return direction === "in" ? (
    <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-emerald-500/12 text-emerald-600 dark:text-emerald-400">
      <ArrowDownLeft aria-hidden className="h-4 w-4" />
    </span>
  ) : (
    <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-primary/10 text-primary">
      <ArrowUpRight aria-hidden className="h-4 w-4" />
    </span>
  );
}

function ReceiptBody({ receipt: r, ctx }: { receipt: FullReceipt; ctx: CardContext }) {
  const { copied, copy, toast, showToast } = useCopy();
  const [sharing, setSharing] = useState(false);
  const share = async () => {
    setSharing(true);
    try {
      const image = await receiptImage(r);
      const result = image
        ? await shareFile(image, `nella-receipt-${r.reference}.png`, "Nella receipt")
        : await shareText(receiptText(r), "Nella receipt");
      if (result === "copied") showToast("Receipt copied");
      else if (result === "failed") showToast("Couldn’t share the receipt");
    } finally {
      setSharing(false);
    }
  };
  const canSendAgain =
    r.direction === "out" && r.status !== "pending" && r.kind !== "savings" && r.kind !== "card";
  return (
    <>
      <div className="flex items-center gap-3">
        <DirectionIcon direction={r.direction} />
        <div className="min-w-0 flex-1">
          <p
            className={cn(
              "text-2xl font-extrabold tabular-nums",
              r.direction === "in" && "text-emerald-600 dark:text-emerald-400",
              (r.status === "failed" || r.status === "reversed") && "line-through opacity-60",
            )}
          >
            {r.direction === "in" ? "+" : ""}
            {money(r.amountKobo)}
          </p>
          <p className="truncate text-xs text-muted-foreground">
            {r.direction === "in" ? "From" : "To"} {r.counterparty}
          </p>
        </div>
      </div>
      {r.token && (
        <div className="mt-3 flex items-center justify-between gap-2 rounded-xl bg-primary/8 px-3 py-2">
          <div className="min-w-0">
            <p className="text-xs text-muted-foreground">Token{r.units ? ` · ${r.units}` : ""}</p>
            <p className="break-all font-mono text-base font-bold tracking-wider">{r.token}</p>
          </div>
          <CopyButton
            copied={copied === "token"}
            label="Copy token"
            onCopy={() => void copy("token", r.token ?? "", "Token copied")}
          />
        </div>
      )}
      <dl className="mt-2 divide-y divide-border/60">
        {r.bankName && <Row label="Bank">{r.bankName}</Row>}
        {r.narration && <Row label="Narration">{r.narration}</Row>}
        {!!r.feeKobo && <Row label="Fee">{money(r.feeKobo)}</Row>}
        <Row label="Date">{dateTime(r.at)}</Row>
        <Row label="Reference">
          <span className="inline-flex items-center gap-1">
            <span className="break-all font-mono text-xs">{r.reference}</span>
            <CopyButton
              className="h-7 w-7"
              copied={copied === "ref"}
              label="Copy reference"
              onCopy={() => void copy("ref", r.reference, "Reference copied")}
            />
          </span>
        </Row>
      </dl>
      {r.status === "pending" && (
        <p className="mt-2 text-xs text-muted-foreground">
          Still processing. Nella will tell you here as soon as it settles.
        </p>
      )}
      <Toast message={toast} />
      <ActionRow className="mt-3">
        <ActionButton icon={Share2} busy={sharing} onClick={() => void share()}>
          Share
        </ActionButton>
        {canSendAgain && (
          <ActionButton
            icon={Repeat2}
            onClick={() => ctx.say(`send ${money(r.amountKobo)} to ${r.counterparty}`)}
          >
            Send again
          </ActionButton>
        )}
        <ActionButton
          icon={AlertTriangle}
          variant="ghost"
          onClick={() => ctx.say(`report a problem with ${r.reference}`)}
        >
          Report a problem
        </ActionButton>
      </ActionRow>
    </>
  );
}

export function ReceiptCard({ card, ctx }: { card: ReceiptData; ctx: CardContext }) {
  const r = card.receipt;
  return (
    <CardShell
      icon={ReceiptText}
      title={r.kind ? KIND_LABEL[r.kind] : r.direction === "in" ? "Money received" : "Payment"}
      subtitle={dateTime(r.at)}
      right={<StatusChip status={r.status} />}
    >
      <ReceiptBody receipt={r} ctx={ctx} />
    </CardShell>
  );
}

const PAGE = 5;

export function ReceiptsCard({ card, ctx }: { card: ReceiptsData; ctx: CardContext }) {
  const [open, setOpen] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const items = all ? card.items : card.items.slice(0, PAGE);
  return (
    <CardShell
      icon={ReceiptText}
      title={card.title}
      subtitle={
        typeof card.totalKobo === "number"
          ? `${card.items.length} payment${card.items.length === 1 ? "" : "s"} · ${money(card.totalKobo)}`
          : card.query
            ? `“${card.query}”`
            : `${card.items.length} payment${card.items.length === 1 ? "" : "s"}`
      }
    >
      {!card.items.length ? (
        <p className="py-2 text-center text-sm text-muted-foreground">Nothing matched.</p>
      ) : (
        <ul className="-mx-1 divide-y divide-border">
          {items.map((r) => {
            const expanded = open === r.reference;
            return (
              <li key={r.reference} className="px-1">
                <button
                  type="button"
                  aria-expanded={expanded}
                  onClick={() => setOpen(expanded ? null : r.reference)}
                  className="flex w-full items-center gap-3 py-2.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <DirectionIcon direction={r.direction} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold">{r.counterparty}</p>
                    <p className="text-xs text-muted-foreground">
                      {dateTime(r.at)}
                      {r.status !== "success" ? ` · ${r.status}` : ""}
                    </p>
                  </div>
                  <span
                    className={cn(
                      "shrink-0 text-sm font-bold tabular-nums",
                      r.direction === "in" && "text-emerald-600 dark:text-emerald-400",
                    )}
                  >
                    {r.direction === "in" ? "+" : "−"}
                    {money(r.amountKobo)}
                  </span>
                  <ChevronDown
                    aria-hidden
                    className={cn(
                      "h-4 w-4 shrink-0 text-muted-foreground transition-transform",
                      expanded && "rotate-180",
                    )}
                  />
                </button>
                {expanded && (
                  <div className="animate-in fade-in slide-in-from-top-1 pb-3">
                    <ReceiptBody receipt={r} ctx={ctx} />
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {card.items.length > PAGE && (
        <button
          type="button"
          onClick={() => setAll((a) => !a)}
          className="mt-1 w-full rounded-full py-2 text-xs font-semibold text-primary hover:bg-primary/5"
        >
          {all ? "Show fewer" : `Show all ${card.items.length}`}
        </button>
      )}
    </CardShell>
  );
}
