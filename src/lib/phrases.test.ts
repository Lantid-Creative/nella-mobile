import { describe, expect, it } from "vitest";
import {
  COMPOSER_PLACEHOLDER,
  FOLLOW_UP,
  isLang,
  LANGUAGE_SWITCHED,
  LANGUAGES,
  type Lang,
} from "./phrases";

const ALL: Lang[] = ["en", "pcm", "ha", "yo", "ig"];

describe("phrases", () => {
  it("offers the five WhatsApp languages, each named in itself", () => {
    expect(LANGUAGES.map((l) => l.code)).toEqual(ALL);
    expect(LANGUAGES.map((l) => l.label)).toEqual(["English", "Pidgin", "Hausa", "Yorùbá", "Igbo"]);
    for (const l of ALL) expect(isLang(l)).toBe(true);
    expect(isLang("fr")).toBe(false);
    expect(isLang(null)).toBe(false);
  });

  it("every language has every line", () => {
    const names = Object.keys(FOLLOW_UP.en);
    for (const l of ALL) {
      expect(LANGUAGE_SWITCHED[l]).toBeTruthy();
      expect(COMPOSER_PLACEHOLDER[l]).toMatch(/Nella/);
      expect(Object.keys(FOLLOW_UP[l]).sort()).toEqual([...names].sort());
      for (const n of names) {
        const hint = FOLLOW_UP[l][n as keyof (typeof FOLLOW_UP)["en"]]("₦1,000");
        expect(hint, `${l}.${n}`).toBeTruthy();
      }
    }
  });
});
