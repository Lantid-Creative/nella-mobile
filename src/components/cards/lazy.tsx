// The chat cards, loaded on their own. A saved conversation holds no cards
// (chat-store.ts), so nothing here is needed to draw the chat when it opens:
// the code is fetched while the phone is idle and is there before the first
// card arrives. Until it is, a card-sized placeholder holds its place.
import { Suspense, lazy } from "react";
import type { Card, CardContext } from "@/lib/cards";

const load = () => import("./index");
const Cards = lazy(() => load().then((m) => ({ default: m.CardView })));

/** Fetch the cards' code ahead of the first card. */
export function prefetchCards(): void {
  void load().catch(() => undefined);
}

export function LazyCardView({ card, ctx }: { card: Card; ctx: CardContext }) {
  return (
    <Suspense
      fallback={<div aria-hidden className="h-28 w-full animate-pulse rounded-2xl bg-muted/70" />}
    >
      <Cards card={card} ctx={ctx} />
    </Suspense>
  );
}
