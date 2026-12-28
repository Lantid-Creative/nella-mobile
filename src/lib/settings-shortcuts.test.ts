import { describe, expect, it } from "vitest";
import { settingsShortcut } from "./settings-shortcuts";
import {
  pinResetStepFor,
  readBlockers,
  readMarketingPrefs,
  readUpgradeStatus,
} from "./account-safety";
import { ASK_NELLA } from "@/components/nella-services";

describe("settings shortcuts", () => {
  it.each([
    ["Turn off insight alerts", "alerts"],
    ["stop my morning insights", "alerts"],
    ["turn insights back on", "alerts"],
    ["Freeze my account", "freeze"],
    ["block my nella account", "freeze"],
    ["Delete my account", "delete_account"],
    ["close my Nella account", "delete_account"],
    ["upgrade my account", "upgrade"],
    ["Raise my limit", "upgrade"],
    ["increase my transfer limit", "upgrade"],
  ])("%s → %s", (text, want) => {
    expect(settingsShortcut(text)).toBe(want);
  });

  it.each([
    "unfreeze my account",
    "show my insights",
    "freeze my card",
    "delete my goal",
    "send 5000 to Tunde",
    "what is my limit",
    "upgrade my dstv",
    "",
  ])("%j is not a shortcut", (text) => {
    expect(settingsShortcut(text)).toBeNull();
  });

  it("the menu's own chips for alerts and security are shortcuts", () => {
    for (const t of [...(ASK_NELLA.notifications ?? []), ...(ASK_NELLA.security ?? [])])
      expect(settingsShortcut(t), t).not.toBeNull();
  });
});

describe("account safety readers", () => {
  it("reads closure blockers and drops junk", () => {
    expect(
      readBlockers([
        {
          key: "wallet",
          label: "₦1,500 in your Nella account",
          action: "Send it out.",
          amountKobo: 150000,
        },
        { key: "x" },
        null,
      ]),
    ).toEqual([
      {
        key: "wallet",
        label: "₦1,500 in your Nella account",
        action: "Send it out.",
        amountKobo: 150000,
      },
    ]);
  });

  it("reads the upgrade status", () => {
    const s = readUpgradeStatus({
      tier: "Tier 1",
      perTransferKobo: 10_000_000,
      top: false,
      next: {
        tier: "Tier 2",
        perTransferKobo: null,
        needs: [
          { key: "address", label: "Your home address", hint: "Street" },
          { key: "selfie", label: "?" },
          { key: "id_document", label: "ID", hint: "", optional: true },
        ],
      },
      pending: null,
      last: { status: "more_info", message: "Send a clearer one." },
    });
    expect(s.next?.needs.map((n) => n.key)).toEqual(["address", "id_document"]);
    expect(s.next?.perTransferKobo).toBeNull();
    expect(s.last).toEqual({ status: "more_info", message: "Send a clearer one." });
    expect(readUpgradeStatus(null)).toMatchObject({ top: false, next: null, pending: null });
  });

  it("news and offers default to on (opt-out)", () => {
    expect(readMarketingPrefs({})).toEqual({
      push: true,
      email: true,
      sms: true,
      whatsapp: true,
      inapp: true,
    });
    expect(readMarketingPrefs({ ok: true, email: false })).toMatchObject({
      email: false,
      push: true,
    });
  });

  it("puts a forgot-PIN refusal on the right step", () => {
    expect(pinResetStepFor("invalid_code")).toBe("code");
    expect(pinResetStepFor("weak_pin")).toBe("pin");
    expect(pinResetStepFor("invalid_token")).toBe("phone");
    expect(pinResetStepFor("mismatch")).toBeNull();
  });
});
