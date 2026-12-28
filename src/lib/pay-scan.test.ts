import { describe, expect, it } from "vitest";
import { NOT_A_PAY_CODE, payCodeFromScan } from "./pay-scan";

describe("scan to pay: what a QR code may start", () => {
  it("accepts the app's own pay links", () => {
    expect(payCodeFromScan("https://usenella.com/r/ABCD2345")).toBe("ABCD2345");
    expect(payCodeFromScan("https://www.usenella.com/r/abcd2345/")).toBe("ABCD2345");
    expect(payCodeFromScan("  https://usenella.com/r/ABCD2345\n")).toBe("ABCD2345");
    expect(payCodeFromScan("creative.lantid.nella://r/ABCD2345")).toBe("ABCD2345");
    expect(payCodeFromScan("creative.lantid.nella://pay?code=ABCD2345")).toBe("ABCD2345");
  });

  it("refuses everything that is not exactly a Nella pay link", () => {
    for (const bad of [
      "",
      "ABCD2345", // a bare code: a QR must be the link
      "hello world",
      "http://usenella.com/r/ABCD2345", // not https
      "https://usenella.com.evil.ng/r/ABCD2345",
      "https://evil.ng/r/ABCD2345",
      "https://evil.ng/?next=https://usenella.com/r/ABCD2345",
      "https://usenella.com@evil.ng/r/ABCD2345",
      "https://user:pw@usenella.com/r/ABCD2345",
      "https://usenella.com:8443/r/ABCD2345",
      "https://usenella.com/pay/AB-1234", // a business order page, not a request
      "https://usenella.com/r/ABCD2345/extra",
      "https://usenella.com/r/ABCD234", // too short
      "https://usenella.com/r/ABCD234O", // O is not in the code alphabet
      "https://usenella.com/r/ABCD2345 and more",
      "javascript:alert(1)",
      "upi://pay?pa=someone",
      "WIFI:S:home;T:WPA;P:secret;;",
      "0803 123 4567",
      `https://usenella.com/r/${"A".repeat(300)}`,
    ]) {
      expect(payCodeFromScan(bad), bad).toBeNull();
    }
    expect(payCodeFromScan(null as unknown as string)).toBeNull();
  });

  it("has the exact words for a wrong code", () => {
    expect(NOT_A_PAY_CODE).toBe("This isn’t a Nella payment code.");
  });
});
