import { describe, expect, it } from "vitest";
import { canPickContact, contactNumbers, normaliseNigerianPhone, pickContact } from "./contacts";

describe("contact numbers", () => {
  it("writes a Nigerian mobile number one way, however the contact saved it", () => {
    for (const raw of [
      "08031234567",
      "0803 123 4567",
      "0803-123-4567",
      "(0803) 123 4567",
      "+2348031234567",
      "+234 803 123 4567",
      "+234 (0) 803 123 4567",
      "2348031234567",
      "23408031234567",
      "8031234567",
      "002348031234567",
      "0092348031234567",
    ]) {
      expect(normaliseNigerianPhone(raw), raw).toBe("08031234567");
    }
    expect(normaliseNigerianPhone("+234 701 234 5678")).toBe("07012345678");
    expect(normaliseNigerianPhone("09161234567")).toBe("09161234567");
  });

  it("refuses what is not a Nigerian mobile number", () => {
    for (const raw of [
      "",
      "abc",
      "012345678", // a landline
      "0803123456", // too short
      "080312345678", // too long
      "+44 7911 123456",
      "+1 415 555 2671",
      "0123456789", // a bank account number
      "05031234567",
    ]) {
      expect(normaliseNigerianPhone(raw), raw).toBeNull();
    }
    expect(normaliseNigerianPhone(undefined as unknown as string)).toBeNull();
  });

  it("keeps each of a contact's numbers once, in order, without the foreign ones", () => {
    expect(
      contactNumbers([
        "+234 803 123 4567",
        "0803 123 4567",
        null,
        "+44 7911 123456",
        undefined,
        "0701 234 5678",
      ]),
    ).toEqual(["08031234567", "07012345678"]);
    expect(contactNumbers([])).toEqual([]);
  });

  it("is hidden in the browser and never throws there", async () => {
    expect(canPickContact()).toBe(false);
    const picked = await pickContact();
    expect(["failed", "cancelled", "denied"]).toContain(picked.kind);
  });
});
