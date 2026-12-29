import { createFileRoute, useNavigate, useRouter } from "@tanstack/react-router";
import {
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
} from "react";
import {
  ArrowDown,
  ArrowLeftRight,
  ArrowUp,
  Bell,
  BookUser,
  Camera,
  Check,
  CirclePlus,
  Copy,
  CreditCard,
  Eye,
  EyeOff,
  HandCoins,
  LockKeyhole,
  ReceiptText,
  RotateCcw,
  ScanLine,
  Shield,
  Smartphone,
  Wallet,
  WifiOff,
  X,
  type LucideIcon,
} from "lucide-react";
import { naira, type ChatMsg } from "@/lib/chat-store";
import { offlineReply } from "@/lib/replies";
import {
  ApiError,
  balance as fetchBalance,
  banks as fetchBanks,
  billBillers,
  billItems,
  beneficiaries,
  currentUser,
  hasPersonalAccount,
  history as fetchHistory,
  initSession,
  me,
  nameEnquiry,
  prefetchBillers,
  quoteBill,
  quoteTransfer,
  receipt as fetchReceipt,
  type Beneficiary,
  type BillCategory,
  type MobileBillItem,
  type PublicUser,
  type ReceiptPreview,
  type TransferQuote,
} from "@/lib/api";
import { Button } from "@/components/ui/button";
import { NellaMascot } from "@/components/nella-mascot";
import { greeting, paymentSteps } from "@/lib/chat-ux";
import { quoteText } from "@/components/message-gestures";
import { hasNativeCamera, takeNativePhoto } from "@/lib/native-camera";
import { draftFromPreview } from "@/lib/preview-workspace";
import { PaymentApproval, type BiometricOutcome } from "@/components/payment-approval";
import { MORE_BILLS_CHIP, extraBillAsk, serviceChoices, setBillPrefill } from "@/lib/bills-extra";
import { cryptoChoice } from "@/lib/crypto-api";
import { panelForMessage, type AppPanel } from "@/lib/app-provisions";
import {
  LOCAL_REPLY_MS,
  usePendingReply,
  isNearConversationBottom,
} from "@/hooks/use-chat-behavior";
import { useServiceNavigation } from "@/hooks/use-service-navigation";
import { useChatViewport } from "@/hooks/use-chat-viewport";
import { STORAGE_NOTICE } from "@/lib/local-store";
import {
  NELLA_CHOICE,
  TRANSFER_BANKS,
  answerPayment,
  paymentFromIntent,
  paymentService,
  startPayment,
  type MoneyRequestPlan,
  type PaymentConversation,
  type PaymentField,
} from "@/lib/chat-payments";
import {
  SERVICE_LABELS,
  isNellaTransfer,
  recipientKeyOf,
  scheduleLabel,
  verifiedRecipient,
  type PaymentDraft,
} from "@/lib/app-provisions";
import {
  PROBLEM_REPLY,
  accountFollowUp,
  PROBLEM_STEPS,
  isNo,
  isPaymentProblem,
  isSideQuestion,
  isYes,
  mergeBankChoices,
} from "@/lib/chat-intents";
import { logout } from "@/lib/logout";
import { markAction, markStartup } from "@/lib/diag";
import { pollWhatsApp, type WhatsAppItem } from "@/lib/whatsapp-sync";
import { APP_RESUME_EVENT } from "@/lib/native";
import { FEATURES } from "@/lib/features";
import { pickBillItem, planChoiceLabel } from "@/lib/bill-items";
import {
  blockingPending,
  executeSafely,
  reconcilePending,
  type PaymentKind,
  type PaymentOutcome,
} from "@/lib/payment-reconcile";
import nellaLogo from "@/assets/nella-nav-logo.png";
import nellaLogoDark from "@/assets/nella-footer-logo.png";
import {
  AccountList,
  AccountSwitcherSheet,
  useBusinessHome,
  type SwitcherView,
} from "@/components/account-switcher";
import { lastSide, rememberSide, takeLaunch, type SwitcherEntry } from "@/lib/account-side";
import { prefetchBusinessHome, setBusinessIntent } from "@/lib/business-api";
import { ChatThread } from "@/components/chat/chat-thread";
import { prefetchCards } from "@/components/cards/lazy";
import { ApprovalSheet, type ApprovalRequest } from "@/components/chat/approval-sheet";
import { PhotoReview } from "@/components/chat/photo-review";
import { useChatTranscript } from "@/hooks/use-chat-transcript";
import { Composer, type Shortcut } from "@/components/composer/composer";
import { prepareSnap } from "@/components/composer/image-prep";
import type { SettingsSection } from "@/components/settings/settings-sheet";
import { settingsShortcut } from "@/lib/settings-shortcuts";
import type {
  Approval,
  AppScreen,
  Card as LiveCard,
  CardContext,
  InboxItem,
  LimitsCard,
  SendVia,
} from "@/lib/cards";
import { mostUsedBanks, notOnNella, orderBankChoices } from "@/lib/bank-suggest";
import {
  RETRY_SAY,
  fallbackActions,
  isRetryAsk,
  isSupportAsk,
  outcomeFailure,
  quoteFailure,
  screenTarget,
} from "@/lib/quick-actions";
import {
  converse,
  isOfflineError,
  moneyIntent,
  pollInbox,
  snap,
  storedLang,
  syncLanguage,
  takeSignupWelcome,
  transcribe,
  type Lang,
} from "@/lib/converse";
import { COMPOSER_PLACEHOLDER, LANGUAGE_SWITCHED, PAYMENT_PHRASES } from "@/lib/phrases";
import { RAISE_LIMIT_CHIP, levelName, myLimits, nairaLimit, overTransferLimit } from "@/lib/limits";
import { banksMostUsedFirst, draftForPayee, noteRecipient, recentPayeeChips } from "@/lib/recents";
import { CONTACTS_DENIED, canPickContact, pickContact } from "@/lib/contacts";
import { NOT_A_PAY_CODE, canScanToPay, payCodeFromScan, scanPayCode } from "@/lib/pay-scan";
import {
  biometricAllowed,
  biometricEnabled,
  biometricLabel,
  biometricSupport,
  forgetIfRevoked,
  isPinRequired,
  markBiometricOffered,
  shouldOfferBiometric,
  unlockBiometric,
  type BiometricSupport,
} from "@/lib/biometric-approval";
import { executeWithApproval, quoteTransferV2, requestMoney } from "@/lib/payments-v2";
import { getCard, getSavings } from "@/lib/api-v2";
import { findAmount, findBank } from "@/lib/payment-request";
import {
  initPush,
  PUSH_OPEN_EVENT,
  PUSH_RECEIVED_EVENT,
  takePendingPushOpen,
  type PushOpenDetail,
  type PushReceivedDetail,
} from "@/lib/push";
import { afterUnlock, pushOpenTarget } from "@/lib/notification-route";
import { initDeepLinks, initRequestLinks } from "@/lib/deep-links";
import { PAY_REQUEST_EVENT, paymentsPanelFor, startPayRequest } from "@/lib/money-requests";
import { readTopupAsk, setTopupPrefill } from "@/lib/topups";

// Sheets and menu screens nobody sees at first paint load on their own: the
// chat opens without their code, they are fetched while the phone is idle (or
// on the first touch of whatever opens them), and behave exactly as before.
// The payment approval sheet is NOT one of them — it is always in the bundle.
const loadServices = () => import("@/components/nella-services");
const loadProfile = () => import("@/components/chat/profile-sheet");
const loadSettings = () => import("@/components/settings/settings-sheet");
const loadUpgrade = () => import("@/components/upgrade-sheet");
const loadEnroll = () => import("@/components/settings/biometric-enroll");
const NellaServices = lazy(() => loadServices().then((m) => ({ default: m.NellaServices })));
const ProfileSheet = lazy(() => loadProfile().then((m) => ({ default: m.ProfileSheet })));
const SettingsSheet = lazy(() => loadSettings().then((m) => ({ default: m.SettingsSheet })));
const UpgradeSheet = lazy(() => loadUpgrade().then((m) => ({ default: m.UpgradeSheet })));
const BiometricEnroll = lazy(() => loadEnroll().then((m) => ({ default: m.BiometricEnroll })));
/** Fetch the sheets' code ahead of the first tap. A failure is retried by the tap itself. */
const prefetchSheets = () => {
  prefetchCards();
  for (const load of [loadServices, loadProfile, loadSettings, loadUpgrade])
    void load().catch(() => undefined);
};

export const Route = createFileRoute("/chat")({
  head: () => ({
    meta: [
      { title: "Chat with Nella" },
      {
        name: "description",
        content:
          "Send money, buy airtime and data, pay bills and check your balance by chatting with Nella.",
      },
      { property: "og:title", content: "Chat with Nella" },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      {
        property: "og:description",
        content:
          "Send money, buy airtime and data, pay bills and check your balance by chatting with Nella.",
      },
    ],
  }),
  component: ChatPage,
});

const uid = () => crypto.randomUUID();

type PendingApproval = {
  receipt: ReceiptPreview;
  reference: string;
  kind: PaymentKind;
  /** When the server's quote stops accepting a PIN (epoch ms). */
  expiresAt: number | null;
  /** Amount + fee in kobo: decides whether biometrics may approve it. */
  totalMinor: number;
  /** A bank transfer's recipient, remembered (order only) once it is paid. */
  payee?: { account: string; bank: string };
};

type QuickAction = {
  label: string;
  prompt: string;
  icon: LucideIcon;
  snap?: boolean;
  /** Opens the account sheet (account number, bank, copy, share) instead of a chat line. */
  addMoney?: boolean;
};

const QUICK_ACTIONS: QuickAction[] = [
  ...(FEATURES.photoPayments
    ? [{ label: "Snap to pay", prompt: "", icon: Camera, snap: true }]
    : [{ label: "My card", prompt: "My card", icon: CreditCard }]),
  // The balance is already in the header; adding money is the first thing a
  // new wallet needs.
  { label: "Add money", prompt: "", icon: CirclePlus, addMoney: true },
  { label: "Send money", prompt: "Send money", icon: ArrowLeftRight },
  { label: "Pay a bill", prompt: "Pay a bill", icon: ReceiptText },
];

/** Typed, or tapped from the shortcuts: open the camera on a Nella pay code. */
const SCAN_PROMPT = "Scan to pay";

const SHORTCUTS: Shortcut[] = [
  { label: "Send money", prompt: "Send money", icon: ArrowLeftRight },
  { label: "Pay a bill", prompt: "Pay a bill", icon: ReceiptText },
  { label: "Request money", prompt: "Request money", icon: HandCoins },
  { label: "Buy airtime", prompt: "Buy airtime", icon: Smartphone },
  { label: "My card", prompt: "My card", icon: CreditCard },
  { label: "Balance", prompt: "Check my balance", icon: Wallet },
];

const WELCOME_CHIPS = ["How do I add money?", "Get a virtual card", "Send money", "Balance"];

const CAMERA_DENIED =
  "Nella can’t use your camera. Allow it in your phone’s Settings › Apps › Nella.";

const OFFLINE_NOTE =
  "I can’t reach Nella right now, so I answered from this phone. Live answers come back when you reconnect.";

/** Questions worth asking again after a restart to redraw their cards (no account numbers). */
const refetchable = (text: string) => !/\d{7,}/.test(text) && text.length <= 200;

const reducedMotion = () =>
  typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

function ChatPage() {
  const navigate = useNavigate();
  const [user, setUser] = useState<PublicUser | null>(null);
  const [text, setText] = useState("");
  const [replyingTo, setReplyingTo] = useState<ChatMsg | null>(null);
  const [choiceQuery, setChoiceQuery] = useState("");
  const [offline, setOffline] = useState(false);
  const [confirmLogout, setConfirmLogout] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  // The header balance: null until loaded; hidden by the customer's choice.
  const [balanceMinor, setBalanceMinor] = useState<number | null>(null);
  const [balanceHidden, setBalanceHidden] = useState(() => {
    try {
      return localStorage.getItem("nella.balance.hidden") === "1";
    } catch {
      return false;
    }
  });
  const reply = usePendingReply();
  // Waiting for the server's answer: shows the typing bubble. A message sent
  // meanwhile is kept, shown and answered next — never dropped (see `send`).
  const [thinking, setThinking] = useState(false);
  const thinkingRef = useRef(false);
  const typing = thinking;
  // Messages sent while Nella was still answering, oldest first.
  const waitingSends = useRef<{ text: string; id: string; via: SendVia }[]>([]);
  const [drainTick, setDrainTick] = useState(0);
  const {
    panel,
    change: changePanel,
    back: panelBack,
    depth: panelDepth,
    menu,
    setMenu,
    leave: leaveSheets,
  } = useServiceNavigation();
  const [payment, setPayment] = useState<PaymentConversation | null>(null);
  const paymentRef = useRef(payment);
  paymentRef.current = payment;
  const [approval, setApproval] = useState<PendingApproval | null>(null);
  // True while a PIN or biometric approval has been sent and the answer is not in yet.
  const approvalBusy = useRef(false);
  // How the last payment was approved: a first PIN payment offers biometrics.
  const approvedWith = useRef<"pin" | "biometric" | null>(null);
  // True while a quote is being fetched: a second "Approve payment" tap waits.
  const preparing = useRef(false);
  // Server plan choices on offer, by the label shown in chat.
  const planOptions = useRef(new Map<string, MobileBillItem>());
  // Recent recipients on offer for "Send money", by the label shown in chat.
  const payeeOptions = useRef(new Map<string, Beneficiary>());
  // Saved recipients, loaded once while idle and after each transfer.
  const payeesRef = useRef<Beneficiary[] | null>(null);
  const payeesLoading = useRef<Promise<Beneficiary[]> | null>(null);
  // The customer's level and per-transfer limit, as the server has them.
  const limitsRef = useRef<LimitsCard | null>(null);
  // The bank a name check just failed at, for this account number: the bank
  // list then leads with its look-alikes (bank-suggest.ts).
  const failedBank = useRef<{ account: string; bank: string } | null>(null);
  // The details of a payment that just failed, kept in memory for a one-tap
  // retry. Only what the customer typed — never a reference, PIN or approval.
  const lastFailed = useRef<{ draft: PaymentDraft; at: number } | null>(null);
  // The empty-wallet prompt can be put away until the next launch.
  const [fundDismissed, setFundDismissed] = useState(false);
  const [accountCopied, setAccountCopied] = useState(false);
  // Sheets are mounted from their first opening on (their code loads lazily).
  const [servicesUsed, setServicesUsed] = useState(false);
  const [profileUsed, setProfileUsed] = useState(false);
  const reportOutcomeRef = useRef<(outcome: PaymentOutcome, reference: string) => void>(() => {});
  const [chatChoices, setChatChoices] = useState<string[]>([]);
  // Quick replies the server suggested for this moment (the suggestion row).
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [lang, setLang] = useState<Lang>("en");
  const lastIntent = useRef<string | undefined>(undefined);
  // A request for money being set up: its amount, then a yes.
  const pendingRequest = useRef<{
    plan: MoneyRequestPlan;
    stage: "amount" | "note" | "confirm";
  } | null>(null);
  // The "approve with biometrics next time?" question is on screen.
  const bioOffer = useRef(false);
  const offlineNoted = useRef(false);
  // Bumped to drop a server answer that arrives after a clear or sign-out.
  const generation = useRef(0);
  const [cardApproval, setCardApproval] = useState<{
    request: ApprovalRequest;
    resolve: (approval: Approval | null) => void;
  } | null>(null);
  const [bio, setBio] = useState<BiometricSupport | null>(null);
  const [enrolling, setEnrolling] = useState(false);
  const [settings, setSettings] = useState<SettingsSection | null>(null);
  // Settings → Emergency → "Freeze my account" lands on the freeze itself,
  // not on a menu where it has to be found and tapped again.
  const [freezeFirst, setFreezeFirst] = useState(false);
  // "Raise my limit" / "upgrade my account" opens the upgrade screen (28 Dec 2026).
  const [upgrading, setUpgrading] = useState(false);
  const [refetching, setRefetching] = useState<ReadonlySet<string>>(new Set());
  // A push that arrived while Nella is open: a small banner instead of a system one.
  const [toast, setToast] = useState<{ title: string; body: string } | null>(null);
  const [profileFull, setProfileFull] = useState(false);
  useEffect(() => {
    if (!menu && panel === null) setProfileFull(false);
    if (menu) setProfileUsed(true);
    if (panel !== null) setServicesUsed(true);
  }, [menu, panel]);
  const openFromProfile = (next: AppPanel) => setPanel(next);
  const closePanel = (next: AppPanel | null) => setPanel(next);
  const setPanel = (next: AppPanel | null) => {
    // Nella for Business is its own screen (26 Dec 2026).
    if (next === "business") {
      leaveSheets(() => void navigate({ to: "/business" }));
      return;
    }
    // Crypto is a chat card (buy, sell, send, receive), like the services list.
    if (next === "crypto") {
      changePanel(null);
      send("My crypto");
      return;
    }
    if (next && (next in SERVICE_LABELS || next === "services")) {
      changePanel(null);
      send(
        next === "services"
          ? "All money services"
          : SERVICE_LABELS[next as keyof typeof SERVICE_LABELS],
      );
    } else changePanel(next);
  };
  const [newMessages, setNewMessages] = useState(false);
  const [visibleCount, setVisibleCount] = useState(40);
  const scrollRef = useRef<HTMLElement>(null);
  const followsBottom = useRef(true);
  const [confirmClear, setConfirmClear] = useState(false);
  const [notice, setNotice] = useState("");
  const [, setCameraOpen] = useState(false);
  const [pendingPhoto, setPendingPhoto] = useState<{ file: File; url: string } | null>(null);
  const [snapBusy, setSnapBusy] = useState(false);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const galleryInputRef = useRef<HTMLInputElement>(null);
  const { msgs, msgsRef, load, commit, nellaSays, patch, say, sayPrivately } = useChatTranscript(
    user?.phone,
    reply,
    () => setNotice(STORAGE_NOTICE),
  );
  const objectUrlsRef = useRef<string[]>([]);
  useChatViewport(scrollRef, followsBottom);
  // Until when scroll events come from Nella following the conversation.
  const autoScrollUntil = useRef(0);
  const scrollToLatest = (behavior: ScrollBehavior = "auto") => {
    const conversation = scrollRef.current;
    if (behavior === "smooth") autoScrollUntil.current = Date.now() + 800;
    conversation?.scrollTo({ top: conversation.scrollHeight, behavior });
  };

  const think = (on: boolean) => {
    thinkingRef.current = on;
    setThinking(on);
  };

  /** A Nella message straight into the thread (no reply delay). */
  const post = (message: Omit<ChatMsg, "id" | "at" | "role">) => {
    commit([...msgsRef.current, { ...message, id: uid(), role: "nella", at: Date.now() }]);
  };
  const postRef = useRef(post);
  postRef.current = post;

  useEffect(() => {
    let cancelled = false;
    void initSession().then(() => {
      if (cancelled) return;
      const u = currentUser();
      if (!u) {
        navigate({ to: "/auth", replace: true });
        return;
      }
      // A business-only sign-in has no chat; opened straight onto the chat at
      // launch, the side used last wins.
      const launch = takeLaunch();
      if (!hasPersonalAccount(u) || (launch && lastSide(u.phone)?.side === "business")) {
        navigate({ to: "/business", replace: true });
        return;
      }
      rememberSide(u.phone, "personal");
      setUser(u);
      setLang(storedLang(u.phone));
      // Chosen on WhatsApp (or another phone)? The server's choice wins once per launch.
      void syncLanguage(u.phone).then((next) => {
        if (next && !cancelled) setLang(next);
      });
      load(u.phone);
      // A brand-new customer from the in-app sign-up gets a welcome.
      const welcome = takeSignupWelcome();
      if (welcome)
        window.setTimeout(() => {
          postRef.current({
            text: `Welcome to Nella${welcome.name ? `, ${welcome.name.split(" ")[0]}` : ""}! 🎉 Your account is ready. Ask me anything — send money, pay bills, get a virtual card or check your balance. Hold the mic to talk, or snap a bill to pay it.`,
          });
          setSuggestions(WELCOME_CHIPS);
        }, 300);
    });
    return () => {
      cancelled = true;
    };
  }, [navigate, load]);

  // On launch and every return to the foreground: refresh the account (name,
  // tier, KYC) and settle any payment whose answer was lost.
  const phone = user?.phone;
  const refreshBalance = () => {
    void fetchBalance()
      .then((b) => setBalanceMinor(b.balanceMinor))
      .catch(() => {
        /* keep the last figure; the account sheet explains failures */
      });
  };
  useEffect(() => {
    if (!phone) return;
    let active = true;
    const refresh = () => {
      void me()
        .then((fresh) => {
          if (!active) return;
          if (!hasPersonalAccount(fresh)) navigate({ to: "/business", replace: true });
          else setUser(fresh);
        })
        .catch(() => {
          /* offline: keep what we have; an expired session redirects globally */
        });
      if (active) refreshBalance();
      void myLimits(phone)
        .then((card) => {
          if (active) limitsRef.current = card;
        })
        .catch(() => {
          /* the review simply does not warn; the server still enforces the limit */
        });
      void reconcilePending(phone)
        .then((settled) => {
          if (!active || !settled) return;
          reportOutcomeRef.current(settled.outcome, settled.record.reference);
        })
        .catch(() => {
          /* try again on the next resume */
        });
    };
    refresh();
    window.addEventListener(APP_RESUME_EVENT, refresh);
    return () => {
      active = false;
      window.removeEventListener(APP_RESUME_EVENT, refresh);
    };
  }, [phone, navigate]);

  // Push (native only; asks once, politely) and what this phone offers for biometrics.
  useEffect(() => {
    if (!phone) return;
    void initPush({ navigate: (to) => void navigate({ to }) });
    void biometricSupport().then(setBio);
  }, [phone, navigate]);

  // Nella for Business opens at once from the menu: its code (and, for a
  // customer with a business, its list) loads while idle.
  const router = useRouter();
  const businesses = user?.businesses;
  useEffect(() => {
    const t = setTimeout(() => {
      void router.preloadRoute({ to: "/business" }).catch(() => undefined);
      if (businesses) prefetchBusinessHome();
    }, 2500);
    return () => clearTimeout(t);
  }, [router, businesses]);

  // While the phone is idle after first paint: the sheets' code, and the saved
  // recipients "Send money" offers as chips.
  const loadPayees = useCallback((fresh = false): Promise<Beneficiary[]> => {
    if (!fresh && payeesRef.current) return Promise.resolve(payeesRef.current);
    if (!fresh && payeesLoading.current) return payeesLoading.current;
    const run = beneficiaries()
      .then((list) => {
        payeesRef.current = list;
        return list;
      })
      .finally(() => {
        if (payeesLoading.current === run) payeesLoading.current = null;
      });
    payeesLoading.current = run;
    return run;
  }, []);
  useEffect(() => {
    if (!phone) return;
    payeesRef.current = null;
    const t = setTimeout(() => {
      prefetchSheets();
      void loadPayees().catch(() => undefined);
    }, 1200);
    return () => clearTimeout(t);
  }, [phone, loadPayees]);

  // The account switcher at the top of the profile sheet.
  const [switcherView, setSwitcherView] = useState<SwitcherView | null>(null);
  const bizHome = useBusinessHome(phone, menu || switcherView !== null);
  const pickAccount = (e: SwitcherEntry) => {
    switch (e.kind) {
      case "personal":
        setMenu(false);
        setSwitcherView(null);
        return;
      case "business":
        rememberSide(phone, "business", e.businessId);
        setSwitcherView(null);
        leaveSheets(() => void navigate({ to: "/business" }));
        return;
      case "apply":
        setBusinessIntent(e.inReview ? "status" : "apply");
        setSwitcherView(null);
        leaveSheets(() => void navigate({ to: "/business" }));
        return;
      case "add-number":
        setMenu(false);
        setSwitcherView({ view: "add" });
        return;
      default:
        setSwitcherView(null);
        leaveSheets(() => void navigate({ to: "/business" }));
    }
  };

  // The inbox: credit alerts, payout results, support replies, reminders and
  // insights arrive as Nella messages with cards — on open, on resume, on a
  // push and every 60 s while Nella is on screen.
  const inboxBusy = useRef(false);
  const showInbox = useRef<(items: InboxItem[]) => void>(() => {});
  showInbox.current = (items) => {
    if (!items.length) return;
    const known = new Set(msgsRef.current.map((m) => m.id));
    const fresh = items.filter((item) => !known.has(`inbox-${item.id}`));
    if (!fresh.length) return;
    commit([
      ...msgsRef.current,
      ...fresh.map((item): ChatMsg => ({
        id: `inbox-${item.id}`,
        role: "nella",
        text: item.text,
        ...(item.cards?.length ? { cards: item.cards } : {}),
        source: "inbox",
        at: Math.min(Date.now(), Date.parse(item.at)),
      })),
    ]);
    const chips = fresh[fresh.length - 1]?.chips;
    if (chips?.length) setSuggestions(chips);
    refreshBalance();
  };
  const showWhatsApp = useRef<(items: WhatsAppItem[]) => void>(() => undefined);
  showWhatsApp.current = (items) => {
    const known = new Set(msgsRef.current.map((m) => m.id));
    const fresh = items.filter((item) => !known.has(`wa-${item.id}`));
    if (!fresh.length) return;
    const merged = [
      ...msgsRef.current,
      ...fresh.map((item): ChatMsg => ({
        id: `wa-${item.id}`,
        role: item.from === "you" ? "user" : "nella",
        text: item.text,
        source: "whatsapp",
        at: Math.min(Date.now(), Date.parse(item.at)),
      })),
    ].sort((a, b) => a.at - b.at);
    commit(merged);
  };
  const pollNow = useCallback(() => {
    if (!phone || inboxBusy.current) return;
    inboxBusy.current = true;
    // WhatsApp → app (one way): the WhatsApp conversation joins this chat.
    void pollWhatsApp(phone)
      .then((items) => showWhatsApp.current(items))
      .catch(() => {
        /* an older server, or offline: nothing to add */
      });
    void pollInbox(phone)
      .then((items) => showInbox.current(items))
      .catch(() => {
        /* offline: the next poll catches up from the same cursor */
      })
      .finally(() => {
        inboxBusy.current = false;
      });
  }, [phone]);
  useEffect(() => {
    if (!phone) return;
    // A notification tap: the poll brings that push's receipt/request/card in
    // as the newest message; a security alert opens Settings → Security, but
    // only once the app lock (if on) has been passed.
    let cancelOpen = () => {};
    const openTarget = (detail: PushOpenDetail | null) => {
      if (pushOpenTarget(detail) !== "security") return;
      cancelOpen();
      cancelOpen = afterUnlock(() => setSettings("security"));
    };
    // A tap that cold-started the app is covered by this first poll.
    openTarget(takePendingPushOpen());
    pollNow();
    const every = window.setInterval(() => {
      if (!document.hidden) pollNow();
    }, 60_000);
    const opened = (event: Event) => {
      const detail = takePendingPushOpen() ?? (event as CustomEvent<PushOpenDetail>).detail;
      pollNow();
      openTarget(detail);
    };
    const received = (event: Event) => {
      const detail = (event as CustomEvent<PushReceivedDetail>).detail;
      // Under an open sheet the chat toast cannot be seen: push.ts shows its
      // banner on top instead (the event is left unhandled).
      if ((detail?.title || detail?.body) && !document.querySelector('[aria-modal="true"]')) {
        setToast({ title: detail.title || "Nella", body: detail.body || "" });
        event.preventDefault();
      }
      pollNow();
    };
    window.addEventListener(APP_RESUME_EVENT, pollNow);
    window.addEventListener(PUSH_OPEN_EVENT, opened);
    window.addEventListener(PUSH_RECEIVED_EVENT, received);
    return () => {
      cancelOpen();
      window.clearInterval(every);
      window.removeEventListener(APP_RESUME_EVENT, pollNow);
      window.removeEventListener(PUSH_OPEN_EVENT, opened);
      window.removeEventListener(PUSH_RECEIVED_EVENT, received);
    };
  }, [phone, pollNow]);
  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 4500);
    return () => window.clearTimeout(timer);
  }, [toast]);

  // Home-screen widget shortcuts: each one only starts the normal chat flow.
  const deepLinkRef = useRef<(action: string) => void>(() => {});
  useEffect(() => {
    if (!phone) return;
    return initDeepLinks((action) => deepLinkRef.current(action));
  }, [phone]);

  useEffect(() => {
    const warning = () => setNotice(STORAGE_NOTICE);
    window.addEventListener("nella-storage-warning", warning);
    const connection = () => setOffline(!navigator.onLine);
    connection();
    window.addEventListener("offline", connection);
    window.addEventListener("online", connection);
    return () => {
      window.removeEventListener("nella-storage-warning", warning);
      window.removeEventListener("offline", connection);
      window.removeEventListener("online", connection);
    };
  }, []);

  useEffect(() => {
    if (followsBottom.current) {
      const conversation = scrollRef.current;
      // Nella’s own smooth scroll passes through "far from the bottom";
      // that must not read as the customer scrolling away.
      autoScrollUntil.current = Date.now() + 800;
      conversation?.scrollTo({
        top: conversation.scrollHeight,
        behavior: reducedMotion() ? "auto" : "smooth",
      });
      setNewMessages(false);
    } else setNewMessages(true);
  }, [msgs, typing]);

  useEffect(
    () => () => {
      objectUrlsRef.current.forEach((url) => URL.revokeObjectURL(url));
    },
    [],
  );

  useEffect(() => {
    // The approval sheet closes itself when the app is hidden — unless a
    // payment is in flight, which must keep its sheet until it is answered.
    const hidden = () => {
      if (document.hidden) {
        if (!approvalBusy.current) setApproval(null);
        inputRef.current?.blur();
      }
    };
    const back = () => {
      if (!approvalBusy.current) setApproval(null);
      setPendingPhoto(null);
    };
    document.addEventListener("visibilitychange", hidden);
    window.addEventListener("popstate", back);
    return () => {
      document.removeEventListener("visibilitychange", hidden);
      window.removeEventListener("popstate", back);
    };
  }, []);

  // ---------------------------------------------------------------------
  // Local answers (also the offline fallback)

  const showBalance = async (note = "") => {
    try {
      const b = await fetchBalance();
      setBalanceMinor(b.balanceMinor);
      nellaSays([
        {
          text: `${note ? `${note}\n\n` : ""}Here's your Nella wallet.`,
          card: { kind: "balance", amount: naira(b.balanceMinor / 100) },
        },
      ]);
    } catch (error) {
      say(
        error instanceof ApiError
          ? error.message
          : "Couldn't reach Nella. Check your connection and try again.",
      );
    }
  };

  const showActivity = async (note = "") => {
    try {
      const page = await fetchHistory(1, 5);
      if (!page.transactions.length) {
        say("No payments yet. Anything you send or receive will show up here.");
        return;
      }
      const lines = page.transactions.map((t) => {
        const when = new Date(t.createdAt).toLocaleDateString([], {
          day: "numeric",
          month: "short",
        });
        return `${t.type === "credit" ? "+" : "−"}${naira(t.amountMinor / 100)} · ${t.description} · ${when}\nRef ${t.reference}`;
      });
      sayPrivately(
        `${note ? `${note}\n\n` : ""}Your last ${page.transactions.length} transaction${page.transactions.length === 1 ? "" : "s"}:\n\n${lines.join("\n\n")}\n\nTap a receipt below, or open Activity & receipts for more.`,
      );
      setChatChoices([
        ...page.transactions.slice(0, 3).map((t) => `Receipt ${t.reference}`),
        "Activity & receipts",
      ]);
    } catch (error) {
      say(
        error instanceof ApiError
          ? error.message
          : "Couldn't load your activity. Check your connection and try again.",
      );
    }
  };

  const showReceipt = async (reference: string) => {
    try {
      const r = await fetchReceipt(reference);
      nellaSays([
        {
          text: "Here's your receipt.",
          card: { kind: "receipt", title: r.title, amount: r.amount, rows: r.rows, reference },
        },
      ]);
    } catch (error) {
      say(
        error instanceof ApiError ? error.message : "I couldn't find a receipt for that reference.",
      );
    }
  };

  const matchBiller = <T extends { name: string }>(billers: T[], label: string): T | null => {
    const want = label.toLowerCase().replace(/[^a-z0-9]/g, "");
    if (!want) return null;
    return (
      billers.find((b) => b.name.toLowerCase().replace(/[^a-z0-9]/g, "") === want) ||
      billers.find((b) => {
        const name = b.name.toLowerCase().replace(/[^a-z0-9]/g, "");
        return name.includes(want) || want.includes(name);
      }) ||
      null
    );
  };

  /** Offer the server's plans as chat choices; tapping one fixes plan and price. */
  const offerPlans = (items: MobileBillItem[], draft: PaymentDraft, text: string) => {
    const options = new Map<string, MobileBillItem>();
    items.slice(0, 12).forEach((item) => options.set(planChoiceLabel(item), item));
    planOptions.current = options;
    setPayment({ draft: { ...draft, plan: "", planFixed: false }, field: "plan" });
    setChatChoices([...options.keys()]);
    say(text);
  };

  /** The provider's own fixed-price plans for a data or TV draft (kept for the session). */
  const fixedPlans = async (draft: PaymentDraft): Promise<MobileBillItem[]> => {
    if (!draft.provider) return [];
    const billers = await billBillers(draft.service as BillCategory);
    const biller = matchBiller(billers, draft.provider);
    if (!biller) return [];
    const { items } = await billItems(biller.id);
    return items.filter((i) => i.fixed && i.amountMinor > 0).slice(0, 12);
  };

  /** Fetch what a bill will need before it is asked for, so each step is instant. */
  const warmBills = (draft: PaymentDraft) => {
    if (draft.service === "transfer") return;
    prefetchBillers(draft.service);
    if (draft.provider) void fixedPlans(draft).catch(() => undefined);
  };

  /**
   * "Which plan?" with the provider's real plans. While they load Nella shows
   * she is working (a moment, and usually nothing: the list is prefetched) —
   * never a made-up list.
   */
  const askPlan = async (state: PaymentConversation, prefix: string) => {
    const token = generation.current;
    const draft = state.draft;
    think(true);
    let plans: MobileBillItem[] = [];
    try {
      plans = await fixedPlans(draft);
    } catch {
      /* no list: the plan can still be typed */
    }
    if (token !== generation.current) return;
    think(false);
    const current = paymentRef.current;
    // Cancelled, or changed, while the list was loading.
    if (
      !current ||
      current.field !== "plan" ||
      current.draft.service !== draft.service ||
      current.draft.provider !== draft.provider
    )
      return;
    const options = new Map<string, MobileBillItem>();
    plans.forEach((item) => options.set(planChoiceLabel(item), item));
    planOptions.current = options;
    setChatChoices([...options.keys()]);
    const question =
      PAYMENT_PHRASES[lang][draft.service === "cable" ? "askPackage" : "askDataPlan"];
    nellaSays([{ text: prefix ? `${prefix} ${question}` : question }]);
  };

  // Who the money goes to, as soon as account and bank are known — not first
  // at the PIN. The approval still checks again with the live quote.
  const checkedRecipient = useRef("");
  useEffect(() => {
    const draft = payment?.draft;
    if (!draft || draft.service !== "transfer" || isNellaTransfer(draft)) return;
    if (!/^\d{10}$/.test(draft.destination) || !draft.provider.trim()) return;
    if (verifiedRecipient(draft)) return;
    const key = recipientKeyOf(draft);
    if (checkedRecipient.current === key) return;
    checkedRecipient.current = key;
    const bank = draft.provider;
    void nameEnquiry(draft.destination, bank)
      .then((who) => {
        const current = paymentRef.current;
        // The customer moved on (new account, new bank, cancelled): drop it.
        if (
          !current ||
          current.draft.service !== "transfer" ||
          recipientKeyOf(current.draft) !== key
        )
          return;
        if (who.ok) {
          setPayment({
            ...current,
            draft: { ...current.draft, recipientName: who.name, recipientKey: key },
          });
          // A breakdown already on screen gets the name too.
          const shown = [...msgsRef.current].reverse().find((m) => m.card?.kind === "preview");
          if (current.field === "review" && shown)
            patch(shown.id, (m) =>
              m.card?.kind === "preview"
                ? {
                    ...m,
                    card: {
                      ...m.card,
                      preview: {
                        ...m.card.preview,
                        rows: m.card.preview.rows.map(([k, v]) =>
                          k === "Account name" ? ([k, who.name] as [string, string]) : [k, v],
                        ),
                      },
                    },
                  }
                : m,
            );
          sayPrivately(`✓ That account belongs to ${who.name} (${bank}).`);
          return;
        }
        nameCheckFailed(current, who.message);
      })
      .catch(() => {
        // Offline or a slow bank: the approval checks the name before any PIN.
        checkedRecipient.current = "";
      });
    // Keyed on the payment alone: the transcript helpers are new functions
    // every render, and re-running for them would re-check the same account.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [payment]);

  /**
   * Bank chips: the customer's own most-used banks first; Nella only before a
   * number is in. After a failed name check the look-alikes of that bank lead
   * (FCMB → FCMB MFB), and a phone-shaped number leads with the wallet banks.
   */
  const bankChoices = (names: string[], draft: PaymentDraft): string[] => {
    const canonical = (bank: string) => findBank(bank)?.name ?? bank;
    const ordered = banksMostUsedFirst(
      names.filter((n) => n !== NELLA_CHOICE),
      payeesRef.current ?? [],
      canonical,
    );
    if (!/^\d{10}$/.test(draft.destination)) return [NELLA_CHOICE, ...ordered];
    const failed = failedBank.current?.account === draft.destination ? failedBank.current.bank : "";
    return orderBankChoices({
      names: ordered,
      account: draft.destination,
      failedBank: failed || undefined,
      mostUsed: mostUsedBanks(payeesRef.current ?? [], canonical),
    });
  };

  /**
   * The bank could not confirm the account. The number is kept and the bank is
   * asked again with the likely ones on top — retyping everything was the old way.
   */
  const nameCheckFailed = (current: PaymentConversation, message: string) => {
    checkedRecipient.current = "";
    failedBank.current = { account: current.draft.destination, bank: current.draft.provider };
    const draft: PaymentDraft = {
      ...current.draft,
      provider: "",
      recipientName: undefined,
      recipientKey: undefined,
    };
    setPayment({ draft, field: "provider" });
    setChatChoices(bankChoices(TRANSFER_BANKS, draft));
    say(
      `${message || "The bank couldn’t find that account."} Nothing has been sent. If it’s at a different bank, pick it below — or tap Change number.`,
    );
  };

  /** "That number isn’t on Nella": it may still be their wallet-bank account (the phone without its 0). */
  const offerWalletBanks = (current: PaymentConversation, reason: string) => {
    failedBank.current = null;
    const draft: PaymentDraft = {
      ...current.draft,
      provider: "",
      destination: current.draft.destination.replace(/^0/, ""),
      recipientName: undefined,
      recipientKey: undefined,
    };
    setPayment({ draft, field: "provider" });
    setChatChoices(bankChoices(TRANSFER_BANKS, draft));
    say(
      `${reason} Nothing has been sent. If that number is their OPay, PalmPay, Moniepoint or Kuda account, pick the bank and I’ll check the name.`,
    );
  };

  /** A payment the server would not price, as a card: what it said, nothing moved, one thing to do. */
  const failPayment = (reason: string, draft: PaymentDraft, short = false) => {
    lastFailed.current = { draft, at: Date.now() };
    post({ cards: [quoteFailure(reason, { short })], ephemeral: true });
  };

  // Every bank VFD can pay, popular ones first — not just sixteen.
  const askingForBank = payment?.field === "provider" && payment.draft.service === "transfer";
  useEffect(() => {
    if (!askingForBank) return;
    let active = true;
    void fetchBanks()
      .then((list) => {
        const current = paymentRef.current;
        if (!active || current?.field !== "provider" || current.draft.service !== "transfer")
          return;
        if (list.length)
          setChatChoices(bankChoices(mergeBankChoices(TRANSFER_BANKS, list), current.draft));
      })
      .catch(() => {
        /* the popular list stays; any bank name can still be typed */
      });
    return () => {
      active = false;
    };
  }, [askingForBank]);

  const transferReceipt = (
    q: Extract<TransferQuote, { ok: true }>,
    draft: PaymentDraft,
  ): ReceiptPreview => {
    const nella = isNellaTransfer(draft);
    const rows: [string, string][] = [
      ["Status", "Awaiting your approval"],
      nella ? ["Recipient phone", draft.destination] : ["Recipient account", q.toAccount],
      ["Account name", q.toName],
      ["Bank", nella ? "Nella" : q.toBank],
    ];
    if (draft.narration) rows.push(["Narration", draft.narration]);
    if (draft.scheduleAt) rows.push(["When", scheduleLabel(draft.scheduleAt)]);
    if (draft.repeat)
      rows.push(["Repeats", draft.repeat === "weekly" ? "Every week" : "Every month"]);
    rows.push(
      ["Amount", naira(q.amountMinor / 100)],
      ["Fee", naira(q.feeMinor / 100)],
      ["Total", naira(q.totalMinor / 100)],
      ["Reference", q.reference],
    );
    return { title: "Send money", amount: q.amountMinor / 100, amountMinor: q.amountMinor, rows };
  };

  const prepareApproval = async (conversation: PaymentConversation, fresh = false) => {
    // `fresh`: "Quote again" from a sheet whose quote ran out — the old one is being replaced.
    if (!user || preparing.current || (approval && !fresh)) return;
    const draft = { ...conversation.draft };
    if (user.status === "FROZEN") {
      say(
        "Your account is frozen, so no money can leave it. Contact support to unfreeze it — nothing has been sent.",
      );
      return;
    }
    const waiting = blockingPending(user.phone);
    if (waiting) {
      say(
        `Your last payment (${waiting.reference}) is still being confirmed. To make sure nothing is sent twice, wait for it to settle or check Activity & receipts before paying again.`,
      );
      return;
    }
    const amountMinor = Math.round(Number(draft.amount || 0) * 100);
    // The server's minimum for every typed amount; a fixed plan has its own price.
    if (!draft.planFixed && (!amountMinor || amountMinor < 10_000)) {
      say("The minimum is ₦100.00.");
      return;
    }
    preparing.current = true;
    try {
      if (draft.service === "transfer") {
        const nella = isNellaTransfer(draft);
        // Already confirmed by the bank for this same account and bank in this
        // session: not asked twice. The quote itself names the recipient again.
        if (!nella && !verifiedRecipient(draft)) {
          const who = await nameEnquiry(draft.destination, draft.provider);
          if (!who.ok) {
            nameCheckFailed(conversation, who.message || "The bank could not verify that account.");
            return;
          }
        }
        const extras = {
          ...(draft.narration ? { narration: draft.narration } : {}),
          ...(draft.scheduleAt ? { scheduleAt: draft.scheduleAt } : {}),
          ...(draft.repeat ? { repeat: draft.repeat } : {}),
        };
        // Nella-to-Nella (by phone) and scheduled/recurring use the v2 quote fields.
        const q =
          nella || draft.scheduleAt || draft.repeat
            ? await quoteTransferV2(
                nella
                  ? { amountMinor, phone: draft.destination, ...extras }
                  : {
                      amountMinor,
                      toAccount: draft.destination,
                      toBank: draft.provider,
                      ...extras,
                    },
              )
            : await quoteTransfer({
                amountMinor,
                toAccount: draft.destination,
                toBank: draft.provider,
                ...(draft.narration ? { narration: draft.narration } : {}),
              });
        if (!q.ok) {
          if (nella && notOnNella(q.reason)) offerWalletBanks(conversation, q.reason);
          else failPayment(q.reason, draft, (q.shortByMinor ?? 0) > 0);
          return;
        }
        if (q.duplicateWarn) say(q.duplicateWarn);
        setApproval({
          receipt: transferReceipt(q, draft),
          reference: q.reference,
          kind: "transfer",
          expiresAt: q.expiresIn > 0 ? Date.now() + q.expiresIn * 1000 : null,
          totalMinor: q.totalMinor,
          ...(nella ? {} : { payee: { account: draft.destination, bank: draft.provider } }),
        });
        return;
      }

      const category = draft.service as BillCategory;
      const billers = await billBillers(category);
      const biller = matchBiller(billers, draft.provider);
      if (!biller) {
        say(`I couldn't find ${draft.provider} on the biller list. Pick another provider.`);
        return;
      }
      const { items } = await billItems(biller.id);
      const pick = pickBillItem(items, draft);
      if (pick.kind === "none") {
        say("That option isn't available right now. Pick another.");
        return;
      }
      if (pick.kind === "choose") {
        offerPlans(
          pick.items,
          draft,
          draft.plan
            ? `More than one ${biller.name} option fits “${draft.plan}”. Which one do you want? Nothing has been paid.`
            : `Which ${biller.name} option do you want? Nothing has been paid.`,
        );
        return;
      }
      const item = pick.item;
      const open = !item.fixed || item.amountMinor <= 0;
      if (!open && item.amountMinor !== amountMinor) {
        // A fixed plan costs what the provider says, not what was typed: show
        // the real price before any PIN is asked for.
        const turn = startPayment(
          draft.service,
          "",
          user.fullName ?? "",
          {
            ...draft,
            plan: item.name,
            amount: String(item.amountMinor / 100),
            planFixed: true,
          },
          undefined,
          lang,
        );
        setPayment(turn.state);
        setChatChoices(turn.choices ?? []);
        nellaSays([
          {
            text: `${item.name} costs ${naira(item.amountMinor / 100)}, so that’s the amount. ${turn.text}`,
            ...(turn.preview ? { card: { kind: "preview" as const, preview: turn.preview } } : {}),
          },
        ]);
        return;
      }
      const q = await quoteBill({
        billerId: biller.id,
        paymentItem: item.code,
        customerId: draft.destination,
        ...(open ? { amountMinor } : {}),
      });
      if (!q.ok) {
        failPayment(q.message, draft);
        return;
      }
      const unit =
        draft.service === "electricity"
          ? "Meter number"
          : draft.service === "cable"
            ? "Smartcard number"
            : "Phone number";
      const receipt: ReceiptPreview = {
        title: SERVICE_LABELS[draft.service],
        amount: q.amountMinor / 100,
        amountMinor: q.amountMinor,
        rows: [
          ["Status", "Awaiting your approval"],
          ["Provider", q.billerName],
          // A data bundle or a TV package is the thing being bought, so name it.
          // Airtime's catalogue row is an internal code ("MTN_VTU2"), and the
          // amount is the choice, so it would only add noise there.
          ...(draft.service === "data" || draft.service === "cable"
            ? [["Plan / package", q.itemName] as [string, string]]
            : []),
          [unit, q.customerId],
          ...(q.customerName ? [["Account name", q.customerName] as [string, string]] : []),
          ...(q.customerAddress ? [["Address", q.customerAddress] as [string, string]] : []),
          ["Amount", naira(q.amountMinor / 100)],
          ...(q.convenienceMinor
            ? [["Fee", naira(q.convenienceMinor / 100)] as [string, string]]
            : []),
          ["Total", naira(q.totalMinor / 100)],
          ["Reference", q.reference],
        ],
      };
      setApproval({
        receipt,
        reference: q.reference,
        kind: "bill",
        expiresAt: q.expiresIn > 0 ? Date.now() + q.expiresIn * 1000 : null,
        totalMinor: q.totalMinor,
      });
    } catch (error) {
      failPayment(
        error instanceof ApiError
          ? error.message
          : "I couldn’t price that payment. Please try again.",
        draft,
      );
    } finally {
      preparing.current = false;
    }
  };

  /** Tell the customer what became of a payment, in chat. */
  const reportOutcome = (outcome: PaymentOutcome, reference: string) => {
    refreshBalance();
    if (outcome.state === "done") {
      setPayment(null);
      setChatChoices([]);
      lastFailed.current = null;
      failedBank.current = null;
      nellaSays([{ text: outcome.message, ephemeral: true }]);
      void showReceipt(reference);
      return;
    }
    const live = paymentRef.current;
    if (outcome.state === "processing" || outcome.state === "unknown") {
      setPayment(null);
      setChatChoices([]);
    } else if (live) lastFailed.current = { draft: live.draft, at: Date.now() };
    // What happened, whether money moved, and one thing to do — never a bare line.
    post({
      cards: [outcomeFailure(outcome, reference, outcome.state === "failed" && !!live)],
      ephemeral: true,
    });
  };
  reportOutcomeRef.current = reportOutcome;

  /** After the first PIN payment: offer biometrics for small ones, once. */
  const offerBiometrics = () => {
    if (!user || !bio?.available || !shouldOfferBiometric(user.phone)) return;
    markBiometricOffered(user.phone);
    const label = biometricLabel(bio.kind);
    // After the receipt has landed.
    window.setTimeout(() => {
      bioOffer.current = true;
      postRef.current({
        text: `Approve small payments with your ${label} next time? It covers payments up to ₦5,000 — bigger ones still use your PIN.`,
      });
      setChatChoices([`Use my ${label}`, "Not now"]);
    }, 2400);
  };

  const settled = (outcome: PaymentOutcome) => {
    const done = approval;
    approvalBusy.current = false;
    setApproval(null);
    if (done) reportOutcome(outcome, done.reference);
    if (outcome.state === "done" && done?.payee && user) {
      // The newest recipient leads the "Send money" chips next time.
      noteRecipient(user.phone, done.payee.account, done.payee.bank);
      void loadPayees(true).catch(() => undefined);
    }
    if (outcome.state === "done" && approvedWith.current === "pin") offerBiometrics();
  };

  /** Biometric approval of the payment in the sheet: same quote, same safety net. */
  const approveWithBiometrics = async (
    pending: PendingApproval,
    onChecking: () => void,
  ): Promise<BiometricOutcome> => {
    if (!user) return { state: "cancelled", message: "", usePin: true };
    const purpose = pending.kind === "transfer" ? "transfer" : "bill";
    const to =
      pending.receipt.rows.find(([k]) => k === "Account name")?.[1] ??
      pending.receipt.rows.find(([k]) => k === "Provider")?.[1] ??
      "";
    const unlocked = await unlockBiometric(
      user.phone,
      `Approve ${naira(pending.totalMinor / 100)}${to ? ` to ${to}` : ""}`,
    );
    if (!unlocked.ok)
      return {
        state: "cancelled",
        message: unlocked.message,
        usePin: unlocked.reason !== "cancelled",
      };
    let firstApproval: Approval | null;
    try {
      firstApproval = await unlocked.key.sign(purpose, pending.reference);
    } catch (error) {
      return {
        state: "failed",
        message:
          error instanceof ApiError && error.status !== 0
            ? error.message
            : "Couldn’t reach Nella to approve. Nothing was sent — try again.",
        retryable: true,
      };
    }
    let pinRequired = false;
    let refusedCode: string | undefined;
    approvalBusy.current = true;
    approvedWith.current = "biometric";
    try {
      const outcome = await executeSafely(
        { kind: pending.kind, reference: pending.reference, pin: "", phone: user.phone },
        {
          onChecking,
          deps: {
            execute: async (kind, _pin, reference) => {
              // The first call uses the proof from the prompt; a re-check after
              // a lost answer signs a fresh single-use challenge.
              const approvalNow = firstApproval ?? (await unlocked.key.sign(purpose, reference));
              firstApproval = null;
              try {
                const result = await executeWithApproval(kind, approvalNow, reference);
                if (isPinRequired(result)) pinRequired = true;
                if (!result.ok) refusedCode = result.code;
                return result;
              } catch (error) {
                if (error instanceof ApiError) {
                  if (isPinRequired(error)) pinRequired = true;
                  refusedCode = error.code;
                }
                throw error;
              }
            },
          },
        },
      );
      if (pinRequired) return { state: "pin_required", message: "" };
      if (outcome.state === "failed" && (await forgetIfRevoked(user.phone, refusedCode)))
        return {
          state: "cancelled",
          message:
            "Biometric approvals were switched off for your safety. Use your PIN, then turn them on again in Settings.",
          usePin: true,
        };
      return outcome;
    } finally {
      approvalBusy.current = false;
    }
  };

  // ---------------------------------------------------------------------
  // Sending

  /** Recent recipients as chips, once the saved list is in (it may arrive after the question). */
  const offerPayees = () => {
    const current = paymentRef.current;
    if (
      !user ||
      !current ||
      current.field !== "destination" ||
      current.editing ||
      current.draft.service !== "transfer" ||
      current.draft.provider
    )
      return;
    const chips = recentPayeeChips(user.phone, payeesRef.current ?? []);
    if (!chips.size) return;
    payeeOptions.current = chips;
    setChatChoices([...chips.keys()]);
  };

  /**
   * A payment turn from the state machine, shown in chat. `delay` is only
   * ever the short local pause (LOCAL_REPLY_MS) for an answer that needed no
   * network; anything that already waited on the server is shown at once.
   */
  const showTurn = (turn: ReturnType<typeof startPayment>, prefix = "", delay = 0) => {
    const state = turn.state;
    const draft = state?.draft;
    setPayment(state);
    planOptions.current = new Map();
    payeeOptions.current = new Map();
    if (draft) warmBills(draft);
    // Data plans and TV packages are the provider's own list, never a guess.
    if (
      state &&
      draft &&
      state.field === "plan" &&
      (draft.service === "data" || draft.service === "cable")
    ) {
      setChatChoices([]);
      void askPlan(state, prefix);
      return;
    }
    const words = PAYMENT_PHRASES[lang];
    let text = turn.text;
    let choices = turn.choices ?? [];
    if (user && state && draft?.service === "transfer") {
      if (
        state.field === "destination" &&
        !draft.provider &&
        !state.editing &&
        text === words.askAccount
      ) {
        // "Send money": the people paid most recently, one tap away.
        const chips = recentPayeeChips(user.phone, payeesRef.current ?? []);
        if (chips.size) {
          payeeOptions.current = chips;
          choices = [...chips.keys()];
          text = words.whoTo;
        } else if (!payeesRef.current)
          void loadPayees()
            .then(offerPayees)
            .catch(() => undefined);
      } else if (state.field === "provider") choices = bankChoices(choices, draft);
      else if (state.field === "review") {
        const cap = limitsRef.current?.perTransferKobo ?? null;
        if (cap !== null && overTransferLimit(Number(draft.amount), limitsRef.current)) {
          // Say it here, before the bank's quote refuses it.
          text = words.overLimit(naira(Number(draft.amount)), nairaLimit(cap), levelName(cap));
          choices = [RAISE_LIMIT_CHIP, "Change amount", "Approve payment"];
        }
      }
    }
    setChatChoices(choices);
    nellaSays(
      [
        {
          text: prefix ? `${prefix} ${text}` : text,
          ...(turn.preview ? { card: { kind: "preview" as const, preview: turn.preview } } : {}),
        },
      ],
      delay,
    );
  };

  const confirmRequest = (plan: MoneyRequestPlan) => {
    pendingRequest.current = { plan, stage: "confirm" };
    const who =
      plan.payers.length > 1
        ? ` split between ${plan.payers.length} people`
        : plan.payers.length === 1
          ? ` from ${plan.payers[0]}`
          : "";
    nellaSays([
      {
        text: `Ask for ${naira(plan.amount ?? 0)}${who}${plan.note ? ` for “${plan.note}”` : ""}? I’ll make a pay link you can share. Nothing leaves your account.`,
      },
    ]);
    setChatChoices(["Create request", "Cancel"]);
  };

  /** What the payer sees on the pay link: ask once, skipping is fine. */
  const askRequestNote = (plan: MoneyRequestPlan) => {
    pendingRequest.current = { plan, stage: "note" };
    nellaSays([{ text: "What’s it for? They’ll see this on the pay link." }]);
    setChatChoices(["Skip", "Cancel"]);
  };

  const startRequest = (plan: MoneyRequestPlan) => {
    // The suggestions from before would only distract from the question.
    setSuggestions([]);
    if (!plan.amount) {
      pendingRequest.current = { plan, stage: "amount" };
      nellaSays([{ text: "How much should I ask for?" }]);
      setChatChoices(["Cancel"]);
      return;
    }
    if (!plan.note) {
      askRequestNote(plan);
      return;
    }
    confirmRequest(plan);
  };

  /** The pending request for money takes this message, or lets it pass. */
  const answerRequest = (t: string): boolean => {
    const pending = pendingRequest.current;
    if (!pending) return false;
    if (isNo(t)) {
      pendingRequest.current = null;
      setChatChoices([]);
      nellaSays([{ text: "Okay — no request made." }]);
      return true;
    }
    if (pending.stage === "amount") {
      const amount = findAmount(t);
      if (amount && amount >= 100) {
        const plan = { ...pending.plan, amount };
        if (plan.note) confirmRequest(plan);
        else askRequestNote(plan);
        return true;
      }
      if (/\d/.test(t)) {
        nellaSays([{ text: "The smallest request is ₦100. How much should I ask for?" }]);
        return true;
      }
      pendingRequest.current = null;
      return false;
    }
    if (pending.stage === "note") {
      confirmRequest({
        ...pending.plan,
        note: /^skip$/i.test(t.trim()) ? "" : t.trim().slice(0, 80),
      });
      return true;
    }
    if (isYes(t)) {
      pendingRequest.current = null;
      setChatChoices([]);
      const token = generation.current;
      think(true);
      void requestMoney({
        amountNaira: pending.plan.amount ?? 0,
        note: pending.plan.note || "Payment request",
        ...(pending.plan.payers.length ? { payers: pending.plan.payers } : {}),
      })
        .then((card) => {
          if (token !== generation.current) return;
          postRef.current({
            text: "Here’s your request. Share the link — I’ll tell you here the moment it’s paid.",
            cards: [card],
          });
        })
        .catch((error: unknown) => {
          if (token !== generation.current) return;
          postRef.current({
            text:
              error instanceof ApiError && error.status !== 0
                ? error.message
                : "Couldn’t create the request. Check your connection and try again.",
          });
        })
        .finally(() => think(false));
      return true;
    }
    pendingRequest.current = null;
    return false;
  };

  /** The offline/local brain: what the app answered before /converse existed. */
  const answerLocally = (t: string, msgId: string, wasOffline: boolean) => {
    if (!user) return;
    const note = wasOffline && !offlineNoted.current ? OFFLINE_NOTE : "";
    if (note) offlineNoted.current = true;
    if (/^(?:check\s+)?(?:my\s+)?balance$/i.test(t)) {
      void showBalance(note);
      return;
    }
    if (/^(?:activity|transactions|history|recent activity)$/i.test(t)) {
      void showActivity(note);
      return;
    }
    const service = paymentService(t);
    if (service === "services") {
      setPayment(null);
      setChatChoices([...serviceChoices(Object.values(SERVICE_LABELS)), ...cryptoChoice()]);
      nellaSays([{ text: "What would you like to pay for?" }]);
      return;
    }
    if (service) {
      showTurn(
        startPayment(service, t, user.fullName ?? "", undefined, user.phone, lang),
        "",
        LOCAL_REPLY_MS,
      );
      return;
    }
    const requestedPanel = panelForMessage(t);
    if (requestedPanel) {
      inputRef.current?.blur();
      setPanel(requestedPanel);
      return;
    }
    if (wasOffline) {
      // Nothing on this phone can answer it: keep it, and let the customer retry.
      patch(msgId, (m) => ({ ...m, failed: true }));
      setNotice("You’re offline. Your message wasn’t sent — tap Retry when you reconnect.");
      return;
    }
    // Never a dead end, and never bare text: the things Nella can do, as buttons.
    nellaSays([
      ...offlineReply(t).filter((part) => !part.card),
      { cards: [fallbackActions()], ephemeral: true },
    ]);
    setChatChoices([]);
  };

  /** Ask Nella's server. Money intents come back to the app's own payment flow. */
  const askNella = async (t: string, msgId: string, via: SendVia = "typed") => {
    if (!user) return;
    const token = ++generation.current;
    think(true);
    try {
      const result = await converse(t, {
        lang,
        via,
        ...(lastIntent.current ? { lastIntent: lastIntent.current } : {}),
      });
      if (token !== generation.current) return;
      think(false);
      lastIntent.current = result.intent?.name;
      const balanceCard = result.cards.find((c) => c.kind === "balance");
      if (balanceCard?.kind === "balance") setBalanceMinor(balanceCard.balanceKobo);
      const intent = moneyIntent(result);
      // The saved recipients are usually loaded already (idle prefetch).
      const payees =
        intent?.slots["recipient"] || intent?.slots["beneficiary"]
          ? await loadPayees().catch(() => [])
          : [];
      if (token !== generation.current) return;
      const plan = intent
        ? paymentFromIntent(intent, t, user.fullName ?? "", user.phone, payees, lang)
        : null;
      if (plan?.kind === "payment") {
        if (user.status === "FROZEN") {
          say(
            "Your account is frozen, so no money can leave it. Tap Get help to talk to support — nothing has been sent.",
          );
          return;
        }
        showTurn(plan.turn, plan.note ?? "");
        return;
      }
      if (plan?.kind === "services") {
        setPayment(null);
        setChatChoices([...serviceChoices(Object.values(SERVICE_LABELS)), ...cryptoChoice()]);
        nellaSays([{ text: result.reply || "Which bill would you like to pay?" }]);
        return;
      }
      if (plan?.kind === "request") {
        startRequest(plan.request);
        return;
      }
      setSuggestions(result.chips);
      setChatChoices([]);
      // "Fund my card", "save 5k": the server only says "Okay, let us…", so
      // show the card or savings it is about and say which button continues.
      const followUp =
        result.intent && !result.cards.length && (result.intent.confidence ?? 0) >= 0.5
          ? accountFollowUp(
              result.intent.name,
              Number(result.intent.slots["amountNaira"]) || null,
              lang,
            )
          : null;
      if (followUp) {
        const card = await (followUp.show === "card" ? getCard() : getSavings()).catch(() => null);
        if (token !== generation.current) return;
        if (card) {
          post({
            text: [result.reply, followUp.hint].filter(Boolean).join(" "),
            cards: [card],
            ...(refetchable(t)
              ? { refetch: followUp.show === "card" ? "My card" : "My savings" }
              : {}),
          });
          return;
        }
      }
      if (!result.reply && !result.cards.length) {
        post({ cards: [fallbackActions()], ephemeral: true });
        return;
      }
      // The "what would you like to do?" card says it itself: its words are
      // not repeated above it (older builds show the words instead).
      const prompts = result.cards.some((c) => c.kind === "actions" && c.reason !== "guide");
      const drawn = result.cards.some((c) => c.kind !== "actions" && c.kind !== "failure");
      post({
        ...(result.reply && !prompts ? { text: result.reply } : {}),
        ...(result.cards.length ? { cards: result.cards } : {}),
        ...(drawn && refetchable(t) ? { refetch: t } : {}),
        ...(prompts ? { ephemeral: true } : {}),
      });
    } catch (error) {
      if (token !== generation.current) return;
      think(false);
      if (isOfflineError(error)) {
        answerLocally(t, msgId, true);
        return;
      }
      // Nella refused or broke on this one: say so, and offer what still works.
      post({
        ...(error instanceof ApiError && error.message ? { text: error.message } : {}),
        cards: [fallbackActions("unavailable")],
        ephemeral: true,
      });
    }
  };

  /** Where a customer message goes, once it is in the thread. */
  const route = (t: string, msgId: string, via: SendVia = "typed") => {
    if (!user) return;
    const current = paymentRef.current;
    // "Retry" / "Try again" after a payment failed: the same details, a fresh
    // review and a fresh quote. Nothing of the old approval is reused.
    const failed = lastFailed.current;
    if (
      !current &&
      failed &&
      Date.now() - failed.at < 10 * 60_000 &&
      (isRetryAsk(t) || t === RETRY_SAY)
    ) {
      lastFailed.current = null;
      showTurn(
        startPayment(failed.draft.service, "", user.fullName ?? "", failed.draft, undefined, lang),
        "Here are the same details again.",
        LOCAL_REPLY_MS,
      );
      return;
    }
    // A plan tapped from the server's list: its exact name, and its own price
    // when it is a fixed-price plan.
    const chosenPlan = current?.field === "plan" ? planOptions.current.get(t) : undefined;
    if (current && chosenPlan) {
      planOptions.current = new Map();
      const fixed = chosenPlan.fixed && chosenPlan.amountMinor > 0;
      showTurn(
        startPayment(
          current.draft.service,
          "",
          user.fullName ?? "",
          {
            ...current.draft,
            plan: chosenPlan.name,
            ...(fixed
              ? { amount: String(chosenPlan.amountMinor / 100), planFixed: true }
              : { planFixed: false }),
          },
          undefined,
          lang,
        ),
        "",
        LOCAL_REPLY_MS,
      );
      return;
    }
    // A recent recipient tapped on "Send money": account and bank filled in.
    const chosenPayee =
      current?.field === "destination" && current.draft.service === "transfer"
        ? payeeOptions.current.get(t)
        : undefined;
    if (current && chosenPayee) {
      payeeOptions.current = new Map();
      const seed = draftForPayee(chosenPayee, findBank(chosenPayee.bank)?.name ?? chosenPayee.bank);
      showTurn(
        startPayment(
          "transfer",
          "",
          user.fullName ?? "",
          { ...current.draft, provider: seed.provider, destination: seed.destination },
          undefined,
          lang,
        ),
        "",
        LOCAL_REPLY_MS,
      );
      return;
    }
    if (bioOffer.current) {
      bioOffer.current = false;
      if (bio && t === `Use my ${biometricLabel(bio.kind)}`) {
        setChatChoices([]);
        setEnrolling(true);
        return;
      }
      if (/^not now$/i.test(t)) {
        setChatChoices([]);
        nellaSays([
          { text: "No problem. You can turn it on any time in your profile → Security." },
        ]);
        return;
      }
    }
    if (answerRequest(t)) return;
    // A payment that went wrong is a support case, never a new payment. A
    // payment being prepared stays as it is, untouched.
    if (isPaymentProblem(t)) {
      setChatChoices(PROBLEM_STEPS);
      nellaSays([{ text: PROBLEM_REPLY }]);
      return;
    }
    // Payment requests and recurring top-ups have their own screens; "top up
    // my MTN 1000 every Monday" opens the top-up form filled in.
    const ownPanel = paymentsPanelFor(t);
    if (ownPanel) {
      const ask = ownPanel === "topups" ? readTopupAsk(t) : null;
      if (ask && (ask.amountNaira || ask.network || ask.size)) setTopupPrefill(ask);
      setChatChoices([]);
      inputRef.current?.blur();
      setPanel(ownPanel);
      return;
    }
    // Betting, internet and exam PINs have their own screen: the server lists
    // only what Nella offers, and the usual approval sheet moves the money.
    const extraBill = t === MORE_BILLS_CHIP ? null : extraBillAsk(t);
    if (t === MORE_BILLS_CHIP || (extraBill && (!current || extraBill.explicit))) {
      setChatChoices([]);
      setBillPrefill(extraBill);
      inputRef.current?.blur();
      setPanel("more_bills");
      return;
    }
    // A payment being prepared takes the answers; a side question ("what's my
    // balance?") goes to Nella and the payment waits where it was.
    if (current && !isSideQuestion(t)) {
      const service = /^\d{10}$/.test(t) ? null : paymentService(t);
      if (service === "services") {
        setPayment(null);
        setChatChoices([...serviceChoices(Object.values(SERVICE_LABELS)), ...cryptoChoice()]);
        nellaSays([{ text: "What would you like to pay for?" }]);
        return;
      }
      const requested = panelForMessage(t);
      if (service || !requested) {
        const turn =
          service &&
          (service !== current.draft.service ||
            /^(?:please\s+)?(?:send|transfer|buy|recharge)\b|^(electricity|cable tv)$/i.test(t))
            ? startPayment(service, t, user.fullName ?? "", undefined, user.phone, lang)
            : answerPayment(current, t, user.fullName ?? "", user.phone, lang);
        showTurn(turn, "", LOCAL_REPLY_MS);
        return;
      }
      inputRef.current?.blur();
      setPanel(requested);
      return;
    }
    if (!navigator.onLine) {
      answerLocally(t, msgId, true);
      return;
    }
    void askNella(t, msgId, via);
  };

  /**
   * Everything the customer sends. Nothing is ever dropped: a reply still
   * "typing" is shown at once, and a message sent while Nella is waiting on
   * the server goes into the thread now and is answered next, in order
   * (`queuedId` is that message coming back for its answer).
   */
  const send = (raw: string, queuedId?: string, via: SendVia = "typed") => {
    markAction("send_tapped");
    const t = raw.trim();
    if (!t || !user) return;
    reply.flush();
    if (payment?.field === "review" && /^\d{4}$/.test(t)) {
      // A PIN never goes into the thread, waiting or not.
      setText("");
      setNotice("Keep your PIN out of chat. Tap Approve payment and enter it in the secure sheet.");
      return;
    }
    if (thinkingRef.current && !queuedId) {
      const id = uid();
      followsBottom.current = true;
      commit([...msgsRef.current, { id, role: "user", text: t, at: Date.now() }]);
      waitingSends.current.push({ text: t, id, via });
      setReplyingTo(null);
      setChoiceQuery("");
      setText("");
      return;
    }
    if (
      payment?.field === "review" &&
      (/^(?:approve(?: payment)?|confirm(?: payment)?|pay now)$/i.test(t) ||
        // "Retry" / "Quote again" after this payment failed: price the same details again.
        (lastFailed.current !== null && isRetryAsk(t)))
    ) {
      setText("");
      inputRef.current?.blur();
      if (offline) {
        setNotice("You’re offline. Reconnect before approval. Nothing has been sent.");
        return;
      }
      void prepareApproval(payment);
      return;
    }
    // Over the limit at review: the chip opens the upgrade screen; the payment waits.
    if (t === RAISE_LIMIT_CHIP) {
      setText("");
      inputRef.current?.blur();
      setUpgrading(true);
      return;
    }
    // "Talk to a person", "Support": the support thread itself, where they say
    // what happened. A case is never opened with just these words in it.
    if (!payment && !queuedId && isSupportAsk(t)) {
      setText("");
      setChatChoices([]);
      inputRef.current?.blur();
      setPanel("support");
      return;
    }
    if (!payment && t.toLowerCase() === SCAN_PROMPT.toLowerCase()) {
      setText("");
      inputRef.current?.blur();
      void scanToPay();
      return;
    }
    // A pasted Nella pay link opens the same pay-a-request flow as a scan.
    const pastedCode =
      !payment && /^(?:https:\/\/|creative\.lantid\.nella:)/i.test(t) ? payCodeFromScan(t) : null;
    if (pastedCode) {
      setText("");
      inputRef.current?.blur();
      void startPayRequest(pastedCode, ctx);
      return;
    }
    // Settings asks open their screen, which confirms on its own (28 Dec 2026).
    const shortcut = !payment ? settingsShortcut(t) : null;
    if (shortcut) {
      setText("");
      inputRef.current?.blur();
      if (shortcut === "alerts") setSettings("notifications");
      else if (shortcut === "delete_account") setSettings("security");
      else if (shortcut === "upgrade") setUpgrading(true);
      else {
        setFreezeFirst(true);
        changePanel("security");
      }
      return;
    }
    const receiptRef = !payment ? t.match(/^receipt\s+([a-z0-9-]{6,})$/i)?.[1] : undefined;
    if (receiptRef) {
      setText("");
      setChatChoices([]);
      inputRef.current?.blur();
      void showReceipt(receiptRef.toUpperCase());
      return;
    }
    followsBottom.current = true;
    const id = queuedId ?? uid();
    if (!queuedId)
      commit([
        ...msgsRef.current,
        {
          id,
          role: "user",
          text: t,
          ...(replyingTo
            ? {
                replyTo: {
                  id: replyingTo.id,
                  role: replyingTo.role,
                  text: quoteText(replyingTo.text ?? replyingTo.media?.label),
                },
              }
            : {}),
          at: Date.now(),
        },
      ]);
    setReplyingTo(null);
    setChoiceQuery("");
    setText("");
    setNotice("");
    // Start fetching what the next question needs while this one is answered.
    const about = payment ? null : paymentService(t);
    if (about === "airtime" || about === "data" || about === "cable" || about === "electricity")
      prefetchBillers(about);
    else if (about === "transfer") void loadPayees().catch(() => undefined);
    route(t, id, via);
  };

  deepLinkRef.current = (action) => {
    if (action === "send") send("Send money");
    else if (action === "bill") send("Pay a bill");
    else if (action === "snap" && FEATURES.photoPayments) openCamera();
    else inputRef.current?.focus();
  };

  const retry = (m: ChatMsg) => {
    if (!m.text || thinkingRef.current) return;
    patch(m.id, (x) => ({ ...x, failed: false }));
    setNotice("");
    followsBottom.current = true;
    route(m.text, m.id);
  };

  const refetch = (m: ChatMsg) => {
    if (!m.refetch || refetching.has(m.id)) return;
    const id = m.id;
    setRefetching((s) => new Set(s).add(id));
    void converse(m.refetch, { lang })
      .then((result) => {
        if (!result.cards.length) {
          setNotice("Nothing to show for that now. Ask Nella again.");
          return;
        }
        const balanceCard = result.cards.find((c) => c.kind === "balance");
        if (balanceCard?.kind === "balance") setBalanceMinor(balanceCard.balanceKobo);
        patch(id, (x) => ({ ...x, cards: result.cards }));
      })
      .catch((error: unknown) =>
        setNotice(
          isOfflineError(error)
            ? "You’re offline. Try again when you reconnect."
            : error instanceof ApiError
              ? error.message
              : "Couldn’t load that.",
        ),
      )
      .finally(() =>
        setRefetching((s) => {
          const next = new Set(s);
          next.delete(id);
          return next;
        }),
      );
  };

  // ---------------------------------------------------------------------
  // Snap and photos

  /** Inside the app, use the phone's own camera app and photo picker. */
  const nativePhoto = async (source: "camera" | "library") => {
    const result = await takeNativePhoto(source);
    if (result.kind === "photo") acceptPhoto(result.file, result.url);
    else if (result.kind === "denied")
      setNotice(
        source === "camera"
          ? "Nella can’t use your camera. Allow it in your phone’s Settings › Apps › Nella."
          : "Nella can’t open your photos. Allow it in your phone’s Settings › Apps › Nella.",
      );
    // The phone's own camera or picker would not answer: the standard file
    // picker opens the same camera app and the photo library.
    else if (result.kind === "failed")
      (source === "camera" ? cameraInputRef : galleryInputRef).current?.click();
  };

  // The camera people already use (owner, 27 Dec 2026): the phone's own camera
  // app in the installed app, and the browser's camera picker on the web.
  const openCamera = () => {
    if (!FEATURES.photoPayments) return;
    if (hasNativeCamera()) void nativePhoto("camera");
    else cameraInputRef.current?.click();
  };

  const openLibrary = () => {
    if (!FEATURES.photoPayments) return;
    if (hasNativeCamera()) void nativePhoto("library");
    else galleryInputRef.current?.click();
  };

  const acceptPhoto = (file: File, url?: string) => {
    setCameraOpen(false);
    if (!file.type.startsWith("image/")) {
      setNotice("Choose an image file.");
      return;
    }
    if (file.size > 15 * 1024 * 1024) {
      setNotice("Choose an image under 15 MB.");
      return;
    }
    if (pendingPhoto) URL.revokeObjectURL(pendingPhoto.url);
    const photoUrl = url ?? URL.createObjectURL(file);
    objectUrlsRef.current.push(photoUrl);
    setPendingPhoto({ file, url: photoUrl });
    setNotice("");
  };

  const selectPhoto = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (file) acceptPhoto(file);
  };

  /** Send the photo to Nella to read; what it finds becomes a draft for review. */
  const sendSnap = async (caption: string) => {
    if (!pendingPhoto || !user || snapBusy) return;
    if (!navigator.onLine) {
      setNotice("You’re offline. Nella needs a connection to read a photo.");
      return;
    }
    setSnapBusy(true);
    const photo = pendingPhoto;
    try {
      const image = await prepareSnap(photo.file);
      const result = await snap(image, caption);
      setPendingPhoto(null);
      followsBottom.current = true;
      commit([
        ...msgsRef.current,
        {
          id: uid(),
          role: "user",
          ...(caption ? { text: caption } : {}),
          media: { kind: "image", label: "Payment photo", previewUrl: photo.url },
          at: Date.now(),
        },
      ]);
      const found = result.found;
      const textService = paymentService(`${caption} ${result.text}`);
      const bill =
        textService && textService !== "services" && textService !== "transfer"
          ? textService
          : null;
      if (found.accountNumber || (!bill && (found.amount || found.bank))) {
        const seed: PaymentDraft = {
          service: "transfer",
          provider: found.bank ? (findBank(found.bank)?.name ?? found.bank) : "",
          destination: found.accountNumber ?? "",
          amount: found.amount ? String(found.amount) : "",
          narration: "",
          plan: "",
        };
        const bits = [
          found.amount ? naira(found.amount) : "",
          found.accountNumber ? `account ${found.accountNumber}` : "",
          seed.provider,
        ].filter(Boolean);
        showTurn(
          startPayment("transfer", "", user.fullName ?? "", seed, undefined, lang),
          `From your photo I read ${bits.join(" · ")}. Check it carefully.`,
        );
        return;
      }
      if (bill) {
        showTurn(
          startPayment(
            bill,
            `${caption} ${result.text}`,
            user.fullName ?? "",
            undefined,
            user.phone,
            lang,
          ),
          "From your photo:",
        );
        return;
      }
      nellaSays([
        {
          text: `${result.text ? `${result.text}\n\n` : ""}I couldn’t find payment details in that photo. Try again closer, with the account number or bill in view — or just type it.`,
        },
      ]);
      setChatChoices(["Send money", "Pay a bill"]);
    } catch (error) {
      setNotice(
        isOfflineError(error)
          ? "Couldn’t send the photo to Nella. Check your connection and try again."
          : error instanceof ApiError
            ? error.message
            : "Couldn’t read that photo.",
      );
    } finally {
      setSnapBusy(false);
    }
  };

  // ---------------------------------------------------------------------
  // What a card can ask of the chat

  const sendRef = useRef(send);
  sendRef.current = send;
  /** A card's button that names a screen: go there (quick-actions.ts screenTarget). */
  const openScreen = (screen: AppScreen): boolean => {
    const target = screenTarget(screen);
    inputRef.current?.blur();
    if (target.type === "say") send(target.text, undefined, "card");
    else if (target.type === "settings") setSettings(target.section);
    else if (target.type === "upgrade") setUpgrading(true);
    else setPanel(target.panel);
    return true;
  };
  const openScreenRef = useRef(openScreen);
  openScreenRef.current = openScreen;
  // Messages sent while Nella was answering get their answers now, in order.
  useEffect(() => {
    if (thinking || !waitingSends.current.length) return;
    const next = waitingSends.current.shift();
    if (next) sendRef.current(next.text, next.id, next.via);
    if (waitingSends.current.length) setDrainTick((n) => n + 1);
  }, [thinking, drainTick]);
  const ctx: CardContext = useMemo(
    () => ({
      // Everything a card sends is a tap on one of its buttons.
      say: (value: string, via: SendVia = "card") => sendRef.current(value, undefined, via),
      open: (screen: AppScreen) => openScreenRef.current(screen),
      post: (value: string, cards?: LiveCard[]) =>
        postRef.current({ text: value, ...(cards?.length ? { cards } : {}) }),
      approve: (request) =>
        new Promise<Approval | null>((resolve) => setCardApproval({ request, resolve })),
    }),
    [],
  );

  /** Scan to pay: one picture of a Nella pay code, then the usual pay-a-request flow. */
  const scanToPay = async () => {
    if (!canScanToPay()) return;
    const result = await scanPayCode();
    if (result.kind === "code") {
      leaveSheets(() => void startPayRequest(result.code, ctx));
      return;
    }
    if (result.kind === "cancelled") return;
    setNotice(
      result.kind === "denied"
        ? CAMERA_DENIED
        : result.kind === "not_nella"
          ? NOT_A_PAY_CODE
          : result.kind === "no_qr"
            ? "I couldn’t see a QR code in that picture. Try again closer, in good light."
            : "That picture couldn’t be read. Try again.",
    );
  };

  /** The phone number being asked for, taken from one contact the customer picks. */
  const chooseContact = async () => {
    const result = await pickContact();
    if (result.kind === "picked") {
      const only = result.phones.length === 1 ? result.phones[0] : undefined;
      if (only) {
        sendRef.current(only);
        return;
      }
      // More than one number: let them say which, as a normal answer.
      postRef.current({
        text: result.name ? `Which number for ${result.name}?` : "Which number?",
        ephemeral: true,
      });
      setChatChoices(result.phones);
      return;
    }
    if (result.kind === "cancelled") return;
    setNotice(
      result.kind === "denied"
        ? CONTACTS_DENIED
        : result.kind === "no_number"
          ? `${result.name || "That contact"} has no Nigerian mobile number saved. Type the number instead.`
          : "Your contacts couldn’t be opened. Type the number instead.",
    );
  };

  // Paying a request: a usenella.com/r/CODE link or QR code that opened the
  // app, or "Pay" in Payment requests. The sheets close; the approval sheet
  // shows who is asking and how much (money-requests.ts).
  const leaveRef = useRef(leaveSheets);
  leaveRef.current = leaveSheets;
  useEffect(() => {
    if (!phone) return;
    const pay = (code: string) => leaveRef.current(() => void startPayRequest(code, ctx));
    const onEvent = (event: Event) => {
      const code = (event as CustomEvent<unknown>).detail;
      if (typeof code === "string") pay(code);
    };
    window.addEventListener(PAY_REQUEST_EVENT, onEvent);
    const stop = initRequestLinks(pay);
    return () => {
      stop();
      window.removeEventListener(PAY_REQUEST_EVENT, onEvent);
    };
  }, [phone, ctx]);

  // The thread is memoised: typing in the composer re-renders this page on
  // every key, and redrawing every bubble and card each time made typing lag
  // on slower phones. Its handlers are stable and read the latest state.
  const threadRef = useRef({ retry, refetch, patch, send });
  threadRef.current = { retry, refetch, patch, send };
  const onThreadEarlier = useCallback(() => {
    const element = scrollRef.current;
    const height = element?.scrollHeight ?? 0;
    const top = element?.scrollTop ?? 0;
    followsBottom.current = false;
    setVisibleCount((count) => count + 40);
    requestAnimationFrame(() => {
      if (element) element.scrollTop = top + element.scrollHeight - height;
    });
  }, []);
  const onThreadEditPreview = useCallback((field: PaymentField) => {
    setApproval(null);
    threadRef.current.send(`Change ${field === "destination" ? "number" : field}`);
  }, []);
  const onThreadChoice = useCallback(
    (choice: string) => threadRef.current.send(choice, undefined, "chip"),
    [],
  );
  const onThreadReply = useCallback((m: ChatMsg) => {
    setReplyingTo(m);
    inputRef.current?.focus();
  }, []);
  const onThreadPatch = useCallback(
    (id: string, fn: (m: ChatMsg) => ChatMsg) => threadRef.current.patch(id, fn),
    [],
  );
  const onThreadRetry = useCallback((m: ChatMsg) => threadRef.current.retry(m), []);
  const onThreadRefetch = useCallback((m: ChatMsg) => threadRef.current.refetch(m), []);

  // Hang detector: app start to the chat being usable (once per launch).
  const chatShown = !!user;
  useEffect(() => {
    if (chatShown) markStartup("chat_ready");
  }, [chatShown]);

  if (!user) return <div className="min-h-screen bg-background" />;
  const previews = msgs.flatMap((message) =>
    message.card?.kind === "preview" ? [message.card.preview] : [],
  );
  const reuse = (draft: PaymentDraft) => {
    reply.flush();
    setApproval(null);
    changePanel(null);
    followsBottom.current = true;
    showTurn(startPayment(draft.service, "", user.fullName ?? "", draft, undefined, lang));
  };
  const scanReady = canScanToPay();
  // "Choose from contacts" sits beside the question while a phone number is asked for.
  const wantsPhone =
    payment?.field === "destination" &&
    (payment.draft.service === "airtime" ||
      payment.draft.service === "data" ||
      isNellaTransfer(payment.draft) ||
      (payment.draft.service === "transfer" && !payment.draft.provider));
  const showFundPrompt =
    balanceMinor === 0 && !fundDismissed && !payment && !approval && !!user.accountNumber;
  const openAccount = () => {
    inputRef.current?.blur();
    setPanel("account");
  };
  const copyAccountNumber = async () => {
    try {
      await navigator.clipboard.writeText(user.accountNumber ?? "");
      setAccountCopied(true);
      window.setTimeout(() => setAccountCopied(false), 2000);
    } catch {
      setAccountCopied(false);
    }
  };
  const latestPreviewId = [...msgs]
    .reverse()
    .find((message) => message.card?.kind === "preview")?.id;
  const lastPrepared = [...previews]
    .reverse()
    .map(draftFromPreview)
    .find((draft) => draft !== null);
  const first = (user.fullName ?? "").split(" ")[0] || "there";
  const empty = msgs.length === 0;
  const bioReady = !!bio?.available && biometricEnabled(user.phone);
  const cardBiometric =
    bio &&
    cardApproval &&
    bioReady &&
    !cardApproval.request.pinOnly &&
    biometricAllowed(cardApproval.request.purpose, cardApproval.request.amountKobo)
      ? bio.kind
      : null;
  const paymentBiometric =
    bio &&
    approval &&
    bioReady &&
    biometricAllowed(approval.kind === "transfer" ? "transfer" : "bill", approval.totalMinor)
      ? { kind: bio.kind }
      : null;

  return (
    <div className="chat-surface mx-auto flex h-[var(--app-height,100dvh)] min-h-0 w-full max-w-3xl flex-col overflow-hidden">
      {approval && (
        <PaymentApproval
          receipt={approval.receipt}
          expiresAt={approval.expiresAt}
          onClose={() => {
            if (!approvalBusy.current) setApproval(null);
          }}
          onApprove={(pin, onChecking) => {
            approvalBusy.current = true;
            approvedWith.current = "pin";
            return executeSafely(
              { kind: approval.kind, reference: approval.reference, pin, phone: user.phone },
              { onChecking },
            ).finally(() => {
              approvalBusy.current = false;
            });
          }}
          biometric={paymentBiometric}
          onApproveBiometric={(onChecking) => approveWithBiometrics(approval, onChecking)}
          onSettled={settled}
          onRequote={() => {
            // The quote ran out: price the same details again. The old
            // reference dies with its sheet; nothing of the approval is reused.
            if (approvalBusy.current) return;
            const live = paymentRef.current;
            setApproval(null);
            if (live) void prepareApproval(live, true);
          }}
          onFailed={(outcome) => {
            const live = paymentRef.current;
            if (live) lastFailed.current = { draft: live.draft, at: Date.now() };
            post({
              cards: [outcomeFailure(outcome, approval.reference, !!live)],
              ephemeral: true,
            });
          }}
        />
      )}
      {cardApproval && (
        <ApprovalSheet
          request={cardApproval.request}
          phone={user.phone}
          biometric={cardBiometric}
          onResult={(result) => {
            cardApproval.resolve(result);
            setCardApproval(null);
          }}
        />
      )}
      {upgrading && (
        <Suspense fallback={null}>
          <UpgradeSheet
            onClose={() => {
              setUpgrading(false);
              // An upgrade may have been sent: read the level again.
              void myLimits(user.phone, true)
                .then((card) => {
                  limitsRef.current = card;
                })
                .catch(() => undefined);
            }}
          />
        </Suspense>
      )}
      {enrolling && bio && (
        <Suspense fallback={null}>
          <BiometricEnroll
            phone={user.phone}
            kind={bio.kind}
            onDone={(on) => {
              setEnrolling(false);
              if (on)
                post({
                  text: `Done. Small payments now approve with your ${biometricLabel(bio.kind)} — your PIN still works, and bigger payments use it.`,
                });
            }}
          />
        </Suspense>
      )}
      {settings && (
        <Suspense fallback={null}>
          <SettingsSheet
            user={user}
            section={settings}
            onSection={setSettings}
            onClose={() => setSettings(null)}
            onBack={() => {
              setSettings(null);
              setMenu(true);
            }}
            onFreeze={() => {
              setSettings(null);
              setFreezeFirst(true);
              changePanel("security");
            }}
            onLanguage={(next) => {
              setLang(next);
              post({ text: LANGUAGE_SWITCHED[next] });
            }}
            onAsk={(t) => {
              setSettings(null);
              send(t);
            }}
          />
        </Suspense>
      )}
      {toast && (
        <button
          type="button"
          onClick={() => {
            setToast(null);
            followsBottom.current = true;
            scrollToLatest(reducedMotion() ? "auto" : "smooth");
          }}
          className="nc-toast message-enter fixed left-3 right-3 top-[calc(var(--app-top,0px)+max(0.75rem,env(safe-area-inset-top)))] z-40 mx-auto flex max-w-md items-start gap-3 rounded-2xl border border-border bg-card p-3 text-left shadow-lg"
        >
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary/15 text-primary">
            <Bell className="h-4 w-4" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-bold text-foreground">{toast.title}</span>
            {toast.body && (
              <span className="line-clamp-2 text-xs text-muted-foreground">{toast.body}</span>
            )}
          </span>
        </button>
      )}
      <header className="relative z-10 grid shrink-0 grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-2 bg-background px-4 pb-3 pt-[max(0.75rem,env(safe-area-inset-top))]">
        <span className="flex min-w-0 shrink items-center gap-2 overflow-hidden">
          <img
            src={nellaLogo}
            alt="Nella"
            width={697}
            height={178}
            className="h-7 w-auto dark:hidden"
          />
          <img
            src={nellaLogoDark}
            alt="Nella"
            width={697}
            height={178}
            className="hidden h-7 w-auto dark:block"
          />
          {offline && (
            <span
              role="status"
              className="flex shrink-0 items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-xs font-semibold text-muted-foreground"
            >
              <WifiOff className="h-3 w-3" /> Offline
            </span>
          )}
        </span>
        {/* The balance opens the account sheet (account number, bank, copy,
            share); the eye beside it hides or shows the figure. */}
        <div className="flex h-11 min-w-0 items-center rounded-full border border-border bg-card text-sm font-bold tabular-nums text-foreground">
          <Button
            variant="plain"
            size="none"
            className="h-11 min-w-0 rounded-l-full pl-3 pr-1.5 hover:bg-accent"
            aria-label={
              balanceHidden
                ? "Balance hidden. Open your account details"
                : `Balance ${balanceMinor === null ? "loading" : naira(balanceMinor / 100)}. Open your account details`
            }
            onPointerDown={() => void loadServices().catch(() => undefined)}
            onClick={openAccount}
          >
            <span className="min-w-0 truncate">
              {balanceHidden ? "₦ ••••" : balanceMinor === null ? "₦ …" : naira(balanceMinor / 100)}
            </span>
          </Button>
          <Button
            variant="plain"
            size="none"
            className="h-11 w-10 shrink-0 rounded-r-full hover:bg-accent"
            aria-label={balanceHidden ? "Show balance" : "Hide balance"}
            aria-pressed={!balanceHidden}
            onClick={() => {
              const next = !balanceHidden;
              setBalanceHidden(next);
              try {
                localStorage.setItem("nella.balance.hidden", next ? "1" : "0");
              } catch {
                /* the choice lasts this session */
              }
              if (!next) refreshBalance();
            }}
          >
            {balanceHidden ? (
              <EyeOff className="h-4 w-4 text-muted-foreground" />
            ) : (
              <Eye className="h-4 w-4 text-muted-foreground" />
            )}
          </Button>
        </div>
        <Button
          variant="plain"
          size="none"
          onPointerDown={() => void loadProfile().catch(() => undefined)}
          onClick={() => {
            setMenu(!menu);
            setConfirmClear(false);
            setConfirmLogout(false);
          }}
          aria-label="Profile"
          aria-expanded={menu}
          className="glass flex h-11 w-11 items-center justify-center rounded-full border border-border text-foreground hover:bg-accent"
        >
          <span className="text-sm font-bold text-primary">
            {user.fullName ? first.slice(0, 1).toUpperCase() : "N"}
          </span>
        </Button>
        {profileUsed && (
          <Suspense fallback={null}>
            <ProfileSheet
              menu={menu}
              setMenu={setMenu}
              profileFull={profileFull}
              setProfileFull={setProfileFull}
              user={user}
              onOpen={openFromProfile}
              onSettings={(section) => {
                setMenu(false);
                setSettings(section);
              }}
              accounts={
                <AccountList
                  user={user}
                  home={bizHome.home}
                  failed={bizHome.failed}
                  current={{ side: "personal" }}
                  onPick={pickAccount}
                />
              }
              confirmClear={confirmClear}
              setConfirmClear={setConfirmClear}
              onClearChat={() => {
                reply.cancel();
                generation.current++;
                waitingSends.current = [];
                think(false);
                setPayment(null);
                setChatChoices([]);
                pendingRequest.current = null;
                commit([]);
                setReplyingTo(null);
                setConfirmClear(false);
                setMenu(false);
              }}
              confirmLogout={confirmLogout}
              setConfirmLogout={setConfirmLogout}
              loggingOut={loggingOut}
              onLogout={() => {
                reply.cancel();
                generation.current++;
                waitingSends.current = [];
                setLoggingOut(true);
                markAction("logout_tapped");
                // Instant: the phone side goes now, the server is told in the
                // background (logout.ts). The chat stays on the phone.
                void logout().finally(() => {
                  setLoggingOut(false);
                  navigate({ to: "/auth", replace: true });
                });
              }}
            />
          </Suspense>
        )}
        <AccountSwitcherSheet
          open={switcherView !== null}
          onOpenChange={(o) => !o && setSwitcherView(null)}
          user={user}
          current={{ side: "personal" }}
          initialView={switcherView ?? { view: "list" }}
          onPick={pickAccount}
          onLinkedPersonal={() => setSwitcherView(null)}
        />
      </header>

      <div className="relative flex min-h-0 flex-1 flex-col">
        <main
          ref={scrollRef}
          // A picture that arrives after its message (the receipt after a
          // payment) makes the thread taller: keep following the bottom so its
          // Share button is on screen without scrolling.
          onLoadCapture={(event) => {
            if (event.target instanceof HTMLImageElement && followsBottom.current)
              scrollToLatest(reducedMotion() ? "auto" : "smooth");
          }}
          // A finger or wheel on the thread is the customer: their scroll counts at once.
          onTouchStart={() => (autoScrollUntil.current = 0)}
          onWheel={() => (autoScrollUntil.current = 0)}
          onScroll={(event) => {
            const near = isNearConversationBottom(event.currentTarget);
            if (near) {
              followsBottom.current = true;
              setNewMessages(false);
            } else if (Date.now() >= autoScrollUntil.current) followsBottom.current = false;
          }}
          className="chat-doodles mx-auto min-h-0 w-full max-w-2xl flex-1 overflow-y-auto overscroll-contain px-4 sm:px-5"
          // Only an open profile menu closes here: a chip that opens a sheet
          // bubbles to this handler, and closing everything would shut it again.
          onClick={() => {
            if (menu) setMenu(false);
          }}
        >
          {empty ? (
            <div className="flex min-h-full flex-col items-center justify-center-safe pb-4 pt-5 text-center">
              <NellaMascot className="chat-welcome-mascot mb-3 h-32 w-32 shrink-0 [@media(max-height:700px)]:h-24 [@media(max-height:700px)]:w-24" />
              <span className="mb-3 rounded-full bg-secondary px-3 py-1 text-xs font-semibold text-primary">
                YOUR MONEY, IN A CHAT
              </span>
              <h1 className="text-2xl font-extrabold">
                {greeting()}, {first} <span aria-hidden="true">👋</span>
              </h1>
              <p className="mt-2 max-w-xs text-sm leading-relaxed text-muted-foreground">
                Ask me anything about your money. Type, hold the mic to talk, or snap a bill.
              </p>
              <section aria-label="Payment actions" className="mt-6 w-full max-w-sm">
                <div className="grid grid-cols-2 gap-2.5">
                  {QUICK_ACTIONS.map((action) => (
                    <QuickActionTile
                      key={action.label}
                      action={action}
                      onClick={() =>
                        action.snap
                          ? openCamera()
                          : action.addMoney
                            ? openAccount()
                            : send(action.prompt, undefined, "chip")
                      }
                    />
                  ))}
                </div>
              </section>
              <div className="mt-2 flex flex-wrap items-center justify-center gap-x-2">
                {scanReady && (
                  <Button variant="link" className="h-11" onClick={() => void scanToPay()}>
                    <ScanLine />
                    {SCAN_PROMPT}
                  </Button>
                )}
                <Button variant="link" className="h-11" onClick={() => setPanel("services")}>
                  All money services
                  <ArrowUp className="rotate-45" />
                </Button>
              </div>
              {user && !user.onboardingComplete && (
                <Button
                  variant="ghost"
                  className="h-11 text-xs text-muted-foreground"
                  onClick={() => send("I'd like to finish opening my account")}
                >
                  <Shield />
                  Finish opening your account
                </Button>
              )}
              <p className="mt-3 text-xs text-muted-foreground">
                Nella is a product of Lantid Creative LTD
              </p>
            </div>
          ) : (
            <ChatThread
              msgs={msgs}
              visibleCount={visibleCount}
              onEarlier={onThreadEarlier}
              account={user}
              editablePreviewId={
                payment?.field === "review" && !typing ? (latestPreviewId ?? null) : null
              }
              onEditPreview={onThreadEditPreview}
              typing={typing}
              choices={chatChoices}
              choiceQuery={choiceQuery}
              onChoiceQuery={setChoiceQuery}
              onChoice={onThreadChoice}
              onReply={onThreadReply}
              onPatch={onThreadPatch}
              onRetry={onThreadRetry}
              onRefetch={onThreadRefetch}
              refetching={refetching}
              ctx={ctx}
            />
          )}
        </main>
        {newMessages && (
          <Button
            variant="secondary"
            size="none"
            className="nc-jump message-enter absolute bottom-3 left-1/2 z-10 h-11 -translate-x-1/2 rounded-full px-4 text-xs font-semibold shadow-lg"
            onClick={() => {
              followsBottom.current = true;
              setNewMessages(false);
              scrollToLatest(reducedMotion() ? "auto" : "smooth");
            }}
          >
            <ArrowDown />
            New messages
          </Button>
        )}
      </div>

      {!payment && !typing && lastPrepared && (
        <Button
          variant="ghost"
          className="mx-3 my-1 h-auto min-h-11 shrink-0 whitespace-normal text-xs"
          onClick={() => reuse(lastPrepared)}
        >
          <RotateCcw className="shrink-0" />
          Prepare again · {SERVICE_LABELS[lastPrepared.service]} ·{" "}
          {naira(Number(lastPrepared.amount))}
        </Button>
      )}
      {servicesUsed && (
        <Suspense fallback={null}>
          <NellaServices
            panel={panel}
            onChange={(next) => {
              setFreezeFirst(false);
              closePanel(next);
            }}
            onBack={() => {
              setFreezeFirst(false);
              panelBack();
            }}
            depth={panelDepth}
            user={user}
            openFreeze={freezeFirst && panel === "security"}
            onAsk={(t) => leaveSheets(() => send(t))}
            onOpenSettings={(section) => leaveSheets(() => setSettings(section))}
            onBillQuoted={(quoted) => leaveSheets(() => setApproval(quoted))}
            onStartPayment={(draft) => leaveSheets(() => reuse(draft))}
            onRaiseLimit={() => leaveSheets(() => setUpgrading(true))}
          />
        </Suspense>
      )}
      <div className="chat-composer mx-auto w-full max-w-2xl shrink-0 px-2 sm:px-5">
        {pendingPhoto && (
          <PhotoReview
            url={pendingPhoto.url}
            busy={snapBusy}
            onSend={(caption) => void sendSnap(caption)}
            onRetake={() => {
              URL.revokeObjectURL(pendingPhoto.url);
              setPendingPhoto(null);
              openCamera();
            }}
            onDiscard={() => {
              if (snapBusy) return;
              URL.revokeObjectURL(pendingPhoto.url);
              setPendingPhoto(null);
            }}
          />
        )}
        {user.status === "FROZEN" && (
          <div
            role="status"
            className="mb-2 flex items-center gap-3 rounded-xl border border-destructive/40 bg-destructive/10 px-3 py-2"
          >
            <LockKeyhole className="h-4 w-4 shrink-0 text-destructive" />
            <p className="min-w-0 flex-1 text-sm font-medium text-foreground">
              Your account is frozen. No money can leave it until support unfreezes it.
            </p>
            <Button
              variant="ghost"
              size="none"
              type="button"
              className="h-11 shrink-0 px-2 text-xs font-semibold text-primary"
              onClick={() => setPanel("support")}
            >
              Get help
            </Button>
          </div>
        )}
        {showFundPrompt && (
          <div
            role="status"
            className="mb-2 flex items-center gap-2 rounded-2xl border border-primary/30 bg-primary/5 py-1.5 pl-3 pr-1"
          >
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-foreground">Your wallet is empty</p>
              <p className="truncate text-xs text-muted-foreground">
                Send money to {user.accountNumber} · {user.bankName}
              </p>
            </div>
            <Button
              variant="ghost"
              size="none"
              type="button"
              aria-label="Copy account number"
              className="h-11 w-11 shrink-0 rounded-full text-primary"
              onClick={() => void copyAccountNumber()}
            >
              {accountCopied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
            </Button>
            <Button
              size="none"
              type="button"
              className="h-9 shrink-0 rounded-full px-3 text-xs font-semibold"
              onPointerDown={() => void loadServices().catch(() => undefined)}
              onClick={openAccount}
            >
              Add money
            </Button>
            <Button
              variant="ghost"
              size="none"
              type="button"
              aria-label="Dismiss"
              className="h-11 w-9 shrink-0 rounded-full text-muted-foreground"
              onClick={() => setFundDismissed(true)}
            >
              <X className="h-4 w-4" />
            </Button>
          </div>
        )}
        {wantsPhone && canPickContact() && (
          <Button
            variant="ghost"
            type="button"
            className="mb-1 h-11 px-2 text-sm font-semibold text-primary"
            onClick={() => void chooseContact()}
          >
            <BookUser />
            Choose from contacts
          </Button>
        )}
        {payment &&
          (() => {
            const steps = paymentSteps(payment);
            const at = Math.max(1, steps.findIndex((step) => step.current) + 1);
            const label = steps[at - 1]?.label ?? "";
            return (
              <div className="mb-2 flex items-center gap-3 rounded-2xl border border-border bg-card px-3 py-2">
                <div className="min-w-0 flex-1">
                  <p className="flex items-baseline gap-1.5 text-xs">
                    <span className="shrink-0 font-semibold text-foreground">
                      Step {at} of {steps.length}
                    </span>
                    <span className="truncate text-muted-foreground">{label}</span>
                  </p>
                  <div
                    role="progressbar"
                    aria-label="Payment progress"
                    aria-valuemin={1}
                    aria-valuemax={steps.length}
                    aria-valuenow={at}
                    className="mt-1.5 h-1 overflow-hidden rounded-full bg-muted"
                  >
                    <div
                      className="h-full rounded-full bg-primary transition-[width] duration-300"
                      style={{ width: `${(at / steps.length) * 100}%` }}
                    />
                  </div>
                </div>
                <Button
                  variant="ghost"
                  size="none"
                  type="button"
                  className="h-11 shrink-0 px-3 text-xs font-semibold text-destructive"
                  onClick={() => {
                    reply.cancel();
                    setPayment(null);
                    setChatChoices([]);
                    commit([
                      ...msgsRef.current,
                      {
                        id: uid(),
                        role: "nella",
                        text: "Payment cancelled. Nothing was sent.",
                        at: Date.now(),
                      },
                    ]);
                  }}
                >
                  Cancel
                </Button>
              </div>
            );
          })()}
        {replyingTo && (
          <div className="mb-2 flex items-center gap-2 rounded-2xl border-l-4 border-primary bg-muted px-3 py-2">
            <div className="min-w-0 flex-1 text-xs">
              <p className="font-semibold text-foreground">
                Replying to {replyingTo.role === "user" ? "yourself" : "Nella"}
              </p>
              <p className="truncate text-muted-foreground">
                {quoteText(replyingTo.text ?? replyingTo.media?.label)}
              </p>
            </div>
            <Button
              variant="ghost"
              size="none"
              type="button"
              aria-label="Cancel reply"
              onClick={() => setReplyingTo(null)}
              className="h-11 w-11 rounded-full"
            >
              <X className="h-4 w-4" />
            </Button>
          </div>
        )}
        {notice && (
          <div
            role="status"
            className="message-enter mb-2 flex items-start gap-2 rounded-xl border border-border bg-card px-3 py-2 text-sm text-foreground"
          >
            <p className="min-w-0 flex-1">{notice}</p>
            <Button
              variant="plain"
              size="none"
              aria-label="Dismiss"
              onClick={() => setNotice("")}
              className="-my-1.5 -mr-1.5 h-11 w-11 shrink-0 rounded-full text-muted-foreground hover:bg-accent"
            >
              <X className="h-4 w-4" />
            </Button>
          </div>
        )}
        <input
          ref={cameraInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          onChange={selectPhoto}
          className="hidden"
          aria-label="Take a bill photo"
        />
        <input
          ref={galleryInputRef}
          type="file"
          accept="image/*"
          onChange={selectPhoto}
          className="hidden"
          aria-label="Choose a bill photo"
        />
        <Composer
          value={text}
          onChange={setText}
          onSend={(typed) => send(typed)}
          // Never held back: a message sent while Nella is answering is
          // shown at once and answered next (see `send`).
          busy={false}
          inputRef={inputRef}
          chips={suggestions}
          showChips={!payment && chatChoices.length === 0}
          onChip={(chip) => send(chip, undefined, "chip")}
          voice={FEATURES.voiceNotes}
          photos={FEATURES.photoPayments}
          onCamera={openCamera}
          onLibrary={openLibrary}
          shortcuts={
            scanReady
              ? [...SHORTCUTS, { label: SCAN_PROMPT, prompt: SCAN_PROMPT, icon: ScanLine }]
              : SHORTCUTS
          }
          onShortcut={(prompt) => send(prompt, undefined, "chip")}
          transcribe={transcribe}
          onFocus={() => {
            if (followsBottom.current) requestAnimationFrame(() => scrollToLatest());
          }}
          placeholder={
            payment && payment.field !== "review" ? "Type your answer…" : COMPOSER_PLACEHOLDER[lang]
          }
        />
      </div>
    </div>
  );
}

function QuickActionTile({ action, onClick }: { action: QuickAction; onClick: () => void }) {
  const Icon = action.icon;

  return (
    <Button
      variant="plain"
      size="none"
      type="button"
      onClick={onClick}
      className="flex min-h-20 w-full items-center justify-start gap-3 whitespace-normal rounded-2xl border border-border bg-card px-3 py-3 text-left text-foreground hover:border-primary/40 hover:bg-accent active:scale-[0.98] disabled:opacity-50 motion-reduce:active:scale-100"
    >
      <span
        className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${action.snap ? "bg-primary text-primary-foreground" : "bg-primary/15 text-primary"}`}
      >
        <Icon className="h-5 w-5" />
      </span>
      <span className="min-w-0 text-sm font-semibold">{action.label}</span>
    </Button>
  );
}
