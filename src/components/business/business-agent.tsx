import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Send } from "lucide-react";
import { biz, type BizAppointment } from "@/lib/business-api";
import { cn } from "@/lib/utils";
import {
  BizButton,
  BizCard,
  BizEmpty,
  BizError,
  BizLoading,
  errorWords,
  inputClass,
  whenLagos,
} from "./business-ui";

const lagosDay = (iso: string) =>
  whenLagos(iso, { weekday: "long", day: "numeric", month: "long" });

/** Upcoming bookings, grouped by day; done or cancelled with one tap. */
export function BookingsTab({ businessId }: { businessId: string }) {
  const qc = useQueryClient();
  const from = new Date(Date.now() - 3 * 3600_000).toISOString();
  const q = useQuery({
    queryKey: ["biz", businessId, "appointments"],
    queryFn: () => biz.appointments(from),
    refetchInterval: 120_000,
  });
  const done = useMutation({
    mutationFn: (id: string) => biz.appointmentDone(id),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["biz", businessId, "appointments"] }),
  });
  const cancel = useMutation({
    mutationFn: (id: string) => biz.appointmentCancel(id),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["biz", businessId, "appointments"] }),
  });
  const [confirmCancel, setConfirmCancel] = useState<string | null>(null);
  if (q.isLoading) return <BizLoading />;
  const list = (q.data || []).filter((a) => a.status === "BOOKED" || a.status === "HELD");
  const days = new Map<string, BizAppointment[]>();
  for (const a of list) {
    const d = lagosDay(a.startsAt);
    days.set(d, [...(days.get(d) || []), a]);
  }
  return (
    <div className="space-y-4">
      <BizError
        text={
          q.error
            ? errorWords(q.error)
            : done.error
              ? errorWords(done.error)
              : cancel.error
                ? errorWords(cancel.error)
                : null
        }
      />
      {!list.length && !q.error ? (
        <BizEmpty
          title="No bookings coming up"
          text="Bookings from your booking page and from Nella in WhatsApp show here."
        />
      ) : null}
      {[...days.entries()].map(([day, items]) => (
        <section key={day} className="space-y-2">
          <h2 className="text-sm font-bold">{day}</h2>
          {items.map((a) => (
            <BizCard key={a.id} className="space-y-2 py-3">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate font-semibold">{a.customer}</p>
                  <p className="text-xs text-muted-foreground">
                    {a.service} · {a.durationMin} min
                    {a.source === "agent" ? " · booked by Nella" : ""}
                  </p>
                  {a.status === "HELD" ? (
                    <p className="text-xs text-amber-600">Held until they pay</p>
                  ) : null}
                </div>
                <p className="shrink-0 font-semibold">
                  {whenLagos(a.startsAt, { hour: "2-digit", minute: "2-digit" })}
                </p>
              </div>
              {confirmCancel === a.id ? (
                <div className="grid grid-cols-2 gap-2">
                  <BizButton
                    className="h-11"
                    variant="destructive"
                    busy={cancel.isPending}
                    onClick={() => {
                      cancel.mutate(a.id);
                      setConfirmCancel(null);
                    }}
                  >
                    Yes, cancel it
                  </BizButton>
                  <BizButton
                    className="h-11"
                    variant="outline"
                    onClick={() => setConfirmCancel(null)}
                  >
                    Keep it
                  </BizButton>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-2">
                  <BizButton
                    className="h-11"
                    variant="outline"
                    busy={done.isPending}
                    onClick={() => done.mutate(a.id)}
                  >
                    Mark done
                  </BizButton>
                  <BizButton
                    className="h-11"
                    variant="ghost"
                    onClick={() => setConfirmCancel(a.id)}
                  >
                    Cancel
                  </BizButton>
                </div>
              )}
            </BizCard>
          ))}
        </section>
      ))}
    </div>
  );
}

/** The sales agent's chats: the ones that need the owner first; read, take over, reply, hand back. */
export function ChatsTab({ businessId }: { businessId: string }) {
  const [open, setOpen] = useState<string | null>(null);
  const q = useQuery({
    queryKey: ["biz", businessId, "inbox"],
    queryFn: () => biz.inbox(""),
    refetchInterval: 30_000,
  });
  if (open) return <Thread businessId={businessId} id={open} onBack={() => setOpen(null)} />;
  if (q.isLoading) return <BizLoading />;
  const list = [...(q.data || [])].sort((a, b) => Number(b.needsOwner) - Number(a.needsOwner));
  return (
    <div className="space-y-2">
      <BizError text={q.error ? errorWords(q.error) : null} />
      {!list.length && !q.error ? (
        <BizEmpty
          title="No chats yet"
          text="When customers message your WhatsApp Business number, Nella’s chats show here."
        />
      ) : null}
      {list.map((c) => (
        <button
          key={c.id}
          type="button"
          onClick={() => setOpen(c.id)}
          className={cn(
            "flex w-full items-start gap-3 rounded-2xl border px-4 py-3 text-left",
            c.needsOwner
              ? "border-amber-400/60 bg-amber-50 dark:bg-amber-950/20"
              : "border-border bg-card",
          )}
        >
          <span className="min-w-0 flex-1">
            <span className="flex items-center justify-between gap-2">
              <span className="truncate font-semibold">{c.customerName || c.customerPhone}</span>
              {c.lastMessageAt ? (
                <span className="shrink-0 text-xs text-muted-foreground">
                  {whenLagos(c.lastMessageAt, { hour: "2-digit", minute: "2-digit" })}
                </span>
              ) : null}
            </span>
            {c.needsOwner ? (
              <span className="block text-xs font-semibold text-amber-700">
                Needs you{c.handoffReason ? `: ${c.handoffReason}` : ""}
              </span>
            ) : null}
            {c.ownerHolds && !c.needsOwner ? (
              <span className="block text-xs font-semibold text-primary">You are answering</span>
            ) : null}
            <span className="block truncate text-sm text-muted-foreground">{c.lastText || ""}</span>
          </span>
          {c.unread ? (
            <span className="mt-1 grid h-6 min-w-6 place-items-center rounded-full bg-primary px-1.5 text-xs font-bold text-primary-foreground">
              {c.unread}
            </span>
          ) : null}
        </button>
      ))}
    </div>
  );
}

const AUTHOR: Record<string, string> = {
  customer: "",
  nella: "Nella",
  owner_app: "You",
  owner_dashboard: "You",
};

function Thread({
  businessId,
  id,
  onBack,
}: {
  businessId: string;
  id: string;
  onBack: () => void;
}) {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["biz", businessId, "thread", id],
    queryFn: () => biz.thread(id),
    refetchInterval: 15_000,
  });
  const [text, setText] = useState("");
  const refresh = () => void qc.invalidateQueries({ queryKey: ["biz", businessId] });
  const reply = useMutation({
    mutationFn: () => biz.reply(id, text.trim()),
    onSuccess: () => {
      setText("");
      refresh();
    },
  });
  const takeover = useMutation({ mutationFn: () => biz.takeover(id), onSuccess: refresh });
  const handBack = useMutation({ mutationFn: () => biz.handBack(id), onSuccess: refresh });
  const t = q.data;
  const err = q.error || reply.error || takeover.error || handBack.error;
  return (
    <div className="space-y-3">
      <button
        type="button"
        onClick={onBack}
        className="flex min-h-11 items-center gap-2 text-sm font-semibold text-primary"
      >
        <ArrowLeft className="size-4" />
        All chats
      </button>
      {q.isLoading ? <BizLoading /> : null}
      {t ? (
        <>
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="truncate font-bold">{t.customerName || t.customerPhone}</p>
              <p className="text-xs text-muted-foreground">
                {t.ownerHolds ? "You are answering. Nella waits." : "Nella is answering."}
              </p>
            </div>
            {t.ownerHolds ? (
              <BizButton
                className="h-10 w-auto px-4 text-sm"
                variant="outline"
                busy={handBack.isPending}
                onClick={() => handBack.mutate()}
              >
                Hand back to Nella
              </BizButton>
            ) : (
              <BizButton
                className="h-10 w-auto px-4 text-sm"
                variant="outline"
                busy={takeover.isPending}
                onClick={() => takeover.mutate()}
              >
                Take over
              </BizButton>
            )}
          </div>
          <div className="space-y-2">
            {t.messages.map((m) => (
              <div
                key={m.id}
                className={cn("flex", m.direction === "out" ? "justify-end" : "justify-start")}
              >
                <div
                  className={cn(
                    "max-w-[82%] rounded-2xl px-3 py-2 text-sm",
                    m.direction === "out" ? "bg-primary text-primary-foreground" : "bg-muted",
                  )}
                >
                  {AUTHOR[m.author] ? (
                    <p className="mb-0.5 text-[11px] font-semibold opacity-80">
                      {AUTHOR[m.author]}
                    </p>
                  ) : null}
                  <p className="whitespace-pre-wrap break-words">{m.text || `[${m.type}]`}</p>
                  <p className="mt-0.5 text-right text-[11px] opacity-70">
                    {whenLagos(m.createdAt, { hour: "2-digit", minute: "2-digit" })}
                  </p>
                </div>
              </div>
            ))}
          </div>
          {t.windowOpen ? (
            <form
              className="sticky bottom-[calc(4.5rem+env(safe-area-inset-bottom))] flex gap-2 bg-background py-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (text.trim()) reply.mutate();
              }}
            >
              <input
                className={inputClass}
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder="Write a reply"
                aria-label="Reply to the customer"
                maxLength={1000}
              />
              <button
                type="submit"
                aria-label="Send"
                disabled={!text.trim() || reply.isPending}
                className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-primary text-primary-foreground disabled:opacity-50"
              >
                <Send className="size-5" />
              </button>
            </form>
          ) : (
            <p className="rounded-xl bg-muted px-3 py-2 text-xs text-muted-foreground">
              The customer last wrote more than 24 hours ago, so WhatsApp only allows a reply from
              your WhatsApp Business app until they write again.
            </p>
          )}
        </>
      ) : null}
      <BizError text={err ? errorWords(err) : null} />
    </div>
  );
}
