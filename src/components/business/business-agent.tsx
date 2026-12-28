import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Pause, Play, ScanLine, Send, Ticket } from "lucide-react";
import { biz, type BizAppointment, type BizRole, type BizTicketCheck } from "@/lib/business-api";
import { hasNativeCamera, takeNativePhoto } from "@/lib/native-camera";
import { agentSetupFinished } from "@/lib/business-setup";
import { AgentSetupNudge } from "./business-agent-setup";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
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

const lagosDay = (iso: string) =>
  whenLagos(iso, { weekday: "long", day: "numeric", month: "long" });

/** "2026-12-27T14:30" for a datetime-local field, in the phone's own time (Nigeria: WAT). */
function localInput(iso: string): string {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Upcoming bookings, grouped by day; done, moved or cancelled with one tap. Ticket check-in at the door. */
export function BookingsTab({
  businessId,
  role,
  tickets,
}: {
  businessId: string;
  role: BizRole;
  tickets: boolean;
}) {
  const [moving, setMoving] = useState<BizAppointment | null>(null);
  const [checking, setChecking] = useState(false);
  const canAct = role !== "Accountant";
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
      {tickets && canAct ? (
        <BizButton variant="outline" onClick={() => setChecking(true)}>
          <Ticket />
          Check in tickets
        </BizButton>
      ) : null}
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
                <div className={cn("grid gap-2", canAct ? "grid-cols-3" : "grid-cols-2")}>
                  <BizButton
                    className="h-11"
                    variant="outline"
                    busy={done.isPending}
                    onClick={() => done.mutate(a.id)}
                  >
                    Done
                  </BizButton>
                  {canAct ? (
                    <BizButton className="h-11" variant="outline" onClick={() => setMoving(a)}>
                      Move
                    </BizButton>
                  ) : null}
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
      <MoveSheet booking={moving} businessId={businessId} onClose={() => setMoving(null)} />
      <TicketCheckSheet open={checking} onClose={() => setChecking(false)} />
    </div>
  );
}

/** Move a booking to a new time; the server checks the slot is free and tells the customer in WhatsApp. */
function MoveSheet({
  booking,
  businessId,
  onClose,
}: {
  booking: BizAppointment | null;
  businessId: string;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const [when, setWhen] = useState("");
  useEffect(() => {
    if (booking) setWhen(localInput(booking.startsAt));
  }, [booking]);
  const move = useMutation({
    mutationFn: () => biz.appointmentMove(booking!.id, new Date(when).toISOString()),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["biz", businessId, "appointments"] });
      move.reset();
      onClose();
    },
  });
  const valid =
    !!when && !Number.isNaN(new Date(when).getTime()) && new Date(when).getTime() > Date.now();
  return (
    <Dialog
      open={booking !== null}
      onOpenChange={(o) => !o && !move.isPending && (move.reset(), onClose())}
    >
      <DialogContent className="max-h-[calc(var(--app-height,100dvh)-2rem)] w-[calc(100%-1.5rem)] max-w-sm overflow-y-auto overscroll-contain rounded-2xl">
        <DialogTitle className="break-words pr-10 leading-snug">Move this booking</DialogTitle>
        {booking ? (
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground">
              {booking.customer} · {booking.service} · now {whenLagos(booking.startsAt)}
            </p>
            <BizField label="New day and time">
              <input
                type="datetime-local"
                className={inputClass}
                value={when}
                onChange={(e) => setWhen(e.target.value)}
              />
            </BizField>
            <p className="text-xs text-muted-foreground">
              Nella checks the time is free and tells the customer on WhatsApp.
            </p>
            <BizError text={move.error ? errorWords(move.error) : null} />
            <BizButton busy={move.isPending} disabled={!valid} onClick={() => move.mutate()}>
              Move it
            </BizButton>
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

type Detector = { detect: (img: ImageBitmap) => Promise<Array<{ rawValue: string }>> };

/** The phone's own QR reader, where it has one (Android); null elsewhere (type the code instead). */
function qrDetector(): Detector | null {
  const Ctor = (
    window as unknown as { BarcodeDetector?: new (o: { formats: string[] }) => Detector }
  ).BarcodeDetector;
  if (!Ctor) return null;
  try {
    return new Ctor({ formats: ["qr_code"] });
  } catch {
    return null;
  }
}

/** Ticket check-in at the door: scan the QR (or type the code); admitted once, never twice. */
function TicketCheckSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [code, setCode] = useState("");
  const [result, setResult] = useState<BizTicketCheck | null>(null);
  const [scanError, setScanError] = useState<string | null>(null);
  const check = useMutation({
    mutationFn: (c: string) => biz.ticketCheck(c),
    onSuccess: (r) => {
      setResult(r);
      setCode("");
    },
  });
  const canScan = hasNativeCamera() && qrDetector() !== null;
  const scan = async () => {
    setScanError(null);
    setResult(null);
    const detector = qrDetector();
    if (!detector) return;
    const photo = await takeNativePhoto("camera");
    if (photo.kind !== "photo") {
      if (photo.kind === "denied")
        setScanError("Allow Nella to use the camera in your phone’s settings.");
      return;
    }
    try {
      const found = await detector.detect(await createImageBitmap(photo.file));
      URL.revokeObjectURL(photo.url);
      const value = found[0]?.rawValue?.trim();
      if (!value) {
        setScanError("No QR code found in that photo. Try again closer, or type the code.");
        return;
      }
      check.mutate(value);
    } catch {
      setScanError("That photo could not be read. Type the code instead.");
    }
  };
  const close = () => {
    if (check.isPending) return;
    setCode("");
    setResult(null);
    setScanError(null);
    check.reset();
    onClose();
  };
  return (
    <Dialog open={open} onOpenChange={(o) => !o && close()}>
      <DialogContent className="max-h-[calc(var(--app-height,100dvh)-2rem)] w-[calc(100%-1.5rem)] max-w-sm overflow-y-auto overscroll-contain rounded-2xl">
        <DialogTitle className="break-words pr-10 leading-snug">Check in tickets</DialogTitle>
        <div className="space-y-3">
          {result ? (
            <div
              role="status"
              className={cn(
                "rounded-2xl p-4 text-center",
                result.ok
                  ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                  : "bg-destructive/10 text-destructive",
              )}
            >
              <p className="text-lg font-bold">{result.ok ? "Admitted" : "Do not admit"}</p>
              <p className="mt-1 text-sm">
                {result.ok
                  ? `${result.holder || "Guest"}${result.event ? ` · ${result.event}` : ""}`
                  : `${result.reason || "Not a valid ticket"}${result.holder ? ` (${result.holder})` : ""}`}
              </p>
              <p className="mt-1 text-xs opacity-80">{result.code}</p>
            </div>
          ) : null}
          {canScan ? (
            <BizButton busy={check.isPending} onClick={() => void scan()}>
              <ScanLine />
              Scan the QR code
            </BizButton>
          ) : null}
          <div className="grid grid-cols-[1fr_auto] items-end gap-2">
            <BizField label="Or type the ticket code">
              <input
                className={inputClass}
                autoCapitalize="characters"
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
              />
            </BizField>
            <BizButton
              variant="outline"
              className="w-auto px-4"
              disabled={check.isPending || code.trim().length < 3}
              onClick={() => {
                setResult(null);
                check.mutate(code.trim());
              }}
            >
              Check
            </BizButton>
          </div>
          <BizError text={scanError || (check.error ? errorWords(check.error) : null)} />
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** Owner: pause Nella in every chat (customers are not answered until it is switched back on). */
function AgentPauseCard({ businessId }: { businessId: string }) {
  const qc = useQueryClient();
  const status = useQuery({
    queryKey: ["biz", businessId, "agentStatus"],
    queryFn: biz.agentStatus,
  });
  const save = useMutation({
    mutationFn: (paused: boolean) => {
      const { pausedAt: _pausedAt, ...rest } = status.data!.settings;
      return biz.agentSettingsSave({ ...rest, paused });
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["biz", businessId, "agentStatus"] }),
  });
  // Same query as the setup nudge: while the setup is unfinished (a number
  // problem, say) the nudge speaks, not "Nella is answering your customers".
  const setup = useQuery({
    queryKey: ["biz", businessId, "agentSetup"],
    queryFn: biz.agentSetup,
    retry: false,
  });
  const s = status.data?.settings;
  if (!s || !s.enabled) return null;
  if (setup.data && !agentSetupFinished(setup.data)) return null;
  const paused = !!s.pausedAt;
  return (
    <BizCard className={cn("space-y-2", paused && "border-amber-500/50 bg-amber-500/5")}>
      <p className="font-semibold">
        {paused ? "Nella is paused" : "Nella is answering your customers"}
      </p>
      <p className="text-xs text-muted-foreground">
        {paused
          ? "Customers who message you are not answered by Nella until you switch it back on."
          : "Pause it when you want to answer every chat yourself."}
      </p>
      <BizButton
        variant={paused ? "default" : "outline"}
        busy={save.isPending}
        onClick={() => save.mutate(!paused)}
      >
        {paused ? <Play /> : <Pause />}
        {paused ? "Switch Nella back on" : "Pause Nella"}
      </BizButton>
      <BizError text={save.error ? errorWords(save.error) : null} />
    </BizCard>
  );
}

/** The sales agent's chats: the ones that need the owner first; read, take over, reply, hand back. */
export function ChatsTab({
  businessId,
  role,
  onSetup,
}: {
  businessId: string;
  role: BizRole;
  /** The owner: the sales agent's setup (shown until Nella is live). */
  onSetup?: () => void;
}) {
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
      {onSetup ? <AgentSetupNudge businessId={businessId} onOpen={onSetup} /> : null}
      {role === "Owner" ? <AgentPauseCard businessId={businessId} /> : null}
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
              <span className="truncate font-semibold">
                {c.customerName || phoneWords(c.customerPhone)}
              </span>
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

/** A message with no words, by what it is ("image" → "Photo"), never a raw type. */
const KIND_WORDS: Record<string, string> = {
  image: "Photo",
  audio: "Voice note",
  voice: "Voice note",
  video: "Video",
  document: "Document",
  sticker: "Sticker",
  location: "Location",
  contacts: "Contact card",
};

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
  // Open on the newest message, and follow new ones, like any chat.
  const endRef = useRef<HTMLDivElement>(null);
  const count = q.data?.messages.length ?? 0;
  useEffect(() => {
    if (count) endRef.current?.scrollIntoView({ block: "end" });
  }, [count]);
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
              <p className="truncate font-bold">{t.customerName || phoneWords(t.customerPhone)}</p>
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
                  <p className={cn("whitespace-pre-wrap break-words", !m.text && "italic")}>
                    {m.text || KIND_WORDS[m.type] || "Message"}
                  </p>
                  <p className="mt-0.5 text-right text-[11px] opacity-70">
                    {whenLagos(m.createdAt, { hour: "2-digit", minute: "2-digit" })}
                  </p>
                </div>
              </div>
            ))}
            <div ref={endRef} className="scroll-mb-40" />
          </div>
          {t.windowOpen ? (
            <form
              className="biz-above-tabs sticky bottom-[calc(4.5rem+env(safe-area-inset-bottom))] flex gap-2 bg-background py-2"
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
