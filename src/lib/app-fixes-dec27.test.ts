// Owner's list, 27 Dec 2026: log out that always signs out, menus that can
// leave for another screen, statements, WhatsApp → app sync, ambassadors and
// the phone camera's picture data.
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { bestEffort } from "./logout";
import { useServiceNavigation } from "@/hooks/use-service-navigation";
import { dayWords, lagosDay, rangeFor } from "@/components/statement-download";
import { readWhatsApp } from "./whatsapp-sync";
import { readAmbassador } from "@/components/referrals-panel";
import { base64Blob } from "./native-camera";

afterEach(() => vi.useRealTimers());

describe("signing out never waits on a stuck step", () => {
  it("moves on when a step never answers", async () => {
    vi.useFakeTimers();
    let done = false;
    const p = bestEffort(() => new Promise(() => undefined), 4000).then(() => (done = true));
    await vi.advanceTimersByTimeAsync(3999);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(2);
    await p;
    expect(done).toBe(true);
  });
  it("moves on when a step throws, even synchronously", async () => {
    await expect(bestEffort(() => Promise.reject(new Error("plugin")))).resolves.toBeUndefined();
    await expect(
      bestEffort(() => {
        throw new Error("sync");
      }),
    ).resolves.toBeUndefined();
  });
});

describe("leaving the menu for another screen", () => {
  it("goes on only after the history has stepped back", async () => {
    vi.useFakeTimers();
    const { result } = renderHook(() => useServiceNavigation());
    act(() => result.current.setMenu(true));
    const go = vi.fn();
    const back = vi.spyOn(window.history, "go").mockImplementation(() => undefined);
    act(() => result.current.leave(go));
    expect(back).toHaveBeenCalledWith(-1);
    expect(go).not.toHaveBeenCalled();
    act(() => {
      window.dispatchEvent(new PopStateEvent("popstate", { state: null }));
    });
    expect(go).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(600);
    expect(go).toHaveBeenCalledTimes(1);
    back.mockRestore();
  });
  it("goes at once when nothing is open", () => {
    const { result } = renderHook(() => useServiceNavigation());
    const go = vi.fn();
    act(() => result.current.leave(go));
    expect(go).toHaveBeenCalledTimes(1);
  });
});

describe("statement dates", () => {
  const now = new Date("2026-12-27T10:00:00Z");
  it("this month, last month and three months end no later than today", () => {
    expect(rangeFor("this_month", now)).toEqual({ from: "2026-12-01", to: "2026-12-27" });
    expect(rangeFor("last_month", now)).toEqual({ from: "2026-11-01", to: "2026-11-30" });
    expect(rangeFor("three_months", now)).toEqual({ from: "2026-10-01", to: "2026-12-27" });
  });
  it("the chosen range reads as words on screen", () => {
    expect(dayWords("2026-12-01")).toBe("1 Dec 2026");
    expect(dayWords("not a day")).toBe("not a day");
  });
  it("January's last month is December of last year", () => {
    expect(rangeFor("last_month", new Date("2027-01-05T10:00:00Z"))).toEqual({
      from: "2026-12-01",
      to: "2026-12-31",
    });
  });
  it("days are Lagos days", () => {
    expect(lagosDay(new Date("2026-12-31T23:30:00Z"))).toBe("2027-01-01");
  });
});

describe("WhatsApp messages for the app chat", () => {
  it("keeps good rows and drops junk", () => {
    const r = readWhatsApp({
      items: [
        { id: 1, at: "2026-12-27T09:00:00Z", from: "you", text: "balance" },
        { id: "2", at: "2026-12-27T09:00:05Z", from: "nella", text: " Your balance is… " },
        { id: "3", at: "not a date", from: "you", text: "x" },
        { id: "4", at: "2026-12-27T09:01:00Z", from: "you", text: "" },
        null,
      ],
      next: "2026-12-27T09:00:05Z",
    });
    expect(r.items).toEqual([
      { id: "1", at: "2026-12-27T09:00:00Z", from: "you", text: "balance" },
      { id: "2", at: "2026-12-27T09:00:05Z", from: "nella", text: "Your balance is…" },
    ]);
    expect(r.next).toBe("2026-12-27T09:00:05Z");
  });
  it("an older server's answer is just empty", () => {
    expect(readWhatsApp({ ok: false })).toEqual({ items: [], next: null });
  });
});

describe("ambassador status", () => {
  it("reads an ambassador's numbers", () => {
    const s = readAmbassador({
      status: "ambassador",
      eligible: true,
      reason: "",
      ambassador: {
        level: "Pro",
        referrals: 12,
        earningsKobo: "500000",
        paidOutKobo: 200000,
        payouts: [{ at: "2026-12-01", amountKobo: 200000, reference: "AMB1" }],
      },
    });
    expect(s.status).toBe("ambassador");
    expect(s.ambassador).toEqual({
      level: "Pro",
      referrals: 12,
      earningsKobo: 500000,
      paidOutKobo: 200000,
      payouts: [{ at: "2026-12-01", amountKobo: 200000, reference: "AMB1" }],
    });
  });
  it("an unknown answer means not applied", () => {
    expect(readAmbassador(null)).toEqual({ status: "none", eligible: false, reason: "" });
  });
});

describe("photo data from the phone camera", () => {
  it("turns base64 into the image bytes", () => {
    const blob = base64Blob("data:image/jpeg;base64,/9j/4AAQ", "image/jpeg");
    expect(blob.type).toBe("image/jpeg");
    // 8 base64 characters are 6 bytes (FF D8 FF E0 00 10, a JPEG start).
    expect(blob.size).toBe(6);
  });
});
