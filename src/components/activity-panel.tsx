// Activity & receipts (28 Dec 2026): the customer's own history, searchable in
// their own words (the server reads "Tunde last week", "DSTV in November"),
// filtered to money in or out, loading further back as they scroll. Tapping a
// payment opens its detail — who, reference, status, the receipt — and a sent
// transfer can be repeated (a fresh draft: new review, new quote, new PIN).
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  CircleHelp,
  Copy,
  Check,
  ReceiptText,
  RotateCcw,
  Search,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { StatusChip } from "@/components/cards/parts";
import { ReceiptImage } from "@/components/chat/receipt-image";
import { ReceiptPdfButton } from "@/components/receipt-pdf-button";
import { ReceiptEmailButton } from "@/components/receipt-email-button";
import { Empty, RowsSkeleton, TryAgain } from "@/components/load-state";
import { useBackHandler } from "@/hooks/use-back-handler";
import {
  ApiError,
  history as fetchHistory,
  receipt as fetchReceipt,
  type ReceiptPreview as ApiReceipt,
  type Transaction,
} from "@/lib/api";
import type { PaymentDraft } from "@/lib/app-provisions";
import { receiptFacts, repeatDraft, statusChip } from "@/lib/activity";
import { naira } from "@/lib/chat-store";

const PAGE_SIZE = 30;
/** Typing pauses this long before the search is sent. */
export const SEARCH_DEBOUNCE_MS = 350;

type Direction = "all" | "in" | "out";
const FILTERS: { key: Direction; label: string }[] = [
  { key: "all", label: "All" },
  { key: "in", label: "Money in" },
  { key: "out", label: "Money out" },
];

const errorText = (error: unknown, fallback: string) =>
  error instanceof ApiError ? error.message : fallback;

/** Rows of one direction; "all" keeps everything. */
export function filterDirection(rows: readonly Transaction[], direction: Direction): Transaction[] {
  if (direction === "all") return [...rows];
  const want = direction === "in" ? "credit" : "debit";
  return rows.filter((t) => t.type === want);
}

/** A later page added to the list, without repeating a row already shown. */
export function appendPage(shown: readonly Transaction[], more: readonly Transaction[]) {
  const seen = new Set(shown.map((t) => t.id));
  return [...shown, ...more.filter((t) => !seen.has(t.id))];
}

export function ActivityPanel({
  onReport,
  onRepeat,
  onAsk,
}: {
  onReport: (reference: string) => void;
  /** "Repeat this payment": start a transfer with these details filled in. */
  onRepeat?: ((draft: PaymentDraft) => void) | undefined;
  /** Say this to Nella in the chat (a repeat the receipt cannot fill in itself). */
  onAsk?: ((text: string) => void) | undefined;
}) {
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [direction, setDirection] = useState<Direction>("all");
  const [rows, setRows] = useState<Transaction[] | null>(null);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [error, setError] = useState("");
  const [moreError, setMoreError] = useState("");
  const [loadingMore, setLoadingMore] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [opened, setOpened] = useState<Transaction | null>(null);
  const [receipt, setReceipt] = useState<ApiReceipt | null>(null);
  const [receiptError, setReceiptError] = useState("");
  // Which row the receipt error belongs to: it is shown under that row.
  const [receiptErrorRef, setReceiptErrorRef] = useState("");
  const [loadingRef, setLoadingRef] = useState("");
  const [copied, setCopied] = useState(false);
  const topRef = useRef<HTMLDivElement>(null);
  const moreRef = useRef<HTMLDivElement>(null);
  // Bumped by every new search: a slow older answer never overwrites a newer one.
  const run = useRef(0);
  // Android back from a receipt returns to the list, like the "All activity" button.
  useBackHandler(receipt !== null, () => setReceipt(null));

  useEffect(() => {
    const timer = setTimeout(() => setQuery(search.trim()), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    const mine = ++run.current;
    setRows(null);
    setError("");
    setMoreError("");
    setPage(1);
    fetchHistory(1, PAGE_SIZE, query)
      .then((result) => {
        if (mine !== run.current) return;
        setRows(result.transactions);
        setTotalPages(result.totalPages);
      })
      .catch((e: unknown) => {
        if (mine === run.current)
          setError(errorText(e, "Your activity could not be loaded right now."));
      });
  }, [query, attempt]);

  const hasMore = rows !== null && page < totalPages;
  const loadMore = useCallback(() => {
    if (loadingMore || rows === null || page >= totalPages) return;
    const mine = run.current;
    setLoadingMore(true);
    setMoreError("");
    fetchHistory(page + 1, PAGE_SIZE, query)
      .then((result) => {
        if (mine !== run.current) return;
        setRows((shown) => appendPage(shown ?? [], result.transactions));
        setPage(page + 1);
        setTotalPages(result.totalPages);
      })
      .catch((e: unknown) => {
        if (mine === run.current) setMoreError(errorText(e, "Couldn’t load more right now."));
      })
      .finally(() => setLoadingMore(false));
  }, [loadingMore, rows, page, totalPages, query]);

  // Scrolling near the end loads the next page; the button below does the same.
  useEffect(() => {
    const marker = moreRef.current;
    if (!marker || !hasMore || moreError || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) loadMore();
      },
      { rootMargin: "200px" },
    );
    observer.observe(marker);
    return () => observer.disconnect();
  }, [hasMore, moreError, loadMore]);

  const open = async (t: Transaction) => {
    if (loadingRef) return;
    setLoadingRef(t.reference);
    setReceiptError("");
    setReceiptErrorRef("");
    try {
      setReceipt(await fetchReceipt(t.reference));
      setOpened(t);
      requestAnimationFrame(() => topRef.current?.scrollIntoView({ block: "start" }));
    } catch (e: unknown) {
      setReceiptError(errorText(e, "That receipt could not be loaded."));
      setReceiptErrorRef(t.id);
    } finally {
      setLoadingRef("");
    }
  };

  if (receipt) {
    const type = opened?.type ?? "debit";
    const facts = receiptFacts(receipt, type);
    const reference = opened?.reference || facts.reference;
    const chip = statusChip(opened?.status ?? facts.status);
    const again = type === "debit" ? repeatDraft(receipt) : null;
    const canAskAgain = type === "debit" && !again && !facts.service && !!facts.counterparty;
    const copy = async () => {
      try {
        await navigator.clipboard.writeText(reference);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      } catch {
        setCopied(false);
      }
    };
    return (
      <div ref={topRef} className="space-y-4">
        <Button
          variant="ghost"
          className="h-11 px-0 text-sm font-semibold"
          onClick={() => setReceipt(null)}
        >
          <ArrowLeft />
          All activity
        </Button>
        <div className="rounded-xl border border-border bg-card p-4">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs font-semibold text-muted-foreground">
                {type === "credit" ? "From" : "To"}
              </p>
              <p className="mt-0.5 break-words text-base font-bold">
                {facts.counterparty || opened?.description || receipt.title}
              </p>
              {(facts.bank || facts.service) && (
                <p className="mt-0.5 break-words text-xs text-muted-foreground">
                  {[facts.service, facts.bank].filter(Boolean).join(" · ")}
                </p>
              )}
            </div>
            <p
              className={`shrink-0 text-right text-lg font-extrabold tabular-nums ${type === "credit" ? "text-primary" : ""}`}
            >
              {type === "credit" ? "+" : "−"}
              {naira(receipt.amount)}
            </p>
          </div>
          <dl className="mt-3 space-y-2 border-t border-border pt-3 text-sm">
            <div className="flex items-center justify-between gap-3">
              <dt className="text-muted-foreground">Status</dt>
              <dd className="flex items-center gap-2 font-semibold">
                {chip ? <StatusChip status={chip.tone} label={chip.label} /> : null}
                {!chip && (facts.status || "Completed")}
              </dd>
            </div>
            {facts.date && (
              <div className="flex justify-between gap-3">
                <dt className="shrink-0 text-muted-foreground">Date</dt>
                <dd className="min-w-0 text-right font-semibold">{facts.date}</dd>
              </div>
            )}
            <div className="flex items-center justify-between gap-3">
              <dt className="shrink-0 text-muted-foreground">Reference</dt>
              <dd className="flex min-w-0 items-center gap-1 font-semibold">
                <span className="min-w-0 break-all text-right">{reference}</span>
                <Button
                  variant="ghost"
                  size="icon"
                  className="-my-1 h-11 w-11 shrink-0 rounded-full"
                  aria-label="Copy reference"
                  onClick={() => void copy()}
                >
                  {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                </Button>
              </dd>
            </div>
          </dl>
        </div>
        {again && onRepeat && (
          <Button className="h-12 w-full" onClick={() => onRepeat(again)}>
            <RotateCcw />
            Repeat this payment
          </Button>
        )}
        {canAskAgain && onAsk && (
          <Button
            className="h-12 w-full"
            onClick={() => onAsk(`Send ${naira(receipt.amount)} to ${facts.counterparty}`)}
          >
            <RotateCcw />
            Repeat this payment
          </Button>
        )}
        {/* The same receipt picture as WhatsApp, with Share; the details
            stand in while it loads or if the picture cannot be made. */}
        <ReceiptImage
          reference={reference}
          fallback={
            <div className="rounded-xl border border-border bg-card p-4">
              <p className="text-xs font-bold text-muted-foreground">RECEIPT</p>
              <p className="mt-1 break-words text-sm font-semibold">{receipt.title}</p>
              <p className="mt-1 text-2xl font-extrabold tabular-nums">{naira(receipt.amount)}</p>
              <dl className="mt-4 space-y-2.5 text-sm">
                {receipt.rows.map(([key, value]) => (
                  <div key={key} className="flex justify-between gap-3">
                    <dt className="shrink-0 text-muted-foreground">{key}</dt>
                    <dd className="min-w-0 break-all text-right font-semibold">{value}</dd>
                  </div>
                ))}
              </dl>
            </div>
          }
        />
        <ReceiptPdfButton reference={reference} />
        <ReceiptEmailButton reference={reference} />
        <Button variant="outline" className="h-12 w-full" onClick={() => onReport(reference)}>
          <CircleHelp />
          Report a problem with this payment
        </Button>
      </div>
    );
  }

  const shown = rows ? filterDirection(rows, direction) : [];
  return (
    <div ref={topRef} className="space-y-3">
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <input
          type="search"
          inputMode="search"
          enterKeyHint="search"
          autoComplete="off"
          aria-label="Search your activity"
          placeholder="Search a name, amount or bill"
          value={search}
          maxLength={200}
          onChange={(e) => setSearch(e.target.value)}
          className="h-12 w-full min-w-0 rounded-full border border-input bg-card pl-9 pr-11 text-base outline-none focus:border-primary focus:ring-2 focus:ring-ring/20 [&::-webkit-search-cancel-button]:hidden"
        />
        {search && (
          <Button
            variant="ghost"
            size="icon"
            aria-label="Clear search"
            className="absolute right-0.5 top-1/2 h-11 w-11 -translate-y-1/2 rounded-full"
            onClick={() => setSearch("")}
          >
            <X className="h-4 w-4" />
          </Button>
        )}
      </div>
      <div
        className="grid grid-cols-3 gap-1 rounded-full bg-muted p-1"
        role="radiogroup"
        aria-label="Show"
      >
        {FILTERS.map((f) => (
          <button
            key={f.key}
            type="button"
            role="radio"
            aria-checked={direction === f.key}
            onClick={() => setDirection(f.key)}
            className={`tap-44 h-10 rounded-full text-sm font-semibold ${direction === f.key ? "bg-background shadow-sm" : "text-muted-foreground"}`}
          >
            {f.label}
          </button>
        ))}
      </div>
      {error ? (
        <Empty
          icon={ReceiptText}
          title="Activity unavailable"
          text={error}
          onRetry={() => setAttempt((n) => n + 1)}
        />
      ) : rows === null ? (
        <RowsSkeleton label="Loading your activity" />
      ) : !shown.length && !hasMore ? (
        <Empty
          icon={ReceiptText}
          title={query || direction !== "all" ? "Nothing matches" : "No payments yet"}
          text={
            query
              ? "Try a name, an amount or a month — like “Tunde”, “5000” or “DSTV November”."
              : direction !== "all"
                ? "No payments of that kind yet."
                : "Anything you send or receive with Nella will show up here with its receipt."
          }
        />
      ) : (
        <div className="divide-y divide-border">
          {shown.map((t) => {
            const chip = statusChip(t.status);
            return (
              <div key={t.id}>
                <Button
                  variant="plain"
                  size="none"
                  className="flex min-h-14 w-full items-center justify-between gap-3 rounded-none py-3 text-left"
                  aria-busy={loadingRef === t.reference || undefined}
                  onClick={() => void open(t)}
                >
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-semibold">{t.description}</span>
                    <span className="mt-0.5 block truncate text-xs text-muted-foreground">
                      {new Date(t.createdAt).toLocaleDateString([], {
                        day: "numeric",
                        month: "short",
                        year: "numeric",
                      })}{" "}
                      · {t.reference}
                    </span>
                  </span>
                  <span className="flex shrink-0 flex-col items-end gap-0.5 text-right">
                    <span
                      className={`block text-sm font-bold tabular-nums ${t.type === "credit" ? "text-primary" : ""}`}
                    >
                      {t.type === "credit" ? "+" : "−"}
                      {naira(t.amountMinor / 100)}
                    </span>
                    {loadingRef === t.reference ? (
                      <span className="text-xs text-muted-foreground">Opening…</span>
                    ) : chip ? (
                      <StatusChip status={chip.tone} label={chip.label} />
                    ) : (
                      <span className="text-xs text-muted-foreground">Details</span>
                    )}
                  </span>
                </Button>
                {receiptError && receiptErrorRef === t.id ? (
                  <p role="alert" className="pb-3 text-sm text-destructive">
                    {receiptError} Tap the payment to try again.
                  </p>
                ) : null}
              </div>
            );
          })}
        </div>
      )}
      {hasMore && !error && (
        <div ref={moreRef} className="flex flex-col items-center gap-2 pb-2 pt-1">
          {moreError && <p className="text-sm text-destructive">{moreError}</p>}
          {moreError ? (
            <TryAgain onRetry={loadMore} busy={loadingMore} />
          ) : (
            <Button
              variant="outline"
              className="h-11 rounded-full px-5"
              disabled={loadingMore}
              onClick={loadMore}
            >
              {loadingMore ? "Loading…" : "Load more"}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
