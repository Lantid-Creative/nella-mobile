// The words on the signed-out screens (28 Dec 2026): log in, open an account
// and forgot PIN, in English, Nigerian Pidgin, Hausa, Yoruba and Igbo — the
// same five codes as the chat (phrases.ts).
//
// A customer can choose the language BEFORE signing in. Until there is an
// account to keep it on, the choice lives on this phone (DEVICE_LANG_KEY);
// after sign-in a choice made here is saved to the account like any other
// language change (applyChosenLanguage).
//
// Rules for this phrasebook:
//   - NIN, BVN, PIN, SMS, WhatsApp and the USSD codes stay as they are;
//   - short sentences; Hausa uses the polite plural and no hooked letters;
//   - the legal line under "Send my code" (Terms, Privacy, the partner bank)
//     and every sentence the SERVER writes stay in English: regulatory
//     wording is never translated here.
// REVIEW: the Pidgin, Hausa, Yoruba and Igbo lines are a first draft awaiting
// a native-speaker check, like phrases.ts — see docs/translations-review.md.
import { isLang, type Lang } from "./phrases";

// ------------------------------------------------------- device language --

const DEVICE_LANG_KEY = "nella.lang.device.v1";
const ACCOUNT_LANG_KEY = (phone: string) => `nella.lang.v1.${phone}`;

/** 0803… and 234803… are the same account: the chat keeps its language under the 234 form. */
function accountPhone(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  return /^0\d{10}$/.test(digits) ? `234${digits.slice(1)}` : digits;
}

/** The language already kept for this account on this phone (the chat's own key), or null. */
function accountLang(phone: string | null | undefined): Lang | null {
  if (!phone) return null;
  try {
    const saved = localStorage.getItem(ACCOUNT_LANG_KEY(accountPhone(phone)));
    return isLang(saved) ? saved : null;
  } catch {
    return null;
  }
}

/**
 * The language for the signed-out screens: the one chosen on this phone, else
 * the remembered account's, else English.
 */
export function deviceLang(rememberedPhone?: string | null): Lang {
  try {
    const saved = localStorage.getItem(DEVICE_LANG_KEY);
    if (isLang(saved)) return saved;
  } catch {
    /* no storage: English */
  }
  return accountLang(rememberedPhone) ?? "en";
}

/** Phones whose language was picked by hand on a signed-out screen this launch. */
let pickedThisLaunch: Lang | null = null;

/** Keep the choice on this phone. `picked`: the customer tapped it (not a sync from the account). */
export function setDeviceLang(lang: Lang, picked = true): void {
  if (picked) pickedThisLaunch = lang;
  try {
    localStorage.setItem(DEVICE_LANG_KEY, lang);
  } catch {
    /* used for this screen only */
  }
}

/**
 * After sign-in: a language the customer picked on the log-in or sign-up
 * screen becomes the account's language (the server keeps it for WhatsApp and
 * push too). Nothing is sent when they picked nothing, so an account's own
 * choice is never overwritten by this phone's default. Never throws.
 */
export async function applyChosenLanguage(phone: string): Promise<void> {
  const lang = pickedThisLaunch;
  pickedThisLaunch = null;
  if (!lang || !phone) return;
  if (accountLang(phone) === lang) return;
  try {
    const { setLanguage } = await import("./converse");
    await setLanguage(accountPhone(phone), lang);
  } catch {
    /* Settings → Language still works; the screens here stay in the chosen language */
  }
}

/** Tests only. */
export function __resetAuthLangForTests(): void {
  pickedThisLaunch = null;
}

// ------------------------------------------------------------ phrasebook --

interface StepWords {
  say: string;
  ask: string;
  why: string;
}

export interface AuthPhrases {
  common: {
    language: string;
    continue: string;
    confirm: string;
    back: string;
    backToLogin: string;
    sendCode: string;
    sending: string;
    checking: string;
    wrongNumber: string;
    resend: string;
    resendIn: (clock: string) => string;
    openWhatsApp: string;
    smsInstead: string;
    smsSent: string;
    codeAsk: string;
    codeSent: (phone: string) => string;
    codeExpires: string;
    codeNeeded: string;
    neverAsksPin: string;
    pinMismatch: string;
    weakPin: string;
    nin11: string;
    bvn11: string;
    phoneNeeded: string;
    notKept: string;
    offline: string;
    /** Back from the NIN step: the confirmed number would be thrown away. */
    changeNumberAsk: string;
    changeNumberWhy: string;
    changeNumberYes: string;
    changeNumberNo: string;
    /** Date-of-birth boxes (app-auth-11). */
    day: string;
    month: string;
    year: string;
    /** The screen-reader name of the 4 PIN boxes on the log-in screen. */
    pinLabel: string;
  };
  login: {
    bubbleNew: string;
    bubbleKnown: string;
    title: string;
    welcomeBack: (name: string | null) => string;
    subNew: string;
    subKnown: string;
    phone: string;
    show: string;
    hide: string;
    notYou: string;
    forgot: string;
    logIn: string;
    loggingIn: string;
    checkingPin: string;
    slow: string;
    newHere: string;
    openAccount: string;
    openHint: string;
    business: string;
    help: string;
    privacy: string;
    terms: string;
    pinNeeded: string;
    wrongCredentials: string;
    newPhoneSay: string;
    newPhoneTitle: string;
    signingIn: string;
    /** The sign-in code went by SMS (only when the server says so). */
    newPhoneSaySms: string;
    /** "Send the code again" after the app was reopened: the PIN is never kept, so it is asked again. */
    pinForNewCode: string;
    /** The server reused the live code: nothing new was sent. */
    codeStillWorks: string;
    noPin: string;
    getHelp: string;
  };
  signup: {
    yourNumber: string;
    aboutYou: string;
    yourPin: string;
    stepOf: (step: number, of: number) => string;
    phone: StepWords;
    nin: StepWords;
    dob: StepWords;
    bvn: StepWords;
    address: StepWords;
    addressMore: string;
    dobBad: string;
    under18: string;
    pin: StepWords;
    pinConfirm: StepWords;
    haveReferral: string;
    referralLabel: string;
    referralBad: string;
    open: string;
    opening: string;
    /** Said under the button when the bank is slow on the last step. */
    openingSlow: string;
    resumed: string;
    logInInstead: string;
    /** "Bank (for transfers in)": the only place the account-ready screen names the bank. */
    bankForTransfersIn: string;
    welcome: (name: string | null) => string;
    accountOpen: string;
    accountPending: string;
    copy: string;
    copied: string;
    start: string;
  };
  forgot: {
    header: string;
    /** Said on the FIRST screen: what is needed and what a reset costs. */
    warn: string;
    phone: StepWords;
    nin: StepWords;
    bvn: StepWords;
    pin: StepWords;
    pinConfirm: StepWords;
    resetting: string;
    businessReset: string;
    /** The last call got no answer: the PIN may or may not have changed. */
    maybeChanged: string;
    logInNew: string;
    /** The notice on the log-in screen after "Log in with my new PIN". */
    tryNewPin: string;
    /** The reset did go through (server: already_reset). */
    wasReset: string;
    /** After no answer: send the SAME PIN again (app-auth-R1). */
    tryAgain: string;
    /** already_reset after a different PIN was typed: the first one is the PIN now. */
    wasResetFirstPin: string;
  };
}

// m:ss, so the first second of the 60 s wait reads "1:00", never "0:60".
const clockOf = (seconds: number) => {
  const s = Math.max(0, Math.ceil(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};
/** "0:42" for the resend countdown. */
export const resendClock = clockOf;

const en: AuthPhrases = {
  common: {
    language: "Language",
    continue: "Continue",
    confirm: "Confirm",
    back: "Back",
    backToLogin: "Back to log in",
    sendCode: "Send my code",
    sending: "Sending…",
    checking: "Checking…",
    wrongNumber: "Wrong number?",
    resend: "Send the code again",
    resendIn: (clock) => `Send again in ${clock}`,
    openWhatsApp: "Open WhatsApp",
    smsInstead: "Send by SMS instead",
    smsSent: "I sent the code by SMS.",
    codeAsk: "Enter the 6-digit code",
    codeSent: (phone) => `I just sent a code to ${phone} on WhatsApp.`,
    codeExpires: "It expires in 10 minutes.",
    codeNeeded: "Enter the 6-digit code.",
    neverAsksPin: "Nella never asks for your PIN in chat",
    pinMismatch: "Those two PINs don't match. Type the same 4 digits again.",
    weakPin: "Choose a PIN that is harder to guess. Avoid 1234, 0000 or your birth year.",
    nin11: "Your NIN is 11 digits. Dial *346# to see it, or check your NIN slip or the NIMC app.",
    bvn11: "Your BVN is 11 digits. Dial *565*0# on the line you registered it with.",
    phoneNeeded: "Enter the phone number on your Nella account, e.g. 0803 123 4567.",
    notKept: "We compare it with what’s on your account. It isn’t kept on this phone.",
    offline: "Couldn’t reach Nella. Check your connection and try again.",
    changeNumberAsk: "Use a different number?",
    changeNumberWhy:
      "Your number is already confirmed. Going back means confirming a number again with a new code.",
    changeNumberYes: "Change number",
    changeNumberNo: "Stay here",
    day: "Day",
    month: "Month",
    year: "Year",
    pinLabel: "4-digit PIN",
  },
  login: {
    bubbleNew:
      "Hi, I'm Nella 👋 Your bank, in a chat. Send money, pay bills and save — just tell me.",
    bubbleKnown: "Good to see you again 👋 Your chat is right where you left it.",
    title: "Log in to Nella",
    welcomeBack: (name) => `Welcome back${name ? `, ${name}` : ""}`,
    subNew: "Use the phone number and PIN you use with Nella.",
    subKnown: "Enter your 4-digit PIN to continue.",
    phone: "Phone number",
    show: "Show",
    hide: "Hide",
    notYou: "Not you?",
    forgot: "Forgot PIN?",
    logIn: "Log in",
    loggingIn: "Logging in…",
    checkingPin: "Checking your PIN…",
    slow: "Still working — your connection is slow.",
    newHere: "New to Nella?",
    openAccount: "Open an account",
    openHint: "Have your NIN and BVN ready",
    business: "I have a business on Nella",
    help: "Help",
    privacy: "Privacy",
    terms: "Terms",
    pinNeeded: "Enter your 4-digit PIN.",
    wrongCredentials:
      "Wrong phone number or PIN. A few more wrong tries lock sign-in for 30 minutes — tap Forgot PIN if you’re not sure.",
    newPhoneSay: "This is a new phone for your account. I sent a code to your WhatsApp.",
    newPhoneTitle: "Confirm it’s you",
    signingIn: "Signing you in…",
    newPhoneSaySms: "This is a new phone for your account. I sent a code to your number by SMS.",
    pinForNewCode: "Enter your PIN again and I will send a new code.",
    codeStillWorks:
      "This is a new phone for your account. The code I already sent you still works.",
    noPin: "This account has no PIN yet. Tap Get help and our team will set one up with you.",
    getHelp: "Get help",
  },
  signup: {
    yourNumber: "Your number",
    aboutYou: "About you",
    yourPin: "Your PIN",
    stepOf: (step, of) => `Step ${step} of ${of}`,
    phone: {
      say: "Hi, I'm Nella 👋 Let's open your account. Keep your NIN and BVN close — it takes a few minutes.",
      ask: "What's your phone number?",
      why: "I'll send a 6-digit code to this number on WhatsApp to make sure it's yours.",
    },
    nin: {
      say: "Lovely, your number is confirmed ✅",
      ask: "What's your NIN?",
      why: "The bank needs your NIN to open any account in Nigeria. It also fills in your name. Dial *346# to see it.",
    },
    dob: {
      say: "Thanks! Next, a quick one.",
      ask: "When were you born?",
      why: "It has to match your NIN and BVN records. You need to be 18 or older.",
    },
    bvn: {
      say: "Almost halfway there 🙌",
      ask: "What's your BVN?",
      why: "Dial *565*0# on the line you registered it with if you don't have it handy. Nella never uses your BVN to move money.",
    },
    address: {
      say: "Great. Where should the bank reach you?",
      ask: "What's your home address?",
      why: "House number, street and town is enough.",
    },
    addressMore: "Add a little more — house number, street and town.",
    dobBad: "That date doesn't look right. Check the day, month and year.",
    under18: "You need to be 18 or older to open a Nella account.",
    pin: {
      say: "Now let's lock things up 🔐",
      ask: "Create a 4-digit PIN",
      why: "You'll use it to log in and approve payments. Avoid 1234, 0000 or your birth year.",
    },
    pinConfirm: {
      say: "One more time, just to be sure.",
      ask: "Confirm your PIN",
      why: "",
    },
    haveReferral: "I have a referral code",
    referralLabel: "Referral code (optional)",
    referralBad: "Referral codes are 3 to 20 letters or digits. Check it, or leave it empty.",
    open: "Open my account",
    opening: "Opening your account…",
    openingSlow:
      "Still working. The bank can take up to a minute to open an account. Please keep this screen open.",
    resumed:
      "Welcome back. Your number is still confirmed. For your safety your NIN, BVN and PIN were not saved, so please enter them again.",
    logInInstead: "Log in instead",
    bankForTransfersIn: "Bank (for transfers in)",
    welcome: (name) => (name ? `Welcome to Nella, ${name}!` : "Welcome to Nella!"),
    accountOpen: "Your account is open. Share these details to receive money:",
    accountPending:
      "Your account is being set up. I'll tell you in the chat the moment your account number is ready.",
    copy: "Copy account details",
    copied: "Copied",
    start: "Start chatting with Nella",
  },
  forgot: {
    header: "Reset your PIN",
    warn: "You’ll need your NIN and BVN. Transfers pause for 24 hours after a reset.",
    phone: {
      say: "No problem 🙂 I’ll send a code to your WhatsApp, then check your NIN and BVN.",
      ask: "What’s your phone number?",
      why: "The number on your Nella account. The 6-digit code goes to it on WhatsApp.",
    },
    nin: {
      say: "Now let’s make sure it’s you.",
      ask: "Your NIN",
      why: "The 11-digit National Identification Number on your account. Dial *346# to see it.",
    },
    bvn: {
      say: "Thanks. One more check.",
      ask: "Your BVN",
      why: "The 11-digit number from your bank. Dial *565*0# to see it.",
    },
    pin: {
      say: "Almost done. Let’s set a new PIN.",
      ask: "Choose a new 4-digit PIN",
      why: "For your safety, transfers out pause for 24 hours after a reset, and other phones are signed out. Avoid 1234, 0000 or 1212.",
    },
    pinConfirm: {
      say: "One more time, just to be sure.",
      ask: "Confirm your new PIN",
      why: "",
    },
    resetting: "Resetting your PIN…",
    businessReset: "Reset my business PIN",
    maybeChanged:
      "I couldn’t confirm that. Your PIN may already be changed. Try logging in with your new PIN. If it does not work, reset it again.",
    logInNew: "Log in with my new PIN",
    tryNewPin:
      "If your PIN was changed, your new PIN works now. If it does not, tap Forgot PIN and reset it again.",
    wasReset: "Your PIN was reset. Log in with your new PIN.",
    tryAgain: "Try again with the same PIN",
    wasResetFirstPin: "Your PIN was reset. Log in with the PIN you chose first.",
  },
};

const pcm: AuthPhrases = {
  common: {
    language: "Language",
    continue: "Continue",
    confirm: "Confirm",
    back: "Go back",
    backToLogin: "Go back to log in",
    sendCode: "Send my code",
    sending: "E dey send…",
    checking: "E dey check…",
    wrongNumber: "Na wrong number?",
    resend: "Send the code again",
    resendIn: (clock) => `Send again for ${clock}`,
    openWhatsApp: "Open WhatsApp",
    smsInstead: "Send am by SMS instead",
    smsSent: "I don send the code by SMS.",
    codeAsk: "Put the 6-digit code",
    codeSent: (phone) => `I just send code go ${phone} for WhatsApp.`,
    codeExpires: "E go expire for 10 minutes.",
    codeNeeded: "Put the 6-digit code.",
    neverAsksPin: "Nella no dey ever ask for your PIN for chat",
    pinMismatch: "The two PIN no match. Type the same 4 digits again.",
    weakPin: "Choose PIN wey hard to guess. No use 1234, 0000 or the year dem born you.",
    nin11:
      "Your NIN na 11 digits. Dial *346# make you see am, or check your NIN slip or the NIMC app.",
    bvn11: "Your BVN na 11 digits. Dial *565*0# for the line wey you take register am.",
    phoneNeeded: "Put the phone number wey dey your Nella account, like 0803 123 4567.",
    notKept: "We dey compare am with wetin dey your account. We no dey keep am for this phone.",
    offline: "I no fit reach Nella. Check your network, then try again.",
    changeNumberAsk: "You wan use another number?",
    changeNumberWhy:
      "Your number don confirm already. If you go back, you go confirm number again with new code.",
    changeNumberYes: "Change number",
    changeNumberNo: "Stay here",
    day: "Day",
    month: "Month",
    year: "Year",
    pinLabel: "4-digit PIN",
  },
  login: {
    bubbleNew:
      "Hi, na me be Nella 👋 Your bank, inside chat. Send money, pay bills, save. Just tell me.",
    bubbleKnown: "E good to see you again 👋 Your chat dey where you leave am.",
    title: "Log in to Nella",
    welcomeBack: (name) => `Welcome back${name ? `, ${name}` : ""}`,
    subNew: "Use the phone number and PIN wey you dey use for Nella.",
    subKnown: "Put your 4-digit PIN make you continue.",
    phone: "Phone number",
    show: "Show",
    hide: "Hide",
    notYou: "No be you?",
    forgot: "You forget PIN?",
    logIn: "Log in",
    loggingIn: "E dey log in…",
    checkingPin: "E dey check your PIN…",
    slow: "E still dey work. Your network slow.",
    newHere: "You new for Nella?",
    openAccount: "Open account",
    openHint: "Carry your NIN and BVN come",
    business: "I get business for Nella",
    help: "Help",
    privacy: "Privacy",
    terms: "Terms",
    pinNeeded: "Put your 4-digit PIN.",
    wrongCredentials:
      "Phone number or PIN no correct. If you miss am few more times, log in go lock for 30 minutes. Tap Forgot PIN if you no sure.",
    newPhoneSay: "This phone new for your account. I don send code go your WhatsApp.",
    newPhoneTitle: "Confirm say na you",
    signingIn: "E dey sign you in…",
    newPhoneSaySms: "This phone new for your account. I don send code go your number by SMS.",
    pinForNewCode: "Put your PIN again and I go send new code.",
    codeStillWorks:
      "This phone new for your account. The code wey I don send you before still dey work.",
    noPin: "This account never get PIN. Tap Get help and our team go set am with you.",
    getHelp: "Get help",
  },
  signup: {
    yourNumber: "Your number",
    aboutYou: "About you",
    yourPin: "Your PIN",
    stepOf: (step, of) => `Step ${step} of ${of}`,
    phone: {
      say: "Hi, na me be Nella 👋 Make we open your account. Keep your NIN and BVN near. E go take few minutes.",
      ask: "Wetin be your phone number?",
      why: "I go send 6-digit code go this number for WhatsApp, to sure say na your own.",
    },
    nin: {
      say: "Nice one, your number don confirm ✅",
      ask: "Wetin be your NIN?",
      why: "Bank need your NIN to open any account for Nigeria. E go also bring your name. Dial *346# make you see am.",
    },
    dob: {
      say: "Thank you! Next one quick.",
      ask: "Which day dem born you?",
      why: "E must match your NIN and BVN record. You must be 18 or pass.",
    },
    bvn: {
      say: "We don almost reach half 🙌",
      ask: "Wetin be your BVN?",
      why: "Dial *565*0# for the line wey you take register am if you no get am for hand. Nella no dey ever use your BVN move money.",
    },
    address: {
      say: "Correct. Where bank fit reach you?",
      ask: "Wetin be your house address?",
      why: "House number, street and town don do.",
    },
    addressMore: "Add small more: house number, street and town.",
    dobBad: "That date no correct. Check the day, month and year.",
    under18: "You must be 18 or pass before you fit open Nella account.",
    pin: {
      say: "Now make we lock everything 🔐",
      ask: "Create 4-digit PIN",
      why: "You go use am log in and approve payment. No use 1234, 0000 or the year dem born you.",
    },
    pinConfirm: { say: "One more time, make we sure.", ask: "Confirm your PIN", why: "" },
    haveReferral: "I get referral code",
    referralLabel: "Referral code (if you get)",
    referralBad: "Referral code na 3 to 20 letters or digits. Check am, or leave am empty.",
    open: "Open my account",
    opening: "E dey open your account…",
    openingSlow:
      "E still dey work. Bank fit take reach one minute to open account. Abeg leave this screen open.",
    resumed:
      "Welcome back. Your number still confirm. For your safety we no save your NIN, BVN and PIN, so abeg put them again.",
    logInInstead: "Log in instead",
    bankForTransfersIn: "Bank (for money wey dey come in)",
    welcome: (name) => (name ? `Welcome to Nella, ${name}!` : "Welcome to Nella!"),
    accountOpen: "Your account don open. Share these details make people send you money:",
    accountPending:
      "We dey set up your account. I go tell you for chat once your account number ready.",
    copy: "Copy account details",
    copied: "E don copy",
    start: "Start to chat with Nella",
  },
  forgot: {
    header: "Reset your PIN",
    warn: "You go need your NIN and BVN. Transfer go pause for 24 hours after you reset.",
    phone: {
      say: "No wahala 🙂 I go send code go your WhatsApp, then check your NIN and BVN.",
      ask: "Wetin be your phone number?",
      why: "The number wey dey your Nella account. The 6-digit code go enter am for WhatsApp.",
    },
    nin: {
      say: "Now make we sure say na you.",
      ask: "Your NIN",
      why: "The 11-digit National Identification Number wey dey your account. Dial *346# make you see am.",
    },
    bvn: {
      say: "Thank you. One more check.",
      ask: "Your BVN",
      why: "The 11-digit number from your bank. Dial *565*0# make you see am.",
    },
    pin: {
      say: "We don almost finish. Make we set new PIN.",
      ask: "Choose new 4-digit PIN",
      why: "For your safety, transfer go pause for 24 hours after reset, and other phones go sign out. No use 1234, 0000 or 1212.",
    },
    pinConfirm: { say: "One more time, make we sure.", ask: "Confirm your new PIN", why: "" },
    resetting: "E dey reset your PIN…",
    businessReset: "Reset my business PIN",
    maybeChanged:
      "I no fit confirm am. Your PIN fit don change already. Try log in with your new PIN. If e no work, reset am again.",
    logInNew: "Log in with my new PIN",
    tryNewPin:
      "If your PIN don change, your new PIN go work now. If e no work, tap Forgot PIN and reset am again.",
    wasReset: "Your PIN don reset. Log in with your new PIN.",
    tryAgain: "Try again with the same PIN",
    wasResetFirstPin: "Your PIN don reset. Log in with the PIN wey you first choose.",
  },
};

const ha: AuthPhrases = {
  common: {
    language: "Harshe",
    continue: "Ci gaba",
    confirm: "Tabbatar",
    back: "Koma baya",
    backToLogin: "Koma shiga",
    sendCode: "Ku aiko min da lambar",
    sending: "Ana aikawa…",
    checking: "Ana dubawa…",
    wrongNumber: "Lambar ba daidai ba ce?",
    resend: "Ku sake aiko da lambar",
    resendIn: (clock) => `A sake aikawa cikin ${clock}`,
    openWhatsApp: "Bude WhatsApp",
    smsInstead: "A aiko ta SMS maimakon haka",
    smsSent: "Na aiko da lambar ta SMS.",
    codeAsk: "Ku shigar da lambar mai lambobi 6",
    codeSent: (phone) => `Na aiko muku da lamba zuwa ${phone} a WhatsApp.`,
    codeExpires: "Za ta kare cikin minti 10.",
    codeNeeded: "Ku shigar da lambar mai lambobi 6.",
    neverAsksPin: "Nella ba ta taba tambayar PIN dinku a hira",
    pinMismatch: "PIN din biyu ba su yi daidai ba. Ku sake rubuta lambobi 4 iri daya.",
    weakPin: "Ku zabi PIN mai wuyar ganewa. Ku guji 1234, 0000 ko shekarar haihuwarku.",
    nin11:
      "NIN dinku lambobi 11 ne. Ku danna *346# don ku gan shi, ko ku duba takardar NIN ko manhajar NIMC.",
    bvn11: "BVN dinku lambobi 11 ne. Ku danna *565*0# a layin da kuka yi rajista da shi.",
    phoneNeeded: "Ku shigar da lambar wayar asusunku na Nella, misali 0803 123 4567.",
    notKept: "Muna kwatanta shi da abin da ke kan asusunku. Ba a ajiye shi a wannan wayar.",
    offline: "Ba a samu Nella ba. Ku duba intanet dinku, sai ku sake gwadawa.",
    changeNumberAsk: "Kuna son amfani da wata lamba?",
    changeNumberWhy:
      "An riga an tabbatar da lambarku. Idan kuka koma baya, sai kun sake tabbatar da lamba da sabuwar lamba ta sirri.",
    changeNumberYes: "Canza lamba",
    changeNumberNo: "Ku tsaya a nan",
    day: "Rana",
    month: "Wata",
    year: "Shekara",
    pinLabel: "PIN mai lambobi 4",
  },
  login: {
    bubbleNew:
      "Sannunku, ni ce Nella 👋 Bankinku a cikin hira. Ku aika kudi, ku biya kudade, ku yi ajiya. Ku gaya min kawai.",
    bubbleKnown: "Barka da dawowa 👋 Hirarku tana nan inda kuka bar ta.",
    title: "Shiga Nella",
    welcomeBack: (name) => `Barka da dawowa${name ? `, ${name}` : ""}`,
    subNew: "Ku yi amfani da lambar waya da PIN da kuke amfani da su a Nella.",
    subKnown: "Ku shigar da PIN dinku mai lambobi 4 don ci gaba.",
    phone: "Lambar waya",
    show: "Nuna",
    hide: "Boye",
    notYou: "Ba ku ba ne?",
    forgot: "Kun manta PIN?",
    logIn: "Shiga",
    loggingIn: "Ana shiga…",
    checkingPin: "Ana duba PIN dinku…",
    slow: "Har yanzu ana aiki. Intanet dinku na tafiya a hankali.",
    newHere: "Sababbi ne a Nella?",
    openAccount: "Bude asusu",
    openHint: "Ku shirya NIN da BVN dinku",
    business: "Ina da kasuwanci a Nella",
    help: "Taimako",
    privacy: "Sirri",
    terms: "Sharudda",
    pinNeeded: "Ku shigar da PIN dinku mai lambobi 4.",
    wrongCredentials:
      "Lambar waya ko PIN ba daidai ba ne. Idan aka sake kuskure sau kadan, za a kulle shiga na minti 30. Ku danna Kun manta PIN idan ba ku tabbata ba.",
    newPhoneSay: "Wannan sabuwar waya ce ga asusunku. Na aiko muku da lamba a WhatsApp.",
    newPhoneTitle: "Ku tabbatar ku ne",
    signingIn: "Ana shigar da ku…",
    newPhoneSaySms: "Wannan sabuwar waya ce ga asusunku. Na aiko muku da lamba ta SMS.",
    pinForNewCode: "Ku sake shigar da PIN dinku, zan aiko da sabuwar lamba.",
    codeStillWorks:
      "Wannan sabuwar waya ce ga asusunku. Lambar da na riga na aiko muku tana aiki har yanzu.",
    noPin:
      "Wannan asusun ba shi da PIN tukuna. Ku danna Nemi taimako, ma'aikatanmu za su saita shi tare da ku.",
    getHelp: "Nemi taimako",
  },
  signup: {
    yourNumber: "Lambarku",
    aboutYou: "Game da ku",
    yourPin: "PIN dinku",
    stepOf: (step, of) => `Mataki ${step} cikin ${of}`,
    phone: {
      say: "Sannunku, ni ce Nella 👋 Mu bude asusunku. Ku ajiye NIN da BVN dinku kusa. Zai dauki mintoci kadan.",
      ask: "Menene lambar wayarku?",
      why: "Zan aiko da lamba mai lambobi 6 zuwa wannan lambar a WhatsApp don tabbatar da cewa taku ce.",
    },
    nin: {
      say: "Madalla, an tabbatar da lambarku ✅",
      ask: "Menene NIN dinku?",
      why: "Banki na bukatar NIN dinku don bude kowane asusu a Najeriya. Shi ne kuma zai kawo sunanku. Ku danna *346# don ku gan shi.",
    },
    dob: {
      say: "Mun gode! Na gaba, mai sauri ne.",
      ask: "Yaushe aka haife ku?",
      why: "Dole ya yi daidai da bayanan NIN da BVN dinku. Dole ku kai shekara 18 ko fiye.",
    },
    bvn: {
      say: "Mun kusa kai rabi 🙌",
      ask: "Menene BVN dinku?",
      why: "Ku danna *565*0# a layin da kuka yi rajista da shi idan ba ku da shi a hannu. Nella ba ta taba amfani da BVN dinku wajen motsa kudi.",
    },
    address: {
      say: "Yayi kyau. A ina banki zai same ku?",
      ask: "Menene adireshin gidanku?",
      why: "Lambar gida, titi da gari sun isa.",
    },
    addressMore: "Ku kara kadan: lambar gida, titi da gari.",
    dobBad: "Wannan kwanan watan bai yi daidai ba. Ku duba rana, wata da shekara.",
    under18: "Dole ku kai shekara 18 ko fiye kafin ku bude asusun Nella.",
    pin: {
      say: "Yanzu mu kulle komai 🔐",
      ask: "Ku kirkiri PIN mai lambobi 4",
      why: "Za ku yi amfani da shi wajen shiga da amincewa da biya. Ku guji 1234, 0000 ko shekarar haihuwarku.",
    },
    pinConfirm: { say: "Sau daya kuma, don tabbatarwa.", ask: "Ku tabbatar da PIN dinku", why: "" },
    haveReferral: "Ina da lambar gayyata",
    referralLabel: "Lambar gayyata (ba dole ba)",
    referralBad:
      "Lambar gayyata haruffa ko lambobi 3 zuwa 20 ce. Ku duba ta, ko ku bar ta babu komai.",
    open: "Bude asusuna",
    opening: "Ana bude asusunku…",
    openingSlow:
      "Har yanzu ana aiki. Banki na iya daukar har minti daya kafin ya bude asusu. Ku bar wannan shafin a bude.",
    resumed:
      "Barka da dawowa. Har yanzu lambarku a tabbace take. Don tsaronku ba a ajiye NIN, BVN da PIN dinku ba, don haka ku sake shigar da su.",
    logInInstead: "Ku shiga maimakon haka",
    bankForTransfersIn: "Banki (don karbar kudi)",
    welcome: (name) => (name ? `Barka da zuwa Nella, ${name}!` : "Barka da zuwa Nella!"),
    accountOpen: "An bude asusunku. Ku raba wadannan bayanai don karbar kudi:",
    accountPending: "Ana shirya asusunku. Zan gaya muku a hira da zarar lambar asusunku ta shirya.",
    copy: "Kwafi bayanan asusu",
    copied: "An kwafa",
    start: "Ku fara hira da Nella",
  },
  forgot: {
    header: "Sake saita PIN dinku",
    warn: "Za ku bukaci NIN da BVN dinku. Za a dakatar da tura kudi na awa 24 bayan sake saitawa.",
    phone: {
      say: "Ba damuwa 🙂 Zan aiko da lamba zuwa WhatsApp dinku, sannan in duba NIN da BVN dinku.",
      ask: "Menene lambar wayarku?",
      why: "Lambar da ke kan asusunku na Nella. Lambar mai lambobi 6 za ta je mata a WhatsApp.",
    },
    nin: {
      say: "Yanzu mu tabbatar ku ne.",
      ask: "NIN dinku",
      why: "Lambar shaidar kasa (NIN) mai lambobi 11 da ke kan asusunku. Ku danna *346# don ku gan ta.",
    },
    bvn: {
      say: "Mun gode. Dubawa daya kuma.",
      ask: "BVN dinku",
      why: "Lambar mai lambobi 11 daga bankinku. Ku danna *565*0# don ku gan ta.",
    },
    pin: {
      say: "Mun kusa gamawa. Mu saita sabon PIN.",
      ask: "Ku zabi sabon PIN mai lambobi 4",
      why: "Don tsaronku, za a dakatar da tura kudi na awa 24 bayan sake saitawa, kuma za a fitar da sauran wayoyi. Ku guji 1234, 0000 ko 1212.",
    },
    pinConfirm: {
      say: "Sau daya kuma, don tabbatarwa.",
      ask: "Ku tabbatar da sabon PIN dinku",
      why: "",
    },
    resetting: "Ana sake saita PIN dinku…",
    businessReset: "Sake saita PIN na kasuwancina",
    maybeChanged:
      "Ban iya tabbatarwa ba. Mai yiwuwa an riga an canza PIN dinku. Ku gwada shiga da sabon PIN dinku. Idan bai yi aiki ba, ku sake saita shi.",
    logInNew: "Shiga da sabon PIN dina",
    tryNewPin:
      "Idan an canza PIN dinku, sabon PIN dinku zai yi aiki yanzu. Idan bai yi ba, ku danna Kun manta PIN ku sake saita shi.",
    wasReset: "An sake saita PIN dinku. Ku shiga da sabon PIN dinku.",
    tryAgain: "Ku sake gwadawa da PIN din",
    wasResetFirstPin: "An sake saita PIN dinku. Ku shiga da PIN din da kuka fara zaba.",
  },
};

const yo: AuthPhrases = {
  common: {
    language: "Èdè",
    continue: "Tẹ̀síwájú",
    confirm: "Jẹ́rìí sí i",
    back: "Padà sẹ́yìn",
    backToLogin: "Padà sí ìwọlé",
    sendCode: "Ẹ fi kóòdù mi ránṣẹ́",
    sending: "Ó ń ránṣẹ́…",
    checking: "Ó ń ṣàyẹ̀wò…",
    wrongNumber: "Nọ́ńbà kò tọ́?",
    resend: "Ẹ tún fi kóòdù náà ránṣẹ́",
    resendIn: (clock) => `Tún fi ránṣẹ́ ní ${clock}`,
    openWhatsApp: "Ṣí WhatsApp",
    smsInstead: "Fi ránṣẹ́ nípasẹ̀ SMS dípò",
    smsSent: "Mo ti fi kóòdù náà ránṣẹ́ nípasẹ̀ SMS.",
    codeAsk: "Ẹ tẹ kóòdù oní-nọ́ńbà 6 náà",
    codeSent: (phone) => `Mo ṣẹ̀ṣẹ̀ fi kóòdù ránṣẹ́ sí ${phone} lórí WhatsApp.`,
    codeExpires: "Yóò parí lẹ́yìn ìṣẹ́jú 10.",
    codeNeeded: "Ẹ tẹ kóòdù oní-nọ́ńbà 6 náà.",
    neverAsksPin: "Nella kì í béèrè PIN yín nínú ìtàkùrọ̀sọ",
    pinMismatch: "PIN méjèèjì kò bára mu. Ẹ tún tẹ nọ́ńbà 4 kan náà.",
    weakPin: "Ẹ yan PIN tó ṣòro láti mọ̀. Ẹ yẹra fún 1234, 0000 tàbí ọdún ìbí yín.",
    nin11: "Nọ́ńbà 11 ni NIN yín. Ẹ tẹ *346# láti rí i, tàbí kí ẹ wo ìwé NIN yín tàbí áàpù NIMC.",
    bvn11: "Nọ́ńbà 11 ni BVN yín. Ẹ tẹ *565*0# lórí láìnì tí ẹ fi forúkọ rẹ̀ sílẹ̀.",
    phoneNeeded: "Ẹ tẹ nọ́ńbà fóònù àkáǹtì Nella yín, bí àpẹẹrẹ 0803 123 4567.",
    notKept: "A ń fi wé ohun tó wà lórí àkáǹtì yín. A kò tọ́jú rẹ̀ sórí fóònù yìí.",
    offline: "A kò rí Nella bá. Ẹ ṣàyẹ̀wò íńtánẹ́ẹ̀tì yín, kí ẹ sì tún gbìyànjú.",
    changeNumberAsk: "Ṣé ẹ fẹ́ lo nọ́ńbà mìíràn?",
    changeNumberWhy:
      "A ti jẹ́rìí sí nọ́ńbà yín tẹ́lẹ̀. Tí ẹ bá padà sẹ́yìn, ẹ ó tún jẹ́rìí sí nọ́ńbà pẹ̀lú kóòdù tuntun.",
    changeNumberYes: "Yí nọ́ńbà padà",
    changeNumberNo: "Ẹ dúró síbí",
    day: "Ọjọ́",
    month: "Oṣù",
    year: "Ọdún",
    pinLabel: "PIN oní-nọ́ńbà 4",
  },
  login: {
    bubbleNew:
      "Ẹ ǹlẹ́, èmi ni Nella 👋 Báńkì yín, nínú ìtàkùrọ̀sọ. Ẹ fi owó ránṣẹ́, ẹ san owó, ẹ fi owó pamọ́. Ẹ kàn sọ fún mi.",
    bubbleKnown: "Inú mi dùn láti rí yín lẹ́ẹ̀kan sí i 👋 Ìtàkùrọ̀sọ yín wà níbi tí ẹ fi sílẹ̀.",
    title: "Wọlé sí Nella",
    welcomeBack: (name) => `Ẹ káàbọ̀ padà${name ? `, ${name}` : ""}`,
    subNew: "Ẹ lo nọ́ńbà fóònù àti PIN tí ẹ ń lò pẹ̀lú Nella.",
    subKnown: "Ẹ tẹ PIN oní-nọ́ńbà 4 yín láti tẹ̀síwájú.",
    phone: "Nọ́ńbà fóònù",
    show: "Fihàn",
    hide: "Fipamọ́",
    notYou: "Ẹ̀yin kọ́?",
    forgot: "Ẹ gbàgbé PIN?",
    logIn: "Wọlé",
    loggingIn: "Ó ń wọlé…",
    checkingPin: "Ó ń ṣàyẹ̀wò PIN yín…",
    slow: "Ó ṣì ń ṣiṣẹ́. Íńtánẹ́ẹ̀tì yín lọ́ra.",
    newHere: "Ẹ jẹ́ tuntun sí Nella?",
    openAccount: "Ṣí àkáǹtì",
    openHint: "Ẹ mú NIN àti BVN yín sún mọ́",
    business: "Mo ní iṣẹ́ òwò lórí Nella",
    help: "Ìrànlọ́wọ́",
    privacy: "Àṣírí",
    terms: "Àwọn òfin",
    pinNeeded: "Ẹ tẹ PIN oní-nọ́ńbà 4 yín.",
    wrongCredentials:
      "Nọ́ńbà fóònù tàbí PIN kò tọ́. Tí ẹ bá tún ṣì í ní ìgbà díẹ̀ sí i, ìwọlé yóò tì fún ìṣẹ́jú 30. Ẹ tẹ Ẹ gbàgbé PIN tí ẹ kò bá dá yín lójú.",
    newPhoneSay: "Fóònù tuntun ni èyí fún àkáǹtì yín. Mo ti fi kóòdù ránṣẹ́ sí WhatsApp yín.",
    newPhoneTitle: "Ẹ jẹ́rìí pé ẹ̀yin ni",
    signingIn: "Ó ń mú yín wọlé…",
    newPhoneSaySms:
      "Fóònù tuntun ni èyí fún àkáǹtì yín. Mo ti fi kóòdù ránṣẹ́ sí nọ́ńbà yín nípasẹ̀ SMS.",
    pinForNewCode: "Ẹ tún tẹ PIN yín, màá sì fi kóòdù tuntun ránṣẹ́.",
    codeStillWorks: "Fóònù tuntun ni èyí fún àkáǹtì yín. Kóòdù tí mo ti fi ránṣẹ́ tẹ́lẹ̀ ṣì ń ṣiṣẹ́.",
    noPin: "Àkáǹtì yìí kò tíì ní PIN. Ẹ tẹ Gba ìrànlọ́wọ́, àwọn òṣìṣẹ́ wa yóò ṣètò rẹ̀ pẹ̀lú yín.",
    getHelp: "Gba ìrànlọ́wọ́",
  },
  signup: {
    yourNumber: "Nọ́ńbà yín",
    aboutYou: "Nípa yín",
    yourPin: "PIN yín",
    stepOf: (step, of) => `Ìgbésẹ̀ ${step} nínú ${of}`,
    phone: {
      say: "Ẹ ǹlẹ́, èmi ni Nella 👋 Ẹ jẹ́ ká ṣí àkáǹtì yín. Ẹ mú NIN àti BVN yín sún mọ́. Yóò gba ìṣẹ́jú díẹ̀.",
      ask: "Kí ni nọ́ńbà fóònù yín?",
      why: "Màá fi kóòdù oní-nọ́ńbà 6 ránṣẹ́ sí nọ́ńbà yìí lórí WhatsApp láti rí i pé tiyín ni.",
    },
    nin: {
      say: "Ó dára, a ti jẹ́rìí sí nọ́ńbà yín ✅",
      ask: "Kí ni NIN yín?",
      why: "Báńkì nílò NIN yín láti ṣí àkáǹtì èyíkéyìí ní Nàìjíríà. Òun ni yóò tún mú orúkọ yín wá. Ẹ tẹ *346# láti rí i.",
    },
    dob: {
      say: "Ẹ ṣé! Èyí tó kàn kò pẹ́.",
      ask: "Ìgbà wo ni wọ́n bí yín?",
      why: "Ó gbọ́dọ̀ bá àkọsílẹ̀ NIN àti BVN yín mu. Ẹ gbọ́dọ̀ tó ọmọ ọdún 18 tàbí jù bẹ́ẹ̀ lọ.",
    },
    bvn: {
      say: "A ti fẹ́rẹ̀ẹ́ dé ìdajì 🙌",
      ask: "Kí ni BVN yín?",
      why: "Ẹ tẹ *565*0# lórí láìnì tí ẹ fi forúkọ rẹ̀ sílẹ̀ tí kò bá sí lọ́wọ́ yín. Nella kì í lo BVN yín láti gbé owó.",
    },
    address: {
      say: "Ó dára. Ibo ni báńkì ti lè rí yín?",
      ask: "Kí ni àdírẹ́sì ilé yín?",
      why: "Nọ́ńbà ilé, òpópónà àti ìlú ti tó.",
    },
    addressMore: "Ẹ fi díẹ̀ kún un: nọ́ńbà ilé, òpópónà àti ìlú.",
    dobBad: "Ọjọ́ yẹn kò tọ́. Ẹ ṣàyẹ̀wò ọjọ́, oṣù àti ọdún.",
    under18: "Ẹ gbọ́dọ̀ tó ọmọ ọdún 18 tàbí jù bẹ́ẹ̀ lọ láti ṣí àkáǹtì Nella.",
    pin: {
      say: "Ní báyìí ẹ jẹ́ ká ti gbogbo rẹ̀ pa 🔐",
      ask: "Ẹ ṣẹ̀dá PIN oní-nọ́ńbà 4",
      why: "Ẹ ó máa lò ó láti wọlé àti láti fọwọ́ sí ìsanwó. Ẹ yẹra fún 1234, 0000 tàbí ọdún ìbí yín.",
    },
    pinConfirm: { say: "Lẹ́ẹ̀kan sí i, kí ó lè dájú.", ask: "Ẹ jẹ́rìí sí PIN yín", why: "" },
    haveReferral: "Mo ní kóòdù ìpè",
    referralLabel: "Kóòdù ìpè (kò pọn dandan)",
    referralBad: "Lẹ́tà tàbí nọ́ńbà 3 sí 20 ni kóòdù ìpè. Ẹ ṣàyẹ̀wò rẹ̀, tàbí kí ẹ fi sílẹ̀ lófo.",
    open: "Ṣí àkáǹtì mi",
    opening: "Ó ń ṣí àkáǹtì yín…",
    openingSlow:
      "Ó ṣì ń ṣiṣẹ́. Báńkì lè gba tó ìṣẹ́jú kan láti ṣí àkáǹtì. Ẹ jọ̀wọ́ ẹ fi ojú ìwé yìí sílẹ̀ ní ṣíṣí.",
    resumed:
      "Ẹ káàbọ̀ padà. A ṣì ti jẹ́rìí sí nọ́ńbà yín. Fún ààbò yín a kò tọ́jú NIN, BVN àti PIN yín, nítorí náà ẹ jọ̀wọ́ ẹ tún tẹ̀ wọ́n.",
    logInInstead: "Ẹ wọlé dípò",
    bankForTransfersIn: "Báńkì (fún owó tí ń wọlé)",
    welcome: (name) => (name ? `Ẹ káàbọ̀ sí Nella, ${name}!` : "Ẹ káàbọ̀ sí Nella!"),
    accountOpen: "Àkáǹtì yín ti ṣí. Ẹ pín àlàyé yìí láti gba owó:",
    accountPending:
      "A ń ṣètò àkáǹtì yín. Màá sọ fún yín nínú ìtàkùrọ̀sọ ní kété tí nọ́ńbà àkáǹtì yín bá ti ṣetán.",
    copy: "Ṣe ẹ̀dà àlàyé àkáǹtì",
    copied: "A ti ṣe ẹ̀dà rẹ̀",
    start: "Ẹ bẹ̀rẹ̀ ìtàkùrọ̀sọ pẹ̀lú Nella",
  },
  forgot: {
    header: "Tún PIN yín ṣe",
    warn: "Ẹ ó nílò NIN àti BVN yín. Fífi owó ránṣẹ́ yóò dúró fún wákàtí 24 lẹ́yìn àtúnṣe.",
    phone: {
      say: "Kò sí wàhálà 🙂 Màá fi kóòdù ránṣẹ́ sí WhatsApp yín, lẹ́yìn náà màá ṣàyẹ̀wò NIN àti BVN yín.",
      ask: "Kí ni nọ́ńbà fóònù yín?",
      why: "Nọ́ńbà tó wà lórí àkáǹtì Nella yín. Kóòdù oní-nọ́ńbà 6 yóò lọ síbẹ̀ lórí WhatsApp.",
    },
    nin: {
      say: "Ní báyìí ẹ jẹ́ ká rí i pé ẹ̀yin ni.",
      ask: "NIN yín",
      why: "Nọ́ńbà ìdánimọ̀ orílẹ̀-èdè (NIN) oní-nọ́ńbà 11 tó wà lórí àkáǹtì yín. Ẹ tẹ *346# láti rí i.",
    },
    bvn: {
      say: "Ẹ ṣé. Àyẹ̀wò kan sí i.",
      ask: "BVN yín",
      why: "Nọ́ńbà 11 láti báńkì yín. Ẹ tẹ *565*0# láti rí i.",
    },
    pin: {
      say: "A ti fẹ́rẹ̀ẹ́ parí. Ẹ jẹ́ ká ṣètò PIN tuntun.",
      ask: "Ẹ yan PIN tuntun oní-nọ́ńbà 4",
      why: "Fún ààbò yín, fífi owó ránṣẹ́ yóò dúró fún wákàtí 24 lẹ́yìn àtúnṣe, a ó sì yọ àwọn fóònù mìíràn kúrò. Ẹ yẹra fún 1234, 0000 tàbí 1212.",
    },
    pinConfirm: {
      say: "Lẹ́ẹ̀kan sí i, kí ó lè dájú.",
      ask: "Ẹ jẹ́rìí sí PIN tuntun yín",
      why: "",
    },
    resetting: "Ó ń tún PIN yín ṣe…",
    businessReset: "Tún PIN iṣẹ́ òwò mi ṣe",
    maybeChanged:
      "Mi ò lè fìdí rẹ̀ múlẹ̀. Ó ṣeé ṣe kí PIN yín ti yí padà. Ẹ gbìyànjú láti wọlé pẹ̀lú PIN tuntun yín. Tí kò bá ṣiṣẹ́, ẹ tún un ṣe lẹ́ẹ̀kan sí i.",
    logInNew: "Wọlé pẹ̀lú PIN tuntun mi",
    tryNewPin:
      "Tí PIN yín bá ti yí padà, PIN tuntun yín yóò ṣiṣẹ́ báyìí. Tí kò bá ṣiṣẹ́, ẹ tẹ Ẹ gbàgbé PIN kí ẹ sì tún un ṣe.",
    wasReset: "A ti tún PIN yín ṣe. Ẹ wọlé pẹ̀lú PIN tuntun yín.",
    tryAgain: "Ẹ tún gbìyànjú pẹ̀lú PIN kan náà",
    wasResetFirstPin: "A ti tún PIN yín ṣe. Ẹ wọlé pẹ̀lú PIN tí ẹ kọ́kọ́ yàn.",
  },
};

const ig: AuthPhrases = {
  common: {
    language: "Asụsụ",
    continue: "Gaa n'ihu",
    confirm: "Kwado",
    back: "Laghachi azụ",
    backToLogin: "Laghachi na nbanye",
    sendCode: "Zitere m koodu m",
    sending: "Ana ezipu…",
    checking: "Ana enyocha…",
    wrongNumber: "Nọmba ezighi ezi?",
    resend: "Zipụ koodu ahụ ọzọ",
    resendIn: (clock) => `Zipụ ọzọ n'ime ${clock}`,
    openWhatsApp: "Mepee WhatsApp",
    smsInstead: "Jiri SMS zipụ ya kama",
    smsSent: "Ejirila m SMS zipụ koodu ahụ.",
    codeAsk: "Tinye koodu ọnụọgụ 6 ahụ",
    codeSent: (phone) => `Ezipụla m koodu na ${phone} na WhatsApp.`,
    codeExpires: "Ọ ga-agwụ n'ime nkeji 10.",
    codeNeeded: "Tinye koodu ọnụọgụ 6 ahụ.",
    neverAsksPin: "Nella anaghị ajụ PIN gị na mkparịta ụka",
    pinMismatch: "PIN abụọ ahụ adabaghị. Tinye otu ọnụọgụ 4 ahụ ọzọ.",
    weakPin: "Họrọ PIN siri ike ịkọ. Zere 1234, 0000 ma ọ bụ afọ a mụrụ gị.",
    nin11:
      "NIN gị bụ ọnụọgụ 11. Pịa *346# ka ị hụ ya, ma ọ bụ lelee akwụkwọ NIN gị ma ọ bụ ngwa NIMC.",
    bvn11: "BVN gị bụ ọnụọgụ 11. Pịa *565*0# na laịnụ i ji debanye ya.",
    phoneNeeded: "Tinye nọmba ekwentị nke akaụntụ Nella gị, dịka 0803 123 4567.",
    notKept: "Anyị na-atụle ya na nke dị na akaụntụ gị. Anaghị edebe ya na ekwentị a.",
    offline: "Enweghị ike iru Nella. Lelee netwọk gị, wee nwaa ọzọ.",
    changeNumberAsk: "Ị chọrọ iji nọmba ọzọ?",
    changeNumberWhy:
      "Akwadolarị nọmba gị. Ọ bụrụ na ị laghachi azụ, ị ga-eji koodu ọhụrụ kwado nọmba ọzọ.",
    changeNumberYes: "Gbanwee nọmba",
    changeNumberNo: "Nọrọ ebe a",
    day: "Ụbọchị",
    month: "Ọnwa",
    year: "Afọ",
    pinLabel: "PIN ọnụọgụ 4",
  },
  login: {
    bubbleNew:
      "Ndewo, abụ m Nella 👋 Ụlọ akụ gị, n'ime mkparịta ụka. Zipụ ego, kwụọ ụgwọ, chekwaa ego. Naanị gwa m.",
    bubbleKnown: "Ọ dị mma ịhụ gị ọzọ 👋 Mkparịta ụka gị dị ebe ị hapụrụ ya.",
    title: "Banye na Nella",
    welcomeBack: (name) => `Nnọọ ọzọ${name ? `, ${name}` : ""}`,
    subNew: "Jiri nọmba ekwentị na PIN ị na-eji na Nella.",
    subKnown: "Tinye PIN ọnụọgụ 4 gị ka ị gaa n'ihu.",
    phone: "Nọmba ekwentị",
    show: "Gosi",
    hide: "Zoo",
    notYou: "Ọ bụghị gị?",
    forgot: "Ị chefuru PIN?",
    logIn: "Banye",
    loggingIn: "Ana abanye…",
    checkingPin: "Ana enyocha PIN gị…",
    slow: "Ọ ka na-arụ ọrụ. Netwọk gị na-aga nwayọ.",
    newHere: "Ị bụ onye ọhụrụ na Nella?",
    openAccount: "Mepee akaụntụ",
    openHint: "Kwadebe NIN na BVN gị",
    business: "Enwere m azụmahịa na Nella",
    help: "Enyemaka",
    privacy: "Nzuzo",
    terms: "Usoro",
    pinNeeded: "Tinye PIN ọnụọgụ 4 gị.",
    wrongCredentials:
      "Nọmba ekwentị ma ọ bụ PIN ezighi ezi. Ọ bụrụ na i mehie ugboro ole na ole ọzọ, a ga-emechi nbanye ruo nkeji 30. Pịa Ị chefuru PIN ma ọ bụrụ na o doghị gị anya.",
    newPhoneSay: "Nke a bụ ekwentị ọhụrụ maka akaụntụ gị. Ezipụla m koodu na WhatsApp gị.",
    newPhoneTitle: "Kwado na ọ bụ gị",
    signingIn: "Ana abanye gị…",
    newPhoneSaySms: "Nke a bụ ekwentị ọhụrụ maka akaụntụ gị. Ejirila m SMS zipụ koodu na nọmba gị.",
    pinForNewCode: "Tinye PIN gị ọzọ, m ga-ezipu koodu ọhụrụ.",
    codeStillWorks:
      "Nke a bụ ekwentị ọhụrụ maka akaụntụ gị. Koodu m zipụrụ gị na mbụ ka na-arụ ọrụ.",
    noPin: "Akaụntụ a enwebeghị PIN. Pịa Nweta enyemaka, ndị otu anyị ga-eso gị tọọ ya.",
    getHelp: "Nweta enyemaka",
  },
  signup: {
    yourNumber: "Nọmba gị",
    aboutYou: "Maka gị",
    yourPin: "PIN gị",
    stepOf: (step, of) => `Nzọụkwụ ${step} n'ime ${of}`,
    phone: {
      say: "Ndewo, abụ m Nella 👋 Ka anyị mepee akaụntụ gị. Debe NIN na BVN gị nso. Ọ ga-ewe nkeji ole na ole.",
      ask: "Gịnị bụ nọmba ekwentị gị?",
      why: "M ga-ezipu koodu ọnụọgụ 6 na nọmba a na WhatsApp iji jide n'aka na ọ bụ nke gị.",
    },
    nin: {
      say: "Ọ dị mma, akwadola nọmba gị ✅",
      ask: "Gịnị bụ NIN gị?",
      why: "Ụlọ akụ chọrọ NIN gị iji mepee akaụntụ ọ bụla na Naịjirịa. Ọ ga-ewetakwa aha gị. Pịa *346# ka ị hụ ya.",
    },
    dob: {
      say: "Daalụ! Nke na-esote dị ngwa.",
      ask: "Kedu mgbe a mụrụ gị?",
      why: "Ọ ga-adaba na ndekọ NIN na BVN gị. Ị ga-adị afọ 18 ma ọ bụ karịa.",
    },
    bvn: {
      say: "Anyị eruola ihe dị ka ọkara 🙌",
      ask: "Gịnị bụ BVN gị?",
      why: "Pịa *565*0# na laịnụ i ji debanye ya ma ọ bụrụ na ị nweghị ya n'aka. Nella anaghị eji BVN gị ebufe ego.",
    },
    address: {
      say: "Ọ dị mma. Ebee ka ụlọ akụ ga-achọta gị?",
      ask: "Gịnị bụ adreesị ụlọ gị?",
      why: "Nọmba ụlọ, okporo ụzọ na obodo ezuola.",
    },
    addressMore: "Tinyekwuo ntakịrị: nọmba ụlọ, okporo ụzọ na obodo.",
    dobBad: "Ụbọchị ahụ ezighi ezi. Lelee ụbọchị, ọnwa na afọ.",
    under18: "Ị ga-adị afọ 18 ma ọ bụ karịa iji mepee akaụntụ Nella.",
    pin: {
      say: "Ugbu a ka anyị kpọchie ihe niile 🔐",
      ask: "Mepụta PIN ọnụọgụ 4",
      why: "Ị ga-eji ya banye ma kwado ịkwụ ụgwọ. Zere 1234, 0000 ma ọ bụ afọ a mụrụ gị.",
    },
    pinConfirm: { say: "Otu ugboro ọzọ, ka o doo anya.", ask: "Kwado PIN gị", why: "" },
    haveReferral: "Enwere m koodu nkwanye",
    referralLabel: "Koodu nkwanye (ọ bụghị iwu)",
    referralBad:
      "Koodu nkwanye bụ mkpụrụedemede ma ọ bụ ọnụọgụ 3 ruo 20. Lelee ya, ma ọ bụ hapụ ya efu.",
    open: "Mepee akaụntụ m",
    opening: "Ana emepe akaụntụ gị…",
    openingSlow:
      "Ọ ka na-arụ ọrụ. Ụlọ akụ nwere ike iwe ihe ruru otu nkeji iji mepee akaụntụ. Biko hapụ ihuenyo a ka ọ ghere oghe.",
    resumed:
      "Nnọọ ọzọ. A ka kwadoro nọmba gị. Maka nchekwa gị, echekwaghị NIN, BVN na PIN gị, ya mere biko tinye ha ọzọ.",
    logInInstead: "Banye kama",
    bankForTransfersIn: "Ụlọ akụ (maka ego na-abata)",
    welcome: (name) => (name ? `Nnọọ na Nella, ${name}!` : "Nnọọ na Nella!"),
    accountOpen: "Akaụntụ gị emepeela. Kesaa nkọwa ndị a ka ị nata ego:",
    accountPending:
      "A na-edozi akaụntụ gị. M ga-agwa gị na mkparịta ụka ozugbo nọmba akaụntụ gị dị njikere.",
    copy: "Detuo nkọwa akaụntụ",
    copied: "Edetuola ya",
    start: "Bido soro Nella kparịta ụka",
  },
  forgot: {
    header: "Tọgharịa PIN gị",
    warn: "Ị ga-achọ NIN na BVN gị. Izipu ego ga-akwụsị ruo awa 24 mgbe ị tọgharịrị ya.",
    phone: {
      say: "Nsogbu adịghị 🙂 M ga-ezipu koodu na WhatsApp gị, wee lelee NIN na BVN gị.",
      ask: "Gịnị bụ nọmba ekwentị gị?",
      why: "Nọmba dị na akaụntụ Nella gị. Koodu ọnụọgụ 6 ga-aga na ya na WhatsApp.",
    },
    nin: {
      say: "Ugbu a ka anyị jide n'aka na ọ bụ gị.",
      ask: "NIN gị",
      why: "Nọmba njirimara mba (NIN) ọnụọgụ 11 dị na akaụntụ gị. Pịa *346# ka ị hụ ya.",
    },
    bvn: {
      say: "Daalụ. Otu nyocha ọzọ.",
      ask: "BVN gị",
      why: "Nọmba ọnụọgụ 11 si n'ụlọ akụ gị. Pịa *565*0# ka ị hụ ya.",
    },
    pin: {
      say: "Anyị na-agwụcha. Ka anyị tọọ PIN ọhụrụ.",
      ask: "Họrọ PIN ọhụrụ ọnụọgụ 4",
      why: "Maka nchekwa gị, izipu ego ga-akwụsị ruo awa 24 mgbe a tọgharịrị ya, a ga-apụkwa na ekwentị ndị ọzọ. Zere 1234, 0000 ma ọ bụ 1212.",
    },
    pinConfirm: { say: "Otu ugboro ọzọ, ka o doo anya.", ask: "Kwado PIN ọhụrụ gị", why: "" },
    resetting: "Ana atọgharị PIN gị…",
    businessReset: "Tọgharịa PIN azụmahịa m",
    maybeChanged:
      "Enweghị m ike ikwado ya. PIN gị nwere ike ịbụ na agbanweela. Nwaa iji PIN ọhụrụ gị banye. Ọ bụrụ na ọ naghị arụ ọrụ, tọgharịa ya ọzọ.",
    logInNew: "Jiri PIN ọhụrụ m banye",
    tryNewPin:
      "Ọ bụrụ na agbanwere PIN gị, PIN ọhụrụ gị ga-arụ ọrụ ugbu a. Ọ bụrụ na ọ naghị, pịa Ị chefuru PIN wee tọgharịa ya ọzọ.",
    wasReset: "Atọgharịala PIN gị. Jiri PIN ọhụrụ gị banye.",
    tryAgain: "Nwaa ọzọ jiri otu PIN ahụ",
    wasResetFirstPin: "Atọgharịala PIN gị. Jiri PIN i buru ụzọ họrọ banye.",
  },
};

export const AUTH_PHRASES: Record<Lang, AuthPhrases> = { en, pcm, ha, yo, ig };

/** The signed-out screens' words in this language. */
export function authPhrases(lang: Lang): AuthPhrases {
  return AUTH_PHRASES[lang] ?? en;
}
