// The app-lock screen and the one-time "turn on app lock?" offer, in the
// signed-in account's language (audit 2, app-auth-11). Kept apart from
// auth-phrases.ts: the lock is in the root layout, so this file loads with
// every screen and must stay small.
import { isLang, type Lang } from "./phrases";

export interface LockPhrases {
  title: string;
  useDevice: string;
  prompt: string;
  stillLocked: string;
  waiting: string;
  unlock: string;
  signInInstead: string;
  signInInsteadWhy: string;
  offerTitle: string;
  offerBody: string;
  offerOn: string;
  offerOnBody: string;
  offerPrompt: string;
  offerNotOn: string;
  offerNotSaved: string;
  notNow: string;
  turnOn: string;
  close: string;
}

const ACCOUNT_LANG_KEY = (phone: string) => `nella.lang.v1.${phone}`;
const DEVICE_LANG_KEY = "nella.lang.device.v1";

/** The account's own language on this phone (the chat's key), else this phone's choice, else English. */
export function lockLang(phone: string | null | undefined): Lang {
  try {
    const digits = (phone ?? "").replace(/\D/g, "");
    const key = /^0\d{10}$/.test(digits) ? `234${digits.slice(1)}` : digits;
    const own = key ? localStorage.getItem(ACCOUNT_LANG_KEY(key)) : null;
    if (isLang(own)) return own;
    const device = localStorage.getItem(DEVICE_LANG_KEY);
    if (isLang(device)) return device;
  } catch {
    /* no storage: English */
  }
  return "en";
}

export const LOCK_PHRASES: Record<Lang, LockPhrases> = {
  en: {
    title: "Nella is locked",
    useDevice: "Use your phone’s biometrics or screen lock to continue.",
    prompt: "Unlock Nella to see your money.",
    stillLocked: "Nella is still locked. Try again, or sign in with your phone number and PIN.",
    waiting: "Waiting for your phone…",
    unlock: "Unlock",
    signInInstead: "Sign in with phone number and PIN instead",
    signInInsteadWhy:
      "This logs you out and turns app lock off on this phone. You can turn it on again under Security, PIN & app lock.",
    offerTitle: "Lock Nella when you’re away?",
    offerBody:
      "Nella can ask for your phone’s biometrics or screen lock when it opens. Payments are still approved one by one.",
    offerOn: "App lock is on",
    offerOnBody:
      "Nella asks for your phone’s biometrics or screen lock when it opens and after 5 minutes away.",
    offerPrompt: "Turn on app lock for Nella.",
    offerNotOn: "App lock was not turned on. You can turn it on in Settings → Security.",
    offerNotSaved: "Nella couldn’t save this setting on this phone.",
    notNow: "Not now",
    turnOn: "Turn on",
    close: "Close",
  },
  pcm: {
    title: "Nella don lock",
    useDevice: "Use your phone biometrics or screen lock make you continue.",
    prompt: "Unlock Nella make you see your money.",
    stillLocked: "Nella still dey lock. Try again, or sign in with your phone number and PIN.",
    waiting: "E dey wait for your phone…",
    unlock: "Unlock",
    signInInstead: "Sign in with phone number and PIN instead",
    signInInsteadWhy:
      "This one go log you out and off app lock for this phone. You fit on am again for Security, PIN & app lock.",
    offerTitle: "Make Nella lock when you no dey?",
    offerBody:
      "Nella fit ask for your phone biometrics or screen lock when e open. You go still approve payments one by one.",
    offerOn: "App lock don on",
    offerOnBody:
      "Nella go ask for your phone biometrics or screen lock when e open and after 5 minutes wey you comot.",
    offerPrompt: "On app lock for Nella.",
    offerNotOn: "App lock no on. You fit on am for Settings → Security.",
    offerNotSaved: "Nella no fit save this setting for this phone.",
    notNow: "No be now",
    turnOn: "On am",
    close: "Close",
  },
  ha: {
    title: "An kulle Nella",
    useDevice: "Ku yi amfani da biometrics ko makullin allon wayarku don ci gaba.",
    prompt: "Ku bude Nella don ganin kudinku.",
    stillLocked:
      "Har yanzu Nella a kulle take. Ku sake gwadawa, ko ku shiga da lambar wayarku da PIN.",
    waiting: "Ana jiran wayarku…",
    unlock: "Bude",
    signInInstead: "Ku shiga da lambar waya da PIN maimakon haka",
    signInInsteadWhy:
      "Wannan zai fitar da ku kuma ya kashe makullin manhaja a wannan wayar. Kuna iya sake kunna shi a Security, PIN & app lock.",
    offerTitle: "A kulle Nella idan ba ku nan?",
    offerBody:
      "Nella na iya tambayar biometrics ko makullin allon wayarku idan ta bude. Ana amincewa da biya daya bayan daya kamar da.",
    offerOn: "Makullin manhaja yana kunne",
    offerOnBody:
      "Nella za ta tambayi biometrics ko makullin allon wayarku idan ta bude, da kuma bayan minti 5 da ba ku nan.",
    offerPrompt: "Kunna makullin manhaja na Nella.",
    offerNotOn: "Ba a kunna makullin manhaja ba. Kuna iya kunna shi a Settings → Security.",
    offerNotSaved: "Nella ba ta iya ajiye wannan saitin a wannan wayar ba.",
    notNow: "Ba yanzu ba",
    turnOn: "Kunna",
    close: "Rufe",
  },
  yo: {
    title: "Nella ti tì",
    useDevice: "Ẹ lo biometrics tàbí títì ojú fóònù yín láti tẹ̀síwájú.",
    prompt: "Ẹ ṣí Nella láti rí owó yín.",
    stillLocked: "Nella ṣì wà ní títì. Ẹ tún gbìyànjú, tàbí ẹ wọlé pẹ̀lú nọ́ńbà fóònù àti PIN yín.",
    waiting: "Ó ń dúró de fóònù yín…",
    unlock: "Ṣí i",
    signInInstead: "Ẹ wọlé pẹ̀lú nọ́ńbà fóònù àti PIN dípò",
    signInInsteadWhy:
      "Èyí yóò mú yín jáde, yóò sì pa títì app lórí fóònù yìí. Ẹ lè tún tàn án ní Security, PIN & app lock.",
    offerTitle: "Ṣé kí Nella tì nígbà tí ẹ kò bá sí?",
    offerBody:
      "Nella lè béèrè biometrics tàbí títì ojú fóònù yín nígbà tí ó bá ṣí. Ẹ ṣì ń fọwọ́ sí ìsanwó kọ̀ọ̀kan.",
    offerOn: "Títì app ti tàn",
    offerOnBody:
      "Nella yóò béèrè biometrics tàbí títì ojú fóònù yín nígbà tí ó bá ṣí àti lẹ́yìn ìṣẹ́jú 5 tí ẹ kò sí.",
    offerPrompt: "Ẹ tan títì app fún Nella.",
    offerNotOn: "Títì app kò tàn. Ẹ lè tàn án ní Settings → Security.",
    offerNotSaved: "Nella kò lè fi ètò yìí pamọ́ sórí fóònù yìí.",
    notNow: "Kì í ṣe báyìí",
    turnOn: "Tàn án",
    close: "Pa á dé",
  },
  ig: {
    title: "Emechiela Nella",
    useDevice: "Jiri biometrics ma ọ bụ mkpọchi ihuenyo ekwentị gị gaa n'ihu.",
    prompt: "Meghee Nella ka ị hụ ego gị.",
    stillLocked: "Nella ka mechiri emechi. Nwaa ọzọ, ma ọ bụ jiri nọmba ekwentị na PIN gị banye.",
    waiting: "Ana eche ekwentị gị…",
    unlock: "Meghee",
    signInInstead: "Jiri nọmba ekwentị na PIN banye kama",
    signInInsteadWhy:
      "Nke a ga-esi gị apụ ma gbanyụọ mkpọchi app na ekwentị a. Ị nwere ike ịgbanye ya ọzọ na Security, PIN & app lock.",
    offerTitle: "Mechie Nella mgbe ị nọghị?",
    offerBody:
      "Nella nwere ike ịrịọ biometrics ma ọ bụ mkpọchi ihuenyo ekwentị gị mgbe ọ meghere. A ka na-akwado ịkwụ ụgwọ n'otu n'otu.",
    offerOn: "Mkpọchi app gbanyere",
    offerOnBody:
      "Nella ga-arịọ biometrics ma ọ bụ mkpọchi ihuenyo ekwentị gị mgbe ọ meghere na mgbe nkeji 5 gachara ị nọghị.",
    offerPrompt: "Gbanye mkpọchi app maka Nella.",
    offerNotOn: "Agbanyeghị mkpọchi app. Ị nwere ike ịgbanye ya na Settings → Security.",
    offerNotSaved: "Nella enweghị ike ichekwa ntọala a na ekwentị a.",
    notNow: "Ọ bụghị ugbu a",
    turnOn: "Gbanye",
    close: "Mechie",
  },
};

/** The lock words for this account. */
export function lockPhrases(phone: string | null | undefined): LockPhrases {
  return LOCK_PHRASES[lockLang(phone)];
}
