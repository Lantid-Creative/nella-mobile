// The app's own language lines (28 Dec 2026): English, Nigerian Pidgin,
// Hausa, Yoruba and Igbo — the same five codes WhatsApp and the server use
// (server src/lib/languages.ts). Server replies come translated already
// (server src/lib/app-data/phrases.ts); this file holds only the few lines
// the app writes itself: the language picker, the "language changed" line,
// the composer placeholder and the card / savings follow-up hints.
//
// A phrasebook written by a person, never machine translation. Button names
// ("Fund", "Add money", "Lock" …) stay in English because that is what the
// button says. REVIEW: the Hausa, Yoruba and Igbo lines are a first draft
// awaiting a native-speaker check — see docs/translations-review.md.

export type Lang = "en" | "pcm" | "ha" | "yo" | "ig";

export function isLang(v: unknown): v is Lang {
  return v === "en" || v === "pcm" || v === "ha" || v === "yo" || v === "ig";
}

/** The picker: each language named in itself, with one line in that language. */
export const LANGUAGES: ReadonlyArray<{ code: Lang; label: string; sub: string }> = [
  { code: "en", label: "English", sub: "Plain, simple English." },
  { code: "pcm", label: "Pidgin", sub: "Nella go yarn you for Pidgin." },
  { code: "ha", label: "Hausa", sub: "Nella za ta yi magana da ku cikin Hausa." },
  { code: "yo", label: "Yorùbá", sub: "Nella á máa bá yín sọ̀rọ̀ ní Yorùbá." },
  { code: "ig", label: "Igbo", sub: "Nella ga-agwa gị okwu n'Igbo." },
];

/** Said in the chat right after the customer changes language. */
export const LANGUAGE_SWITCHED: Record<Lang, string> = {
  en: "Done — I’ll reply in English from now. What would you like to do?",
  pcm: "Oya! I go dey yarn you for Pidgin from now. Wetin you wan do?",
  ha: "To! Zan rika amsa muku da Hausa daga yanzu. Me kuke so ku yi?",
  yo: "Ó dáa! Màá máa dá yín lóhùn ní Yorùbá láti ìsinsìnyí. Kí ni ẹ fẹ́ ṣe?",
  ig: "Ọ dị mma! M ga na-aza gị n'Igbo site ugbu a. Gịnị ka ị chọrọ ime?",
};

/** The chat box placeholder when no payment question is open. */
export const COMPOSER_PLACEHOLDER: Record<Lang, string> = {
  en: "Message Nella…",
  pcm: "Yarn Nella…",
  ha: "Rubuta wa Nella…",
  yo: "Kọ̀wé sí Nella…",
  ig: "Dee ozi nye Nella…",
};

export type FollowUpName =
  | "card_fund"
  | "card_withdraw"
  | "card_reveal"
  | "card_issue"
  | "savings_deposit"
  | "savings_withdraw"
  | "savings_lock";

/**
 * Which button continues a card / savings intent. `a` is the formatted
 * amount ("₦5,000") or "" when none was said.
 */
export const FOLLOW_UP: Record<Lang, Record<FollowUpName, (a: string) => string>> = {
  en: {
    card_fund: (a) =>
      `Tap Fund on your card below${a ? ` and enter ${a}` : ""}. You’ll see the fee and approve before any money moves.`,
    card_withdraw: (a) =>
      `Tap Move to wallet on your card below${a ? ` and enter ${a}` : ""}. You approve before any money moves.`,
    card_reveal: () =>
      "Tap Show details on your card below and approve. The details hide again after a minute.",
    card_issue: () =>
      "Tap Get my card below to see the price. Nothing is charged until you approve.",
    savings_deposit: (a) =>
      `Tap Add money below${a ? ` and enter ${a}` : ""}. You approve before any money moves.`,
    savings_withdraw: (a) =>
      `Tap Withdraw below${a ? ` and enter ${a}` : ""}. You approve before any money moves.`,
    savings_lock: (a) =>
      `Tap Lock below${a ? `, enter ${a}` : ""} and choose how long. You approve before any money moves.`,
  },
  pcm: {
    card_fund: (a) => `Tap Fund for your card below${a ? `, put ${a}` : ""}, then approve am.`,
    card_withdraw: () => "Tap Move to wallet for your card below, then approve am.",
    card_reveal: () => "Tap Show details for your card below, then approve am.",
    card_issue: () => "Tap Get my card below to see the price, then approve am.",
    savings_deposit: (a) => `Tap Add money below${a ? `, put ${a}` : ""}, then approve am.`,
    savings_withdraw: () => "Tap Withdraw below, then approve am.",
    savings_lock: () => "Tap Lock below, choose how long, then approve am.",
  },
  // REVIEW (native speaker): Hausa, respectful plural "ku".
  ha: {
    card_fund: (a) =>
      `Ku taba Fund a kan card dinku a kasa${a ? `, ku saka ${a}` : ""}. Za ku ga kudin caji, kuma ku ne za ku amince kafin kowane kudi ya motsa.`,
    card_withdraw: (a) =>
      `Ku taba Move to wallet a kan card dinku a kasa${a ? `, ku saka ${a}` : ""}. Ku ne za ku amince kafin kowane kudi ya motsa.`,
    card_reveal: () =>
      "Ku taba Show details a kan card dinku a kasa, sannan ku amince. Bayanan za su sake boyewa bayan minti daya.",
    card_issue: () =>
      "Ku taba Get my card a kasa don ganin farashi. Ba za a caje ku komai ba sai kun amince.",
    savings_deposit: (a) =>
      `Ku taba Add money a kasa${a ? `, ku saka ${a}` : ""}. Ku ne za ku amince kafin kowane kudi ya motsa.`,
    savings_withdraw: (a) =>
      `Ku taba Withdraw a kasa${a ? `, ku saka ${a}` : ""}. Ku ne za ku amince kafin kowane kudi ya motsa.`,
    savings_lock: (a) =>
      `Ku taba Lock a kasa${a ? `, ku saka ${a}` : ""}, sannan ku zabi tsawon lokaci. Ku ne za ku amince kafin kowane kudi ya motsa.`,
  },
  // REVIEW (native speaker): Yoruba, respectful "ẹ".
  yo: {
    card_fund: (a) =>
      `Ẹ tẹ Fund lórí card yín nísàlẹ̀${a ? `, kí ẹ sì tẹ ${a}` : ""}. Ẹ ó rí fee náà, ẹ ó sì fọwọ́ sí i kí owó kankan tó kúrò.`,
    card_withdraw: (a) =>
      `Ẹ tẹ Move to wallet lórí card yín nísàlẹ̀${a ? `, kí ẹ sì tẹ ${a}` : ""}. Ẹ ó fọwọ́ sí i kí owó kankan tó kúrò.`,
    card_reveal: () =>
      "Ẹ tẹ Show details lórí card yín nísàlẹ̀, kí ẹ sì fọwọ́ sí i. Àlàyé náà á tún farapamọ́ lẹ́yìn ìṣẹ́jú kan.",
    card_issue: () =>
      "Ẹ tẹ Get my card nísàlẹ̀ láti rí iye rẹ̀. A kò ní gba owó kankan títí ẹ ó fi fọwọ́ sí i.",
    savings_deposit: (a) =>
      `Ẹ tẹ Add money nísàlẹ̀${a ? `, kí ẹ sì tẹ ${a}` : ""}. Ẹ ó fọwọ́ sí i kí owó kankan tó kúrò.`,
    savings_withdraw: (a) =>
      `Ẹ tẹ Withdraw nísàlẹ̀${a ? `, kí ẹ sì tẹ ${a}` : ""}. Ẹ ó fọwọ́ sí i kí owó kankan tó kúrò.`,
    savings_lock: (a) =>
      `Ẹ tẹ Lock nísàlẹ̀${a ? `, ẹ tẹ ${a}` : ""}, kí ẹ sì yan bí yóò ṣe pẹ́ tó. Ẹ ó fọwọ́ sí i kí owó kankan tó kúrò.`,
  },
  // REVIEW (native speaker): Igbo, singular "gị".
  ig: {
    card_fund: (a) =>
      `Pịa Fund na card gị dị n'okpuru${a ? `, tinye ${a}` : ""}. Ị ga-ahụ fee ahụ ma kwado ya tupu ego ọ bụla apụọ.`,
    card_withdraw: (a) =>
      `Pịa Move to wallet na card gị dị n'okpuru${a ? `, tinye ${a}` : ""}. Ị ga-akwado ya tupu ego ọ bụla apụọ.`,
    card_reveal: () =>
      "Pịa Show details na card gị dị n'okpuru ma kwado ya. Nkọwa ahụ ga-ezo ọzọ mgbe otu nkeji gachara.",
    card_issue: () =>
      "Pịa Get my card dị n'okpuru ka ị hụ ọnụahịa ya. A gaghị ana gị ego ọ bụla ruo mgbe ị kwadoro.",
    savings_deposit: (a) =>
      `Pịa Add money dị n'okpuru${a ? `, tinye ${a}` : ""}. Ị ga-akwado ya tupu ego ọ bụla apụọ.`,
    savings_withdraw: (a) =>
      `Pịa Withdraw dị n'okpuru${a ? `, tinye ${a}` : ""}. Ị ga-akwado ya tupu ego ọ bụla apụọ.`,
    savings_lock: (a) =>
      `Pịa Lock dị n'okpuru${a ? `, tinye ${a}` : ""}, wee họrọ ogologo oge ole. Ị ga-akwado ya tupu ego ọ bụla apụọ.`,
  },
};
