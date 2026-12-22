import { useState } from "react";
import { ArrowUpRight, Eye, EyeOff, PiggyBank, Share2, Wallet } from "lucide-react";
import type { BalanceCard as BalanceData, CardContext } from "@/lib/cards";
import {
  ActionButton,
  ActionRow,
  CardShell,
  CopyButton,
  Toast,
  money,
  shareText,
  useCopy,
} from "./parts";

// Hidden/shown is remembered for this app session only.
let hiddenPreference = false;

export function BalanceCard({ card, ctx }: { card: BalanceData; ctx: CardContext }) {
  const [hidden, setHidden] = useState(hiddenPreference);
  const { copied, copy, toast, showToast } = useCopy();
  const toggle = () => {
    hiddenPreference = !hidden;
    setHidden(!hidden);
  };
  const masked = "₦ • • • • • •";
  const details = [
    `Account name: ${card.accountName}`,
    `Bank: ${card.bankName}`,
    `Account number: ${card.accountNumber}`,
  ].join("\n");

  const fund = async () => {
    const result = await shareText(details, "My Nella account details");
    if (result === "copied") showToast("Account details copied");
    else if (result === "failed") showToast("Couldn’t share — copy the number instead");
  };

  return (
    <CardShell
      icon={Wallet}
      title="Available balance"
      subtitle={card.bankName}
      right={
        <button
          type="button"
          onClick={toggle}
          aria-pressed={hidden}
          aria-label={hidden ? "Show balance" : "Hide balance"}
          className="tap-44 grid h-9 w-9 place-items-center rounded-full text-muted-foreground hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {hidden ? (
            <Eye aria-hidden className="h-4 w-4" />
          ) : (
            <EyeOff aria-hidden className="h-4 w-4" />
          )}
        </button>
      }
    >
      <p className="break-all text-[28px] font-extrabold leading-tight tracking-tight tabular-nums">
        {hidden ? masked : money(card.balanceKobo)}
      </p>
      {typeof card.savingsKobo === "number" && card.savingsKobo > 0 && (
        <p className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
          <PiggyBank aria-hidden className="h-3.5 w-3.5" />
          {hidden ? "Savings hidden" : `${money(card.savingsKobo)} in savings`}
        </p>
      )}
      <div className="mt-3 flex items-center justify-between gap-2 rounded-xl bg-muted px-3 py-2">
        <div className="min-w-0">
          <p className="text-[11px] text-muted-foreground">{card.accountName}</p>
          <p className="font-mono text-sm font-bold tracking-wider">{card.accountNumber}</p>
        </div>
        <CopyButton
          copied={copied === "acct"}
          label="Copy account number"
          onCopy={() => void copy("acct", card.accountNumber, "Account number copied")}
        />
      </div>
      <Toast message={toast} />
      <ActionRow className="mt-3">
        <ActionButton icon={Share2} variant="primary" onClick={() => void fund()}>
          Fund wallet
        </ActionButton>
        <ActionButton icon={ArrowUpRight} onClick={() => ctx.say("send money")}>
          Send money
        </ActionButton>
        <ActionButton icon={PiggyBank} onClick={() => ctx.say("show my savings")}>
          Savings
        </ActionButton>
      </ActionRow>
    </CardShell>
  );
}
