// Nella's chat cards. The thread renders `<CardView card ctx />` for every
// card the server sends; unknown kinds draw nothing.

import type { Card, CardContext } from "@/lib/cards";
import { ActionsCard, FailureCard } from "./actions";
import { BalanceCard } from "./balance";
import { CryptoHomeCard } from "./crypto";
import { CryptoCard, InsightCard, LimitsCard, ReferralCard, SupportCard } from "./help";
import { ReceiptCard, ReceiptsCard } from "./receipt";
import { RequestCard } from "./request";
import { SavingsCard } from "./savings";
import { BudgetsCard, SpendingCard } from "./spending";
import { PayeesCard, ScheduledCard, StatementCard } from "./transfers";
import { CardTransactionsCard, VirtualCardCard } from "./virtual-card";

export function CardView({ card, ctx }: { card: Card; ctx: CardContext }) {
  switch (card.kind) {
    case "balance":
      return <BalanceCard card={card} ctx={ctx} />;
    case "receipt":
      return <ReceiptCard card={card} ctx={ctx} />;
    case "receipts":
      return <ReceiptsCard card={card} ctx={ctx} />;
    case "virtual_card":
      return <VirtualCardCard card={card} ctx={ctx} />;
    case "card_transactions":
      return <CardTransactionsCard card={card} ctx={ctx} />;
    case "savings":
      return <SavingsCard card={card} ctx={ctx} />;
    case "spending":
      return <SpendingCard card={card} ctx={ctx} />;
    case "budgets":
      return <BudgetsCard card={card} ctx={ctx} />;
    case "scheduled":
      return <ScheduledCard card={card} ctx={ctx} />;
    case "statement":
      return <StatementCard card={card} ctx={ctx} />;
    case "payees":
      return <PayeesCard card={card} ctx={ctx} />;
    case "payment_request":
      return <RequestCard card={card} ctx={ctx} />;
    case "referral":
      return <ReferralCard card={card} ctx={ctx} />;
    case "support":
      return <SupportCard card={card} ctx={ctx} />;
    case "crypto":
      return card.home ? (
        <CryptoHomeCard card={card} ctx={ctx} />
      ) : (
        <CryptoCard card={card} ctx={ctx} />
      );
    case "insight":
      return <InsightCard card={card} ctx={ctx} />;
    case "limits":
      return <LimitsCard card={card} ctx={ctx} />;
    case "actions":
      return <ActionsCard card={card} ctx={ctx} />;
    case "failure":
      return <FailureCard card={card} ctx={ctx} />;
    default:
      return null;
  }
}
