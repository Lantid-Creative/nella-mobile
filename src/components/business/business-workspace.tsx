import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CalendarDays,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  HandCoins,
  Landmark,
  LayoutDashboard,
  MessageSquare,
  Phone,
  Repeat,
  ShoppingBag,
  ShoppingCart,
  Sparkles,
  Wallet,
} from "lucide-react";
import { biz, BusinessSignedOut, naira, type BizRole, type OpenBusiness } from "@/lib/business-api";
import type { SwitcherView } from "@/components/account-switcher";
import { openExternal } from "@/lib/open-external";
import { APP_RESUME_EVENT } from "@/lib/native";
import { BUSINESS_TAB_KEY } from "@/lib/notification-route";
import { useBackHandler } from "@/hooks/use-back-handler";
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
import { orderStatusWords, OrdersTab, SellTab } from "./business-sales";
import { BookingsTab, ChatsTab } from "./business-agent";
import { Approvals, LinkedOwnerContext, MoneyTab, RequestPaymentSheet } from "./business-money";
import { ProductsPanel } from "./business-products";
import { BankAccountPrompt, BusinessBankScreen } from "./business-bank";
import { AgentSetupNudge, AgentSetupScreen } from "./business-agent-setup";
import { BusinessToolScreen, ToolButtons, ToolsGrid } from "./business-tools";
import { toolsFor, type BizTool } from "@/lib/business-tools";

export type BizTab = "today" | "orders" | "sell" | "money" | "bookings" | "chats";
/** A full screen over the tabs: the business bank account, the sales agent's setup. */
export type BizPage = "bank" | "agent";

/** What the owner can set up from the More menu (the server checks every call). */
export function setupPagesFor(
  role: BizRole,
  features: { agent?: boolean },
  products?: string,
): BizPage[] {
  if (role !== "Owner") return [];
  const pages: BizPage[] = [];
  if (products !== "agent") pages.push("bank");
  if (features.agent) pages.push("agent");
  return pages;
}

/** The business's own details (sessionMe): one more try, never for a signed-out session. */
export const meRetry = (failures: number, e: unknown): boolean =>
  !(e instanceof BusinessSignedOut) && failures < 1;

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

type WorkspaceProps = Parameters<typeof Workspace>[0];

/** The business side: tabs, setup pages and tools, for one open business. */
export function BusinessWorkspace(props: WorkspaceProps) {
  return (
    <LinkedOwnerContext.Provider value={props.linkedOwner ?? null}>
      <Workspace {...props} />
    </LinkedOwnerContext.Provider>
  );
}

function Workspace({
  open,
  onSwitcher,
  onPersonal,
  onSignedOut,
  menuExtra,
  initialPage,
  onOpenPersonal,
  linkedOwner = null,
}: {
  open: OpenBusiness;
  /** The owner number when this is a linked business's Owner seat (business-gate.tsx linkedOwnerPhone). */
  linkedOwner?: string | null;
  /** The account switcher (Personal, other businesses, add a number). */
  onSwitcher: (view?: SwitcherView) => void;
  /** Back to the personal side; absent for a business-only sign-in. */
  onPersonal?: (() => void) | undefined;
  onSignedOut: () => void;
  /** More actions for the menu (a business-only sign-in: security, help, log out). */
  menuExtra?: (close: () => void) => ReactNode;
  /** Open on this screen (back from opening a personal account, or the connect page). */
  initialPage?: BizPage | null;
  /** A business-only sign-in: open a personal account (the bank account needs one). */
  onOpenPersonal?: (() => void) | undefined;
}) {
  const [tab, setTabState] = useState<BizTab>(() => pushedTab() ?? "today");
  const [page, setPage] = useState<BizPage | null>(initialPage ?? null);
  useBackHandler(page !== null, () => setPage(null));
  // Payroll, expenses, refunds, reports, invoices (business-tools.tsx): a full screen too.
  const [tool, setTool] = useState<BizTool | null>(null);
  useBackHandler(tool !== null, () => setTool(null));
  // A new tab opens at its top, not wherever the last one was scrolled to.
  const setTab = (t: BizTab) => {
    setTabState(t);
    window.scrollTo({ top: 0 });
  };
  const [menu, setMenu] = useState(false);
  const [sellView, setSellView] = useState<"sell" | "products">("sell");
  const me = useQuery({
    queryKey: ["biz", open.business.id, "me"],
    queryFn: biz.me,
    // One more try for a bad network moment (audit 2, app-business-6); a
    // session the server no longer honours goes straight back to the gate.
    retry: meRetry,
  });
  // Back from the background with no business loaded: ask again.
  const meFailed = !!me.error && !me.data;
  useEffect(() => {
    if (!meFailed) return;
    const again = () => void me.refetch();
    window.addEventListener(APP_RESUME_EVENT, again);
    return () => window.removeEventListener(APP_RESUME_EVENT, again);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [meFailed]);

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
    if (!tabs.includes(tab)) setTabState("today");
  }, [tabs, tab]);
  const pages = useMemo(
    () => setupPagesFor(role, me.data?.features || {}, me.data?.products),
    [role, me.data?.features, me.data?.products],
  );
  const tools = useMemo(() => toolsFor(role, me.data?.products), [role, me.data?.products]);
  const openTool = (t: BizTool) => {
    setMenu(false);
    setTool(t);
    window.scrollTo({ top: 0 });
  };
  const openPage = (p: BizPage) => {
    setMenu(false);
    setPage(p);
    window.scrollTo({ top: 0 });
  };
  const closePage = () => {
    setPage(null);
    window.scrollTo({ top: 0 });
  };

  // Going to the personal side keeps this business open on the phone, so
  // coming back is instant (sign-out closes it).
  const leave = (then: () => void) => {
    setMenu(false);
    then();
  };

  const nav = (
    <nav
      aria-label="Business"
      className="biz-tabbar sticky bottom-0 z-20 grid border-t border-border bg-background/95 pb-[env(safe-area-inset-bottom)] backdrop-blur"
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
              "flex min-h-16 flex-col items-center justify-center gap-1 text-xs font-medium",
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

  if (page === "bank" && !signedOut) {
    return (
      <BusinessBankScreen
        businessId={open.business.id}
        businessName={open.business.name}
        onBack={closePage}
        onOpenPersonal={onOpenPersonal}
      />
    );
  }
  if (page === "agent" && !signedOut) {
    return (
      <AgentSetupScreen
        businessId={open.business.id}
        businessName={open.business.name}
        onBack={closePage}
      />
    );
  }

  if (tool && !signedOut && me.data && !me.data.mustChangePassword) {
    return (
      <BusinessToolScreen
        tool={tool}
        businessId={open.business.id}
        businessName={open.business.name}
        role={role}
        onBack={() => {
          setTool(null);
          window.scrollTo({ top: 0 });
        }}
      />
    );
  }

  return (
    <BizScreen
      title={open.business.name}
      subtitle={`Nella for Business · ${role}`}
      {...(onPersonal ? { onBack: () => leave(onPersonal) } : {})}
      backLabel="Back to personal"
      center={
        <button
          type="button"
          onClick={() => onSwitcher()}
          aria-label={`${open.business.name}, ${role}. Switch account`}
          className="mx-auto flex min-h-11 min-w-0 max-w-full items-center gap-1 rounded-full px-3 hover:bg-accent"
        >
          <span className="min-w-0 text-center">
            <span className="block truncate text-base font-bold leading-tight">
              {open.business.name}
            </span>
            <span className="block truncate text-xs text-muted-foreground">{role} · Switch</span>
          </span>
          <ChevronDown aria-hidden className="size-4 shrink-0 text-muted-foreground" />
        </button>
      }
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
      {me.error && !signedOut && !me.data ? (
        <BizError
          text={errorWords(me.error)}
          onRetry={() => void me.refetch()}
          retrying={me.isFetching}
        />
      ) : null}
      {me.data && !me.data.mustChangePassword ? (
        <>
          {tab === "today" ? (
            <TodayTab
              businessId={open.business.id}
              onOpen={(t, view) => {
                if (view) setSellView(view);
                setTab(t);
              }}
              role={role}
              canRequest={me.data.products !== "agent"}
              pages={pages}
              agentInUse={me.data.products !== "account"}
              onPage={openPage}
              tools={tools}
              onTool={openTool}
            />
          ) : null}
          {tab === "orders" ? (
            <OrdersTab businessId={open.business.id} role={role} products={me.data.products} />
          ) : null}
          {tab === "sell" ? (
            <SellOrProducts
              businessId={open.business.id}
              role={role}
              view={sellView}
              onView={setSellView}
            />
          ) : null}
          {tab === "money" ? (
            <MoneyTab
              businessId={open.business.id}
              role={role}
              onOpenBank={() => openPage("bank")}
            />
          ) : null}
          {tab === "bookings" ? (
            <BookingsTab
              businessId={open.business.id}
              role={role}
              tickets={!!(me.data.features?.tickets || me.data.features?.agent)}
            />
          ) : null}
          {tab === "chats" ? (
            <ChatsTab
              businessId={open.business.id}
              role={role}
              {...(pages.includes("agent") ? { onSetup: () => openPage("agent") } : {})}
            />
          ) : null}
        </>
      ) : null}

      <Dialog open={menu} onOpenChange={setMenu}>
        <DialogContent className="max-h-[calc(var(--app-height,100dvh)-2rem)] w-[calc(100%-1.5rem)] max-w-sm overflow-y-auto overscroll-contain rounded-2xl">
          <DialogTitle className="break-words pr-10 leading-snug">{open.business.name}</DialogTitle>
          <div className="mt-2 space-y-2">
            <BizButton
              variant="outline"
              onClick={() => void openExternal("https://usenella.com/merchant")}
            >
              <ExternalLink />
              Full dashboard on the website
            </BizButton>
            {pages.includes("bank") ? (
              <BizButton variant="outline" onClick={() => openPage("bank")}>
                <Landmark />
                Business bank account
              </BizButton>
            ) : null}
            {pages.includes("agent") ? (
              <BizButton variant="outline" onClick={() => openPage("agent")}>
                <Sparkles />
                Sales agent
              </BizButton>
            ) : null}
            <ToolButtons tools={tools} onOpen={openTool} />
            <BizButton variant="outline" onClick={() => leave(() => onSwitcher())}>
              <Repeat />
              Switch account
            </BizButton>
            <BizButton
              variant="outline"
              onClick={() => leave(() => onSwitcher({ view: "numbers" }))}
            >
              <Phone />
              Business numbers
            </BizButton>
            {menuExtra?.(() => setMenu(false))}
            {onPersonal ? (
              <BizButton variant="ghost" onClick={() => leave(onPersonal)}>
                Back to my personal account
              </BizButton>
            ) : null}
          </div>
        </DialogContent>
      </Dialog>
    </BizScreen>
  );
}

/** Sell at the counter, or look after the products (price, stock, photo, new ones). */
function SellOrProducts({
  businessId,
  role,
  view,
  onView: setView,
}: {
  businessId: string;
  role: BizRole;
  view: "sell" | "products";
  onView: (v: "sell" | "products") => void;
}) {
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
  pages,
  agentInUse,
  onPage,
  tools = [],
  onTool,
}: {
  businessId: string;
  onOpen: (t: BizTab, sellView?: "sell" | "products") => void;
  role: BizRole;
  canRequest: boolean;
  /** What this owner can set up (bank account, sales agent). */
  pages: BizPage[];
  /** The business uses the sales agent (nudge until it is live). */
  agentInUse: boolean;
  onPage: (p: BizPage) => void;
  /** Payroll, expenses, refunds, reports, invoices for this role. */
  tools?: BizTool[];
  onTool?: (t: BizTool) => void;
}) {
  const [requesting, setRequesting] = useState(false);
  const q = useQuery({
    queryKey: ["biz", businessId, "overview"],
    queryFn: biz.overview,
    refetchInterval: 60_000,
    // One more try, then say so with Try again (audit 2, app-business-5).
    retry: 1,
  });
  const claims = useQuery({
    queryKey: ["biz", businessId, "claims"],
    queryFn: biz.claims,
    retry: false,
  });
  const qc = useQueryClient();
  // "Not received" tells the customer their payment has not arrived: one more tap.
  const [doubting, setDoubting] = useState<string | null>(null);
  const [decided, setDecided] = useState<string | null>(null);
  const decide = useMutation({
    mutationFn: ({ id, received }: { id: string; received: boolean; name: string }) =>
      biz.claimDecide(id, received),
    onSuccess: (_r, v) => {
      setDoubting(null);
      setDecided(
        v.received
          ? `Marked as paid. Nella has told ${v.name}.`
          : `Nella has told ${v.name} the money has not arrived.`,
      );
      void qc.invalidateQueries({ queryKey: ["biz", businessId] });
    },
  });
  // The approvals, setup nudges and customer claims do not wait for the
  // overview, and a failed overview never hides them (an approval push opens
  // this tab). One tree whatever the overview does, so an open PIN sheet is
  // never remounted when it loads.
  const o = q.data;
  const pendingClaims = (claims.data || []).filter((c) => c.status === "PENDING");
  return (
    <div className="space-y-4">
      {role === "Owner" ? <Approvals businessId={businessId} /> : null}
      {pages.includes("bank") ? (
        <NoBankNudge businessId={businessId} role={role} onOpen={() => onPage("bank")} />
      ) : null}
      {pages.includes("agent") && agentInUse ? (
        <AgentSetupNudge businessId={businessId} onOpen={() => onPage("agent")} />
      ) : null}
      {canRequest ? (
        <BizButton variant="outline" onClick={() => setRequesting(true)}>
          <HandCoins />
          Request payment
        </BizButton>
      ) : null}
      <RequestPaymentSheet open={requesting} onClose={() => setRequesting(false)} role={role} />
      {!o ? (
        q.isLoading ? (
          <BizLoading />
        ) : (
          <BizError
            text={q.error ? errorWords(q.error) : "Something went wrong. Please try again."}
            onRetry={() => void q.refetch()}
            retrying={q.isFetching}
          />
        )
      ) : (
        <div className="grid grid-cols-2 gap-3">
          <Stat label="Sales today" value={naira(o.revenueMinor)} />
          <Stat label="Orders today" value={String(o.ordersToday)} />
          <button type="button" onClick={() => onOpen("orders")} className="text-left">
            <Stat
              label="Waiting on you"
              value={String(o.pendingOrders)}
              highlight={o.pendingOrders > 0}
              opens
            />
          </button>
          {role === "Accountant" ? (
            <Stat
              label="Low on stock"
              value={String(o.lowStockCount)}
              highlight={o.lowStockCount > 0}
            />
          ) : (
            <button type="button" onClick={() => onOpen("sell", "products")} className="text-left">
              <Stat
                label="Low on stock"
                value={String(o.lowStockCount)}
                highlight={o.lowStockCount > 0}
                opens
              />
            </button>
          )}
        </div>
      )}

      {onTool ? <ToolsGrid tools={tools} onOpen={onTool} /> : null}

      {decided ? (
        <p
          role="status"
          className="rounded-xl bg-primary/10 px-3 py-2 text-sm font-semibold text-primary"
        >
          {decided}
        </p>
      ) : null}
      {pendingClaims.length ? (
        <section className="space-y-2">
          <h2 className="text-sm font-bold">Customers say they paid</h2>
          <p className="text-xs text-muted-foreground">
            Check your bank app, then confirm. Nella tells the customer.
          </p>
          {pendingClaims.map((c) => {
            const name = c.customerName || "the customer";
            const mine = decide.isPending && decide.variables?.id === c.id;
            return (
              <BizCard key={c.id} className="space-y-2">
                <div className="flex justify-between gap-2">
                  <p className="min-w-0 break-words font-semibold">
                    {c.customerName || "Customer"} · {c.orderCode}
                  </p>
                  <p className="shrink-0 font-semibold">{naira(c.amountMinor)}</p>
                </div>
                {doubting === c.id ? (
                  <p className="text-sm text-muted-foreground">
                    Nella will tell {name} the money has not arrived. Sure?
                  </p>
                ) : null}
                <div className="grid grid-cols-2 gap-2">
                  {doubting === c.id ? (
                    <>
                      <BizButton
                        className="h-11"
                        variant="destructive"
                        busy={mine}
                        disabled={decide.isPending}
                        onClick={() => {
                          setDecided(null);
                          decide.mutate({ id: c.id, received: false, name });
                        }}
                      >
                        Yes, not in
                      </BizButton>
                      <BizButton
                        className="h-11"
                        variant="outline"
                        disabled={decide.isPending}
                        onClick={() => setDoubting(null)}
                      >
                        Back
                      </BizButton>
                    </>
                  ) : (
                    <>
                      <BizButton
                        className="h-11"
                        busy={mine && decide.variables?.received === true}
                        disabled={decide.isPending}
                        onClick={() => {
                          setDecided(null);
                          decide.mutate({ id: c.id, received: true, name });
                        }}
                      >
                        It’s in
                      </BizButton>
                      <BizButton
                        className="h-11"
                        variant="outline"
                        disabled={decide.isPending}
                        onClick={() => setDoubting(c.id)}
                      >
                        Not received
                      </BizButton>
                    </>
                  )}
                </div>
              </BizCard>
            );
          })}
          <BizError text={decide.error ? errorWords(decide.error) : null} />
        </section>
      ) : null}

      {o ? (
        <section className="space-y-2">
          <h2 className="text-sm font-bold">Latest orders</h2>
          {o.recent.length ? (
            o.recent.slice(0, 5).map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={() => onOpen("orders")}
                className="flex w-full items-center justify-between gap-3 rounded-2xl border border-border bg-card px-4 py-3 text-left"
              >
                <div className="min-w-0">
                  <p className="truncate font-semibold">{r.customer || "Walk-in"}</p>
                  <p className="text-xs text-muted-foreground">
                    {r.code} · {whenLagos(r.createdAt)} · {orderStatusWords(r.status)}
                  </p>
                </div>
                <p className="shrink-0 font-semibold">{naira(r.totalMinor)}</p>
              </button>
            ))
          ) : (
            <BizEmpty
              title="No orders yet"
              text="Orders from WhatsApp, your shop and the counter show here."
            />
          )}
        </section>
      ) : null}

      {o?.lowStock.length ? (
        <section className="space-y-2">
          <h2 className="text-sm font-bold">Running low</h2>
          {o.lowStock.slice(0, 5).map((p) => (
            <div
              key={p.id}
              className="flex justify-between gap-3 border-b border-border py-2 text-sm"
            >
              <span className="min-w-0">{p.name}</span>
              <span
                className={cn(
                  "shrink-0 whitespace-nowrap font-semibold",
                  p.stock <= 0 ? "text-destructive" : "",
                )}
              >
                {p.stock} left
              </span>
            </div>
          ))}
        </section>
      ) : null}
    </div>
  );
}

/** Today: the owner of a business without its bank account yet. Same query as the Money tab. */
function NoBankNudge({
  businessId,
  role,
  onOpen,
}: {
  businessId: string;
  role: BizRole;
  onOpen: () => void;
}) {
  const wallet = useQuery({
    queryKey: ["biz", businessId, "wallet"],
    queryFn: biz.wallet,
    retry: false,
  });
  if (!wallet.data || wallet.data.accountNo) return null;
  return <BankAccountPrompt role={role} onOpen={onOpen} compact />;
}

function Stat({
  label,
  value,
  highlight,
  opens,
}: {
  label: string;
  value: string;
  highlight?: boolean;
  /** Tapping it opens the list behind the number: show the arrow. */
  opens?: boolean;
}) {
  return (
    <div
      className={cn(
        "rounded-2xl border p-4",
        highlight ? "border-primary/40 bg-primary/5" : "border-border bg-card",
      )}
    >
      <p className="flex items-center justify-between gap-1 text-xs text-muted-foreground">
        {label}
        {opens ? <ChevronRight aria-hidden className="size-4 shrink-0" /> : null}
      </p>
      <p className="mt-1 text-2xl font-bold">{value}</p>
    </div>
  );
}
