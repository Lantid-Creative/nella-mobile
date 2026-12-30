import { beforeEach, describe, expect, it } from "vitest";
import {
  clearAllChats,
  loadChat,
  maskAmounts,
  maskNumbers,
  persistableMessages,
  saveChat,
  type ChatMsg,
} from "./chat-store";

const at = 1_700_000_000_000;

beforeEach(() => localStorage.clear());

describe("chat transcript on the device", () => {
  it("keeps plain conversation only: no cards, no money answers, numbers masked", () => {
    const msgs: ChatMsg[] = [
      { id: "1", role: "user", text: "send 5000 to 0123456789 gtb", at },
      {
        id: "2",
        role: "nella",
        text: "Here's your Nella wallet.",
        card: { kind: "balance", amount: "₦9,000.00" },
        at,
      },
      { id: "3", role: "nella", text: "Your last 2 transactions: …", ephemeral: true, at },
      { id: "4", role: "nella", text: "What’s this transfer for?", at },
    ];
    expect(saveChat("8012345678", msgs)).toBe(true);
    const saved = loadChat("8012345678");
    expect(saved.map((m) => m.id)).toEqual(["1", "4"]);
    expect(saved[0]?.text).toBe("send 5000 to ••••••6789 gtb");
    expect(localStorage.getItem("nella.chat.v2.8012345678")).not.toContain("9,000");
  });

  it("cleans transcripts saved by older builds on load", () => {
    localStorage.setItem(
      "nella.chat.v2.8012345678",
      JSON.stringify([
        {
          id: "a",
          role: "nella",
          text: "Here's your receipt.",
          card: { kind: "receipt", title: "MONEY SENT", amount: 5, rows: [] },
          at,
        },
        { id: "b", role: "user", text: "meter 45012345678", at },
      ]),
    );
    const loaded = loadChat("8012345678");
    expect(loaded).toHaveLength(1);
    expect(loaded[0]?.text).toBe("meter •••••••5678");
  });

  it("sign-out removes every transcript", () => {
    saveChat("8012345678", [{ id: "1", role: "user", text: "hi", at }]);
    saveChat("8099999999", [{ id: "1", role: "user", text: "hi", at }]);
    localStorage.setItem("nella.theme", "dark");
    clearAllChats();
    expect(loadChat("8012345678")).toEqual([]);
    expect(localStorage.getItem("nella.chat.v2.8099999999")).toBeNull();
    expect(localStorage.getItem("nella.theme")).toBe("dark");
  });

  it("masks long digit runs only", () => {
    expect(maskNumbers("₦5,000 to 0123456789")).toBe("₦5,000 to ••••••6789");
  });
});

describe("live cards in the saved transcript", () => {
  it("never saves cards or Nella's money figures, but keeps the question to load them again", () => {
    const msgs = [
      { id: "u", role: "user" as const, text: "balance", at: 1 },
      {
        id: "n",
        role: "nella" as const,
        text: "You have ₦12,500.00 and NGN 3,000 in savings",
        cards: [
          {
            kind: "balance" as const,
            balanceKobo: 1_250_000,
            accountNumber: "0123456789",
            bankName: "VFD",
            accountName: "Ada",
          },
        ],
        refetch: "balance",
        at: 2,
      },
      { id: "f", role: "user" as const, text: "hello", failed: true, at: 3 },
    ];
    const saved = persistableMessages(msgs);
    expect(saved[1]).toEqual({
      id: "n",
      role: "nella",
      text: "You have ₦••• and ₦••• in savings",
      refetch: "balance",
      at: 2,
    });
    // A message Nella never got stays marked after a restart (fix round, Dec 2026).
    expect(saved[2]).toHaveProperty("failed", true);
    expect(JSON.stringify(saved)).not.toContain("1250000");
  });

  it("masks only naira amounts", () => {
    expect(maskAmounts("Sent ₦5,000 to Ada at 10:30")).toBe("Sent ₦••• to Ada at 10:30");
  });
});
