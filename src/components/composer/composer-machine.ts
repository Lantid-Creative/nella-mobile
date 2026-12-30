// The composer's state machine (app v2, Dec 2026).
//
// One button on the right does three jobs: a microphone while the field is
// empty, a send arrow once there is text, and — while a hands-free recording
// runs — "stop and transcribe". Voice is press-and-hold:
//
//   idle ──press──▶ pressing ──(held 180 ms)──▶ recording ──release──▶ transcribing ──▶ idle
//                      │                          │  ├─ slide left ≥ 96 px ──▶ idle (discarded)
//                      └─ released early ─▶ idle  │  └─ slide up ≥ 80 px ──▶ locked (hands-free)
//                         ("Hold to talk")        └─ cancel (app hidden, error) ──▶ idle
//   locked ──stop──▶ transcribing · locked ──cancel (bin)──▶ idle
//   idle ⇄ typing follows the text field.
//
// Pure: the component runs the returned effect (start/stop/discard the
// recorder) so every path is testable without a microphone.

export type ComposerMode = "idle" | "typing" | "pressing" | "recording" | "locked" | "transcribing";

export type ComposerState = {
  mode: ComposerMode;
  /** Finger travel while recording, clamped: negative x = toward cancel, negative y = toward lock. */
  drag: { x: number; y: number };
  hint: string | null;
};

export type ComposerEvent =
  | { type: "text"; value: string }
  | { type: "press" }
  | { type: "hold" }
  | { type: "move"; dx: number; dy: number }
  | { type: "release" }
  /** Keyboard / screen reader: start hands-free, or stop it. */
  | { type: "toggle" }
  | { type: "stop" }
  | { type: "cancel"; hint?: string | undefined }
  | { type: "done"; hint?: string | undefined };

export type ComposerEffect = "start" | "stop" | "discard" | null;

export const HOLD_MS = 180;
export const CANCEL_DX = 96;
export const LOCK_DY = 80;
// Releasing only makes a draft ("I heard …") that the customer sends or edits.
export const HOLD_HINT = "Hold to talk, release to check what Nella heard";

export const initialComposer = (text = ""): ComposerState => ({
  mode: text.trim() ? "typing" : "idle",
  drag: { x: 0, y: 0 },
  hint: null,
});

const still = { x: 0, y: 0 };

export function transition(
  state: ComposerState,
  event: ComposerEvent,
): { state: ComposerState; effect: ComposerEffect } {
  const to = (
    mode: ComposerMode,
    extra: Partial<ComposerState> = {},
    effect: ComposerEffect = null,
  ) => ({
    state: { ...state, mode, drag: still, ...extra },
    effect,
  });
  const same = { state, effect: null as ComposerEffect };

  switch (event.type) {
    case "text":
      if (state.mode !== "idle" && state.mode !== "typing") return same;
      return to(event.value.trim() ? "typing" : "idle", { hint: null });
    case "press":
      return state.mode === "idle" ? to("pressing", { hint: null }) : same;
    case "hold":
      return state.mode === "pressing" ? to("recording", {}, "start") : same;
    case "toggle":
      if (state.mode === "idle") return to("locked", { hint: null }, "start");
      if (state.mode === "locked" || state.mode === "recording")
        return to("transcribing", {}, "stop");
      return same;
    case "move": {
      if (state.mode !== "recording") return same;
      if (event.dx <= -CANCEL_DX) return to("idle", { hint: "Voice note cancelled" }, "discard");
      if (event.dy <= -LOCK_DY) return to("locked");
      return {
        state: {
          ...state,
          drag: {
            x: Math.max(-CANCEL_DX, Math.min(0, event.dx)),
            y: Math.max(-LOCK_DY, Math.min(0, event.dy)),
          },
        },
        effect: null,
      };
    }
    case "release":
      if (state.mode === "pressing") return to("idle", { hint: HOLD_HINT });
      if (state.mode === "recording") return to("transcribing", {}, "stop");
      return same;
    case "stop":
      return state.mode === "recording" || state.mode === "locked"
        ? to("transcribing", {}, "stop")
        : same;
    case "cancel":
      if (state.mode === "recording" || state.mode === "locked")
        return to("idle", { hint: event.hint ?? null }, "discard");
      if (state.mode === "pressing" || state.mode === "transcribing")
        return to("idle", { hint: event.hint ?? null });
      return same;
    case "done":
      return state.mode === "transcribing" ? to("idle", { hint: event.hint ?? null }) : same;
  }
}

/** What the morphing button shows. */
export function buttonKind(state: ComposerState, voiceEnabled: boolean): "mic" | "send" | "busy" {
  if (state.mode === "transcribing") return "busy";
  if (state.mode === "typing" || state.mode === "locked") return "send";
  return voiceEnabled ? "mic" : "send";
}

/** True while the microphone is open. */
export const isRecording = (state: ComposerState) =>
  state.mode === "recording" || state.mode === "locked";

/** "0:07" */
export function clock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}
