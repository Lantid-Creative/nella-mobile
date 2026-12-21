import { describe, expect, it } from "vitest";
import {
  CANCEL_DX,
  HOLD_HINT,
  LOCK_DY,
  buttonKind,
  clock,
  initialComposer,
  transition,
  type ComposerEvent,
  type ComposerState,
} from "./composer-machine";

function run(events: ComposerEvent[], start: ComposerState = initialComposer()) {
  const effects: string[] = [];
  let state = start;
  for (const event of events) {
    const next = transition(state, event);
    state = next.state;
    if (next.effect) effects.push(next.effect);
  }
  return { state, effects };
}

describe("composer state machine", () => {
  it("idle ⇄ typing follows the text, and the button morphs mic ⇄ send", () => {
    const idle = initialComposer();
    expect(buttonKind(idle, true)).toBe("mic");
    const typing = run([{ type: "text", value: "hi" }]).state;
    expect(typing.mode).toBe("typing");
    expect(buttonKind(typing, true)).toBe("send");
    expect(run([{ type: "text", value: "   " }], typing).state.mode).toBe("idle");
    // No voice on this device: the empty field shows a (disabled) send arrow.
    expect(buttonKind(idle, false)).toBe("send");
  });

  it("a quick tap shows the hold hint and never records", () => {
    const { state, effects } = run([{ type: "press" }, { type: "release" }]);
    expect(state.mode).toBe("idle");
    expect(state.hint).toBe(HOLD_HINT);
    expect(effects).toEqual([]);
  });

  it("hold records, release stops and transcribes, done returns to idle", () => {
    const { state, effects } = run([
      { type: "press" },
      { type: "hold" },
      { type: "move", dx: -10, dy: -5 },
      { type: "release" },
    ]);
    expect(state.mode).toBe("transcribing");
    expect(buttonKind(state, true)).toBe("busy");
    expect(effects).toEqual(["start", "stop"]);
    expect(run([{ type: "done" }], state).state.mode).toBe("idle");
  });

  it("sliding left far enough cancels and discards", () => {
    const { state, effects } = run([
      { type: "press" },
      { type: "hold" },
      { type: "move", dx: -40, dy: 0 },
      { type: "move", dx: -CANCEL_DX, dy: 0 },
      { type: "release" },
    ]);
    expect(state.mode).toBe("idle");
    expect(effects).toEqual(["start", "discard"]);
  });

  it("sliding up locks hands-free; release keeps recording; stop transcribes", () => {
    const locked = run([
      { type: "press" },
      { type: "hold" },
      { type: "move", dx: 0, dy: -LOCK_DY },
      { type: "release" },
    ]);
    expect(locked.state.mode).toBe("locked");
    expect(buttonKind(locked.state, true)).toBe("send");
    expect(locked.effects).toEqual(["start"]);
    const stopped = run([{ type: "stop" }], locked.state);
    expect(stopped.state.mode).toBe("transcribing");
    expect(stopped.effects).toEqual(["stop"]);
  });

  it("the bin and leaving the app cancel a hands-free recording", () => {
    const locked = run([{ type: "toggle" }]);
    expect(locked.state.mode).toBe("locked");
    expect(locked.effects).toEqual(["start"]);
    const cancelled = run([{ type: "cancel", hint: "left" }], locked.state);
    expect(cancelled.state).toMatchObject({ mode: "idle", hint: "left" });
    expect(cancelled.effects).toEqual(["discard"]);
  });

  it("drag is clamped and only tracked while recording", () => {
    const rec = run([{ type: "press" }, { type: "hold" }, { type: "move", dx: 30, dy: 20 }]).state;
    expect(rec.drag).toEqual({ x: 0, y: 0 });
    expect(run([{ type: "move", dx: -50, dy: 0 }]).state.mode).toBe("idle");
    expect(clock(67)).toBe("1:07");
  });
});
