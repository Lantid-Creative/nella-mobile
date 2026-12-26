import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CalendarDays,
  ExternalLink,
  HandCoins,
  LayoutDashboard,
  MessageSquare,
  Repeat,
  ShoppingBag,
  ShoppingCart,
  Wallet,
} from "lucide-react";
import {
  biz,
  BusinessSignedOut,
  closeBusiness,
  naira,
  type BizRole,
  type BizSeat,
  type OpenBusiness,
} from "@/lib/business-api";
import { openExternal } from "@/lib/open-external";
import { BUSINESS_TAB_KEY } from "@/lib/notification-route";
import { cn } from "@/lib/utils";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import {
  BizButton,
  BizCard,
  BizEmpty,
  BizError,
  BizLoading,
  BizScreen,
  errorWords,
  whenLagos,
} from "./business-ui";
import { OrdersTab, SellTab } from "./business-sales";
import { BookingsTab, ChatsTab } from "./business-agent";
import { Approvals, MoneyTab, RequestPaymentSheet } from "./business-money";
import { ProductsPanel } from "./business-products";

export type BizTab = "today" | "orders" | "sell" | "money" | "bookings" | "chats";

/** The tab a business notification asked for, read once (push.ts writes it). */
function pushedTab(): BizTab | null {
  try {
    const t = sessionStorage.getItem(BUSINESS_TAB_KEY);
    sessionStorage.removeItem(BUSINESS_TAB_KEY);
    return t ? (t as BizTab) : null;
  } catch {
    return null;
  }
}

/** Which tabs a role sees (the server still checks every call: merchant-roles.ts). */
export function tabsFor(
  role: BizRole,
  features: { bookings?: boolean; agent?: boolean },
  products?: string,
): BizTab[] {
  const tabs: BizTab[] = ["today", "orders"];
  if (role !== "Accountant") tabs.push("sell");
  // The business bank account: not for a sales-agent-only business, not for a cashier.
  if (products !== "agent" && role !== "Cashier") tabs.push("money");
  if (features.bookings || features.agent) tabs.push("bookings");
  if (features.agent && products !== "account" && (role === "Owner" || role === "Manager"))
    tabs.push("chats");
  return tabs;
}

const TAB_LABEL: Record<BizTab, { label: string; icon: typeof LayoutDashboard }> = {
  today: { label: "Today", icon: LayoutDashboard },
  orders: { label: "Orders", icon: ShoppingBag },
  sell: { label: "Sell", icon: ShoppingCart },
  money: { label: "Money", icon: Wallet },
  bookings: { label: "Bookings", icon: CalendarDays },
  chats: { label: "Chats", icon: MessageSquare },
};

export function BusinessWorkspace({
  open,
  others,
  onSwitch,
  onPersonal,
  onSignedOut,
}: {
  open: OpenBusiness;
  others: BizSeat[];
  onSwitch: (businessId: string) => void;
  onPersonal: () => void;
  onSignedOut: () => void;
}) {
  const qc = useQueryClient();
  const [tab, setTab] = useState<BizTab>(() => pushedTab() ?? "today");
  const [menu, setMenu] = useState(false);
  const me = useQuery({ queryKey: ["biz", open.business.id, "me"], queryFn: biz.me, retry: false });

  // A session the server no longer honours goes back to the gate.
  const signedOut = me.error instanceof BusinessSignedOut;
  useEffect(() => {
    if (signedOut) onSignedOut();
  }, [signedOut, onSignedOut]);

  const role = me.data?.role || open.role;
  const tabs = useMemo(
    () => tabsFor(role, me.data?.features || {}, me.data?.products),
    [role, me.data?.features, me.data?.products],
  );
  useEffect(() => {
    if (!tabs.includes(tab)) setTab("today");
  }, [tabs, tab]);

  const leave = async (then: () => void) => {
    setMenu(false);
    await closeBusiness();
    qc.removeQueries({ queryKey: ["biz"] });
    then();
  };

  const nav = (
    <nav
      aria-label="Business"
      className="sticky bottom-0 z-20 grid border-t border-border bg-background/95 pb-[env(safe-area-inset-bottom)] backdrop-blur"
      style={{ gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))` }}
    >
      {tabs.map((t) => {
        const { label, icon: Icon } = TAB_LABEL[t];
        return (
          <button
            key={t}
            type="button"
            aria-current={tab === t ? "page" : undefined}
            onClick={() => setTab(t)}
            className={cn(
              "flex min-h-16 flex-col items-center justify-center gap-1 text-[11px] font-medium",
              tab === t ? "text-primary" : "text-muted-foreground",
            )}
          >
            <Icon className="size-5" />
            {label}
          </button>
        );
      })}
    </nav>
  );

  return (
    <BizScreen
      title={open.business.name}
      subtitle={`Nella for Business · ${role}`}
      onBack={() => void leave(onPersonal)}
      backLabel="Back to personal"
      right={
        <button
          type="button"
          className="h-11 rounded-full px-3 text-sm font-semibold text-primary"
          onClick={() => setMenu(true)}
        >
          More
        </button>
      }
      footer={nav}
    >
      {me.data?.mustChangePassword ? (
        <BizCard className="mb-4">
          <p className="font-semibold">Choose a new password first</p>
          <p className="mt-1 text-sm text-muted-foreground">
            This business still has the temporary password it was given. Change it on the website
            dashboard, then come back.
          </p>
          <BizButton
            className="mt-3"
            variant="outline"
            onClick={() => void openExternal("https://usenella.com/merchant/settings")}
          >
            Open the dashboard
          </BizButton>
        </BizCard>
      ) : null}
      {me.isLoading ? <BizLoading /> : null}
      {me.error && !signedOut ? <BizError text={errorWords(me.error)} /> : null}
      {me.data && !me.data.mustChangePassword ? (
        <>
          {tab === "today" ? (
            <TodayTab
              businessId={open.business.id}
              onOpen={setTab}
              role={role}
              canRequest={me.data.products !== "agent"}
            />
          ) : null}
          {tab === "orders" ? <OrdersTab businessId={open.business.id} role={role} /> : null}
          {tab === "sell" ? <SellOrProducts businessId={open.business.id} role={role} /> : null}
          {tab === "money" ? <MoneyTab businessId={open.business.id} role={role} /> : null}
          {tab === "bookings" ? (
            <BookingsTab
              businessId={open.business.id}
              role={role}
              tickets={!!(me.data.features?.tickets || me.data.features?.agent)}
            />
          ) : null}
          {tab === "chats" ? <ChatsTab businessId={open.business.id} role={role} /> : null}
        </>
      ) : null}

      <Dialog open={menu} onOpenChange={setMenu}>
        <DialogContent className="max-w-sm rounded-2xl">
          <DialogTitle>{open.business.name}</DialogTitle>
          <div className="mt-2 space-y-2">
            <BizButton
              variant="outline"
              onClick={() => void openExternal("https://usenella.com/merchant")}
            >
              <ExternalLink />
              Full dashboard on the website
            </BizButton>
            {others.map((s) => (
              <BizButton
                key={s.businessId}
                variant="outline"
                onClick={() => void leave(() => onSwitch(s.businessId))}
              >
                <Repeat />
                Switch to {s.name}
              </BizButton>
            ))}
            <BizButton variant="ghost" onClick={() => void leave(onPersonal)}>
              Back to my personal account
            </BizButton>
          </div>
        </DialogContent>
      </Dialog>
    </BizScreen>
  );
}

/** Sell at the counter, or look after the products (price, stock, photo, new ones). */
function SellOrProducts({ businessId, role }: { businessId: string; role: BizRole }) {
  const [view, setView] = useState<"sell" | "products">("sell");
  return (
    <div className="space-y-4">
      <div
        role="tablist"
        aria-label="Sell or products"
        className="grid grid-cols-2 rounded-xl bg-muted p-1"
      >
        {(["sell", "products"] as const).map((v) => (
          <button
            key={v}
            type="button"
            role="tab"
            aria-selected={view === v}
            onClick={() => setView(v)}
            className={cn(
              "h-10 rounded-lg text-sm font-semibold",
              view === v ? "bg-background shadow-sm" : "text-muted-foreground",
            )}
          >
            {v === "sell" ? "Sell" : "Products"}
          </button>
        ))}
      </div>
      {view === "sell" ? (
        <SellTab businessId={businessId} />
      ) : (
        <ProductsPanel businessId={businessId} role={role} />
      )}
    </div>
  );
}

function TodayTab({
  businessId,
  onOpen,
  role,
  canRequest,
}: {
  businessId: string;
  onOpen: (t: BizTab) => void;
  role: BizRole;
  canRequest: boolean;
}) {
  const [requesting, setRequesting] = useState(false);
  const q = useQuery({
    queryKey: ["biz", businessId, "overview"],
    queryFn: biz.overview,
    refetchInterval: 60_000,
  });
  const claims = useQuery({
    queryKey: ["biz", businessId, "claims"],
    queryFn: biz.claims,
    retry: false,
  });
  const qc = useQueryClient();
  const decide = useMutation({
    mutationFn: ({ id, received }: { id: string; received: boolean }) =>
      biz.claimDecide(id, received),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["biz", businessId] }),
  });
  if (q.isLoading) return <BizLoading />;
  if (q.error) return <BizError text={errorWords(q.error)} />;
  const o = q.data!;
  const pendingClaims = (claims.data || []).filter((c) => c.status === "PENDING");
  return (
    <div className="space-y-4">
      {role === "Owner" ? <Approvals businessId={businessId} /> : null}
      {canRequest ? (
        <BizButton variant="outline" onClick={() => setRequesting(true)}>
          <HandCoins />
          Request payment
        </BizButton>
      ) : null}
      <RequestPaymentSheet open={requesting} onClose={() => setRequesting(false)} />
      <div className="grid grid-cols-2 gap-3">
        <Stat label="Sales today" value={naira(o.revenueMinor)} />
        <Stat label="Orders today" value={String(o.ordersToday)} />
        <button type="button" onClick={() => onOpen("orders")} className="text-left">
          <Stat
            label="Waiting on you"
            value={String(o.pendingOrders)}
            highlight={o.pendingOrders > 0}
          />
        </button>
        <Stat
          label="Low on stock"
          value={String(o.lowStockCount)}
          highlight={o.lowStockCount > 0}
        />
      </div>

      {pendingClaims.length ? (
        <section className="space-y-2">
          <h2 className="text-sm font-bold">Customers say they paid</h2>
          <p className="text-xs text-muted-foreground">
            Check your bank app, then confirm. Nella tells the customer.
          </p>
          {pendingClaims.map((c) => (
            <BizCard key={c.id} className="space-y-2">
              <div className="flex justify-between gap-2">
                <p className="font-semibold">
                  {c.customerName || "Customer"} · {c.orderCode}
                </p>
                <p className="font-semibold">{naira(c.amountMinor)}</p>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <BizButton
                  className="h-11"
                  busy={decide.isPending}
                  onClick={() => decide.mutate({ id: c.id, received: true })}
                >
                  It’s in
                </BizButton>
                <BizButton
                  className="h-11"
                  variant="outline"
                  disabled={decide.isPending}
                  onClick={() => decide.mutate({ id: c.id, received: false })}
                >
                  Not received
                </BizButton>
              </div>
            </BizCard>
          ))}
          <BizError text={decide.error ? errorWords(decide.error) : null} />
        </section>
      ) : null}

      <section className="space-y-2">
        <h2 className="text-sm font-bold">Latest orders</h2>
        {o.recent.length ? (
          o.recent.slice(0, 5).map((r) => (
            <BizCard key={r.id} className="flex items-center justify-between gap-3 py-3">
              <div className="min-w-0">
                <p className="truncate font-semibold">{r.customer || r.code}</p>
                <p className="text-xs text-muted-foreground">
                  {r.code} · {whenLagos(r.createdAt)} · {r.status.replace(/_/g, " ").toLowerCase()}
                </p>
              </div>
              <p className="shrink-0 font-semibold">{naira(r.totalMinor)}</p>
            </BizCard>
          ))
        ) : (
          <BizEmpty
            title="No orders yet"
            text="Orders from WhatsApp, your shop and the counter show here."
          />
        )}
      </section>

      {o.lowStock.length ? (
        <section className="space-y-2">
          <h2 className="text-sm font-bold">Running low</h2>
          {o.lowStock.slice(0, 5).map((p) => (
            <div key={p.id} className="flex justify-between border-b border-border py-2 text-sm">
              <span>{p.name}</span>
              <span className={cn("font-semibold", p.stock <= 0 ? "text-destructive" : "")}>
                {p.stock} left
              </span>
            </div>
          ))}
        </section>
      ) : null}
    </div>
  );
}

function Stat({ label, value, highlight }: { label: string; value: string; highlight?: boolean }) {
  return (
    <div
      className={cn(
        "rounded-2xl border p-4",
        highlight ? "border-primary/40 bg-primary/5" : "border-border bg-card",
      )}
    >
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-1 text-2xl font-bold">{value}</p>
    </div>
  );
}
