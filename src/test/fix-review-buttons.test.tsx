// 31 Dec 2026: the store shot 02-send-by-chat lost its "Approve payment" and
// "Edit details" buttons. The app still drew them under every review (the same
// build from 28d4f0bf framed the same way hides them too): the screenshot
// script framed the chat while its height was still settling and, when the
// breakdown and the buttons did not fit a 360x640 phone, led with "Payment
// breakdown" and pushed the buttons under the fold.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = resolve(__dirname, "../..");

type Frame = {
  tops: number[];
  bottom: number;
  viewport: number;
  lead?: number;
  gap?: number;
  keepBottom?: boolean;
};
const load = async () =>
  // @ts-expect-error a plain .mjs script, no types
  (await import("../../scripts/screenshot-frame.mjs")) as {
    frameScrollTop: (frame: Frame) => number;
  };

/** Is `bottom` fully inside the view once scrolled to `top`? */
const shows = (top: number, bottom: number, viewport: number) => bottom - top <= viewport;

// Measured on the Android shot (360x640): the conversation is 422 px tall,
// "Check the details" starts at 200, "Payment breakdown" at 271, and the
// buttons end at 693.
const ANDROID = { tops: [200, 271], bottom: 693, viewport: 422 };

describe("the review shot keeps Approve payment and Edit details in view", () => {
  it("on a small phone the buttons show in full when the frame keeps the bottom", async () => {
    const { frameScrollTop } = await load();
    const top = frameScrollTop({ ...ANDROID, keepBottom: true });
    expect(shows(top, ANDROID.bottom, ANDROID.viewport)).toBe(true);
    // 12 px of air under the buttons, never more scroll than that.
    expect(ANDROID.bottom - top).toBe(ANDROID.viewport - 12);
  });

  it("without keepBottom the last top leads (the shot that lost the buttons)", async () => {
    const { frameScrollTop } = await load();
    const top = frameScrollTop(ANDROID);
    expect(top).toBe(271 - 48);
    expect(shows(top, ANDROID.bottom, ANDROID.viewport)).toBe(false);
  });

  it("a phone tall enough leads with the first top that fits, as before", async () => {
    const { frameScrollTop } = await load();
    const tall = { tops: [200, 271], bottom: 693, viewport: 560 };
    expect(frameScrollTop({ ...tall, keepBottom: true })).toBe(152);
    expect(frameScrollTop(tall)).toBe(152);
    expect(shows(152, tall.bottom, tall.viewport)).toBe(true);
  });

  it("the send-by-chat scene waits for the name check and frames with keepBottom", () => {
    const src = readFileSync(resolve(ROOT, "scripts/capture-store-screenshots.mjs"), "utf8");
    const scene = src.slice(
      src.indexOf("async function payByChat"),
      src.indexOf("async function frame"),
    );
    expect(scene).toContain("getByText(/That account belongs to/)");
    expect(scene).toContain('getByRole("button", { name: "Edit details", exact: true })');
    expect(scene).toContain("{ keepBottom: true }");
    // The frame waits for the conversation's height to settle before measuring.
    expect(src).toContain('import { frameScrollTop } from "./screenshot-frame.mjs";');
    expect(src).toMatch(/clientHeight\);\s*if \(now === height\) break;/);
  });
});
