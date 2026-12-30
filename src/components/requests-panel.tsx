// My requests (28 Dec 2026): the requests I asked for — open, part-paid,
// paid, cancelled, and who paid — and the ones sent to me, with Pay. A code
// or link someone sent can be pasted here too. Paying opens the usual
// approval sheet in the chat (money-requests.ts startPayRequest).
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { HandCoins, Loader2, Share2, Users, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { LoadFailed } from "@/components/load-state";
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
import { cancelRequest, declineRequest } from "@/lib/api-v2";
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

export function RequestsPanel({
  onAskNella,
}: {
  onAskNella?: ((text: string) => void) | undefined;
}) {
  const [tab, setTab] = useState<"incoming" | "mine">("incoming");
  const [data, setData] = useState<{ mine: MyRequest[]; incoming: MyRequest[] } | null>(null);
  const [error, setError] = useState("");
  // What the code box says, and what one row says (beside that row, where the
  // tap was: a line at the bottom of a long list is never seen).
  const [note, setNote] = useState("");
  const [rowNote, setRowNote] = useState<{ id: string; text: string; bad: boolean } | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [busy, setBusy] = useState("");
  const [confirming, setConfirming] = useState("");
  const [declining, setDeclining] = useState("");
  const [code, setCode] = useState("");

  const load = useCallback(() => {
    let live = true;
    setRetrying(true);
    myRequests()
      .then((d) => {
        if (!live) return;
        setRetrying(false);
        setLoadFailed(false);
        setData(d);
        setError("");
        if (!d.incoming.length && d.mine.length) setTab((t) => (t === "incoming" ? "mine" : t));
      })
      .catch((e: unknown) => {
        if (!live) return;
        setRetrying(false);
        // A failed load is not "no requests": the lists say so and offer a retry.
        setLoadFailed(true);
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
    if (result === "copied") setRowNote({ id: r.id, text: "Link copied.", bad: false });
    else if (result === "failed")
      setRowNote({ id: r.id, text: "Couldn’t share. Try again.", bad: true });
  };

  const cancel = async (r: MyRequest) => {
    if (busy) return;
    setBusy(r.id);
    setRowNote(null);
    try {
      const res = await cancelRequest(r.id);
      setRowNote({
        id: r.id,
        text:
          res.message || (res.ok ? "Request cancelled." : "That request couldn’t be cancelled."),
        bad: !res.ok,
      });
      if (res.ok)
        setData((d) =>
          d
            ? { ...d, mine: d.mine.map((x) => (x.id === r.id ? { ...x, status: "cancelled" } : x)) }
            : d,
        );
    } catch (e) {
      setRowNote({ id: r.id, text: words(e, "That request couldn’t be cancelled."), bad: true });
    } finally {
      setBusy("");
      setConfirming("");
    }
  };

  // A request sent to me that I turn down (audit 2, app-money-views-10).
  // Nothing is paid and no message is sent; the requester sees "Declined".
  const decline = async (r: MyRequest) => {
    if (busy) return;
    setBusy(r.id);
    setRowNote(null);
    try {
      const res = await declineRequest(r.id);
      if (res.ok)
        setData((d) => (d ? { ...d, incoming: d.incoming.filter((x) => x.id !== r.id) } : d));
      else
        setRowNote({
          id: r.id,
          text: res.message || "That request couldn’t be declined.",
          bad: true,
        });
    } catch (e) {
      setRowNote({ id: r.id, text: words(e, "That request couldn’t be declined."), bad: true });
    } finally {
      setBusy("");
      setDeclining("");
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
        {note && (
          <p role="alert" className="mt-2 text-sm font-semibold text-destructive">
            {note}
          </p>
        )}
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

      {loadFailed ? (
        <LoadFailed
          text={error || "Your requests could not be loaded right now."}
          retrying={retrying}
          onRetry={load}
        />
      ) : error ? (
        <Notice tone="error">{error}</Notice>
      ) : null}

      {tab === "incoming" &&
        (data.incoming.length ? (
          <ul className="divide-y divide-border rounded-2xl border border-border">
            {data.incoming.map((r) => (
              <li key={r.id || r.code} className="flex flex-wrap items-center gap-3 p-3">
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
                {declining === r.id ? (
                  <span className="flex shrink-0 gap-1">
                    <ActionButton variant="ghost" onClick={() => setDeclining("")}>
                      Keep
                    </ActionButton>
                    <ActionButton
                      variant="danger"
                      busy={busy === r.id}
                      onClick={() => void decline(r)}
                      label={`Decline the request from ${r.payerName || "this Nella user"}`}
                    >
                      Decline
                    </ActionButton>
                  </span>
                ) : (
                  <span className="flex shrink-0 gap-1">
                    <ActionButton
                      variant="ghost"
                      onClick={() => {
                        setRowNote(null);
                        setDeclining(r.id);
                      }}
                      label={`Decline the request from ${r.payerName || "this Nella user"}`}
                    >
                      Decline
                    </ActionButton>
                    <ActionButton variant="primary" onClick={() => openPayRequest(r.code)}>
                      Pay
                    </ActionButton>
                  </span>
                )}
                {rowNote?.id === r.id && (
                  <span
                    role={rowNote.bad ? "alert" : "status"}
                    className={cn(
                      "w-full text-xs font-semibold",
                      rowNote.bad ? "text-destructive" : "text-primary",
                    )}
                  >
                    {rowNote.text}
                  </span>
                )}
              </li>
            ))}
          </ul>
        ) : loadFailed ? null : (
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
                      <p className="mt-1 text-xs tabular-nums text-muted-foreground">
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
                                : r.declined
                                  ? "Declined"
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
                              <ActionButton variant="ghost" onClick={() => setConfirming("")}>
                                Keep
                              </ActionButton>
                              <ActionButton
                                variant="danger"
                                busy={busy === r.id}
                                onClick={() => void cancel(r)}
                              >
                                Yes, cancel
                              </ActionButton>
                            </span>
                          </span>
                        )}
                        {rowNote?.id === r.id && (
                          <span
                            role={rowNote.bad ? "alert" : "status"}
                            className={cn(
                              "w-full text-xs font-semibold",
                              rowNote.bad ? "text-destructive" : "text-primary",
                            )}
                          >
                            {rowNote.text}
                          </span>
                        )}
                      </li>
                    ))}
                  </ul>
                </li>
              );
            })}
          </ul>
        ) : loadFailed ? null : (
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
    </div>
  );
}
