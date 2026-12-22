import { describe, expect, it, vi } from "vitest";
import { handleBack, pushBackHandler, runBackHandlers } from "./back-stack";

describe("back stack", () => {
  it("runs the newest handler only, then falls through when it has nothing to undo", () => {
    const calls: string[] = [];
    const offSheet = pushBackHandler(() => void calls.push("sheet"));
    const offStep = pushBackHandler(() => {
      calls.push("step");
      return false;
    });
    expect(runBackHandlers()).toBe(true);
    expect(calls).toEqual(["step", "sheet"]);
    offStep();
    offSheet();
    expect(runBackHandlers()).toBe(false);
  });

  it("walks history when nothing is open and exits only on the first screen", () => {
    const back = vi.spyOn(window.history, "back").mockImplementation(() => {});
    const exit = vi.fn();
    handleBack(true, exit);
    expect(back).toHaveBeenCalledTimes(1);
    expect(exit).not.toHaveBeenCalled();
    handleBack(false, exit);
    expect(exit).toHaveBeenCalledTimes(1);
    const off = pushBackHandler(() => {});
    handleBack(false, exit);
    expect(exit).toHaveBeenCalledTimes(1);
    off();
    back.mockRestore();
  });
});
