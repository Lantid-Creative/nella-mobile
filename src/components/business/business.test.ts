import { describe, expect, it } from "vitest";
import { tabsFor } from "./business-workspace";
import { koboFromTyped } from "./business-money";
import { orderStatusWords } from "./business-sales";
import { phoneWords } from "./business-ui";
import { businessPushTab, pushOpenTarget } from "@/lib/notification-route";

describe("business tabs by role", () => {
  const all = { bookings: true, agent: true };
  it("owner of a business with both sees every tab, money included", () => {
    expect(tabsFor("Owner", all, "both")).toEqual([
      "today",
      "orders",
      "sell",
      "money",
      "bookings",
      "chats",
    ]);
  });
  it("a cashier never sees money or chats", () => {
    const t = tabsFor("Cashier", all, "both");
    expect(t).not.toContain("money");
    expect(t).not.toContain("chats");
    expect(t).toContain("sell");
  });
  it("an accountant sees money but not the till", () => {
    const t = tabsFor("Accountant", all, "both");
    expect(t).toContain("money");
    expect(t).not.toContain("sell");
  });
  it("a sales-agent-only business has no money tab", () => {
    expect(tabsFor("Owner", all, "agent")).not.toContain("money");
  });
});

describe("amounts typed in naira", () => {
  it("reads plain, comma and kobo amounts", () => {
    expect(koboFromTyped("50000")).toBe(5_000_000);
    expect(koboFromTyped("₦12,500.50")).toBe(1_250_050);
    expect(koboFromTyped(" 100 ")).toBe(10_000);
  });
  it("refuses anything that is not an amount", () => {
    expect(koboFromTyped("")).toBeNaN();
    expect(koboFromTyped("12.345")).toBeNaN();
    expect(koboFromTyped("-5")).toBeNaN();
    expect(koboFromTyped("abc")).toBeNaN();
  });
});

describe("business notifications", () => {
  it("open the business side on the tab the server names", () => {
    expect(pushOpenTarget({ open: "business" })).toBe("business");
    expect(businessPushTab({ tab: "orders" })).toBe("orders");
    expect(businessPushTab({ tab: "money" })).toBe("money");
  });
  it("fall back to Today for an unknown tab", () => {
    expect(businessPushTab({ tab: "admin" })).toBe("today");
    expect(businessPushTab(null)).toBe("today");
  });
  it("leave personal pushes alone", () => {
    expect(pushOpenTarget({ open: "chat" })).toBe("chat");
    expect(pushOpenTarget({ open: "security" })).toBe("security");
  });
});

describe("business words on screen", () => {
  it("an order status the app does not know yet reads as words, not CODE_CASE", () => {
    expect(orderStatusWords("PENDING")).toBe("Not paid");
    expect(orderStatusWords("OUT_FOR_DELIVERY")).toBe("Out for delivery");
  });
  it("a customer's number reads as +234 803 123 4567", () => {
    expect(phoneWords("2348031234567")).toBe("+234 803 123 4567");
    expect(phoneWords("08031234567")).toBe("+234 803 123 4567");
    expect(phoneWords("+44 20 7946 0000")).toBe("+44 20 7946 0000");
    expect(phoneWords(null)).toBe("");
  });
});
