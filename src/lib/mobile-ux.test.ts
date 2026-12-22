import { describe, expect, it } from "vitest";
import { formatPhone, loginPinReady, normalizePhone } from "./mobile-ux";

describe("mobile login", () => {
  it("formats a national phone number without changing its digits", () => {
    expect(formatPhone("08012345678")).toBe("801 234 5678");
    expect(formatPhone("+2348012345678")).toBe("801 234 5678");
    expect(formatPhone("7074430088")).toBe("707 443 0088");
    expect(formatPhone("0")).toBe("");
    expect(normalizePhone(formatPhone("07074430088"))).toBe("07074430088");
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
      "08074430088",
      "0807 443 0088",
      "8074430088",
      "+2348074430088",
      "+234 807 443 0088",
      "2348074430088",
    ]) {
      expect(normalizePhone(raw)).toBe("08074430088");
    }
  });
  it("refuses numbers that are not a Nigerian mobile line", () => {
    expect(normalizePhone("12345")).toBeNull();
    expect(normalizePhone("0807443008")).toBeNull();
    expect(normalizePhone("+447074430088")).toBeNull();
  });
});
