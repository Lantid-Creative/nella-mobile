// Tappable next steps and failures (chat review, 29 Dec 2026).
//
// `actions`: what Nella shows instead of a bare "I didn't catch that", and
// the answer to "how do I …" when the answer is a screen. `failure`: what
// went wrong, whether money moved, and one thing to do. Contract:
// docs/app-v2-contract.md; types: src/lib/cards.ts.
//
// A button with `open` goes straight to its screen through the chat
// (ctx.open); when the chat cannot open it, the button sends its text instead,
// marked as a tap so the server never reads it as a rephrase.

import {
  ArrowLeftRight,
  Bell,
  ChevronRight,
  CircleHelp,
  CreditCard,
  Gauge,
  Headset,
  Languages,
  LockKeyhole,
  Mail,
  PiggyBank,
  ReceiptText,
  RotateCcw,
  Smartphone,
  TriangleAlert,
  Wallet,
  Wifi,
  Wrench,
  type LucideIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import type {
  ActionItem,
  ActionsCard as ActionsData,
  CardContext,
  FailureCard as FailureData,
} from "@/lib/cards";
import { cn } from "@/lib/utils";
import { CardShell } from "./parts";

const ICONS: Record<string, LucideIcon> = {
  wallet: Wallet,
  send: ArrowLeftRight,
  phone: Smartphone,
  wifi: Wifi,
  bill: ReceiptText,
  card: CreditCard,
  support: Headset,
  savings: PiggyBank,
  mail: Mail,
  gauge: Gauge,
  lock: LockKeyhole,
  bell: Bell,
  language: Languages,
};

/** Run one action: its screen when the chat can open it, else its text as a tap. */
export function runAction(item: Pick<ActionItem, "say" | "open">, ctx: CardContext): void {
  if (item.open && ctx.open?.(item.open)) return;
  ctx.say(item.say, "card");
}

export function ActionsCard({ card, ctx }: { card: ActionsData; ctx: CardContext }) {
  const guide = card.reason === "guide";
  return (
    <CardShell
      {...(guide ? {} : { icon: CircleHelp })}
      title={card.title || "What would you like to do?"}
    >
      <div
        className={cn("grid gap-2", guide ? "grid-cols-1" : "grid-cols-2")}
        role="group"
        aria-label={card.title || "Things Nella can do"}
      >
        {card.items.map((item, index) => {
          const Icon = (item.icon && ICONS[item.icon]) || ChevronRight;
          // An odd one out at the end spans the row instead of leaving a hole.
          const last = index === card.items.length - 1 && card.items.length % 2 === 1;
          return (
            <Button
              key={`${item.label}-${index}`}
              type="button"
              variant={guide && index === 0 ? "default" : "outline"}
              size="none"
              onClick={() => runAction(item, ctx)}
              className={cn(
                "h-auto min-h-12 justify-start gap-2.5 whitespace-normal rounded-xl px-3 py-2.5 text-left text-sm font-semibold",
                !guide && last && "col-span-2",
              )}
            >
              <Icon aria-hidden />
              <span className="min-w-0 flex-1">
                <span className="block break-words">{item.label}</span>
                {item.hint && (
                  <span className="block text-xs font-normal opacity-80">{item.hint}</span>
                )}
              </span>
              {guide && <ChevronRight aria-hidden className="opacity-70" />}
            </Button>
          );
        })}
      </div>
    </CardShell>
  );
}

const MONEY: Record<FailureData["money"], { text: string; tone: string }> = {
  not_moved: {
    text: "No money left your account.",
    tone: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  },
  refunded: {
    text: "The money is back in your account.",
    tone: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  },
  moved: {
    text: "The money left your account.",
    tone: "bg-amber-500/15 text-amber-700 dark:text-amber-300",
  },
  checking: {
    text: "We are confirming whether money moved. Don’t send it again.",
    tone: "bg-amber-500/15 text-amber-700 dark:text-amber-300",
  },
  // A refund on its way: not "confirming whether money moved" (audit 2, app-bills-6).
  returning: {
    text: "Your money is on its way back to your Nella account. You don’t need to do anything.",
    tone: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  },
};

export function FailureCard({ card, ctx }: { card: FailureData; ctx: CardContext }) {
  // "Don't send it again" is said once: not in the money line when the words already say it.
  const money =
    card.money === "checking" && /send it again/i.test(card.what)
      ? { ...MONEY.checking, text: "We are confirming whether money moved." }
      : MONEY[card.money];
  const action = card.action;
  const openCase = () => {
    if (!ctx.open?.("support")) ctx.say("My support case", "card");
  };
  return (
    <CardShell
      icon={TriangleAlert}
      title={card.title}
      tone={
        card.money === "not_moved" || card.money === "refunded" || card.money === "returning"
          ? "default"
          : "danger"
      }
    >
      <p className="whitespace-pre-wrap break-words text-sm leading-relaxed">{card.what}</p>
      <p
        role="status"
        className={cn(
          "mt-3 rounded-xl px-3 py-2 text-xs font-semibold leading-relaxed",
          money.tone,
        )}
      >
        {money.text}
      </p>
      {card.reference && (
        <p className="mt-2 break-all text-xs text-muted-foreground">Reference {card.reference}</p>
      )}
      {action.kind === "retry" && (
        <Button
          type="button"
          className="mt-3 h-11 w-full rounded-xl font-bold"
          onClick={() => ctx.say(action.say, "card")}
        >
          <RotateCcw aria-hidden />
          {action.label}
        </Button>
      )}
      {action.kind === "open" && (
        <Button
          type="button"
          variant="outline"
          className="mt-3 h-11 w-full rounded-xl font-bold"
          onClick={() => runAction(action, ctx)}
        >
          {action.label}
          <ChevronRight aria-hidden />
        </Button>
      )}
      {action.kind === "fixing" && (
        <div className="mt-3 rounded-xl border border-border px-3 py-2.5">
          <p className="flex items-start gap-2 text-sm font-semibold">
            <Wrench aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
            <span className="min-w-0 break-words">{action.label}</span>
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            You don’t need to try again. We’ll message you here when it’s sorted.
          </p>
          <Button
            type="button"
            variant="ghost"
            className="mt-1 h-11 w-full rounded-xl text-sm font-semibold text-primary"
            onClick={openCase}
          >
            {card.caseRef ? `View case ${card.caseRef}` : "Message the team"}
            <ChevronRight aria-hidden />
          </Button>
        </div>
      )}
    </CardShell>
  );
}
