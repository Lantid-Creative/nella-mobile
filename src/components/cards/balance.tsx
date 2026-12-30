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
import { balanceEye, useBalanceHidden } from "@/lib/balance-view";

export function BalanceCard({ card, ctx }: { card: BalanceData; ctx: CardContext }) {
  // The same "hide balance" setting as the eye in the chat header: hidden
  // there, a balance asked for in chat is masked here too.
  const [hidden, setHidden] = useBalanceHidden();
  const { copied, copy, toast, showToast } = useCopy();
  const toggle = () => setHidden(!hidden);
  const eye = balanceEye(hidden);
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
          aria-pressed={!hidden}
          aria-label={eye.label}
          className="tap-44 grid h-9 w-9 place-items-center rounded-full text-muted-foreground hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {/* The icon shows the state, as in the header: crossed while hidden. */}
          {eye.icon === "eye-off" ? (
            <EyeOff aria-hidden className="h-4 w-4" />
          ) : (
            <Eye aria-hidden className="h-4 w-4" />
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
          <p className="text-xs text-muted-foreground">{card.accountName}</p>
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
