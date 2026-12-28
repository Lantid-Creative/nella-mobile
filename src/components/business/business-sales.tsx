import { useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronDown, Minus, Plus, Search } from "lucide-react";
import { biz, naira, type BizOrder, type BizRole } from "@/lib/business-api";
import { cn } from "@/lib/utils";
import {
  BizButton,
  BizCard,
  BizEmpty,
  BizError,
  BizField,
  BizLoading,
  errorWords,
  inputClass,
  phoneWords,
  whenLagos,
} from "./business-ui";
import { RefundSheet } from "./business-tools";
import { mayRefund, refundable } from "@/lib/business-tools";

const FILTERS: Array<{ id: string; label: string }> = [
  { id: "", label: "All" },
  { id: "PENDING", label: "Not paid" },
  { id: "PAID", label: "Paid" },
  { id: "FULFILLED", label: "Packed" },
  { id: "DELIVERED", label: "Delivered" },
];
/** The button for the next step of an order (the dashboard's PENDING → PAID → FULFILLED → DELIVERED). */
const NEXT: Record<string, string> = {
  PENDING: "Mark paid",
  PAID: "Mark packed",
  FULFILLED: "Mark delivered",
};
const STATUS: Record<string, string> = {
  PENDING: "Not paid",
  PAID: "Paid",
  FULFILLED: "Packed",
  DELIVERED: "Delivered",
  CANCELLED: "Cancelled",
};
/** An order status in words ("OUT_FOR_DELIVERY" → "Out for delivery" for one the app does not know yet). */
export function orderStatusWords(status: string): string {
  if (STATUS[status]) return STATUS[status]!;
  const s = String(status || "")
    .replace(/_/g, " ")
    .toLowerCase();
  return s.charAt(0).toUpperCase() + s.slice(1);
}
const CHANNEL: Record<string, string> = { WHATSAPP: "WhatsApp", WEB: "Shop", POS: "Counter" };

export function OrdersTab({
  businessId,
  role,
  products,
}: {
  businessId: string;
  role: BizRole;
  /** A sales-agent-only business has no account to refund from. */
  products?: string | undefined;
}) {
  const [filter, setFilter] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  // Cancelling tells the customer, so it takes a second tap.
  const [cancelling, setCancelling] = useState<string | null>(null);
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["biz", businessId, "orders", filter],
    queryFn: () => biz.orders(filter),
    refetchInterval: 60_000,
  });
  const advance = useMutation({
    mutationFn: (id: string) => biz.advanceOrder(id),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["biz", businessId] }),
  });
  const cancel = useMutation({
    mutationFn: (id: string) => biz.cancelOrder(id),
    onSuccess: () => {
      setCancelling(null);
      void qc.invalidateQueries({ queryKey: ["biz", businessId] });
    },
  });
  const canMove = role !== "Accountant";
  // A paid order can be refunded, all or part (owner and manager; the owner's PIN releases it).
  const [refunding, setRefunding] = useState<BizOrder | null>(null);
  return (
    <div className="space-y-3">
      <div
        className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1"
        role="tablist"
        aria-label="Order status"
      >
        {FILTERS.map((f) => (
          <button
            key={f.id || "all"}
            type="button"
            role="tab"
            aria-selected={filter === f.id}
            onClick={() => setFilter(f.id)}
            className={cn(
              "min-h-10 shrink-0 rounded-full border px-4 text-sm font-semibold",
              filter === f.id
                ? "border-primary bg-primary text-primary-foreground"
                : "border-border bg-card",
            )}
          >
            {f.label}
          </button>
        ))}
      </div>
      {q.isLoading ? <BizLoading /> : null}
      <BizError
        text={
          q.error
            ? errorWords(q.error)
            : advance.error
              ? errorWords(advance.error)
              : cancel.error
                ? errorWords(cancel.error)
                : null
        }
      />
      {q.data && !q.data.length ? <BizEmpty title="No orders here" /> : null}
      {(q.data || []).map((o: BizOrder) => (
        <BizCard key={o.id} className="py-3">
          <button
            type="button"
            className="flex w-full items-center justify-between gap-3 text-left"
            aria-expanded={openId === o.id}
            onClick={() => {
              setCancelling(null);
              setOpenId(openId === o.id ? null : o.id);
            }}
          >
            <span className="min-w-0">
              <span className="block truncate font-semibold">{o.customer || "Walk-in"}</span>
              <span className="block text-xs text-muted-foreground">
                {o.code} · {CHANNEL[o.channel] || o.channel} · {whenLagos(o.createdAt)}
              </span>
            </span>
            <span className="shrink-0 text-right">
              <span className="block font-semibold">{naira(o.totalMinor)}</span>
              <span
                className={cn(
                  "block text-xs",
                  o.status === "PENDING"
                    ? "text-amber-600"
                    : o.status === "CANCELLED"
                      ? "text-destructive"
                      : "text-muted-foreground",
                )}
              >
                {orderStatusWords(o.status)}
              </span>
            </span>
          </button>
          {openId === o.id ? (
            <div className="mt-3 space-y-2 border-t border-border pt-3">
              {o.items.map((i, n) => (
                <div key={n} className="flex justify-between gap-3 text-sm">
                  <span className="min-w-0 break-words">
                    {i.qty} × {i.name}
                  </span>
                  <span className="shrink-0">{naira(i.qty * i.priceMinor)}</span>
                </div>
              ))}
              {o.phone ? (
                <p className="text-xs text-muted-foreground">{phoneWords(o.phone)}</p>
              ) : null}
              {canMove && NEXT[o.status] && cancelling === o.id ? (
                <div className="space-y-2 rounded-xl bg-destructive/5 p-3">
                  <p className="text-sm">
                    Cancel this order? Nella tells {o.customer || "the customer"} it is cancelled.
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    <BizButton
                      className="h-11"
                      variant="destructive"
                      busy={cancel.isPending}
                      onClick={() => cancel.mutate(o.id)}
                    >
                      Yes, cancel
                    </BizButton>
                    <BizButton
                      className="h-11"
                      variant="outline"
                      disabled={cancel.isPending}
                      onClick={() => setCancelling(null)}
                    >
                      Keep order
                    </BizButton>
                  </div>
                </div>
              ) : canMove && NEXT[o.status] ? (
                <div className="grid grid-cols-2 gap-2 pt-1">
                  <BizButton
                    className="h-11"
                    busy={advance.isPending}
                    onClick={() => advance.mutate(o.id)}
                  >
                    {NEXT[o.status]}
                  </BizButton>
                  {o.status === "PENDING" ? (
                    <BizButton
                      className="h-11"
                      variant="outline"
                      disabled={advance.isPending}
                      onClick={() => setCancelling(o.id)}
                    >
                      Cancel order
                    </BizButton>
                  ) : (
                    <span />
                  )}
                </div>
              ) : null}
              {mayRefund(role) && products !== "agent" && refundable(o) ? (
                <BizButton className="h-11" variant="outline" onClick={() => setRefunding(o)}>
                  Refund
                </BizButton>
              ) : null}
            </div>
          ) : null}
        </BizCard>
      ))}
      <RefundSheet
        businessId={businessId}
        order={refunding}
        isOwner={role === "Owner"}
        onClose={() => setRefunding(null)}
      />
    </div>
  );
}

/** The counter: pick items, take payment, record the sale (stock drops on the server). */
export function SellTab({ businessId }: { businessId: string }) {
  const qc = useQueryClient();
  const products = useQuery({ queryKey: ["biz", businessId, "products"], queryFn: biz.products });
  const [cart, setCart] = useState<Record<string, number>>({});
  const [method, setMethod] = useState("Cash");
  const [buyer, setBuyer] = useState({ name: "", phone: "" });
  const [search, setSearch] = useState("");
  const [done, setDone] = useState<string | null>(null);

  const cartRef = useRef<HTMLDivElement>(null);
  const allRows = useMemo(() => {
    const out: Array<{
      key: string;
      id: string;
      variantId?: string;
      name: string;
      /** The option ("With drinks") on its own line, so two options never look the same. */
      option?: string;
      title: string;
      priceMinor: number;
      stock: number;
    }> = [];
    for (const p of products.data || []) {
      if (!p.active || p.archivedAt) continue;
      const opts = p.options.filter((o) => o.active);
      if (opts.length)
        for (const o of opts)
          out.push({
            key: `${p.id}|${o.id}`,
            id: p.id,
            variantId: o.id,
            name: `${p.name} · ${o.label}`,
            option: o.label,
            title: p.name,
            priceMinor: o.priceMinor || p.priceMinor,
            stock: o.stock,
          });
      else
        out.push({
          key: `${p.id}|`,
          id: p.id,
          name: p.name,
          title: p.name,
          priceMinor: p.priceMinor,
          stock: p.stock,
        });
    }
    return out;
  }, [products.data]);
  const rows = useMemo(() => {
    const s = search.trim().toLowerCase();
    return s ? allRows.filter((r) => r.name.toLowerCase().includes(s)) : allRows;
  }, [allRows, search]);
  // Every product, so an item already in the cart keeps its price and option
  // while a search hides it from the list.
  const all = useMemo(() => new Map(allRows.map((r) => [r.key, r])), [allRows]);
  const lines = Object.entries(cart)
    .filter(([, n]) => n > 0)
    .map(([k, n]) => ({
      ...(all.get(k) || {
        key: k,
        id: k.split("|")[0]!,
        name: "Item",
        title: "Item",
        priceMinor: 0,
        stock: 0,
      }),
      qty: n,
    }));
  const total = lines.reduce((s, l) => s + l.qty * l.priceMinor, 0);
  const count = lines.reduce((s, l) => s + l.qty, 0);
  const add = (key: string, d: number, stock: number) => {
    setDone(null);
    setCart((c) => ({ ...c, [key]: Math.max(0, Math.min(stock, (c[key] || 0) + d)) }));
  };

  const sale = useMutation({
    mutationFn: () =>
      biz.posCheckout(
        lines.map((l) => ({
          id: l.id,
          qty: l.qty,
          ...(l.variantId ? { variantId: l.variantId } : {}),
        })),
        method,
        buyer,
      ),
    onSuccess: (o) => {
      setDone(`Sale ${o.code} recorded · ${naira(o.totalMinor)} ${method.toLowerCase()}`);
      setCart({});
      setBuyer({ name: "", phone: "" });
      void qc.invalidateQueries({ queryKey: ["biz", businessId] });
    },
  });

  if (products.isLoading) return <BizLoading />;
  return (
    <div className="space-y-3 pb-28">
      <BizError text={products.error ? errorWords(products.error) : null} />
      {/* The same search field as Products, next door. */}
      <label className="relative block">
        <span className="sr-only">Find a product</span>
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
        <input
          className={cn(inputClass, "pl-9")}
          type="search"
          enterKeyHint="search"
          placeholder="Find a product"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </label>
      {!rows.length ? (
        <BizEmpty
          title={search.trim() ? "No product matches that" : "No products to sell"}
          text={
            search.trim()
              ? "Check the spelling, or clear the search."
              : "Products added under Products (next to Sell) show here."
          }
        />
      ) : null}
      {rows.map((r) => (
        <div
          key={r.key}
          className="flex items-center justify-between gap-3 border-b border-border py-2"
        >
          <div className="min-w-0">
            <p className="line-clamp-2 break-words text-sm font-semibold">{r.title}</p>
            {r.option ? (
              <p className="truncate text-xs font-semibold text-primary">{r.option}</p>
            ) : null}
            <p className="text-xs text-muted-foreground">
              {naira(r.priceMinor)} · {r.stock} left
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              aria-label={`One less ${r.name}`}
              disabled={!cart[r.key]}
              className="grid h-11 w-11 place-items-center rounded-full border border-border disabled:opacity-40"
              onClick={() => add(r.key, -1, r.stock)}
            >
              <Minus className="size-4" />
            </button>
            <span aria-live="polite" className="w-7 text-center text-sm font-semibold tabular-nums">
              {cart[r.key] || 0}
            </span>
            <button
              type="button"
              aria-label={`One more ${r.name}`}
              disabled={r.stock <= (cart[r.key] || 0)}
              className="grid h-11 w-11 place-items-center rounded-full border border-border disabled:opacity-40"
              onClick={() => add(r.key, 1, r.stock)}
            >
              <Plus className="size-4" />
            </button>
          </div>
        </div>
      ))}

      {done && !count ? (
        // Where the cart was, so the cashier sees it without scrolling up.
        <p
          className="rounded-xl bg-primary/10 px-3 py-2 text-sm font-semibold text-primary"
          role="status"
        >
          {done}
        </p>
      ) : null}
      {count ? (
        // Rides above the tab bar while the cart is further down the list.
        <button
          type="button"
          onClick={() => cartRef.current?.scrollIntoView({ behavior: "smooth", block: "start" })}
          className="biz-above-tabs sticky bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-10 flex h-12 w-full items-center justify-between gap-3 rounded-2xl bg-primary px-4 text-[15px] font-bold text-primary-foreground shadow-lg"
        >
          <span className="tabular-nums">
            {count} item{count === 1 ? "" : "s"} · {naira(total)}
          </span>
          <span className="flex items-center gap-1 text-sm">
            Take payment
            <ChevronDown className="size-4" />
          </span>
        </button>
      ) : null}
      {count ? (
        <div ref={cartRef} className="scroll-mt-20">
          <BizCard className="space-y-3">
            <p className="flex justify-between font-bold">
              <span>
                {count} item{count === 1 ? "" : "s"}
              </span>
              <span>{naira(total)}</span>
            </p>
            <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Payment method">
              {["Cash", "Card", "Transfer"].map((m) => (
                <button
                  key={m}
                  type="button"
                  role="radio"
                  aria-checked={method === m}
                  onClick={() => setMethod(m)}
                  className={cn(
                    "min-h-11 rounded-xl border text-sm font-semibold",
                    method === m ? "border-primary bg-primary/5 text-primary" : "border-border",
                  )}
                >
                  {m}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <BizField label="Customer (optional)">
                <input
                  className={inputClass}
                  value={buyer.name}
                  onChange={(e) => setBuyer({ ...buyer, name: e.target.value })}
                />
              </BizField>
              <BizField label="Phone (optional)">
                <input
                  className={inputClass}
                  inputMode="tel"
                  value={buyer.phone}
                  onChange={(e) => setBuyer({ ...buyer, phone: e.target.value })}
                />
              </BizField>
            </div>
            <BizError text={sale.error ? errorWords(sale.error) : null} />
            <BizButton
              busy={sale.isPending}
              onClick={() => {
                setDone(null);
                sale.mutate();
              }}
            >
              Record {method.toLowerCase()} payment · {naira(total)}
            </BizButton>
          </BizCard>
        </div>
      ) : null}
    </div>
  );
}
