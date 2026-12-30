// Fix round 2, 31 Dec 2026 — audit 2, area competitor-xara (the app side):
// store listings say "partner bank" and pitch WhatsApp (xara-7), and the
// ambassador level falls back to Nella's own first level name (R4).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { readAmbassador } from "@/components/referrals-panel";

const LISTINGS = [
  "fastlane/metadata/android/en-US/full_description.txt",
  "fastlane/metadata/ios/en-US/description.txt",
  "fastlane/metadata/android/en-US/changelogs/1.txt",
];

describe("xara-7: store listings", () => {
  it.each(LISTINGS)("%s says partner bank, never VFD", (file) => {
    const text = readFileSync(file, "utf8");
    expect(text).not.toMatch(/VFD/i);
    expect(text).toContain("CBN-licensed partner bank");
  });
  it.each(LISTINGS.slice(0, 2))("%s pitches WhatsApp as the same account", (file) => {
    expect(readFileSync(file, "utf8")).toContain(
      "Prefer WhatsApp? The same account works there too.",
    );
  });
  it("the Play description stays inside Google's 4,000-character limit", () => {
    expect(readFileSync(LISTINGS[0]!, "utf8").length).toBeLessThanOrEqual(4000);
  });
});

describe("competitor-xara-R4: ambassador level names", () => {
  it("falls back to Spark, not the borrowed Rookie", () => {
    const a = readAmbassador({ status: "ambassador", ambassador: { referrals: 0 } });
    expect(a.ambassador?.level).toBe("Spark");
    const b = readAmbassador({
      status: "ambassador",
      ambassador: { level: "Champion", referrals: 30 },
    });
    expect(b.ambassador?.level).toBe("Champion");
    expect(readFileSync("src/components/referrals-panel.tsx", "utf8")).not.toMatch(/Rookie|Legend/);
  });
});
