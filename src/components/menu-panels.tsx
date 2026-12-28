// Menu screens that used to send people to WhatsApp or say a feature was not
// there (owner, 27 Dec 2026: "when the app is used no need for whatsapp or
// meta to be in the picture at all"; "complete their builds"). Support is the
// in-app conversation with the team; scheduled payments are listed and can be
// cancelled here.
import { useEffect, useState, type FormEvent } from "react";
import { Loader2, SendHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ScheduledCard } from "@/components/cards/transfers";
import { TryAgain } from "@/components/load-state";
import { SupportCard } from "@/components/cards/help";
import { ApiError } from "@/lib/api";
import { listScheduled, sendSupportMessage, supportThread } from "@/lib/api-v2";
import type { CardContext, ScheduledItem, SupportThread } from "@/lib/cards";

const words = (e: unknown, fallback: string) =>
  e instanceof ApiError && e.message ? e.message : fallback;
const quietCtx = (post: (t: string) => void): CardContext => ({
  say: () => undefined,
  post,
  approve: async () => null,
});

const CATEGORIES = [
  "Transfer issue",
  "Airtime or data",
  "Bill payment",
  "Card",
  "Savings",
  "Account or verification",
  "Security concern",
  "Something else",
];

export function SupportPanel({
  reference: initialRef = "",
  category: initialCategory = "Transfer issue",
  email,
}: {
  reference?: string;
  category?: string;
  email: string;
}) {
  const [thread, setThread] = useState<SupportThread | null | undefined>(undefined);
  const [error, setError] = useState("");
  const [category, setCategory] = useState(initialCategory);
  const [reference, setReference] = useState(initialRef);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  // A failed load offers "Try again" instead of leaving a dead end.
  const [loadFailed, setLoadFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    setLoadFailed(false);
    supportThread()
      .then((t) => {
        if (!live) return;
        setThread(t);
        setError("");
      })
      .catch((e: unknown) => {
        if (!live) return;
        setThread(null);
        setLoadFailed(true);
        setError(words(e, "Your conversation with support could not be loaded right now."));
      });
    return () => {
      live = false;
    };
  }, [attempt]);

  const start = async (e: FormEvent) => {
    e.preventDefault();
    if (text.trim().length < 3 || busy) return;
    setBusy(true);
    setError("");
    try {
      const next = await sendSupportMessage({
        text: text.trim(),
        ...(reference.trim() ? { reference: reference.trim() } : {}),
        category,
      });
      setThread(next);
      setText("");
      setNote("Sent. The team replies here and you’ll get a notification.");
    } catch (err: unknown) {
      setError(words(err, "That didn’t send. Try again."));
    } finally {
      setBusy(false);
    }
  };

  const field =
    "mt-1.5 w-full min-w-0 rounded-xl border border-input bg-card px-3 text-base outline-none focus:border-primary focus:ring-2 focus:ring-ring/20";

  if (thread === undefined)
    return (
      <div className="flex h-40 items-center justify-center">
        <Loader2
          className="h-5 w-5 animate-spin text-muted-foreground"
          aria-label="Loading support"
        />
      </div>
    );

  return (
    <div className="space-y-4">
      <p className="rounded-xl bg-muted px-3 py-2.5 text-xs leading-relaxed text-muted-foreground">
        Talk to the Nella team right here. They will never ask for your PIN, your OTP or your bank
        password.
      </p>
      {thread && thread.status !== "resolved" ? (
        <SupportCard card={{ kind: "support", thread }} ctx={quietCtx(setNote)} />
      ) : (
        <form className="space-y-3" onSubmit={(e) => void start(e)}>
          {thread?.status === "resolved" && (
            <p className="text-xs text-muted-foreground">
              Your last conversation was resolved. Start a new one below.
            </p>
          )}
          <label className="block text-sm font-semibold">
            What is it about?
            <select
              className={`${field} h-12`}
              value={category}
              onChange={(e) => setCategory(e.target.value)}
            >
              {CATEGORIES.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </label>
          <label className="block text-sm font-semibold">
            Transaction reference{" "}
            <span className="font-normal text-muted-foreground">(optional)</span>
            <input
              className={`${field} h-12`}
              maxLength={60}
              autoCapitalize="characters"
              autoComplete="off"
              value={reference}
              onChange={(e) => setReference(e.target.value)}
              placeholder="From your receipt"
            />
          </label>
          <label className="block text-sm font-semibold">
            What happened?
            <textarea
              className={`${field} h-28 resize-none py-3`}
              maxLength={1000}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="Describe the problem without sensitive details"
            />
          </label>
          <Button
            type="submit"
            className="h-12 w-full rounded-full font-bold"
            disabled={busy || text.trim().length < 3}
          >
            {busy ? <Loader2 className="animate-spin" /> : <SendHorizontal />}
            Send to the Nella team
          </Button>
        </form>
      )}
      {note && <p className="text-sm font-semibold text-primary">{note}</p>}
      {error && <p className="text-sm text-destructive">{error}</p>}
      {loadFailed && (
        <div className="flex justify-center">
          <TryAgain
            onRetry={() => {
              setThread(undefined);
              setAttempt((n) => n + 1);
            }}
          />
        </div>
      )}
      <a
        className="flex h-11 items-center justify-center text-sm font-semibold text-muted-foreground"
        href={`mailto:${email}?subject=${encodeURIComponent(`Nella support — ${category}`)}`}
      >
        Or email {email}
      </a>
    </div>
  );
}

export function ScheduledPanel({ onMakePayment }: { onMakePayment: () => void }) {
  const [items, setItems] = useState<ScheduledItem[] | null>(null);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    listScheduled()
      .then((list) => {
        if (!live) return;
        setItems(list);
        setError("");
      })
      .catch((e: unknown) => {
        if (!live) return;
        setItems([]);
        setError(words(e, "Your scheduled payments could not be loaded right now."));
      });
    return () => {
      live = false;
    };
  }, [attempt]);
  if (items === null)
    return (
      <div className="flex h-40 items-center justify-center">
        <Loader2
          className="h-5 w-5 animate-spin text-muted-foreground"
          aria-label="Loading scheduled payments"
        />
      </div>
    );
  return (
    <div className="space-y-4">
      {items.length ? (
        // The card's own "Schedule a payment" button goes to the chat (it did nothing here).
        <ScheduledCard
          card={{ kind: "scheduled", items }}
          ctx={{ ...quietCtx(setNote), say: () => onMakePayment() }}
        />
      ) : (
        <p className="rounded-2xl border border-border p-4 text-sm text-muted-foreground">
          {error ||
            "Nothing scheduled. To set one up, tell Nella in the chat, e.g. “send 20k to Mama every month on the 1st” or “pay Chidi 5000 on Friday”."}
        </p>
      )}
      {note && <p className="text-sm font-semibold text-primary">{note}</p>}
      {error && !items.length ? (
        <div className="flex justify-center">
          <TryAgain
            onRetry={() => {
              setItems(null);
              setAttempt((n) => n + 1);
            }}
          />
        </div>
      ) : null}
      {items.length ? null : (
        <Button variant="outline" className="h-12 w-full" onClick={onMakePayment}>
          Schedule a payment in chat
        </Button>
      )}
    </div>
  );
}
