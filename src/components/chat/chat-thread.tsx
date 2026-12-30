import { memo, useState, type ComponentProps } from "react";
import { AlertCircle, ChevronRight, ReceiptText, RefreshCw, RotateCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { LazyCardView as CardView } from "@/components/cards/lazy";
import { ErrorBoundary } from "@/components/error-boundary";
import { NellaMascot } from "@/components/nella-mascot";
import { MessageGestures, toggleReaction } from "@/components/message-gestures";
import type { CardContext } from "@/lib/cards";
import { paidLine, type ChatMsg } from "@/lib/chat-store";
import { dayLabel, filterChoices, groupInfo } from "@/lib/chat-ux";
import { MessageContent } from "./message-content";

/** The step forward in a choice row: drawn as the main button, not one of equals. */
const PRIMARY_CHOICES = new Set(["Approve payment", "Create request"]);

const time = (at: number) =>
  new Date(at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

/**
 * The conversation: day separators, grouped bubbles, Nella's live cards at
 * full width, tap-for-time, failed sends with retry, the typing bubble and
 * the in-thread choices of a payment being prepared.
 *
 * Memoised: the chat page re-renders on every key typed in the composer, and
 * the thread only needs to redraw when its own props change (the page passes
 * stable handlers).
 */
export const ChatThread = memo(function ChatThread({
  msgs,
  visibleCount,
  onEarlier,
  account,
  editablePreviewId,
  onEditPreview,
  typing,
  choices,
  choiceQuery,
  onChoiceQuery,
  onChoice,
  onReply,
  onPatch,
  onRetry,
  onRefetch,
  refetching,
  ctx,
}: {
  msgs: ChatMsg[];
  visibleCount: number;
  onEarlier: () => void;
  account: { accountNumber: string | null; bankName: string };
  /** The preview under review, which alone offers edits (null: none). */
  editablePreviewId: string | null;
  onEditPreview: NonNullable<ComponentProps<typeof MessageContent>["onEditPreview"]>;
  typing: boolean;
  choices: string[];
  choiceQuery: string;
  onChoiceQuery: (query: string) => void;
  onChoice: (choice: string) => void;
  onReply: (m: ChatMsg) => void;
  onPatch: (id: string, fn: (m: ChatMsg) => ChatMsg) => void;
  onRetry: (m: ChatMsg) => void;
  onRefetch: (m: ChatMsg) => void;
  refetching: ReadonlySet<string>;
  ctx: CardContext;
}) {
  const [shownTime, setShownTime] = useState<string | null>(null);
  const shown = msgs.slice(-visibleCount);
  const lastId = msgs[msgs.length - 1]?.id;
  const filtered = filterChoices(choices, choiceQuery);

  return (
    <div role="log" aria-label="Conversation with Nella" aria-live="polite" className="py-4">
      {msgs.length > visibleCount && (
        <Button variant="outline" className="mb-4 h-11 w-full rounded-full" onClick={onEarlier}>
          Earlier messages
        </Button>
      )}
      {shown.map((m, index) => {
        const g = groupInfo(shown, index);
        const mine = m.role === "user";
        const showTime = shownTime === m.id || m.id === lastId;
        const cards = m.cards ?? [];
        return (
          <div key={m.id} className={g.firstInGroup ? (index ? "mt-4" : "") : "mt-1"}>
            {g.newDay && (
              <p className="nc-day sticky top-1 z-[1] mb-3 mt-1 text-center">
                <span className="rounded-full bg-muted/90 px-3 py-1 text-xs font-semibold text-muted-foreground shadow-sm backdrop-blur">
                  {dayLabel(m.at)}
                </span>
              </p>
            )}
            <div
              id={`msg-${m.id}`}
              className={`message-enter flex ${mine ? "justify-end" : "justify-start"}`}
              onClick={(event) => {
                if ((event.target as HTMLElement).closest("button,a,input,audio,[role=option]"))
                  return;
                setShownTime((id) => (id === m.id ? null : m.id));
              }}
            >
              {!mine &&
                (g.lastInGroup && !cards.length ? (
                  <NellaMascot small className="mr-2 h-7 w-7 shrink-0 self-end" />
                ) : (
                  <span className="mr-2 w-7 shrink-0" aria-hidden />
                ))}
              {(m.text || m.card || m.media || m.replyTo) && (
                <div className={`min-w-0 max-w-[85%] ${m.failed ? "opacity-70" : ""}`}>
                  <MessageGestures
                    copyText={m.text}
                    mine={mine}
                    reactions={m.reactions}
                    onReply={() => onReply(m)}
                    onReact={(emoji) =>
                      onPatch(m.id, (x) => ({
                        ...x,
                        reactions: toggleReaction(x.reactions, emoji),
                      }))
                    }
                  >
                    <ErrorBoundary name="chat_message" resetKey={m} variant="inline">
                      <MessageContent
                        m={m}
                        account={account}
                        onEditPreview={m.id === editablePreviewId ? onEditPreview : undefined}
                      />
                    </ErrorBoundary>
                  </MessageGestures>
                </div>
              )}
            </div>
            {cards.length > 0 && (
              <div className="nc-cards mt-2 space-y-3 pl-9">
                {cards.map((card, i) => (
                  <div key={`${m.id}-${i}`} className="message-enter w-full">
                    <ErrorBoundary name={`chat_card:${card.kind}`} resetKey={card}>
                      <CardView card={card} ctx={ctx} />
                    </ErrorBoundary>
                  </div>
                ))}
              </div>
            )}
            {/* Only on the line saved for a restart: live, the receipt is already drawn below. */}
            {!m.card &&
              m.paid &&
              !m.paid.scheduled &&
              m.role === "nella" &&
              m.text === paidLine(m.paid) && (
                <div className="mt-1.5 pl-9">
                  <Button
                    variant="outline"
                    size="none"
                    disabled={refetching.has(m.id)}
                    onClick={() => onRefetch(m)}
                    className="h-11 rounded-full px-4 text-xs font-semibold"
                  >
                    <ReceiptText className={refetching.has(m.id) ? "animate-pulse" : ""} />
                    {refetching.has(m.id) ? "Loading…" : "Show receipt"}
                  </Button>
                </div>
              )}
            {!cards.length && !m.paid && m.refetch && m.role === "nella" && (
              <div className="mt-1.5 pl-9">
                <Button
                  variant="outline"
                  size="none"
                  disabled={refetching.has(m.id)}
                  onClick={() => onRefetch(m)}
                  className="h-11 rounded-full px-4 text-xs font-semibold"
                >
                  <RefreshCw className={refetching.has(m.id) ? "animate-spin" : ""} />
                  {refetching.has(m.id) ? "Loading…" : "Show the latest"}
                </Button>
                <p className="mt-1 text-xs text-muted-foreground">
                  Figures aren’t kept on this phone. Tap to load them fresh.
                </p>
              </div>
            )}
            {m.failed ? (
              <div className="mt-1 flex justify-end">
                <Button
                  variant="plain"
                  size="none"
                  onClick={() => onRetry(m)}
                  className="flex h-11 items-center gap-1.5 rounded-full px-3 text-xs font-semibold text-destructive hover:bg-destructive/10"
                >
                  <AlertCircle className="h-4 w-4" />
                  Not sent · Tap to retry
                  <RotateCw className="h-3.5 w-3.5" />
                </Button>
              </div>
            ) : (
              showTime && (
                <p
                  className={`nc-time mt-1 text-xs text-muted-foreground ${mine ? "text-right" : "pl-9"}`}
                >
                  {m.source === "inbox" ? "Alert · " : m.source === "whatsapp" ? "WhatsApp · " : ""}
                  {time(m.at)}
                </p>
              )
            )}
          </div>
        );
      })}

      {typing && (
        <div
          role="status"
          aria-label="Nella is typing"
          className="message-enter mt-4 flex items-end gap-2"
        >
          <NellaMascot small className="h-7 w-7 shrink-0" />
          <div className="nc-typing flex items-center gap-1 rounded-[20px] rounded-bl-md border border-border bg-card px-4 py-3">
            {[0, 1, 2].map((i) => (
              <span
                key={i}
                className="nc-typing-dot h-2 w-2 rounded-full bg-primary"
                style={{ animationDelay: `${i * 160}ms` }}
              />
            ))}
          </div>
        </div>
      )}

      {!typing &&
        choices.length > 0 &&
        (choices.length > 4 ? (
          <div
            className="glass message-enter ml-9 mt-3 flex max-w-xs flex-col overflow-hidden rounded-2xl"
            role="listbox"
            aria-label="Choose an option"
          >
            <p className="border-b border-border/60 px-4 py-2 text-xs font-medium text-muted-foreground">
              Tap to choose
            </p>
            {choices.length > 8 && (
              <input
                value={choiceQuery}
                onChange={(e) => onChoiceQuery(e.target.value)}
                placeholder="Search"
                aria-label="Search options"
                className="h-11 border-b border-border/60 bg-transparent px-4 text-base outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
            )}
            <div className="max-h-72 overflow-y-auto">
              {filtered.length === 0 && (
                <p className="px-4 py-3 text-sm text-muted-foreground">
                  No match. Type it in the chat instead.
                </p>
              )}
              {filtered.map((choice) => (
                <Button
                  variant="plain"
                  size="none"
                  key={choice}
                  type="button"
                  role="option"
                  aria-selected="false"
                  className="flex min-h-11 w-full items-center justify-between gap-2 whitespace-normal border-b border-border/40 px-4 py-2.5 text-left text-sm last:border-b-0 hover:bg-accent/50 active:bg-accent"
                  onClick={() => onChoice(choice)}
                >
                  <span className="min-w-0 flex-1">{choice}</span>
                  <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                </Button>
              ))}
            </div>
          </div>
        ) : (
          <div className="message-enter mt-3 flex flex-wrap gap-2 pl-9" aria-label="Chat replies">
            {choices.map((choice) => (
              <Button
                key={choice}
                variant={PRIMARY_CHOICES.has(choice) ? "default" : "outline"}
                className="min-h-11 max-w-full whitespace-normal rounded-full"
                onClick={() => onChoice(choice)}
              >
                {choice}
              </Button>
            ))}
          </div>
        ))}
    </div>
  );
});
