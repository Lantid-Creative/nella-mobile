import { useCallback, useEffect, useId, useRef, useState, type RefObject } from "react";
import {
  ArrowUp,
  ChevronLeft,
  ChevronUp,
  Loader2,
  Lock,
  Mic,
  Pencil,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { shouldSendOnEnter } from "@/hooks/use-chat-behavior";
import { useBackHandler } from "@/hooks/use-back-handler";
import { haptic } from "@/lib/chat-ux";
import { ApiError } from "@/lib/api";
import { AttachSheet, type Shortcut } from "./attach-sheet";
import { SuggestionChips } from "./suggestion-chips";
import {
  HOLD_MS,
  buttonKind,
  clock,
  initialComposer,
  isRecording,
  transition,
  type ComposerEvent,
  type ComposerState,
} from "./composer-machine";
import { MAX_RECORDING_S, useRecorder } from "./use-recorder";

export type { Shortcut } from "./attach-sheet";

/** A phone or tablet keyboard: Enter is a new line there, never Send. */
const touchKeyboard = () =>
  typeof window !== "undefined" && window.matchMedia("(pointer: coarse)").matches;

/**
 * Nella's composer: one rounded bar at the bottom of the chat.
 *
 *  [+]  Message Nella…                                   [mic ⇄ send]
 *
 * "+" opens the snap/shortcut sheet. The text field grows to five lines. The
 * right button is a microphone while the field is empty and morphs into a
 * send arrow as soon as there is text (150 ms, with a haptic tick). Hold the
 * microphone to talk: slide left to cancel, slide up to lock hands-free,
 * release to stop. What Nella heard comes back as an editable draft — it is
 * never sent on its own, and money always goes through review and approval.
 */
export function Composer({
  value,
  onChange,
  onSend,
  busy,
  inputRef,
  chips,
  showChips,
  onChip,
  voice,
  photos,
  onCamera,
  onLibrary,
  shortcuts,
  onShortcut,
  transcribe,
  onFocus,
  placeholder = "Message Nella…",
}: {
  value: string;
  onChange: (value: string) => void;
  /** `via` is "voice" when the words came from a voice note the customer approved. */
  onSend: (text: string, via?: "voice") => void;
  /** Nella is answering: sending waits. */
  busy: boolean;
  inputRef: RefObject<HTMLTextAreaElement | null>;
  chips: string[];
  showChips: boolean;
  onChip: (chip: string) => void;
  voice: boolean;
  photos: boolean;
  onCamera: () => void;
  onLibrary: () => void;
  shortcuts: Shortcut[];
  onShortcut: (prompt: string) => void;
  transcribe: (audio: Blob) => Promise<string>;
  onFocus?: () => void;
  placeholder?: string;
}) {
  const [state, setState] = useState<ComposerState>(() => initialComposer(value));
  const stateRef = useRef(state);
  const [attachOpen, setAttachOpen] = useState(false);
  const [draft, setDraft] = useState<string | null>(null);
  // Android back puts the "I heard" draft away before anything behind it.
  useBackHandler(draft !== null, () => setDraft(null));
  const holdTimer = useRef<number | null>(null);
  const origin = useRef<{ x: number; y: number } | null>(null);
  const attachId = useId();
  const transcribeRef = useRef(transcribe);
  transcribeRef.current = transcribe;

  const dispatchRef = useRef<(event: ComposerEvent) => void>(() => {});
  const recorder = useRecorder((message) => dispatchRef.current({ type: "cancel", hint: message }));
  const recorderRef = useRef(recorder);
  recorderRef.current = recorder;

  const dispatch = useCallback((event: ComposerEvent) => {
    const { state: next, effect } = transition(stateRef.current, event);
    if (next === stateRef.current) return;
    const entering = next.mode !== stateRef.current.mode;
    stateRef.current = next;
    setState(next);
    if (entering && (next.mode === "recording" || next.mode === "locked")) haptic(12);
    if (effect === "start") {
      void recorderRef.current.start().then((result) => {
        if (!result.ok) dispatchRef.current({ type: "cancel", hint: result.message || undefined });
      });
    } else if (effect === "discard") {
      recorderRef.current.discard();
      haptic(20);
    } else if (effect === "stop") {
      void recorderRef.current.stop().then(async (recording) => {
        if (!recording) {
          dispatchRef.current({ type: "done", hint: "Too short — hold the mic a little longer." });
          return;
        }
        try {
          const heard = await transcribeRef.current(recording.blob);
          if (!heard) {
            dispatchRef.current({
              type: "done",
              hint: "I couldn’t make that out. Try again a little closer to the phone.",
            });
            return;
          }
          setDraft(heard);
          dispatchRef.current({ type: "done" });
        } catch (error) {
          dispatchRef.current({
            type: "done",
            hint:
              error instanceof ApiError && error.status !== 0
                ? error.message
                : "Couldn’t send your voice note to Nella. Check your connection and try again.",
          });
        }
      });
    }
  }, []);
  dispatchRef.current = dispatch;

  // The field drives idle ⇄ typing; the morph gets a light tick.
  const kind = buttonKind(state, voice);
  const lastKind = useRef(kind);
  useEffect(() => {
    if (lastKind.current !== kind && (kind === "send" || lastKind.current === "send")) haptic(6);
    lastKind.current = kind;
  }, [kind]);
  useEffect(() => {
    dispatch({ type: "text", value });
  }, [value, dispatch]);

  // Grow to five lines, then scroll inside.
  useEffect(() => {
    const input = inputRef.current;
    if (!input) return;
    // Collapsing the field to measure it throws away its scroll position, so
    // on a short screen (keyboard up) the line being typed could end up below
    // the bar's edge. Keep the caret's line in view.
    const before = input.scrollTop;
    input.style.height = "0px";
    input.style.height = `${input.scrollHeight}px`;
    if (input.scrollHeight <= input.clientHeight) return;
    const caret = input.selectionEnd ?? input.value.length;
    input.scrollTop = caret >= input.value.length ? input.scrollHeight : before;
  }, [value, inputRef, state.mode]);

  // The keyboard opening shrinks the screen, and the field's cap with it,
  // after the text is already there: follow the caret then too.
  useEffect(() => {
    const input = inputRef.current;
    if (!input) return;
    const follow = () => {
      if (input.scrollHeight <= input.clientHeight) return;
      if ((input.selectionEnd ?? input.value.length) >= input.value.length)
        input.scrollTop = input.scrollHeight;
    };
    input.addEventListener("focus", follow);
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(follow);
    observer?.observe(input);
    return () => {
      input.removeEventListener("focus", follow);
      observer?.disconnect();
    };
  }, [inputRef, state.mode]);

  // A hint fades after a moment.
  useEffect(() => {
    if (!state.hint) return;
    const timer = window.setTimeout(
      () => {
        const current = stateRef.current;
        if (current.hint) {
          stateRef.current = { ...current, hint: null };
          setState(stateRef.current);
        }
        // A long hint (the microphone-permission sentence) stays long enough to read.
      },
      Math.max(2600, state.hint.length * 70),
    );
    return () => window.clearTimeout(timer);
  }, [state.hint]);

  // Hands-free recordings stop themselves at the limit.
  useEffect(() => {
    if (isRecording(state) && recorder.seconds >= MAX_RECORDING_S) dispatch({ type: "stop" });
  }, [recorder.seconds, state, dispatch]);

  // Leaving the app never keeps the microphone open.
  useEffect(() => {
    const away = () => {
      if (document.hidden)
        dispatchRef.current({ type: "cancel", hint: "Recording stopped when you left Nella." });
    };
    document.addEventListener("visibilitychange", away);
    window.addEventListener("pagehide", away);
    return () => {
      document.removeEventListener("visibilitychange", away);
      window.removeEventListener("pagehide", away);
    };
  }, []);

  const clearHold = () => {
    if (holdTimer.current !== null) window.clearTimeout(holdTimer.current);
    holdTimer.current = null;
  };

  const submit = () => {
    const text = value.trim();
    if (!text || busy) return;
    haptic(8);
    onSend(text);
  };

  const recording = isRecording(state);
  const locked = state.mode === "locked";
  const transcribing = state.mode === "transcribing";
  const cancelProgress = Math.min(1, Math.abs(state.drag.x) / 96);
  const lockProgress = Math.min(1, Math.abs(state.drag.y) / 80);

  return (
    <div className="nc-root relative">
      {draft !== null && (
        <div
          role="group"
          aria-label="What Nella heard"
          className="nc-draft message-enter mb-2 ml-auto max-w-[88%] rounded-[22px] rounded-br-md border border-primary/30 bg-card p-3 shadow-glow"
        >
          <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-primary">
            <Mic className="h-3.5 w-3.5" /> I heard
          </p>
          <p className="mt-1 whitespace-pre-wrap break-words text-[15px] leading-relaxed text-foreground">
            {draft}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            Nothing is sent until you tap Send. Payments still need your approval.
          </p>
          <div className="mt-2 flex items-center justify-end gap-2">
            <Button
              variant="ghost"
              size="none"
              type="button"
              aria-label="Discard what Nella heard"
              onClick={() => setDraft(null)}
              className="h-11 w-11 rounded-full"
            >
              <X className="h-4 w-4" />
            </Button>
            <Button
              variant="outline"
              size="none"
              type="button"
              onClick={() => {
                onChange(draft);
                setDraft(null);
                requestAnimationFrame(() => {
                  const input = inputRef.current;
                  input?.focus();
                  input?.setSelectionRange(input.value.length, input.value.length);
                });
              }}
              className="h-11 rounded-full px-4 text-sm font-semibold"
            >
              <Pencil /> Edit
            </Button>
            <Button
              size="none"
              type="button"
              disabled={busy}
              onClick={() => {
                const text = draft;
                setDraft(null);
                haptic(8);
                onSend(text, "voice");
              }}
              className="h-11 rounded-full px-5 text-sm font-bold"
            >
              <ArrowUp /> Send
            </Button>
          </div>
        </div>
      )}

      <SuggestionChips
        chips={chips}
        hidden={!showChips || !!value.trim() || recording || transcribing || draft !== null}
        disabled={busy}
        onPick={onChip}
      />

      {state.hint && (
        <p
          role="status"
          className="nc-hint message-enter absolute bottom-[calc(100%+0.25rem)] right-2 z-10 rounded-full bg-foreground px-3 py-1.5 text-xs font-semibold text-background shadow-lg"
        >
          {state.hint}
        </p>
      )}

      {attachOpen && (
        <AttachSheet
          id={attachId}
          photos={photos}
          shortcuts={shortcuts}
          onCamera={onCamera}
          onLibrary={onLibrary}
          onShortcut={onShortcut}
          onClose={() => setAttachOpen(false)}
        />
      )}

      <div
        className={`nc-bar ${recording ? "nc-bar-recording" : ""} flex items-end gap-1 rounded-[26px] border border-border bg-card p-1`}
      >
        {locked ? (
          <Button
            variant="plain"
            size="none"
            type="button"
            aria-label="Delete voice note"
            onClick={() => dispatch({ type: "cancel", hint: "Voice note deleted" })}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-destructive hover:bg-destructive/10"
          >
            <Trash2 className="h-5 w-5" />
          </Button>
        ) : (
          <Button
            variant="plain"
            size="none"
            type="button"
            data-attach-toggle=""
            disabled={recording || transcribing}
            aria-label="Snap or shortcuts"
            aria-haspopup="menu"
            aria-expanded={attachOpen}
            aria-controls={attachOpen ? attachId : undefined}
            onPointerDown={(event) => event.preventDefault()}
            onClick={() => {
              haptic(6);
              setAttachOpen((open) => !open);
            }}
            className={`nc-plus flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-accent hover:text-foreground ${attachOpen ? "nc-plus-open bg-accent text-foreground" : ""}`}
          >
            <Plus className="h-6 w-6" />
          </Button>
        )}

        {recording || transcribing ? (
          <div
            className="flex min-h-11 min-w-0 flex-1 items-center gap-2 overflow-hidden px-1"
            role="status"
            aria-live="polite"
            aria-label={
              transcribing
                ? "Nella is listening back"
                : `Recording ${clock(recorder.seconds)}${locked ? ", hands-free" : ""}`
            }
          >
            {transcribing ? (
              <span className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" /> Listening back…
              </span>
            ) : (
              <>
                <span className="nc-rec-dot h-2.5 w-2.5 shrink-0 rounded-full bg-destructive" />
                <span className="w-10 shrink-0 text-sm font-semibold tabular-nums text-foreground">
                  {clock(recorder.seconds)}
                </span>
                <Waveform levels={recorder.levels} />
                {!locked && (
                  <span
                    className="nc-slide-cancel flex shrink-0 items-center text-xs font-medium text-muted-foreground"
                    style={{
                      transform: `translateX(${state.drag.x * 0.6}px)`,
                      opacity: 1 - cancelProgress * 0.7,
                    }}
                  >
                    <ChevronLeft className="h-4 w-4" />
                    Slide to cancel
                  </span>
                )}
              </>
            )}
          </div>
        ) : (
          <textarea
            ref={inputRef}
            rows={1}
            value={value}
            onChange={(event) => onChange(event.target.value)}
            onFocus={() => {
              setAttachOpen(false);
              onFocus?.();
            }}
            onKeyDown={(event) => {
              if (
                shouldSendOnEnter(
                  {
                    key: event.key,
                    shiftKey: event.shiftKey,
                    isComposing: event.nativeEvent.isComposing,
                  },
                  touchKeyboard(),
                )
              ) {
                event.preventDefault();
                submit();
              }
            }}
            placeholder={placeholder}
            aria-label="Message Nella"
            // On a phone keyboard Enter makes a new line (the Send button
            // sends), so the key must not be drawn as "Send".
            enterKeyHint={touchKeyboard() ? "enter" : "send"}
            autoComplete="off"
            className="nc-input min-w-0 flex-1 resize-none bg-transparent px-1 text-base text-foreground placeholder:text-muted-foreground outline-none"
          />
        )}

        <div className="relative shrink-0">
          {state.mode === "recording" && (
            <div
              aria-hidden
              className="nc-lock pointer-events-none absolute bottom-[calc(100%+0.75rem)] left-1/2 flex w-10 -translate-x-1/2 flex-col items-center gap-1 rounded-full border border-border bg-card py-2 shadow-lg"
              style={{ transform: `translate(-50%, ${state.drag.y * 0.5}px)` }}
            >
              <Lock
                className="h-4 w-4 text-foreground"
                style={{ opacity: 0.5 + lockProgress * 0.5 }}
              />
              <ChevronUp className="nc-lock-chevron h-4 w-4 text-muted-foreground" />
            </div>
          )}
          <Button
            variant="plain"
            size="none"
            type="button"
            disabled={transcribing || (kind === "send" && !locked && (busy || !value.trim()))}
            aria-label={
              kind === "busy"
                ? "Working"
                : locked
                  ? "Stop and transcribe voice note"
                  : kind === "send"
                    ? "Send message"
                    : state.mode === "recording"
                      ? "Recording. Release to stop"
                      : "Hold to talk to Nella"
            }
            data-kind={kind}
            data-recording={state.mode === "recording" ? "" : undefined}
            className="nc-morph relative flex h-11 w-11 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-sm disabled:opacity-40"
            style={
              state.mode === "recording"
                ? {
                    transform: `translate(${state.drag.x * 0.25}px, ${state.drag.y * 0.25}px) scale(1.35)`,
                  }
                : undefined
            }
            onPointerDown={(event) => {
              if (kind === "send") {
                // Keep the keyboard up: the tap sends, the field keeps focus.
                event.preventDefault();
                return;
              }
              if (kind !== "mic" || event.button !== 0 || stateRef.current.mode !== "idle") return;
              event.preventDefault();
              setAttachOpen(false);
              origin.current = { x: event.clientX, y: event.clientY };
              try {
                event.currentTarget.setPointerCapture(event.pointerId);
              } catch {
                /* synthetic pointer */
              }
              dispatch({ type: "press" });
              clearHold();
              holdTimer.current = window.setTimeout(() => dispatch({ type: "hold" }), HOLD_MS);
            }}
            onPointerMove={(event) => {
              if (!origin.current || stateRef.current.mode !== "recording") return;
              dispatch({
                type: "move",
                dx: event.clientX - origin.current.x,
                dy: event.clientY - origin.current.y,
              });
            }}
            onPointerUp={() => {
              clearHold();
              if (!origin.current) return;
              origin.current = null;
              dispatch({ type: "release" });
            }}
            onPointerCancel={() => {
              clearHold();
              if (!origin.current) return;
              origin.current = null;
              dispatch({ type: "cancel" });
            }}
            onContextMenu={(event) => event.preventDefault()}
            onClick={(event) => {
              if (locked) {
                dispatch({ type: "stop" });
                return;
              }
              if (kind === "send") {
                submit();
                return;
              }
              // Keyboard and screen readers (no pointer): tap to start/stop hands-free.
              if (kind === "mic" && event.detail === 0) dispatch({ type: "toggle" });
            }}
          >
            <Mic className="nc-morph-icon h-5 w-5" data-on={kind === "mic" ? "" : undefined} />
            <ArrowUp
              className="nc-morph-icon nc-morph-send h-5 w-5"
              data-on={kind === "send" ? "" : undefined}
            />
            <Loader2
              className="nc-morph-icon h-5 w-5 animate-spin"
              data-on={kind === "busy" ? "" : undefined}
            />
          </Button>
        </div>
      </div>
    </div>
  );
}

function Waveform({ levels }: { levels: number[] }) {
  return (
    <span
      aria-hidden
      className="nc-wave flex h-7 min-w-0 flex-1 items-center gap-[3px] overflow-hidden"
    >
      {levels.map((level, index) => (
        <span
          key={index}
          className="w-[3px] shrink-0 rounded-full bg-primary"
          style={{ height: `${Math.round(6 + level * 22)}px`, opacity: 0.45 + level * 0.55 }}
        />
      ))}
    </span>
  );
}
