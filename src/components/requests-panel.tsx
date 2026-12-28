// My requests (28 Dec 2026): the requests I asked for — open, part-paid,
// paid, cancelled, and who paid — and the ones sent to me, with Pay. A code
// or link someone sent can be pasted here too. Paying opens the usual
// approval sheet in the chat (money-requests.ts startPayRequest).
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { HandCoins, Loader2, Share2, Users, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  ActionButton,
  Bar,
  Notice,
  StatusChip,
  dateTime,
  money,
  shareText,
} from "@/components/cards/parts";
import { ApiError } from "@/lib/api";
import { cancelRequest } from "@/lib/api-v2";
import {
  REQUESTS_CHANGED_EVENT,
  groupRequests,
  myRequests,
  openPayRequest,
  parseRequestCode,
  type MyRequest,
  type RequestGroup,
} from "@/lib/money-requests";
import { cn } from "@/lib/utils";

const FIELD =
  "h-12 w-full min-w-0 rounded-lg border border-input bg-card px-3 text-base uppercase outline-none focus:border-primary focus:ring-2 focus:ring-ring/20";

const STATE_LABEL: Record<RequestGroup["state"], string> = {
  open: "open",
  part_paid: "part-paid",
  paid: "paid",
  cancelled: "cancelled",
  expired: "expired",
};

const words = (e: unknown, fallback: string) =>
  e instanceof ApiError && e.message ? e.message : fallback;

export function RequestsPanel({ onAskNella }: { onAskNella?: (text: string) => void }) {
  const [tab, setTab] = useState<"incoming" | "mine">("incoming");
  const [data, setData] = useState<{ mine: MyRequest[]; incoming: MyRequest[] } | null>(null);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState("");
  const [confirming, setConfirming] = useState("");
  const [code, setCode] = useState("");

  const load = useCallback(() => {
    let live = true;
    myRequests()
      .then((d) => {
        if (!live) return;
        setData(d);
        setError("");
        if (!d.incoming.length && d.mine.length) setTab((t) => (t === "incoming" ? "mine" : t));
      })
      .catch((e: unknown) => {
        if (!live) return;
        setData((d) => d ?? { mine: [], incoming: [] });
        setError(words(e, "Your requests could not be loaded right now."));
      });
    return () => {
      live = false;
    };
  }, []);
  useEffect(() => {
    const stop = load();
    const again = () => load();
    window.addEventListener(REQUESTS_CHANGED_EVENT, again);
    return () => {
      stop();
      window.removeEventListener(REQUESTS_CHANGED_EVENT, again);
    };
  }, [load]);

  const payCode = (e: FormEvent) => {
    e.preventDefault();
    const c = parseRequestCode(code);
    if (!c) {
      setNote("Paste the link or type the 8-character code from the request.");
      return;
    }
    setNote("");
    openPayRequest(c);
  };

  const share = async (r: MyRequest) => {
    const text = `Please pay me ${money(r.amountKobo)}${r.note ? ` for ${r.note}` : ""} with Nella:`;
    const result = await shareText(text, "Nella payment request", r.link);
    if (result === "copied") setNote("Link copied.");
    else if (result === "failed") setNote("Couldn’t share — copy the link instead.");
  };

  const cancel = async (r: MyRequest) => {
    setBusy(r.id);
    setNote("");
    try {
      const res = await cancelRequest(r.id);
      setNote(
        res.message || (res.ok ? "Request cancelled." : "That request couldn’t be cancelled."),
      );
      if (res.ok)
        setData((d) =>
          d
            ? { ...d, mine: d.mine.map((x) => (x.id === r.id ? { ...x, status: "cancelled" } : x)) }
            : d,
        );
    } catch (e) {
      setNote(words(e, "That request couldn’t be cancelled."));
    } finally {
      setBusy("");
      setConfirming("");
    }
  };

  if (data === null)
    return (
      <div className="flex h-40 items-center justify-center">
        <Loader2
          className="h-5 w-5 animate-spin text-muted-foreground"
          aria-label="Loading your requests"
        />
      </div>
    );

  const groups = groupRequests(data.mine);
  return (
    <div className="space-y-4">
      <form onSubmit={payCode} className="rounded-2xl border border-border p-3">
        <label htmlFor="pay-request-code" className="text-sm font-semibold">
          Pay a request
        </label>
        <p className="mt-0.5 text-xs text-muted-foreground">
          Paste the link someone sent you, or type its code. Scanning their QR code with your camera
          opens it too.
        </p>
        <div className="mt-2 flex gap-2">
          <input
            id="pay-request-code"
            className={FIELD}
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder="ABCD2345"
            autoCapitalize="characters"
            autoComplete="off"
            spellCheck={false}
            maxLength={120}
          />
          <Button type="submit" className="h-12 shrink-0">
            Open
          </Button>
        </div>
      </form>

      <div
        role="tablist"
        aria-label="Requests"
        className="grid grid-cols-2 gap-1 rounded-full bg-muted p-1"
      >
        {(
          [
            ["incoming", `Sent to me${data.incoming.length ? ` (${data.incoming.length})` : ""}`],
            ["mine", "I asked for"],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            onClick={() => setTab(key)}
            className={cn(
              "tap-44 h-10 rounded-full text-sm font-semibold",
              tab === key ? "bg-background shadow-sm" : "text-muted-foreground",
            )}
          >
            {label}
          </button>
        ))}
      </div>

      {error && <Notice tone="error">{error}</Notice>}

      {tab === "incoming" &&
        (data.incoming.length ? (
          <ul className="divide-y divide-border rounded-2xl border border-border">
            {data.incoming.map((r) => (
              <li key={r.id || r.code} className="flex items-center gap-3 p-3">
                <HandCoins aria-hidden className="h-5 w-5 shrink-0 text-primary" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold">
                    {r.payerName || "A Nella user"} asked for {money(r.amountKobo)}
                  </p>
                  <p className="truncate text-xs text-muted-foreground">
                    {r.note ? `“${r.note}” · ` : ""}
                    {dateTime(r.createdAt)}
                  </p>
                </div>
                <ActionButton variant="primary" onClick={() => openPayRequest(r.code)}>
                  Pay
                </ActionButton>
              </li>
            ))}
          </ul>
        ) : (
          <p className="rounded-2xl border border-border p-4 text-sm text-muted-foreground">
            No one has asked you for money. When a Nella user sends you a request, it shows here.
          </p>
        ))}

      {tab === "mine" &&
        (groups.length ? (
          <ul className="space-y-3">
            {groups.map((g) => {
              const split = g.items.length > 1;
              return (
                <li key={g.key} className="rounded-2xl border border-border p-3">
                  <div className="flex items-start gap-3">
                    {split ? (
                      <Users aria-hidden className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
                    ) : (
                      <HandCoins aria-hidden className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold tabular-nums">
                        {money(g.totalKobo)}
                        {g.note ? (
                          <span className="font-normal text-muted-foreground"> · “{g.note}”</span>
                        ) : null}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {split ? `Split between ${g.items.length} · ` : ""}
                        {dateTime(g.createdAt)}
                      </p>
                    </div>
                    <StatusChip
                      status={g.state === "part_paid" ? "pending" : g.state}
                      label={STATE_LABEL[g.state]}
                    />
                  </div>
                  {split && (
                    <div className="mt-2">
                      <Bar value={g.totalKobo ? g.paidKobo / g.totalKobo : 0} />
                      <p className="mt-1 text-[11px] tabular-nums text-muted-foreground">
                        {money(g.paidKobo)} of {money(g.totalKobo)} paid
                      </p>
                    </div>
                  )}
                  <ul className="mt-2 divide-y divide-border">
                    {g.items.map((r) => (
                      <li key={r.id} className="flex flex-wrap items-center gap-2 py-2 text-xs">
                        <span className="min-w-0 flex-1">
                          {split ? (
                            <span className="font-semibold">
                              {r.payerName || r.payerPhone || "Anyone with the link"} ·{" "}
                            </span>
                          ) : null}
                          {r.status === "paid"
                            ? `Paid${r.paidByName ? ` by ${r.paidByName}` : ""}${r.paidAt ? ` · ${dateTime(r.paidAt)}` : ""}`
                            : r.status === "open"
                              ? `${split ? `${money(r.amountKobo)} · ` : ""}waiting${r.expiresAt ? ` · until ${dateTime(r.expiresAt)}` : ""}`
                              : r.status === "expired"
                                ? "Expired"
                                : "Cancelled"}
                        </span>
                        {r.status === "open" && confirming !== r.id && (
                          <span className="flex shrink-0 gap-1">
                            <ActionButton
                              icon={Share2}
                              onClick={() => void share(r)}
                              label="Share link"
                            >
                              Share
                            </ActionButton>
                            <ActionButton
                              icon={XCircle}
                              variant="ghost"
                              onClick={() => setConfirming(r.id)}
                            >
                              Cancel
                            </ActionButton>
                          </span>
                        )}
                        {r.status === "open" && confirming === r.id && (
                          <span className="flex w-full items-center justify-between gap-2 rounded-xl bg-destructive/5 px-3 py-2">
                            <span>Cancel it? The link stops working.</span>
                            <span className="flex shrink-0 gap-1">
                              <ActionButton
                                variant="danger"
                                busy={busy === r.id}
                                onClick={() => void cancel(r)}
                              >
                                Yes, cancel
                              </ActionButton>
                              <ActionButton variant="ghost" onClick={() => setConfirming("")}>
                                Keep
                              </ActionButton>
                            </span>
                          </span>
                        )}
                      </li>
                    ))}
                  </ul>
                </li>
              );
            })}
          </ul>
        ) : (
          <div className="space-y-3">
            <p className="rounded-2xl border border-border p-4 text-sm text-muted-foreground">
              You haven’t asked anyone for money yet. Ask Nella in the chat, e.g. “request 5,000
              from Ada for the cake” or “split 30k between 3”.
            </p>
            {onAskNella ? (
              <Button
                variant="outline"
                className="h-12 w-full"
                onClick={() => onAskNella("Request money")}
              >
                Ask for money in chat
              </Button>
            ) : null}
          </div>
        ))}

      {note && <p className="text-sm font-semibold text-primary">{note}</p>}
    </div>
  );
}
