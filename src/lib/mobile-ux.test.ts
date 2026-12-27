import { describe, expect, it } from "vitest";
import { formatPhone, loginPinReady, normalizePhone } from "./mobile-ux";

describe("mobile login", () => {
  it("formats a national phone number without changing its digits", () => {
    expect(formatPhone("08012345678")).toBe("801 234 5678");
    expect(formatPhone("+2348012345678")).toBe("801 234 5678");
    expect(formatPhone("8031234567")).toBe("803 123 4567");
    expect(formatPhone("0")).toBe("");
    expect(normalizePhone(formatPhone("08031234567"))).toBe("08031234567");
  });
  it("only auto-submits after four PIN digits and a valid phone", () => {
    expect(loginPinReady("0801 234 5678", "123")).toBe(false);
    expect(loginPinReady("0801 234 5678", "1234")).toBe(true);
    expect(loginPinReady("0801", "1234")).toBe(false);
  });
});

describe("phone normalisation", () => {
  it("accepts every shape the same line can be typed in", () => {
    for (const raw of [
      "08031234567",
      "0803 123 4567",
      "8031234567",
      "+2348031234567",
      "+234 803 123 4567",
      "2348031234567",
    ]) {
      expect(normalizePhone(raw)).toBe("08031234567");
    }
  });
  it("refuses numbers that are not a Nigerian mobile line", () => {
    expect(normalizePhone("12345")).toBeNull();
    expect(normalizePhone("0803123456")).toBeNull();
    expect(normalizePhone("+448031234567")).toBeNull();
  });
});
