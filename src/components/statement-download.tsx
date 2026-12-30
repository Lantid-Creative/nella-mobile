// PDF statements in the app (owner, 27 Dec 2026: "there is no way to download
// pdf statements of account... or for virtual debit card"). One picker for
// both: a quick range or two dates, then the PDF goes to the phone's share
// sheet (save to Files, WhatsApp it to the landlord, print).
import { useState } from "react";
import { FileDown, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { shareFile } from "@/components/cards/parts";
import { apiBlob, ApiError } from "@/lib/api";
import { statementPdfPath } from "@/lib/api-v2";

export type StatementKind = "account" | "card";

const pad = (n: number) => String(n).padStart(2, "0");
/** A calendar day in Lagos time, as YYYY-MM-DD. */
export function lagosDay(d: Date): string {
  const t = new Date(d.getTime() + 60 * 60_000);
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
}

/** "2026-12-01" as "1 Dec 2026" for the screen (the PDF request keeps the ISO day). */
export function dayWords(ymd: string): string {
  const [y, m, d] = ymd.split("-").map(Number) as [number, number, number];
  if (!y || !m || !d) return ymd;
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

export type RangeKey = "this_month" | "last_month" | "three_months" | "custom";

/** The dates behind each quick choice, ending today at the latest. */
export function rangeFor(
  key: Exclude<RangeKey, "custom">,
  now = new Date(),
): { from: string; to: string } {
  const today = lagosDay(now);
  const [y, m] = today.split("-").map(Number) as [number, number];
  if (key === "this_month") return { from: `${y}-${pad(m)}-01`, to: today };
  if (key === "last_month") {
    const ly = m === 1 ? y - 1 : y;
    const lm = m === 1 ? 12 : m - 1;
    const last = new Date(Date.UTC(ly, lm, 0)).getUTCDate();
    return { from: `${ly}-${pad(lm)}-01`, to: `${ly}-${pad(lm)}-${pad(last)}` };
  }
  const start = new Date(Date.UTC(y, m - 1, 1));
  start.setUTCMonth(start.getUTCMonth() - 2);
  return { from: `${start.getUTCFullYear()}-${pad(start.getUTCMonth() + 1)}-01`, to: today };
}

export const cardStatementPdfPath = (from: string, to: string) =>
  `/api/mobile/v1/card/statement.pdf?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`;

const CHOICES: [Exclude<RangeKey, "custom">, string][] = [
  ["this_month", "This month"],
  ["last_month", "Last month"],
  ["three_months", "Last 3 months"],
];

export function StatementDownload({ kind = "account" }: { kind?: StatementKind }) {
  const [key, setKey] = useState<RangeKey>("this_month");
  const initial = rangeFor("this_month");
  const [from, setFrom] = useState(initial.from);
  const [to, setTo] = useState(initial.to);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const range = key === "custom" ? { from, to } : rangeFor(key);
  const valid =
    /^\d{4}-\d{2}-\d{2}$/.test(range.from) &&
    /^\d{4}-\d{2}-\d{2}$/.test(range.to) &&
    range.from <= range.to;
  // Why the button is grey, said in words (it used to just go grey).
  const dateProblem = valid
    ? ""
    : range.from && range.to && range.from > range.to
      ? "The From date is after the To date. Pick an earlier From, or a later To."
      : "Pick both dates.";

  const download = async () => {
    if (!valid || busy) return;
    setBusy(true);
    setNote("");
    try {
      const path =
        kind === "card"
          ? cardStatementPdfPath(range.from, range.to)
          : statementPdfPath(range.from, range.to);
      const pdf = await apiBlob(path);
      if (pdf.size < 200) throw new Error("empty");
      const name = `Nella-${kind === "card" ? "card-" : ""}statement-${range.from}-to-${range.to}.pdf`;
      const result = await shareFile(
        pdf,
        name,
        kind === "card" ? "Nella card statement" : "Nella statement",
      );
      if (result === "failed") setNote("Couldn’t save the PDF. Try again.");
    } catch (e: unknown) {
      setNote(
        e instanceof ApiError && e.message
          ? e.message
          : "Couldn’t get that statement right now. Check your connection and try again.",
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <section
      className="space-y-3 rounded-2xl border border-border bg-card p-4"
      aria-label="Download a statement"
    >
      <div>
        <h3 className="text-sm font-bold">
          {kind === "card" ? "Card statement (PDF)" : "Account statement (PDF)"}
        </h3>
        <p className="mt-0.5 text-xs text-muted-foreground">
          Pick the dates, then save or share the PDF.
        </p>
      </div>
      <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Statement dates">
        {[...CHOICES, ["custom", "Pick dates"] as [RangeKey, string]].map(([k, label]) => (
          <Button
            key={k}
            type="button"
            role="radio"
            aria-checked={key === k}
            variant="plain"
            size="none"
            onClick={() => {
              setKey(k);
              setNote("");
            }}
            className={`h-10 rounded-full border px-4 text-xs font-semibold ${key === k ? "border-primary bg-primary text-primary-foreground" : "border-border text-foreground hover:bg-accent"}`}
          >
            {label}
          </Button>
        ))}
      </div>
      {key === "custom" ? (
        // One under the other on a small phone: side by side, a 16px date
        // (16px so iPhone does not zoom in) runs under the calendar icon.
        <div className="grid grid-cols-1 gap-2 min-[380px]:grid-cols-2">
          <label className="block min-w-0 text-xs font-semibold text-muted-foreground">
            From
            <input
              type="date"
              value={from}
              max={to || lagosDay(new Date())}
              onChange={(e) => {
                setFrom(e.target.value);
                setNote("");
              }}
              className="mt-1 block h-11 w-full min-w-0 max-w-full appearance-none rounded-xl border border-border bg-background px-3 text-left text-base text-foreground [&::-webkit-date-and-time-value]:text-left"
            />
          </label>
          <label className="block min-w-0 text-xs font-semibold text-muted-foreground">
            To
            <input
              type="date"
              value={to}
              min={from}
              max={lagosDay(new Date())}
              onChange={(e) => {
                setTo(e.target.value);
                setNote("");
              }}
              className="mt-1 block h-11 w-full min-w-0 max-w-full appearance-none rounded-xl border border-border bg-background px-3 text-left text-base text-foreground [&::-webkit-date-and-time-value]:text-left"
            />
          </label>
        </div>
      ) : (
        <p className="text-xs text-muted-foreground tabular-nums">
          {dayWords(range.from)} – {dayWords(range.to)}
        </p>
      )}
      <Button
        className="h-12 w-full rounded-full font-bold"
        disabled={!valid || busy}
        onClick={() => void download()}
      >
        {busy ? <Loader2 className="animate-spin" /> : <FileDown />}
        {busy ? "Preparing your PDF…" : "Download PDF"}
      </Button>
      {dateProblem && (
        <p role="alert" className="text-xs text-destructive">
          {dateProblem}
        </p>
      )}
      {note && !dateProblem && <p className="text-xs text-destructive">{note}</p>}
    </section>
  );
}
