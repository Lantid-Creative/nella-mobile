// Referrals, support thread, crypto deposits, insights and limits.

import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  ArrowUpRight,
  Bitcoin,
  CheckCheck,
  Clock3,
  Gauge,
  Gift,
  Headset,
  IdCard,
  Lightbulb,
  Loader2,
  RefreshCw,
  SendHorizontal,
  Share2,
  ShieldAlert,
} from "lucide-react";
import { NinVerify } from "./crypto";
import {
  cryptoDeposit,
  isRefusal,
  sendSupportMessage,
  supportThread,
  withdrawReferral,
} from "@/lib/api-v2";
import { withToken } from "@/lib/crypto-api";
import type {
  CardContext,
  CryptoCard as CryptoData,
  InsightCard as InsightData,
  LimitsCard as LimitsData,
  ReferralCard as ReferralData,
  SupportCard as SupportData,
  SupportThread,
} from "@/lib/cards";
import { cn } from "@/lib/utils";
import { balanceChanged } from "@/lib/money-requests";
import { Button } from "@/components/ui/button";
import { UpgradeSheet } from "@/components/upgrade-sheet";
import {
  ActionButton,
  ActionRow,
  Bar,
  CardShell,
  CopyButton,
  Notice,
  QrCode,
  Row,
  StatusChip,
  Toast,
  dateTime,
  errorText,
  money,
  shareText,
  useCopy,
} from "./parts";

// ---------------------------------------------------------------------------
// Referral

export function ReferralCard({ card, ctx }: { card: ReferralData; ctx: CardContext }) {
  const [balance, setBalance] = useState(card.balanceKobo);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // Right after a withdrawal: "Withdrawn ✓", not a bar back at ₦0 (app-profile-email-11).
  const [withdrawn, setWithdrawn] = useState(false);
  const { copied, copy, toast, showToast } = useCopy();
  useEffect(() => setBalance(card.balanceKobo), [card.balanceKobo]);

  const share = async () => {
    const result = await shareText(
      `Bank by chatting with Nella. Use my code ${card.code} when you sign up:`,
      "Join me on Nella",
      card.shareLink,
    );
    if (result === "copied") showToast("Invite copied");
  };

  const withdraw = async () => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const res = await withdrawReferral();
      if (!res.ok) throw new Error(res.message || "That didn’t go through.");
      ctx.post(res.message || `${money(balance)} moved to your wallet.`);
      setBalance(0);
      setWithdrawn(true);
      // The wallet just grew: the header balance is read again.
      ctx.moneyMoved?.();
      balanceChanged();
    } catch (e: unknown) {
      setError(
        e instanceof Error && e.message ? e.message : errorText(e, "That didn’t go through."),
      );
    } finally {
      setBusy(false);
    }
  };

  const toMin = card.minWithdrawKobo > 0 ? Math.min(1, balance / card.minWithdrawKobo) : 1;

  return (
    <CardShell
      icon={Gift}
      title="Invite friends"
      subtitle={`Earn ${money(card.rewardKobo)} for each friend who starts banking`}
    >
      <div className="flex items-center justify-between gap-2 rounded-2xl border border-dashed border-primary/40 bg-primary/5 px-4 py-3">
        <div>
          <p className="text-xs text-muted-foreground">Your code</p>
          <p className="font-mono text-xl font-extrabold tracking-[0.2em]">{card.code}</p>
        </div>
        <CopyButton
          copied={copied === "code"}
          label="Copy referral code"
          onCopy={() => void copy("code", card.code, "Code copied")}
        />
      </div>
      <dl className="mt-3 grid grid-cols-3 gap-2 text-center">
        {(
          [
            ["Invited", String(card.invited)],
            ["Qualified", String(card.qualified)],
            // The withdrawable balance, not the lifetime total: "Earned ₦0"
            // after a withdrawal read as if nothing was ever earned.
            ["To withdraw", money(balance)],
          ] as const
        ).map(([k, v]) => (
          <div key={k} className="rounded-xl bg-muted/70 px-2 py-2">
            <dt className="text-xs text-muted-foreground">{k}</dt>
            <dd className="text-sm font-extrabold tabular-nums">{v}</dd>
          </div>
        ))}
      </dl>
      {withdrawn && balance <= 0 ? (
        <p role="status" className="mt-3 text-sm font-semibold text-primary">
          Withdrawn ✓
        </p>
      ) : null}
      {!(withdrawn && balance <= 0) && balance < card.minWithdrawKobo && (
        <div className="mt-3">
          <Bar value={toMin} />
          <p className="mt-1 text-xs text-muted-foreground">
            {money(card.minWithdrawKobo - balance)} more until you can withdraw
          </p>
        </div>
      )}
      <Toast message={toast} />
      {error && (
        <Notice tone="error" className="mt-2">
          {error}
        </Notice>
      )}
      <ActionRow className="mt-3">
        <ActionButton icon={Share2} variant="primary" onClick={() => void share()}>
          Share invite
        </ActionButton>
        {/* Just withdrawn: no dead "Withdraw ₦0" button beside "Withdrawn ✓". */}
        {!(withdrawn && balance <= 0) && (
          <ActionButton
            icon={ArrowUpRight}
            busy={busy}
            disabled={balance <= 0 || balance < card.minWithdrawKobo}
            onClick={() => void withdraw()}
          >
            Withdraw {money(balance)}
          </ActionButton>
        )}
      </ActionRow>
    </CardShell>
  );
}

// ---------------------------------------------------------------------------
// Support

/**
 * Where a support thread stands, in one line the customer can act on: their
 * message is with the team (and by when a person answers), the team has
 * answered, or it is closed. Null before anything has been sent.
 */
export function supportStanding(
  thread: SupportThread | null,
): { tone: "received" | "replied" | "resolved"; text: string } | null {
  if (!thread || !thread.messages.length) return null;
  if (thread.status === "resolved" || thread.caseStatus === "resolved")
    return { tone: "resolved", text: "Resolved. Reply below to reopen it." };
  if (thread.awaiting === "you" || thread.caseStatus === "waiting_on_you")
    return { tone: "replied", text: "Our team replied. Answer below and they’ll pick it up." };
  if (thread.awaiting === "team")
    return {
      tone: "received",
      text: thread.replyByLabel
        ? `Received. A person will reply by ${thread.replyByLabel}.`
        : "Received. A person will reply here.",
    };
  return null;
}

/** The heading under "Nella support": the case number first, when there is one. */
export function supportSubtitle(thread: SupportThread | null): string {
  if (!thread) return "A person on the Nella team answers here";
  const about = [thread.category, thread.reference].filter(Boolean).join(" · ");
  if (thread.caseRef) return about ? `Case ${thread.caseRef} · ${about}` : `Case ${thread.caseRef}`;
  return about || "Your conversation";
}

/** How often an open thread asks the server for a staff reply while it is on screen. */
const SUPPORT_POLL_MS = 60_000;

export function SupportCard({ card }: { card: SupportData; ctx: CardContext }) {
  const [thread, setThread] = useState<SupportThread | null>(card.thread);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const listRef = useRef<HTMLDivElement>(null);
  useEffect(() => setThread(card.thread), [card.thread]);
  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [thread?.messages.length]);

  const send = async (event: FormEvent) => {
    event.preventDefault();
    const body = text.trim();
    if (!body || sending) return;
    setSending(true);
    setError("");
    try {
      const next = await sendSupportMessage({
        text: body,
        ...(thread?.reference ? { reference: thread.reference } : {}),
        ...(thread?.category ? { category: thread.category } : {}),
      });
      if (next) setThread(next);
      setText("");
    } catch (e: unknown) {
      setError(errorText(e, "Your message didn’t send. Please try again."));
    } finally {
      setSending(false);
    }
  };

  const refresh = async () => {
    setRefreshing(true);
    try {
      setThread(await supportThread());
    } catch (e: unknown) {
      setError(errorText(e, "Couldn’t refresh the conversation."));
    } finally {
      setRefreshing(false);
    }
  };

  // A staff reply shows up without a tap while the open thread is on screen.
  const waitingOnTeam = !!thread && thread.status !== "resolved" && thread.awaiting !== "you";
  useEffect(() => {
    if (!waitingOnTeam) return;
    const timer = window.setInterval(() => {
      if (document.hidden) return;
      void supportThread()
        .then((next) => {
          if (next) setThread(next);
        })
        .catch(() => {
          /* the refresh button says so when asked; a quiet poll stays quiet */
        });
    }, SUPPORT_POLL_MS);
    return () => window.clearInterval(timer);
  }, [waitingOnTeam]);

  const standing = supportStanding(thread);
  // The newest customer message is the one the "received" tick belongs to.
  const lastMine = thread
    ? thread.messages.reduce((at, m, i) => (m.from === "customer" ? i : at), -1)
    : -1;
  const waitingOnYou = thread?.caseStatus === "waiting_on_you" && thread.status !== "resolved";

  return (
    <CardShell
      icon={Headset}
      title="Nella support"
      subtitle={supportSubtitle(thread)}
      right={
        <div className="flex items-center gap-1">
          {thread && (
            <StatusChip
              status={waitingOnYou ? "pending" : thread.status}
              {...(waitingOnYou ? { label: "Your reply" } : {})}
            />
          )}
          <button
            type="button"
            aria-label="Refresh conversation"
            onClick={() => void refresh()}
            className="tap-44 grid h-8 w-8 place-items-center rounded-full text-muted-foreground hover:bg-accent"
          >
            <RefreshCw aria-hidden className={cn("h-3.5 w-3.5", refreshing && "animate-spin")} />
          </button>
        </div>
      }
    >
      {standing && (
        <p
          role="status"
          className={cn(
            "mb-2 flex items-start gap-2 rounded-xl px-3 py-2 text-xs font-semibold leading-relaxed",
            standing.tone === "received" && "bg-primary/10 text-primary",
            standing.tone === "replied" && "bg-amber-500/15 text-amber-700 dark:text-amber-300",
            standing.tone === "resolved" &&
              "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
          )}
        >
          {standing.tone === "received" ? (
            <Clock3 aria-hidden className="mt-px h-3.5 w-3.5 shrink-0" />
          ) : (
            <CheckCheck aria-hidden className="mt-px h-3.5 w-3.5 shrink-0" />
          )}
          <span className="min-w-0">{standing.text}</span>
        </p>
      )}
      {thread && thread.messages.length > 0 ? (
        <div
          ref={listRef}
          className="max-h-72 space-y-2 overflow-y-auto overscroll-contain rounded-xl bg-muted/50 p-2"
          aria-live="polite"
        >
          {thread.messages.map((m, index) => {
            const mine = m.from === "customer";
            const received = mine && index === lastMine && thread.awaiting === "team";
            return (
              <div key={m.id} className={cn("flex", mine ? "justify-end" : "justify-start")}>
                <div
                  className={cn(
                    "max-w-[85%] rounded-2xl px-3 py-2 text-sm leading-snug",
                    mine
                      ? "rounded-br-md bg-primary text-primary-foreground"
                      : "rounded-bl-md bg-card shadow-sm",
                  )}
                >
                  {!mine && (
                    <p className="mb-0.5 text-xs font-bold uppercase tracking-wide text-primary">
                      {m.from === "staff" ? "Nella team" : "Nella"}
                    </p>
                  )}
                  <p className="whitespace-pre-wrap break-words">{m.text}</p>
                  <p
                    className={cn(
                      "mt-0.5 text-right text-xs",
                      mine ? "text-primary-foreground/70" : "text-muted-foreground",
                    )}
                  >
                    {dateTime(m.at)}
                    {received && " · Received"}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <Notice>
          Tell us what happened. Include a reference if you have one — never your PIN or OTP.
        </Notice>
      )}
      <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
        {thread?.hours?.promise ||
          "A person on the Nella team replies here, and you’ll get a notification."}{" "}
        Only our team answers in this conversation.
      </p>
      {error && (
        <Notice tone="error" className="mt-2">
          {error}
        </Notice>
      )}
      <form onSubmit={(e) => void send(e)} className="mt-2 flex items-end gap-2">
        <label className="min-w-0 flex-1">
          <span className="sr-only">Message to support</span>
          <textarea
            rows={1}
            maxLength={1000}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                e.currentTarget.form?.requestSubmit();
              }
            }}
            placeholder={thread ? "Reply…" : "Describe the problem"}
            className="max-h-28 min-h-10 w-full resize-none rounded-2xl border border-input bg-background px-3 py-2 text-base outline-none focus:border-primary focus:ring-2 focus:ring-ring/25"
          />
        </label>
        <Button
          type="submit"
          size="none"
          aria-label="Send message"
          disabled={!text.trim() || sending}
          className="h-11 w-11 shrink-0 rounded-full"
        >
          {sending ? (
            <Loader2 aria-hidden className="animate-spin" />
          ) : (
            <SendHorizontal aria-hidden />
          )}
        </Button>
      </form>
    </CardShell>
  );
}

// ---------------------------------------------------------------------------
// Crypto

export function CryptoCard({ card, ctx }: { card: CryptoData; ctx: CardContext }) {
  const [deposit, setDeposit] = useState(card.deposit ?? null);
  const [needsNin, setNeedsNin] = useState(!!card.needsNin);
  const [loading, setLoading] = useState("");
  const [error, setError] = useState("");
  const { copied, copy, toast } = useCopy();

  const choose = async (pair: string) => {
    setLoading(pair);
    setError("");
    try {
      const res = await cryptoDeposit(pair);
      if (isRefusal(res)) {
        // The one-time NIN check: the form below, in the app.
        if (res.code === "needs_nin" || res.code === "verify_nin") setNeedsNin(true);
        else setError(res.message);
        return;
      }
      setDeposit(res);
    } catch (e: unknown) {
      setError(errorText(e, "That address couldn’t be created."));
    } finally {
      setLoading("");
    }
  };

  if (needsNin)
    return (
      <CardShell icon={Bitcoin} title="Receive crypto" subtitle="One more step first">
        <div className="flex gap-3">
          <IdCard aria-hidden className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
          <p className="text-sm leading-relaxed">
            Crypto deposits need your NIN confirmed once. It’s a regulatory check, and it takes a
            minute. Once it’s done, pick your coin again and deposits arrive as Naira.
          </p>
        </div>
        <NinVerify
          className="mt-3"
          onVerified={(message) => {
            setNeedsNin(false);
            ctx.post(message);
          }}
        />
      </CardShell>
    );

  if (deposit)
    return (
      <CardShell
        icon={Bitcoin}
        title={`Deposit ${deposit.token}`}
        subtitle={`${deposit.network} network`}
      >
        <div className="flex justify-center">
          <QrCode value={deposit.address} label={`${deposit.token} deposit address QR code`} />
        </div>
        <div className="mt-3 flex items-center gap-2 rounded-xl bg-muted px-3 py-2">
          <p className="min-w-0 flex-1 break-all font-mono text-xs">{deposit.address}</p>
          <CopyButton
            copied={copied === "addr"}
            label="Copy address"
            onCopy={() => void copy("addr", deposit.address, "Address copied")}
          />
        </div>
        {deposit.memo && (
          <div className="mt-2 flex items-center gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2">
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold text-amber-800 dark:text-amber-200">
                Memo / tag — required
              </p>
              <p className="break-all font-mono text-xs">{deposit.memo}</p>
            </div>
            <CopyButton
              copied={copied === "memo"}
              label="Copy memo"
              onCopy={() => void copy("memo", deposit.memo ?? "", "Memo copied")}
            />
          </div>
        )}
        <dl className="mt-2">
          {deposit.minimum && (
            <Row label="Minimum">{withToken(deposit.minimum, deposit.token)}</Row>
          )}
          {deposit.rate && <Row label="Rate">{deposit.rate}</Row>}
        </dl>
        <Toast message={toast} />
        <Notice className="mt-2">
          <ShieldAlert aria-hidden className="mr-1 inline h-3.5 w-3.5 align-[-2px]" />
          Only send {deposit.token} on {deposit.network}. Anything else is lost.
        </Notice>
        {card.pairs && card.pairs.length > 1 && (
          <ActionRow className="mt-3">
            <ActionButton variant="ghost" onClick={() => setDeposit(null)}>
              Choose another coin
            </ActionButton>
          </ActionRow>
        )}
      </CardShell>
    );

  return (
    <CardShell icon={Bitcoin} title="Receive crypto" subtitle="Arrives in your wallet as Naira">
      {card.pairs?.length ? (
        <ul className="grid grid-cols-2 gap-2">
          {card.pairs.map((p) => (
            <li key={p.pair}>
              <button
                type="button"
                disabled={!!loading}
                onClick={() => void choose(p.pair)}
                className="flex w-full items-center gap-2 rounded-xl border border-border px-3 py-2.5 text-left hover:bg-accent disabled:opacity-60"
              >
                <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-primary/10 text-xs font-extrabold text-primary">
                  {loading === p.pair ? (
                    <Loader2 aria-hidden className="h-4 w-4 animate-spin" />
                  ) : (
                    p.token.slice(0, 4)
                  )}
                </span>
                <span className="min-w-0">
                  <span className="block truncate text-sm font-semibold">{p.token}</span>
                  <span className="block truncate text-xs text-muted-foreground">{p.network}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <Notice>Crypto deposits aren’t available right now.</Notice>
      )}
      {error && (
        <Notice tone="error" className="mt-2">
          {error}
        </Notice>
      )}
    </CardShell>
  );
}

// ---------------------------------------------------------------------------
// Insight and limits

export function InsightCard({ card, ctx }: { card: InsightData; ctx: CardContext }) {
  return (
    <CardShell icon={Lightbulb} title={card.title}>
      <ul className="space-y-1.5">
        {card.lines.map((line, i) => (
          <li key={i} className="flex gap-2 text-sm leading-snug">
            <span aria-hidden className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-primary" />
            <span>{line}</span>
          </li>
        ))}
      </ul>
      {card.chips && card.chips.length > 0 && (
        <ActionRow className="mt-3">
          {card.chips.map((chip) => (
            <ActionButton key={chip} onClick={() => ctx.say(chip)}>
              {chip}
            </ActionButton>
          ))}
        </ActionRow>
      )}
    </CardShell>
  );
}

export function LimitsCard({ card }: { card: LimitsData; ctx: CardContext }) {
  // "Raise my limit" opens the upgrade screen (28 Dec 2026), never a chat line.
  const [upgrading, setUpgrading] = useState(false);
  return (
    <CardShell icon={Gauge} title="Your limits" subtitle={card.tier}>
      <div className="rounded-xl bg-muted/70 px-3 py-3">
        <p className="text-xs text-muted-foreground">Per transfer</p>
        <p className="text-xl font-extrabold tabular-nums">
          {card.perTransferKobo === null ? "No cap" : money(card.perTransferKobo)}
        </p>
      </div>
      {card.next && (
        <div className="mt-2 rounded-xl border border-border px-3 py-2.5">
          <p className="text-xs font-semibold">
            {card.next.tier}:{" "}
            {card.next.perTransferKobo === null
              ? "any amount per transfer"
              : `up to ${money(card.next.perTransferKobo)} per transfer`}
          </p>
          {card.next.needs.length > 0 && (
            <p className="mt-0.5 text-xs text-muted-foreground">
              Needs: {card.next.needs.join(", ")}
            </p>
          )}
        </div>
      )}
      {card.upgradeHint && <p className="mt-2 text-sm text-muted-foreground">{card.upgradeHint}</p>}
      {card.upgradeHint && (
        <ActionRow className="mt-3">
          <ActionButton variant="primary" onClick={() => setUpgrading(true)}>
            {card.upgradePending ? "See my request" : "Raise my limit"}
          </ActionButton>
        </ActionRow>
      )}
      {upgrading && <UpgradeSheet onClose={() => setUpgrading(false)} />}
    </CardShell>
  );
}
