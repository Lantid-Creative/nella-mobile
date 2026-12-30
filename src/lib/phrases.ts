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
      `Tap Fund on your card below${a ? ` and enter ${a}` : ""}. There is no fee, and you approve before any money moves.`,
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

// ---------------------------------------------------------------------------
// The payment questions (28 Dec 2026). The app's own payment flow asks these
// itself (src/lib/chat-payments.ts), so they follow the customer's language
// like the server's replies do. Amounts, names, account numbers and the
// button names ("Approve payment", "Edit details", "Skip") are never
// translated. REVIEW: Hausa, Yoruba and Igbo are a first draft awaiting a
// native-speaker check — see docs/translations-review.md.

export interface PaymentPhrases {
  askBank: string;
  askNetwork: string;
  askBiller: string;
  /** Account number first; a Nella phone number is also an answer. */
  askAccount: string;
  askNellaPhone: string;
  askMeter: string;
  askSmartcard: string;
  askPhone: string;
  askMeterType: string;
  askPackage: string;
  askDataPlan: string;
  askAmount: string;
  askNarration: string;
  /** With recent recipients on offer. */
  whoTo: string;
  review: string;
  reviewAgain: string;
  cancelled: string;
  editWhat: string;
  errAmountZero: string;
  errAmountMin: string;
  errNumber: string;
  errMeterType: string;
  /** `amount` and `limit` arrive formatted ("₦50,000"); `level` is "Basic" / "Standard". */
  overLimit: (amount: string, limit: string, level: string) => string;
}

export const PAYMENT_PHRASES: Record<Lang, PaymentPhrases> = {
  en: {
    askBank: "Which bank?",
    askNetwork: "Which network?",
    askBiller: "Who is your bill provider?",
    askAccount: "What’s the account number? A Nella phone number works too — that one is free.",
    askNellaPhone: "What’s their phone number on Nella?",
    askMeter: "What’s the meter number?",
    askSmartcard: "What’s the smartcard number?",
    askPhone: "What phone number should I use?",
    askMeterType: "Is the meter prepaid or postpaid?",
    askPackage: "Which package would you like?",
    askDataPlan: "Which data plan would you like?",
    askAmount: "How much in naira?",
    askNarration: "What’s it for? You can skip this.",
    whoTo: "Who are you sending to? Pick someone, or type an account number.",
    review: "Check the details. Nothing has been paid yet — you approve with your PIN next.",
    reviewAgain: "Check the details, then tap Approve payment. You can edit or cancel here.",
    cancelled: "Cancelled. No payment was submitted.",
    editWhat: "What would you like to change?",
    errAmountZero: "Please send an amount greater than zero.",
    errAmountMin: "The minimum amount is ₦100.",
    errNumber: "That number doesn’t look right.",
    errMeterType: "Please choose prepaid or postpaid.",
    overLimit: (amount, limit, level) =>
      `${amount} is above your ${limit} per-transfer limit (${level}). Raise your limit, or lower the amount.`,
  },
  pcm: {
    askBank: "Which bank?",
    askNetwork: "Which network?",
    askBiller: "Which company you dey pay?",
    askAccount: "Wetin be the account number? Nella phone number fit work too — that one free.",
    askNellaPhone: "Wetin be their phone number for Nella?",
    askMeter: "Wetin be the meter number?",
    askSmartcard: "Wetin be the smartcard number?",
    askPhone: "Which phone number make I use?",
    askMeterType: "The meter na prepaid or postpaid?",
    askPackage: "Which package you want?",
    askDataPlan: "Which data plan you want?",
    askAmount: "How much for naira?",
    askNarration: "Wetin the money be for? You fit skip am.",
    whoTo: "Who you wan send money to? Pick person, or type the account number.",
    review: "Check the details. No money don comot yet — na your PIN go approve am.",
    reviewAgain: "Check the details, then tap Approve payment. You fit edit or cancel for here.",
    cancelled: "Cancelled. No money comot.",
    editWhat: "Wetin you wan change?",
    errAmountZero: "Abeg send amount wey pass zero.",
    errAmountMin: "The smallest amount na ₦100.",
    errNumber: "That number no correct.",
    errMeterType: "Abeg choose prepaid or postpaid.",
    overLimit: (amount, limit, level) =>
      `${amount} pass your ${limit} limit for one transfer (${level}). Raise your limit, or reduce the amount.`,
  },
  // REVIEW (native speaker): Hausa, respectful plural "ku", no hooked letters.
  ha: {
    askBank: "Wane banki ne?",
    askNetwork: "Wane network ne?",
    askBiller: "Wane kamfani kuke biya?",
    askAccount: "Menene lambar asusun? Lambar wayar Nella ma tana aiki — ita kyauta ce.",
    askNellaPhone: "Menene lambar wayarsu ta Nella?",
    askMeter: "Menene lambar mita?",
    askSmartcard: "Menene lambar smartcard?",
    askPhone: "Wace lambar waya zan yi amfani da ita?",
    askMeterType: "Mitar prepaid ce ko postpaid?",
    askPackage: "Wane package kuke so?",
    askDataPlan: "Wane tsarin data kuke so?",
    askAmount: "Naira nawa?",
    askNarration: "Kudin na menene? Kuna iya tsallake wannan.",
    whoTo: "Wa kuke so ku tura wa kudi? Ku zabi wani, ko ku rubuta lambar asusun.",
    review: "Ku duba bayanan. Ba a biya komai ba tukuna — PIN dinku ne zai amince.",
    reviewAgain: "Ku duba bayanan, sannan ku taba Approve payment. Kuna iya gyara ko soke a nan.",
    cancelled: "An soke. Ba a tura wani kudi ba.",
    editWhat: "Me kuke so ku canza?",
    errAmountZero: "Don Allah ku aiko da adadin da ya fi sifili.",
    errAmountMin: "Mafi karancin adadi shi ne ₦100.",
    errNumber: "Wannan lambar ba ta yi daidai ba.",
    errMeterType: "Don Allah ku zabi prepaid ko postpaid.",
    overLimit: (amount, limit, level) =>
      `${amount} ya wuce iyakar ku ta ${limit} a kowane transfer (${level}). Ku kara iyakar ku, ko ku rage adadin.`,
  },
  // REVIEW (native speaker): Yoruba, respectful "ẹ".
  yo: {
    askBank: "Báǹkì wo ni?",
    askNetwork: "Network wo ni?",
    askBiller: "Ilé-iṣẹ́ wo ni ẹ fẹ́ sanwó fún?",
    askAccount: "Kí ni nọ́mbà account náà? Nọ́mbà fóònù Nella náà ṣiṣẹ́ — ọ̀fẹ́ ni ìyẹn.",
    askNellaPhone: "Kí ni nọ́mbà fóònù wọn lórí Nella?",
    askMeter: "Kí ni nọ́mbà mita náà?",
    askSmartcard: "Kí ni nọ́mbà smartcard náà?",
    askPhone: "Nọ́mbà fóònù wo ni kí n lò?",
    askMeterType: "Ṣé prepaid ni mita náà tàbí postpaid?",
    askPackage: "Package wo ni ẹ fẹ́?",
    askDataPlan: "Data plan wo ni ẹ fẹ́?",
    askAmount: "Náírà mélòó?",
    askNarration: "Kí ni owó náà wà fún? Ẹ lè fo èyí.",
    whoTo: "Ta ni ẹ fẹ́ fi owó ránṣẹ́ sí? Ẹ yan ẹnì kan, tàbí kí ẹ tẹ nọ́mbà account.",
    review: "Ẹ ṣàyẹ̀wò àlàyé náà. A kò tíì san owó kankan — PIN yín ni yóò fọwọ́ sí i.",
    reviewAgain: "Ẹ ṣàyẹ̀wò àlàyé náà, kí ẹ sì tẹ Approve payment. Ẹ lè ṣàtúnṣe tàbí fagilé níbí.",
    cancelled: "A ti fagilé e. A kò fi owó kankan ránṣẹ́.",
    editWhat: "Kí ni ẹ fẹ́ yí padà?",
    errAmountZero: "Ẹ jọ̀wọ́ fi iye tó ju òdo lọ ránṣẹ́.",
    errAmountMin: "Iye tó kéré jù ni ₦100.",
    errNumber: "Nọ́mbà yẹn kò tọ̀nà.",
    errMeterType: "Ẹ jọ̀wọ́ yan prepaid tàbí postpaid.",
    overLimit: (amount, limit, level) =>
      `${amount} ju ààlà yín ti ${limit} fún transfer kan lọ (${level}). Ẹ gbé ààlà yín sókè, tàbí kí ẹ dín iye náà kù.`,
  },
  // REVIEW (native speaker): Igbo, singular "gị".
  ig: {
    askBank: "Kedu ụlọ akụ?",
    askNetwork: "Kedu network?",
    askBiller: "Kedu ụlọ ọrụ ị na-akwụ?",
    askAccount: "Gịnị bụ nọmba akaụntụ ahụ? Nọmba ekwentị Nella na-arụkwa ọrụ — nke ahụ bụ n'efu.",
    askNellaPhone: "Gịnị bụ nọmba ekwentị ha na Nella?",
    askMeter: "Gịnị bụ nọmba mita ahụ?",
    askSmartcard: "Gịnị bụ nọmba smartcard ahụ?",
    askPhone: "Kedu nọmba ekwentị m ga-eji?",
    askMeterType: "Mita ahụ ọ bụ prepaid ka ọ bụ postpaid?",
    askPackage: "Kedu package ị chọrọ?",
    askDataPlan: "Kedu data plan ị chọrọ?",
    askAmount: "Naira ole?",
    askNarration: "Gịnị ka ego a bụ maka ya? Ị nwere ike ịwụfe nke a.",
    whoTo: "Onye ka ị chọrọ izigara ego? Họrọ mmadụ, ma ọ bụ dee nọmba akaụntụ.",
    review: "Lelee nkọwa ya. Akwụbeghị ego ọ bụla — PIN gị ga-akwado ya.",
    reviewAgain: "Lelee nkọwa ya, wee pịa Approve payment. Ị nwere ike imezi ma ọ bụ kagbuo ebe a.",
    cancelled: "Akagbuola ya. Ezighị ego ọ bụla.",
    editWhat: "Gịnị ka ị chọrọ ịgbanwe?",
    errAmountZero: "Biko zite ego karịrị efu.",
    errAmountMin: "Ego kacha nta bụ ₦100.",
    errNumber: "Nọmba ahụ ezighị ezi.",
    errMeterType: "Biko họrọ prepaid ma ọ bụ postpaid.",
    overLimit: (amount, limit, level) =>
      `${amount} karịrị oke gị nke ${limit} maka otu transfer (${level}). Bulie oke gị, ma ọ bụ belata ego ahụ.`,
  },
};
