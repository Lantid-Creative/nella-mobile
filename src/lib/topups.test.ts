import { describe, expect, it } from "vitest";
import { defaultStart, lagosDate, readTopup, readTopupAsk, startFromDate } from "./topups";

describe("topups", () => {
  it("reads the chat's ask into a prefill", () => {
    expect(readTopupAsk("top up my MTN ₦1,000 every Monday")).toMatchObject({
      category: "airtime",
      network: "mtn",
      amountNaira: 1000,
      repeat: "weekly",
      weekday: 1,
    });
    expect(readTopupAsk("renew my 2GB data monthly")).toMatchObject({
      category: "data",
      size: "2GB",
      repeat: "monthly",
    });
    expect(readTopupAsk("recharge 0803 000 6666 with 2k airtime weekly")).toMatchObject({
      phone: "08030006666",
      amountNaira: 2000,
    });
  });
  it("dates are Lagos 9:00 AM", () => {
    // Mon 28 Dec 2026, 10:00 Lagos → Tue 29 Dec, 9:00.
    const now = Date.UTC(2026, 11, 28, 9, 0);
    expect(defaultStart(now)).toBe("2026-12-29T08:00:00.000Z");
    expect(defaultStart(now, 5)).toBe("2027-01-01T08:00:00.000Z");
    expect(lagosDate("2026-12-29T08:00:00.000Z")).toBe("2026-12-29");
    expect(startFromDate("2026-12-29")).toBe("2026-12-29T08:00:00.000Z");
    expect(startFromDate("29/12/2026")).toBeNull();
  });
  it("reads a top-up defensively", () => {
    expect(
      readTopup({ id: "1", category: "data", status: "paused", amountKobo: 100 }),
    ).toMatchObject({
      id: "1",
      category: "data",
      status: "paused",
      repeat: "weekly",
    });
    expect(readTopup({})).toBeNull();
  });
});
