import { describe, expect, it, vi } from "vitest";

let listener: ((e: { url: string }) => void) | null = null;
vi.mock("./native", () => ({ isNativeShell: () => true }));
vi.mock("@capacitor/app", () => ({
  App: {
    addListener: vi.fn(async (_name: string, fn: (e: { url: string }) => void) => {
      listener = fn;
      return { remove: vi.fn() };
    }),
    getLaunchUrl: vi.fn(async () => ({ url: "https://usenella.com/r/HAPPY234" })),
  },
}));

const { initRequestLinks } = await import("./deep-links");

describe("initRequestLinks", () => {
  it("opens the pay flow for a launch link once and for later request links only", async () => {
    const codes: string[] = [];
    const stop = initRequestLinks((c) => codes.push(c));
    await vi.waitFor(() => expect(codes).toEqual(["HAPPY234"]));
    listener!({ url: "https://usenella.com/r/ABCD2345" });
    listener!({ url: "creative.lantid.nella://chat?do=send" });
    listener!({ url: "https://usenella.com/about" });
    await vi.waitFor(() => expect(codes).toEqual(["HAPPY234", "ABCD2345"]));
    stop();
    // A second subscription (the chat remounting) does not replay the launch link.
    const again: string[] = [];
    initRequestLinks((c) => again.push(c))();
    await new Promise((r) => setTimeout(r, 20));
    expect(again).toEqual([]);
  });
});
