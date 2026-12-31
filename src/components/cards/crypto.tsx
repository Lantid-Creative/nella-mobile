// Crypto home: buy, sell, send and receive USDT (28 Dec 2026).
//
// Every number comes from the server (rate, fee, minimum, balance, network
// fee) and every move needs the approval sheet: a buy is approved like a
// transfer (PIN or biometrics within their limits), a sale or a send with the
// PIN only. A quote shows how long it is good for and is never approved after
// it runs out — the customer asks for a fresh one.

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  Bitcoin,
  Loader2,
  QrCode as QrIcon,
  RefreshCw,
  SendHorizontal,
  ShieldAlert,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import type { Quote } from "@/lib/api-v2";
import type { Approval, CardContext, CryptoCard, CryptoHomeAsk } from "@/lib/cards";
import {
  addressNetworkHint,
  appCryptoWords,
  cryptoBuyExecute,
  cryptoBuyQuote,
  cryptoHome,
  cryptoVerifyNin,
  cryptoSellExecute,
  cryptoSellQuote,
  cryptoSendExecute,
  cryptoSendQuote,
  looksLikeBep20,
  parseTokens,
  secondsLeft,
  SEND_CHECK_MS,
  settleCryptoSend,
  shortAddress,
  tokenText,
  type CryptoActivity,
  type CryptoHome,
  type CryptoQuote,
  type CryptoQuoteResult,
} from "@/lib/crypto-api";
import { balanceChanged } from "@/lib/money-requests";
import { cn } from "@/lib/utils";
import {
  ActionButton,
  ActionRow,
  CardShell,
  FIELD,
  Notice,
  Row,
  Sheet,
  SkeletonLines,
  StatusChip,
  approveAndExecute,
  dateTime,
  errorText,
  holdLostMove,
  money,
  parseNaira,
  useLostMoveActive,
  type FlowOutcome,
} from "./parts";

type Mode = "buy" | "sell" | "send";
/** `error`: the quote was refused or is spent; the review offers a fresh one for the same ask. */
type Review = { mode: Mode; quote: CryptoQuote; quotedAt: number; error?: string };

const ACTIVITY_LABEL: Record<CryptoActivity["kind"], string> = {
  buy: "Bought",
  sell: "Sold",
  deposit: "Received",
  send: "Sent out",
};
const ACTIVITY_STATUS: Record<CryptoActivity["status"], { status: string; label: string }> = {
  pending: { status: "pending", label: "In progress" },
  success: { status: "success", label: "Done" },
  failed: { status: "failed", label: "Failed" },
  review: { status: "processing", label: "Being checked" },
};

const naira = (rate: number) => money(Math.round(rate * 100));

/** The shared lock while a lost send is asked about (parts.tsx holdLostMove). */
const SEND_LOCK = "crypto-send";
const SEND_LOCKED_WORDS =
  "Nella is still checking your last send, so this one wasn’t sent. Please wait for that answer first.";

export function CryptoHomeCard({ card, ctx }: { card: CryptoCard; ctx: CardContext }) {
  const [home, setHome] = useState<CryptoHome | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [mode, setMode] = useState<Mode | null>(null);
  const [ask, setAsk] = useState<CryptoHomeAsk>(card.home ?? {});
  const [review, setReview] = useState<Review | null>(null);
  const [busy, setBusy] = useState(false);
  /** The approval sheet is up in place of the review. */
  const [approving, setApproving] = useState(false);
  const [requoting, setRequoting] = useState(false);
  const [note, setNote] = useState("");
  const opened = useRef(false);
  /** The last thing priced, so "Get a new price" asks for the same again. */
  const lastAsk = useRef<{ mode: Mode; run: () => Promise<CryptoQuoteResult> } | null>(null);
  /** The "I've checked the address" tick, kept while the same send is being reviewed. */
  const sendChecked = useRef(false);
  const lastReceive = useRef(0);
  /** The send just approved, kept in memory only: a lost answer is asked about with it. */
  const lastSend = useRef<{ reference: string; approval: Approval } | null>(null);
  /** A send whose answer was lost is being asked about: Send stays locked meanwhile. */
  const [sendChecking, setSendChecking] = useState(false);
  // Every crypto card in the chat keeps Send locked while one asks about a
  // lost send: "my crypto" asked again draws a new card (review3 app-2).
  const sendElsewhere = useLostMoveActive(SEND_LOCK);
  const sendLocked = sendChecking || sendElsewhere;
  const alive = useRef(true);
  useEffect(
    () => () => {
      alive.current = false;
    },
    [],
  );

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await cryptoHome();
      if (!res.ok) {
        setHome(null);
        setError(res.message);
        return null;
      }
      setHome(res);
      return res;
    } catch (e: unknown) {
      setError(errorText(e, "Crypto couldn’t load. Please try again."));
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  // Open what the customer asked for ("buy usdt 20k") once the home is known.
  useEffect(() => {
    void load().then((h) => {
      if (!h || opened.current) return;
      opened.current = true;
      const want = card.home?.action;
      if (want === "receive") receive(h);
      else if (want === "buy" && h.buyOpen && !h.needsVerify) setMode("buy");
      else if (want === "sell" && h.buyOpen && !h.needsVerify) setMode("sell");
      else if (want === "send" && h.sendOpen && !h.needsVerify && !sendElsewhere) setMode("send");
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load]);

  const usdt = home?.holdings.find((h) => h.token === (home.trade?.token ?? "USDT")) ?? null;

  /** Deposits use the existing deposit card: posted into the thread. */
  const receive = (h: CryptoHome | null = home) => {
    if (!h?.depositOpen || !h.pairs.length) {
      setNote("Crypto deposits aren’t available on your account right now.");
      return;
    }
    // Quick repeat taps post one card, not three.
    if (Date.now() - lastReceive.current < 4000) return;
    lastReceive.current = Date.now();
    ctx.post("Pick the coin and network you’re sending from. It arrives in your wallet as naira.", [
      {
        kind: "crypto",
        pairs: h.pairs.map(({ pair, token, network }) => ({ pair, token, network })),
      },
    ]);
  };

  const quoted = (m: Mode, res: CryptoQuoteResult): string | undefined => {
    if (!res.ok) {
      // The one-time NIN check is still to do: the card shows its form.
      if (res.code === "verify_nin" && home) {
        setMode(null);
        setReview(null);
        setHome({ ...home, needsVerify: true, verifyMessage: res.message });
        return undefined;
      }
      return appCryptoWords(res.message);
    }
    setReview({ mode: m, quote: res, quotedAt: Date.now() });
    return undefined;
  };

  /** Price one ask, remembering it: the forms re-fill from it and a new price re-asks it. */
  const askQuote = async (
    m: Mode,
    kept: CryptoHomeAsk,
    run: () => Promise<CryptoQuoteResult>,
  ): Promise<string | undefined> => {
    lastAsk.current = { mode: m, run };
    setAsk(kept);
    return quoted(m, await run());
  };

  /** "Get a new price": the same ask, priced again. Never an empty form. */
  const requote = async () => {
    const last = lastAsk.current;
    if (requoting) return;
    if (!last) {
      setReview(null);
      return;
    }
    setRequoting(true);
    try {
      const message = quoted(last.mode, await last.run());
      if (message) setReview((r) => (r ? { ...r, error: message } : r));
    } catch (e: unknown) {
      const message = errorText(e, "Couldn’t get a new price. Please try again.");
      setReview((r) => (r ? { ...r, error: message } : r));
    } finally {
      setRequoting(false);
    }
  };

  const settle = async (outcome: FlowOutcome, m: Mode, q: CryptoQuote) => {
    // The approval is kept only while a lost answer is asked about.
    if (outcome.state !== "unknown") lastSend.current = null;
    if (outcome.state === "cancelled") return;
    if (outcome.state === "done") {
      if (m === "buy") {
        ctx.post(outcome.message, [
          {
            kind: "receipt",
            receipt: {
              reference: q.reference,
              at: new Date().toISOString(),
              direction: "out",
              amountKobo: q.totalKobo ?? q.amountKobo ?? 0,
              counterparty: `Crypto purchase · about ${tokenText(q.estTokens ?? 0, q.token)}`,
              narration: `${q.token} arrives once our partner receives the naira`,
              status: "pending",
              kind: "transfer",
            },
          },
        ]);
      } else ctx.post(appCryptoWords(outcome.message));
      balanceChanged();
      await load();
      return;
    }
    if (outcome.state === "unknown") {
      // Not confirmed: said in the chat (it stays there) and the holdings and
      // recent activity are read again, so a send shows as "Being checked".
      ctx.post(appCryptoWords(outcome.message));
      const sent = m === "send" ? lastSend.current : null;
      // Not awaited: only Send is locked while it is asked about, not the whole
      // card. Started before the reload, so Send is never live in between.
      if (sent && sent.reference === q.reference) void checkSend(sent);
      balanceChanged();
      await load();
      return;
    }
    setNote(appCryptoWords(outcome.message));
  };

  /**
   * A send can't come back (audit 2, app-card-savings-R1): after a lost answer
   * the SAME reference is asked about until the server says sent or not, and
   * Send stays locked ("Checking…") meanwhile. Never a second send.
   */
  const checkSend = async (sent: { reference: string; approval: Approval }) => {
    setSendChecking(true);
    // The asking runs 2 minutes plus its last request: the lock outlasts it,
    // and lifts on its own if this card goes away mid-check.
    const release = holdLostMove(SEND_LOCK, SEND_CHECK_MS + 60_000);
    try {
      const end = await settleCryptoSend(sent.reference, sent.approval, {
        stopped: () => !alive.current,
      });
      if (!alive.current) return;
      ctx.post(end.message);
      balanceChanged();
      await load();
    } finally {
      lastSend.current = null;
      if (alive.current) {
        setSendChecking(false);
        release();
      }
    }
  };

  const approve = async () => {
    if (!review || busy) return;
    const { mode: m, quote: q, quotedAt } = review;
    if (secondsLeft(quotedAt, q.expiresIn) <= 0) return;
    // A send sheet opened before another card lost its send's answer.
    if (m === "send" && sendLocked) {
      setReview({ ...review, error: SEND_LOCKED_WORDS });
      return;
    }
    const forSheet: Quote = {
      reference: q.reference,
      summary: q.summary,
      ...(m === "buy" && typeof q.totalKobo === "number" ? { totalKobo: q.totalKobo } : {}),
    };
    // The review stays behind the approval sheet: a wrong PIN is asked again
    // there, and Cancel comes back here with the address, amount and tick kept.
    setReview({ mode: m, quote: q, quotedAt });
    setBusy(true);
    setApproving(true);
    setNote("");
    try {
      const outcome = await approveAndExecute({
        ctx,
        quote: forSheet,
        purpose: "transfer",
        title:
          m === "buy" ? `Buy ${q.token}` : m === "sell" ? `Sell ${q.token}` : `Send ${q.token}`,
        execute:
          m === "buy"
            ? cryptoBuyExecute
            : m === "sell"
              ? cryptoSellExecute
              : (reference: string, approval: Approval) => {
                  lastSend.current = { reference, approval };
                  return cryptoSendExecute(reference, approval);
                },
        // Coins leaving a wallet: the PIN, always.
        ...(m === "buy" ? {} : { pinOnly: true }),
        working:
          m === "buy"
            ? `Buying your ${q.token}…`
            : m === "sell"
              ? `Selling your ${q.token}…`
              : `Sending your ${q.token}…`,
        instant: true,
        what: m === "buy" ? "this purchase" : m === "sell" ? "this sale" : "this send",
      });
      if (outcome.state === "cancelled") return;
      if (outcome.state === "failed") {
        // Refused, nothing moved: said on the review, which offers a fresh price for the same details.
        setReview({ mode: m, quote: q, quotedAt, error: appCryptoWords(outcome.message) });
        void load();
        return;
      }
      setMode(null);
      setReview(null);
      setAsk({});
      sendChecked.current = false;
      await settle(outcome, m, q);
    } finally {
      setApproving(false);
      setBusy(false);
    }
  };

  const closeSheet = () => {
    if (busy) return;
    setMode(null);
    setReview(null);
    setAsk({});
    sendChecked.current = false;
    lastAsk.current = null;
  };

  if (loading && !home)
    return (
      <CardShell icon={Bitcoin} title="Crypto" subtitle="Loading…">
        <SkeletonLines lines={3} />
      </CardShell>
    );

  if (!home)
    return (
      <CardShell icon={Bitcoin} title="Crypto">
        <Notice tone="error">{error || "Crypto isn’t available right now."}</Notice>
        <ActionRow className="mt-3">
          <ActionButton icon={RefreshCw} onClick={() => void load()}>
            Try again
          </ActionButton>
        </ActionRow>
      </CardShell>
    );

  const t = home.trade;
  const canTrade = home.buyOpen && !home.needsVerify && !!t;

  return (
    <CardShell
      icon={Bitcoin}
      title="Crypto"
      subtitle={t ? `${t.token} on ${t.networkLabel}` : "Deposits arrive as naira"}
      right={
        <Button
          variant="ghost"
          size="icon"
          className="tap-44 h-9 w-9 rounded-full"
          aria-label="Refresh crypto"
          disabled={loading || busy}
          onClick={() => void load()}
        >
          <RefreshCw className={cn("h-4 w-4", loading && "animate-spin")} />
        </Button>
      }
    >
      {home.buyOpen && (
        <div className="rounded-2xl bg-muted px-3.5 py-3">
          <p className="text-xs text-muted-foreground">You hold</p>
          <p className="mt-0.5 text-2xl font-extrabold tabular-nums">
            {/* A balance that could not be read is not a balance of zero. */}
            {!usdt && home.holdingsError
              ? `— ${t?.token ?? "USDT"}`
              : tokenText(usdt?.amount ?? 0, t?.token ?? "USDT")}
          </p>
          {usdt?.nairaKobo ? (
            <p className="text-xs text-muted-foreground">
              About {money(usdt.nairaKobo)} at today’s sell rate
            </p>
          ) : null}
          {home.holdings
            .filter((h) => h !== usdt)
            .map((h) => (
              <p key={`${h.token}/${h.network}`} className="mt-1 text-xs">
                {tokenText(h.amount, h.token)} · {h.label}
              </p>
            ))}
        </div>
      )}
      {home.holdingsError && (
        <Notice tone="error" className="mt-2">
          {home.holdingsError.replace(/Pull to refresh/i, "Tap the refresh button above")}
        </Notice>
      )}
      {t && (
        <dl className="mt-2">
          {t.buyRate !== null && (
            <Row label="Buy rate">
              about {naira(t.buyRate)} / {t.token}
            </Row>
          )}
          {t.sellRate !== null && (
            <Row label="Sell rate">
              {naira(t.sellRate)} / {t.token}
            </Row>
          )}
        </dl>
      )}
      {home.needsVerify && (
        <NinVerify
          className="mt-2"
          message={home.verifyMessage}
          onVerified={(message) => {
            ctx.post(message);
            void load();
          }}
        />
      )}

      <ActionRow className="mt-3">
        {canTrade && (
          <ActionButton
            icon={ArrowDownLeft}
            variant="primary"
            disabled={busy}
            onClick={() => setMode("buy")}
          >
            Buy
          </ActionButton>
        )}
        {canTrade && (
          <ActionButton icon={ArrowUpRight} disabled={busy} onClick={() => setMode("sell")}>
            Sell
          </ActionButton>
        )}
        {canTrade && home.sendOpen && (
          <ActionButton
            icon={SendHorizontal}
            disabled={busy || sendLocked || !usdt}
            onClick={() => setMode("send")}
          >
            {sendLocked ? "Checking…" : "Send"}
          </ActionButton>
        )}
        {home.depositOpen && (
          <ActionButton icon={QrIcon} disabled={busy} onClick={() => receive()}>
            Receive
          </ActionButton>
        )}
      </ActionRow>

      {busy && (
        <p className="mt-2 flex items-center gap-1.5 text-xs text-muted-foreground">
          <Loader2 aria-hidden className="h-3.5 w-3.5 animate-spin" /> Working on it…
        </p>
      )}
      {sendLocked && !busy && (
        <p className="mt-2 flex items-center gap-1.5 text-xs text-muted-foreground">
          <Loader2 aria-hidden className="h-3.5 w-3.5 animate-spin" /> Checking your last send.
          Please don’t send it again meanwhile.
        </p>
      )}
      {note && (
        <Notice tone="error" className="mt-2">
          {note}
        </Notice>
      )}

      {home.recent.length > 0 && (
        <div className="mt-3 border-t border-border pt-2">
          <p className="text-xs font-semibold text-muted-foreground">Recent crypto activity</p>
          <ul className="mt-1 divide-y divide-border">
            {home.recent.slice(0, 5).map((a) => (
              <li key={`${a.kind}:${a.reference}`} className="flex items-center gap-2 py-2">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold">
                    {ACTIVITY_LABEL[a.kind]}{" "}
                    {a.amount ? tokenText(Number(a.amount), a.token) : a.token}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {a.address ? (
                      <span className="font-mono" title={a.address}>
                        to {shortAddress(a.address)} ·{" "}
                      </span>
                    ) : null}
                    {a.at ? dateTime(a.at) : ""}
                    {a.nairaKobo ? ` · ${money(a.nairaKobo)}` : ""}
                    {a.link ? (
                      <>
                        {" · "}
                        <a
                          href={a.link}
                          target="_blank"
                          rel="noreferrer"
                          className="text-primary underline"
                        >
                          View on BscScan
                        </a>
                      </>
                    ) : null}
                  </p>
                </div>
                <StatusChip
                  plain
                  status={ACTIVITY_STATUS[a.status].status}
                  label={ACTIVITY_STATUS[a.status].label}
                />
              </li>
            ))}
          </ul>
        </div>
      )}

      <Notice className="mt-3">
        <ShieldAlert aria-hidden className="mr-1 inline h-3.5 w-3.5 align-[-2px]" />
        {home.risk}
      </Notice>

      {t && (
        <Sheet
          open={mode !== null}
          onClose={closeSheet}
          locked={busy || requoting}
          covered={approving}
          title={
            review
              ? "Check and approve"
              : mode === "buy"
                ? `Buy ${t.token}`
                : mode === "sell"
                  ? `Sell ${t.token}`
                  : `Send ${t.token}`
          }
          description={
            mode === "send"
              ? `To your own wallet on ${t.networkLabel}`
              : mode === "sell"
                ? "Naira comes into your Nella wallet"
                : `Paid from your Nella wallet`
          }
        >
          {review ? (
            <ReviewStep
              key={review.quote.reference}
              review={review}
              risk={home.risk}
              approving={approving}
              requoting={requoting}
              onApprove={() => void approve()}
              onRequote={() => void requote()}
              onEdit={() => setReview(null)}
            />
          ) : mode === "buy" ? (
            <BuyForm
              home={home}
              ask={ask}
              onQuote={(a) =>
                askQuote(
                  "buy",
                  "amountKobo" in a ? { nairaKobo: a.amountKobo } : { tokens: a.tokens },
                  () => cryptoBuyQuote(a),
                )
              }
            />
          ) : mode === "sell" ? (
            <SellForm
              home={home}
              ask={ask}
              onQuote={(a) =>
                askQuote("sell", "all" in a ? { all: true } : { tokens: a.tokens }, () =>
                  cryptoSellQuote(a),
                )
              }
              onReceive={() => {
                closeSheet();
                receive();
              }}
            />
          ) : mode === "send" ? (
            <SendForm
              home={home}
              ask={ask}
              checked={sendChecked.current}
              onQuote={(a) => {
                sendChecked.current = true;
                return askQuote(
                  "send",
                  { address: a.address, ...("all" in a ? { all: true } : { tokens: a.tokens }) },
                  () => cryptoSendQuote({ ...a, network: t.network }),
                );
              }}
            />
          ) : null}
        </Sheet>
      )}
    </CardShell>
  );
}

// ---------------------------------------------------------------------------
// Steps

function useSubmit(run: () => Promise<string | undefined>) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const message = await run();
      if (message) setError(message);
    } catch (e: unknown) {
      setError(errorText(e, "That didn’t go through. Please try again."));
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, submit, setError };
}

function SubmitButton({
  busy,
  disabled,
  children,
}: {
  busy: boolean;
  disabled?: boolean;
  children: string;
}) {
  return (
    <Button
      type="submit"
      className="h-12 w-full rounded-xl text-sm font-bold"
      disabled={busy || disabled}
    >
      {busy && <Loader2 className="animate-spin" />}
      {busy ? "Getting a quote…" : children}
    </Button>
  );
}

function UnitToggle({
  value,
  onChange,
  token,
}: {
  value: "naira" | "token";
  onChange: (v: "naira" | "token") => void;
  token: string;
}) {
  return (
    <div role="radiogroup" aria-label="Amount in" className="inline-flex rounded-full bg-muted p-1">
      {(["naira", "token"] as const).map((v) => (
        <button
          key={v}
          type="button"
          role="radio"
          aria-checked={value === v}
          onClick={() => onChange(v)}
          className={cn(
            "tap-44 h-9 rounded-full px-3 text-xs font-semibold",
            value === v ? "bg-background shadow-sm" : "text-muted-foreground",
          )}
        >
          {v === "naira" ? "Naira" : token}
        </button>
      ))}
    </div>
  );
}

function BuyForm({
  home,
  ask,
  onQuote,
}: {
  home: CryptoHome;
  ask: CryptoHomeAsk;
  onQuote: (a: { amountKobo: number } | { tokens: number }) => Promise<string | undefined>;
}) {
  const t = home.trade!;
  const [unit, setUnit] = useState<"naira" | "token">(ask.tokens ? "token" : "naira");
  const [text, setText] = useState(
    ask.tokens ? String(ask.tokens) : ask.nairaKobo ? String(Math.round(ask.nairaKobo / 100)) : "",
  );
  const value = unit === "naira" ? parseNaira(text) : parseTokens(text);
  const est =
    value && t.buyRate
      ? unit === "naira"
        ? `≈ ${tokenText(Math.floor((value / t.buyRate) * 100) / 100, t.token)}`
        : `≈ ${money(Math.round(value * t.buyRate * 100))}`
      : "";
  const { busy, error, submit } = useSubmit(async () => {
    if (!value) return "Enter an amount.";
    return onQuote(unit === "naira" ? { amountKobo: Math.round(value * 100) } : { tokens: value });
  });
  return (
    <form onSubmit={(e) => void submit(e)} className="space-y-3">
      <UnitToggle
        value={unit}
        onChange={(next) => {
          if (next === unit) return;
          // 20000 naira must never become 20000 USDT: the number starts again.
          setUnit(next);
          setText("");
        }}
        token={t.token}
      />
      <label className="block">
        <span className="sr-only">Amount</span>
        <div className="flex items-baseline gap-1 rounded-2xl bg-muted px-4 py-4">
          {unit === "naira" && <span className="text-2xl font-bold text-muted-foreground">₦</span>}
          <input
            autoFocus
            inputMode="decimal"
            autoComplete="off"
            placeholder="0"
            value={text}
            onChange={(e) => setText(e.target.value.replace(/[^\d.,]/g, ""))}
            className="w-full min-w-0 bg-transparent text-3xl font-extrabold tabular-nums outline-none"
          />
          {unit === "token" && (
            <span className="text-base font-bold text-muted-foreground">{t.token}</span>
          )}
        </div>
      </label>
      <p className="text-xs text-muted-foreground">
        {est ? `${est} at about ${naira(t.buyRate ?? 0)} per ${t.token}. ` : ""}
        Minimum {tokenText(t.buyMinTokens, t.token)}
        {t.buyMinKobo ? ` (about ${money(t.buyMinKobo)})` : ""}. The exact amount is set when our
        partner receives your naira.
      </p>
      {error && <Notice tone="error">{error}</Notice>}
      <SubmitButton busy={busy} disabled={!value}>
        See the price
      </SubmitButton>
    </form>
  );
}

function SellForm({
  home,
  ask,
  onQuote,
  onReceive,
}: {
  home: CryptoHome;
  ask: CryptoHomeAsk;
  onQuote: (a: { tokens: number } | { all: true }) => Promise<string | undefined>;
  onReceive: () => void;
}) {
  const t = home.trade!;
  const held = home.holdings.find((h) => h.token === t.token)?.amount ?? 0;
  // "Sell all" is a choice, not typed text: a balance with more decimals than
  // the field takes (12.34567891) is still sold whole, by the server's figure.
  const [all, setAll] = useState(!!ask.all);
  const [text, setText] = useState(ask.tokens ? String(ask.tokens) : "");
  const typed = parseTokens(text);
  const value = all ? held : typed;
  const { busy, error, submit } = useSubmit(async () => {
    if (all) return onQuote({ all: true });
    if (!typed) return "Enter how much to sell.";
    return onQuote(Math.abs(typed - held) < 1e-9 ? { all: true } : { tokens: typed });
  });
  if (!held)
    return (
      <div className="space-y-3">
        <Notice>
          You don’t hold any {t.token} with Nella yet. To turn crypto from another wallet into
          naira, get your deposit address: what you send there arrives in your wallet as naira.
        </Notice>
        {home.depositOpen && (
          <Button className="h-12 w-full rounded-xl text-sm font-bold" onClick={onReceive}>
            Get my deposit address
          </Button>
        )}
      </div>
    );
  return (
    <form onSubmit={(e) => void submit(e)} className="space-y-3">
      <div className="flex items-baseline gap-1 rounded-2xl bg-muted px-4 py-4">
        <input
          autoFocus
          aria-label={`Amount of ${t.token} to sell`}
          inputMode="decimal"
          autoComplete="off"
          placeholder={all ? "All" : "0"}
          disabled={all}
          value={all ? "" : text}
          onChange={(e) => setText(e.target.value.replace(/[^\d.,]/g, ""))}
          className="w-full min-w-0 bg-transparent text-3xl font-extrabold tabular-nums outline-none"
        />
        <span className="text-base font-bold text-muted-foreground">{t.token}</span>
      </div>
      <div className="flex items-center justify-between text-xs text-muted-foreground">
        <span>You hold {tokenText(held, t.token)}</span>
        <button
          type="button"
          className="tap-44 -mr-2 min-h-9 rounded-full px-2 font-semibold text-primary"
          onClick={() => setAll((v) => !v)}
        >
          {all ? "Enter an amount" : "Sell all"}
        </button>
      </div>
      <p className="text-xs text-muted-foreground">
        {value && t.sellRate
          ? `≈ ${money(Math.floor(value * t.sellRate) * 100)} at ${naira(t.sellRate)} per ${t.token}. `
          : ""}
        {t.sellMinTokens > 0 ? `Minimum sale ${tokenText(t.sellMinTokens, t.token)}.` : ""}
      </p>
      {!all && typed !== null && typed > held + 1e-9 && (
        <Notice tone="error">That’s more than you hold.</Notice>
      )}
      {!all && text.trim() !== "" && typed === null && (
        <Notice tone="error">Enter an amount with up to 6 decimal places.</Notice>
      )}
      {error && <Notice tone="error">{error}</Notice>}
      <SubmitButton busy={busy} disabled={!all && (!typed || typed > held + 1e-9)}>
        See the price
      </SubmitButton>
    </form>
  );
}

function SendForm({
  home,
  ask,
  checked,
  onQuote,
}: {
  home: CryptoHome;
  ask: CryptoHomeAsk;
  /** The tick was already given for these details (coming back from the review). */
  checked: boolean;
  onQuote: (
    a: { address: string } & ({ tokens: number } | { all: true }),
  ) => Promise<string | undefined>;
}) {
  const t = home.trade!;
  const held = home.holdings.find((h) => h.token === t.token)?.amount ?? 0;
  const [address, setAddress] = useState(ask.address ?? "");
  const [all, setAll] = useState(!!ask.all);
  const [text, setText] = useState(ask.tokens ? String(ask.tokens) : "");
  const [understood, setUnderstood] = useState(checked);
  const value = parseTokens(text);
  const addr = address.trim();
  const other = addr ? addressNetworkHint(addr) : null;
  const shapeOk = looksLikeBep20(addr);
  const { busy, error, submit } = useSubmit(async () => {
    if (!shapeOk) return "Paste a BNB Smart Chain (BEP20) address — it starts with 0x.";
    if (!all && !value) return "Enter how much to send.";
    return onQuote(all ? { address: addr, all: true } : { address: addr, tokens: value! });
  });
  return (
    <form onSubmit={(e) => void submit(e)} className="space-y-3">
      <label className="block text-xs font-semibold">
        Wallet address ({t.networkLabel})
        <input
          className={cn(FIELD, "mt-1 font-mono text-sm")}
          autoComplete="off"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          placeholder="0x…"
          value={address}
          onChange={(e) => {
            setAddress(e.target.value.replace(/\s/g, ""));
            // A different address has not been checked yet.
            setUnderstood(false);
          }}
        />
      </label>
      {other && (
        <Notice tone="error">
          <AlertTriangle aria-hidden className="mr-1 inline h-3.5 w-3.5 align-[-2px]" />
          That looks like a {other} address. Nella sends {t.token} on {t.networkLabel} only — coins
          sent to another network are lost.
        </Notice>
      )}
      {addr && !other && !shapeOk && (
        <Notice tone="error">A BEP20 address starts with 0x and has 42 characters.</Notice>
      )}
      <div className="flex items-baseline gap-1 rounded-2xl bg-muted px-4 py-3">
        <input
          aria-label={`Amount of ${t.token} to send`}
          inputMode="decimal"
          autoComplete="off"
          placeholder={all ? "All" : "0"}
          disabled={all}
          value={all ? "" : text}
          onChange={(e) => setText(e.target.value.replace(/[^\d.,]/g, ""))}
          className="w-full min-w-0 bg-transparent text-2xl font-extrabold tabular-nums outline-none"
        />
        <span className="text-base font-bold text-muted-foreground">{t.token}</span>
      </div>
      <div className="flex items-center justify-between text-xs text-muted-foreground">
        <span>You hold {tokenText(held, t.token)}</span>
        <button
          type="button"
          className="tap-44 -mr-2 min-h-9 rounded-full px-2 font-semibold text-primary"
          onClick={() => setAll((v) => !v)}
        >
          {all ? "Enter an amount" : "Send all"}
        </button>
      </div>
      <Notice>
        Check the wallet accepts {t.token} on {t.networkLabel}. Crypto sent to a wrong address or
        network cannot be recovered. Sending somewhere new? Send a small test first.
      </Notice>
      <label className="flex min-h-11 items-center gap-3 text-xs">
        <input
          type="checkbox"
          className="h-5 w-5 shrink-0"
          checked={understood}
          onChange={(e) => setUnderstood(e.target.checked)}
        />
        I’ve checked the address and that it’s on {t.networkLabel}.
      </label>
      {error && <Notice tone="error">{error}</Notice>}
      <SubmitButton busy={busy} disabled={!understood || !shapeOk || (!all && !value)}>
        Review send
      </SubmitButton>
    </form>
  );
}

function ReviewStep({
  review,
  risk,
  approving,
  requoting,
  onApprove,
  onRequote,
  onEdit,
}: {
  review: Review;
  risk: string;
  /** The approval sheet is opening or up: the button shows it at once. */
  approving: boolean;
  requoting: boolean;
  onApprove: () => void;
  /** The same ask, priced again. */
  onRequote: () => void;
  /** Back to the form, with what was typed. */
  onEdit: () => void;
}) {
  const { quote: q, quotedAt, mode } = review;
  const [left, setLeft] = useState(() => secondsLeft(quotedAt, q.expiresIn));
  useEffect(() => {
    const id = window.setInterval(() => setLeft(secondsLeft(quotedAt, q.expiresIn)), 1000);
    return () => window.clearInterval(id);
  }, [quotedAt, q.expiresIn]);
  // A refused quote is spent, like one that ran out.
  const expired = left <= 0 || !!review.error;
  const send = mode === "send";
  const mm = Math.floor(left / 60);
  const ss = String(left % 60).padStart(2, "0");
  return (
    <div className="space-y-3">
      <dl className="rounded-2xl bg-muted px-3.5 py-2">
        {q.summary.map((l) => (
          <Row key={l.label} label={l.label}>
            <span className={l.label === "To" ? "break-all font-mono text-xs" : undefined}>
              {l.value}
            </span>
          </Row>
        ))}
      </dl>
      <p
        role="timer"
        aria-live="off"
        className={cn(
          "text-center text-xs font-semibold",
          expired ? "text-destructive" : "text-muted-foreground",
        )}
      >
        {review.error
          ? ""
          : expired
            ? send
              ? "This review has expired, so nothing was sent."
              : "This price has expired."
            : send
              ? `Approve within ${mm}:${ss}`
              : `Price held for ${mm}:${ss}`}
      </p>
      {review.error && <Notice tone="error">{review.error}</Notice>}
      {q.note && <p className="text-xs text-muted-foreground">{q.note}</p>}
      {q.duplicateWarn && <Notice>{q.duplicateWarn}</Notice>}
      {q.testSuggestion && <Notice>{q.testSuggestion}</Notice>}
      {q.warning && (
        <Notice tone="error">
          <AlertTriangle aria-hidden className="mr-1 inline h-3.5 w-3.5 align-[-2px]" />
          {q.warning}
        </Notice>
      )}
      {mode === "buy" && <Notice>{q.risk ?? risk}</Notice>}
      {expired ? (
        <Button
          className="h-12 w-full rounded-xl text-sm font-bold"
          disabled={requoting}
          onClick={onRequote}
        >
          {requoting && <Loader2 className="animate-spin" />}
          {requoting ? "Getting a quote…" : send ? "Review it again" : "Get a new price"}
        </Button>
      ) : (
        <Button
          className="h-12 w-full rounded-xl text-sm font-bold"
          disabled={approving}
          aria-busy={approving || undefined}
          onClick={onApprove}
        >
          {approving && <Loader2 className="animate-spin" />}
          {mode === "buy" ? "Approve purchase" : mode === "sell" ? "Approve sale" : "Approve send"}
        </Button>
      )}
      <Button
        type="button"
        variant="ghost"
        className="h-11 w-full rounded-xl text-sm font-semibold text-primary"
        disabled={approving || requoting}
        onClick={onEdit}
      >
        Change the details
      </Button>
      <p className="text-center text-xs text-muted-foreground">
        {mode === "buy" ? "Approve with your PIN or biometrics." : "Approve with your PIN."}
      </p>
    </div>
  );
}

// ---------------------------------------------------------------------------
// The one-time NIN check

/**
 * The one-time crypto NIN check, in the app (never on WhatsApp). The NIN goes
 * to the server once and is not kept on the phone; the field clears after.
 */
export function NinVerify({
  message,
  onVerified,
  className,
}: {
  message?: string | undefined;
  onVerified: (message: string) => void;
  className?: string;
}) {
  const [nin, setNin] = useState("");
  const { busy, error, submit } = useSubmit(async () => {
    if (!/^\d{11}$/.test(nin)) return "A NIN has 11 digits.";
    const res = await cryptoVerifyNin(nin);
    setNin("");
    if (!res.ok) return res.message;
    onVerified(res.message);
    return undefined;
  });
  return (
    <form
      onSubmit={(e) => void submit(e)}
      className={cn("rounded-2xl border border-border p-3", className)}
    >
      <p className="text-xs leading-relaxed text-muted-foreground">
        {message ??
          "Before your first crypto use we need to confirm your NIN, once. It’s a regulatory check."}
      </p>
      <label className="mt-2 block text-xs font-semibold">
        Your NIN (11 digits)
        <input
          className={cn(FIELD, "mt-1 tracking-widest")}
          inputMode="numeric"
          autoComplete="off"
          maxLength={11}
          type="password"
          value={nin}
          onChange={(e) => setNin(e.target.value.replace(/\D/g, "").slice(0, 11))}
        />
      </label>
      {error && (
        <Notice tone="error" className="mt-2">
          {error}
        </Notice>
      )}
      <Button
        type="submit"
        className="mt-2 h-11 w-full rounded-xl text-sm font-bold"
        disabled={busy || nin.length !== 11}
      >
        {busy && <Loader2 className="animate-spin" />}
        {busy ? "Checking…" : "Verify my NIN"}
      </Button>
    </form>
  );
}
