import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  ArrowLeftRight,
  ArrowUp,
  ArrowDown,
  Camera,
  ChevronRight,
  Eye,
  EyeOff,
  ImagePlus,
  LayoutGrid,
  LockKeyhole,
  Mic,
  Plus,
  ReceiptText,
  RotateCcw,
  Shield,
  Smartphone,
  X,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import { naira, type ChatMedia, type ChatMsg } from "@/lib/chat-store";
import { offlineReply } from "@/lib/replies";
import {
  ApiError,
  balance as fetchBalance,
  banks as fetchBanks,
  billBillers,
  billItems,
  currentUser,
  history as fetchHistory,
  initSession,
  me,
  nameEnquiry,
  quoteBill,
  quoteTransfer,
  receipt as fetchReceipt,
  type BillCategory,
  type MobileBillItem,
  type PublicUser,
  type ReceiptPreview,
} from "@/lib/api";
import { Button } from "@/components/ui/button";
import { NellaMascot } from "@/components/nella-mascot";
import { dayLabel, filterChoices, greeting, groupInfo, haptic, paymentSteps } from "@/lib/chat-ux";
import { MessageGestures, quoteText, toggleReaction } from "@/components/message-gestures";
import { NellaCamera } from "@/components/nella-camera";
import { VoiceNoteControl } from "@/components/voice-note-control";
import { useVoiceNote } from "@/hooks/use-voice-note";
import { draftFromPreview } from "@/lib/preview-workspace";
import { PaymentApproval } from "@/components/payment-approval";
import { NellaServices } from "@/components/nella-services";
import { panelForMessage, type AppPanel } from "@/lib/app-provisions";
import {
  usePendingReply,
  isNearConversationBottom,
  shouldSendOnEnter,
} from "@/hooks/use-chat-behavior";
import { useServiceNavigation } from "@/hooks/use-service-navigation";
import { useChatViewport } from "@/hooks/use-chat-viewport";
import { STORAGE_NOTICE } from "@/lib/local-store";
import {
  answerPayment,
  startPayment,
  paymentService,
  type PaymentConversation,
} from "@/lib/chat-payments";
import {
  SERVICE_LABELS,
  recipientKeyOf,
  verifiedRecipient,
  type PaymentDraft,
} from "@/lib/app-provisions";
import {
  NEXT_STEPS,
  PROBLEM_REPLY,
  PROBLEM_STEPS,
  isPaymentProblem,
  mergeBankChoices,
} from "@/lib/chat-intents";
import { TRANSFER_BANKS } from "@/lib/chat-payments";
import { logout } from "@/lib/logout";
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
import { ProfileSheet } from "@/components/chat/profile-sheet";
import { MessageContent } from "@/components/chat/message-content";
import { useChatTranscript } from "@/hooks/use-chat-transcript";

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
};

type QuickAction = {
  label: string;
  prompt: string;
  icon: LucideIcon;
  attachment?: boolean;
};

const QUICK_ACTIONS: QuickAction[] = [
  ...(FEATURES.photoPayments
    ? [{ label: "Snap to pay", prompt: "", icon: Camera, attachment: true }]
    : []),
  {
    label: "Balance",
    prompt: "Check my balance",
    icon: Wallet,
  },
  {
    label: "Send money",
    prompt: "Send money",
    icon: ArrowLeftRight,
  },
  {
    label: "Buy airtime",
    prompt: "Buy airtime",
    icon: Smartphone,
  },
  {
    label: "Pay a bill",
    prompt: "Pay a bill",
    icon: ReceiptText,
  },
];

function ChatPage() {
  const navigate = useNavigate();
  const [user, setUser] = useState<PublicUser | null>(null);
  const [text, setText] = useState("");
  const [replyingTo, setReplyingTo] = useState<ChatMsg | null>(null);
  const [choiceQuery, setChoiceQuery] = useState("");
  const [photoCaption, setPhotoCaption] = useState("");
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
  const typing = reply.pending;
  const {
    panel,
    change: changePanel,
    back: panelBack,
    depth: panelDepth,
    menu,
    setMenu,
  } = useServiceNavigation();
  const [payment, setPayment] = useState<PaymentConversation | null>(null);
  const paymentRef = useRef(payment);
  paymentRef.current = payment;
  const [approval, setApproval] = useState<PendingApproval | null>(null);
  // True while a PIN has been sent and the answer is not in yet.
  const approvalBusy = useRef(false);
  // True while a quote is being fetched: a second "Approve payment" tap waits.
  const preparing = useRef(false);
  // Server plan choices on offer, by the label shown in chat.
  const planOptions = useRef(new Map<string, MobileBillItem>());
  const reportOutcomeRef = useRef<(outcome: PaymentOutcome, reference: string) => void>(() => {});
  const [chatChoices, setChatChoices] = useState<string[]>([]);
  const [profileFull, setProfileFull] = useState(false);
  useEffect(() => {
    if (!menu && panel === null) setProfileFull(false);
  }, [menu, panel]);
  const openFromProfile = (next: AppPanel) => setPanel(next);
  const closePanel = (next: AppPanel | null) => setPanel(next);
  const setPanel = (next: AppPanel | null) => {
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
  const [photoMenu, setPhotoMenu] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [pendingPhoto, setPendingPhoto] = useState<{ file: File; url: string } | null>(null);
  const voice = useVoiceNote(setNotice);
  const voiceMode = voice.mode;
  const voiceUrl = voice.url;
  const voiceDuration = voice.seconds;
  const recordingSeconds = voice.seconds;
  const startVoiceRecording = voice.start;
  const stopVoiceRecording = voice.stop;
  const discardVoiceRecording = voice.discard;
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
  useEffect(() => {
    const input = inputRef.current;
    if (!input) return;
    const resize = () => {
      input.style.height = "0px";
      input.style.height = `${input.scrollHeight}px`;
      if (followsBottom.current && scrollRef.current) {
        scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
      }
    };
    resize();
    const observer = new ResizeObserver(resize);
    // Observe width/viewport changes without observing the textarea's own height.
    if (input.parentElement) observer.observe(input.parentElement);
    window.visualViewport?.addEventListener("resize", resize);
    return () => {
      observer.disconnect();
      window.visualViewport?.removeEventListener("resize", resize);
    };
  }, [text]);
  const scrollToLatest = (behavior: ScrollBehavior = "auto") => {
    const conversation = scrollRef.current;
    conversation?.scrollTo({ top: conversation.scrollHeight, behavior });
  };

  useEffect(() => {
    let cancelled = false;
    void initSession().then(() => {
      if (cancelled) return;
      const u = currentUser();
      if (!u) {
        navigate({ to: "/auth", replace: true });
        return;
      }
      setUser(u);
      load(u.phone);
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
          if (active) setUser(fresh);
        })
        .catch(() => {
          /* offline: keep what we have; an expired session redirects globally */
        });
      if (active) refreshBalance();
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
    const scrollBehavior = window.matchMedia("(prefers-reduced-motion: reduce)").matches
      ? "auto"
      : "smooth";
    if (followsBottom.current) {
      const conversation = scrollRef.current;
      conversation?.scrollTo({ top: conversation.scrollHeight, behavior: scrollBehavior });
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
        setPhotoMenu(false);
        inputRef.current?.blur();
      }
    };
    const back = () => {
      if (!approvalBusy.current) setApproval(null);
      setPendingPhoto(null);
      setPhotoCaption("");
    };
    document.addEventListener("visibilitychange", hidden);
    window.addEventListener("popstate", back);
    return () => {
      document.removeEventListener("visibilitychange", hidden);
      window.removeEventListener("popstate", back);
    };
  }, []);

  const showBalance = async () => {
    try {
      const b = await fetchBalance();
      setBalanceMinor(b.balanceMinor);
      nellaSays([
        {
          text: "Here's your Nella wallet.",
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

  const showActivity = async () => {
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
        `Your last ${page.transactions.length} transaction${page.transactions.length === 1 ? "" : "s"}:\n\n${lines.join("\n\n")}\n\nTap a receipt below, or open Activity & receipts for more.`,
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
          card: { kind: "receipt", title: r.title, amount: r.amount, rows: r.rows },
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

  const loadPlanChoices = async (draft: PaymentDraft) => {
    if (!draft.provider || (draft.service !== "data" && draft.service !== "cable")) return;
    try {
      const billers = await billBillers(draft.service as BillCategory);
      const biller = matchBiller(billers, draft.provider);
      if (!biller) return;
      const { items } = await billItems(biller.id);
      const fixed = items.filter((i) => i.fixed && i.amountMinor > 0).slice(0, 12);
      // The customer may have answered while the list was loading.
      if (!fixed.length || paymentRef.current?.field !== "plan") return;
      const options = new Map<string, MobileBillItem>();
      fixed.forEach((item) => options.set(planChoiceLabel(item), item));
      planOptions.current = options;
      setChatChoices([...options.keys()]);
    } catch {
      /* keep the typed plans as a fallback */
    }
  };

  // Who the money goes to, as soon as account and bank are known — not first
  // at the PIN. The approval still checks again with the live quote.
  const checkedRecipient = useRef("");
  useEffect(() => {
    const draft = payment?.draft;
    if (!draft || draft.service !== "transfer") return;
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
        checkedRecipient.current = "";
        setPayment({
          draft: {
            ...current.draft,
            destination: "",
            recipientName: undefined,
            recipientKey: undefined,
          },
          field: "destination",
        });
        setChatChoices([]);
        say(
          `${who.message || "The bank couldn’t find that account."} Check the number and bank, then send the 10-digit account number again. Nothing has been sent.`,
        );
      })
      .catch(() => {
        // Offline or a slow bank: the approval checks the name before any PIN.
        checkedRecipient.current = "";
      });
    // Keyed on the payment alone: the transcript helpers are new functions
    // every render, and re-running for them would re-check the same account.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [payment]);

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
        if (list.length) setChatChoices(mergeBankChoices(TRANSFER_BANKS, list));
      })
      .catch(() => {
        /* the popular list stays; any bank name can still be typed */
      });
    return () => {
      active = false;
    };
  }, [askingForBank]);

  const prepareApproval = async (conversation: PaymentConversation) => {
    if (!user || preparing.current || approval) return;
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
        const who = await nameEnquiry(draft.destination, draft.provider);
        if (!who.ok) {
          say(who.message || "The bank could not verify that account. Check the number.");
          return;
        }
        const q = await quoteTransfer({
          amountMinor,
          toAccount: draft.destination,
          toBank: draft.provider,
          ...(draft.narration ? { narration: draft.narration } : {}),
        });
        if (!q.ok) {
          say(q.reason);
          return;
        }
        const receipt: ReceiptPreview = {
          title: "Send money",
          amount: q.amountMinor / 100,
          amountMinor: q.amountMinor,
          rows: [
            ["Status", "Awaiting your approval"],
            ["Recipient account", q.toAccount],
            ["Account name", q.toName],
            ["Bank", q.toBank],
            ...(draft.narration ? [["Narration", draft.narration] as [string, string]] : []),
            ["Amount", naira(q.amountMinor / 100)],
            ["Fee", naira(q.feeMinor / 100)],
            ["Total", naira(q.totalMinor / 100)],
            ["Reference", q.reference],
          ],
        };
        if (q.duplicateWarn) say(q.duplicateWarn);
        setApproval({
          receipt,
          reference: q.reference,
          kind: "transfer",
          expiresAt: q.expiresIn > 0 ? Date.now() + q.expiresIn * 1000 : null,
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
        const turn = startPayment(draft.service, "", user.fullName ?? "", {
          ...draft,
          plan: item.name,
          amount: String(item.amountMinor / 100),
          planFixed: true,
        });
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
        say(q.message);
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
      });
    } catch (error) {
      say(
        error instanceof ApiError
          ? error.message
          : "I couldn't price that payment. Nothing was sent — please try again.",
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
      sayPrivately(outcome.message);
      void showReceipt(reference);
      return;
    }
    if (outcome.state === "processing" || outcome.state === "unknown") {
      setPayment(null);
      setChatChoices([]);
    }
    sayPrivately(outcome.message);
  };
  reportOutcomeRef.current = reportOutcome;

  const settled = (outcome: PaymentOutcome) => {
    const done = approval;
    approvalBusy.current = false;
    setApproval(null);
    if (done) reportOutcome(outcome, done.reference);
  };

  const send = (raw: string, media?: ChatMedia) => {
    const t = raw.trim();
    if (!t || reply.busy.current || !user) return;
    if (
      payment?.field === "review" &&
      /^(?:approve(?: payment)?|confirm(?: payment)?|pay now)$/i.test(t)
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
    if (payment?.field === "review" && /^\d{4}$/.test(t)) {
      setText("");
      setNotice("Keep your PIN out of chat. Tap Approve payment and enter it in the secure sheet.");
      return;
    }
    if (!media && !payment && /^(?:check\s+)?(?:my\s+)?balance$/i.test(t)) {
      setText("");
      setChatChoices([]);
      inputRef.current?.blur();
      void showBalance();
      return;
    }
    if (!media && !payment && /^(?:activity|transactions|history|recent activity)$/i.test(t)) {
      setText("");
      setChatChoices([]);
      inputRef.current?.blur();
      void showActivity();
      return;
    }
    const receiptRef =
      !media && !payment ? t.match(/^receipt\s+([a-z0-9-]{6,})$/i)?.[1] : undefined;
    if (receiptRef) {
      setText("");
      setChatChoices([]);
      inputRef.current?.blur();
      void showReceipt(receiptRef.toUpperCase());
      return;
    }
    followsBottom.current = true;
    commit([
      ...msgsRef.current,
      {
        id: uid(),
        role: "user",
        text: t,
        ...(media ? { media } : {}),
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
    haptic();
    setText("");
    if (inputRef.current) inputRef.current.style.height = "auto";
    // A plan tapped from the server's list: its exact name, and its own price
    // when it is a fixed-price plan.
    const chosenPlan = payment?.field === "plan" ? planOptions.current.get(t) : undefined;
    if (payment && chosenPlan) {
      planOptions.current = new Map();
      const fixed = chosenPlan.fixed && chosenPlan.amountMinor > 0;
      const turn = startPayment(payment.draft.service, "", user.fullName ?? "", {
        ...payment.draft,
        plan: chosenPlan.name,
        ...(fixed
          ? { amount: String(chosenPlan.amountMinor / 100), planFixed: true }
          : { planFixed: false }),
      });
      setPayment(turn.state);
      setChatChoices(turn.choices ?? []);
      nellaSays([
        {
          text: turn.text,
          ...(turn.preview ? { card: { kind: "preview" as const, preview: turn.preview } } : {}),
        },
      ]);
      return;
    }
    if (media) {
      nellaSays([
        {
          text: `${media.kind === "image" ? "I can’t read payment details from photos yet." : "Voice transcription isn’t connected yet."} No payment has been made. ${payment ? "Please reply to my last question here in chat." : "What would you like to pay for?"}`,
        },
      ]);
      if (!payment) setChatChoices(Object.values(SERVICE_LABELS));
      return;
    }
    // A payment that went wrong is a support case, never a new payment. A
    // payment being prepared stays as it is, untouched.
    if (isPaymentProblem(t)) {
      setChatChoices(PROBLEM_STEPS);
      nellaSays([{ text: PROBLEM_REPLY }]);
      return;
    }
    const service = payment && /^\d{10}$/.test(t) ? null : paymentService(t);
    if (service === "services") {
      setPayment(null);
      setChatChoices(Object.values(SERVICE_LABELS));
      nellaSays([{ text: "What would you like to pay for?" }]);
      return;
    }
    const requested = panelForMessage(t);
    if (service || (payment && !requested)) {
      const turn =
        service &&
        (!payment ||
          service !== payment.draft.service ||
          /^(?:please\s+)?(?:send|transfer|buy|recharge)\b|^(electricity|cable tv)$/i.test(t))
          ? startPayment(service, t, user.fullName ?? "", undefined, user.phone)
          : payment
            ? answerPayment(payment, t, user.fullName ?? "", user.phone)
            : null;
      if (turn) {
        setPayment(turn.state);
        setChatChoices(turn.choices ?? []);
        planOptions.current = new Map();
        if (
          turn.state?.field === "plan" &&
          (turn.state.draft.service === "data" || turn.state.draft.service === "cable")
        )
          void loadPlanChoices(turn.state.draft);
        nellaSays([
          {
            text: turn.text,
            ...(turn.preview ? { card: { kind: "preview" as const, preview: turn.preview } } : {}),
          },
        ]);
        return;
      }
    }
    setChatChoices([]);
    const requestedPanel = panelForMessage(t);
    if (requestedPanel) {
      inputRef.current?.blur();
      setPanel(requestedPanel);
      return;
    }
    nellaSays(offlineReply(t).filter((part) => !part.card));
    // Never a dead end: offer the things Nella can do.
    setChatChoices(NEXT_STEPS);
  };

  const runQuickAction = (action: QuickAction) => {
    if (action.attachment) {
      cameraInputRef.current?.click();
      return;
    }
    send(action.prompt);
  };

  const acceptPhoto = (file: File, url?: string) => {
    setPhotoMenu(false);
    setCameraOpen(false);
    if (!file.type.startsWith("image/")) {
      setNotice("Choose an image file.");
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      setNotice("Choose an image under 8 MB.");
      return;
    }
    if (pendingPhoto) URL.revokeObjectURL(pendingPhoto.url);
    const photoUrl = url ?? URL.createObjectURL(file);
    objectUrlsRef.current.push(photoUrl);
    setPendingPhoto({ file, url: photoUrl });
    setNotice("");
  };

  const selectPhoto = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (file) acceptPhoto(file);
  };

  const clearPhoto = () => {
    if (pendingPhoto) URL.revokeObjectURL(pendingPhoto.url);
    setPendingPhoto(null);
  };

  const sendPhoto = () => {
    if (!pendingPhoto || reply.busy.current) return;
    const media: ChatMedia = {
      kind: "image",
      label: pendingPhoto.file.name,
      previewUrl: pendingPhoto.url,
    };
    send(photoCaption.trim() || "Payment photo", media);
    setPhotoCaption("");
    setPendingPhoto(null);
  };

  const sendVoice = () => {
    if (!voiceUrl || reply.busy.current) return;
    const media: ChatMedia = {
      kind: "audio",
      label: "Voice note",
      previewUrl: voiceUrl,
      durationSeconds: voiceDuration,
    };
    send("Voice note", media);
    const sent = voice.take();
    objectUrlsRef.current.push(sent.url);
  };

  if (!user) return <div className="min-h-screen bg-background" />;
  const previews = msgs.flatMap((message) =>
    message.card?.kind === "preview" ? [message.card.preview] : [],
  );
  const reuse = (draft: PaymentDraft) => {
    if (reply.busy.current) return;
    setApproval(null);
    changePanel(null);
    followsBottom.current = true;
    const turn = startPayment(draft.service, "", user.fullName ?? "", draft);
    setPayment(turn.state);
    setChatChoices(turn.choices ?? []);
    nellaSays([
      {
        text: turn.text,
        ...(turn.preview ? { card: { kind: "preview" as const, preview: turn.preview } } : {}),
      },
    ]);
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
            return executeSafely(
              { kind: approval.kind, reference: approval.reference, pin, phone: user.phone },
              { onChecking },
            ).finally(() => {
              approvalBusy.current = false;
            });
          }}
          onSettled={settled}
        />
      )}
      <header className="relative z-10 grid shrink-0 grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-2 bg-background px-4 pb-3 pt-[max(0.75rem,env(safe-area-inset-top))]">
        <span className="min-w-0 shrink overflow-hidden">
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
        </span>
        <Button
          variant="plain"
          size="none"
          className="flex h-11 min-w-0 items-center gap-1.5 rounded-full border border-border bg-card px-3 text-sm font-bold tabular-nums text-foreground hover:bg-accent"
          aria-label={
            balanceHidden
              ? "Balance hidden. Show balance"
              : `Balance ${balanceMinor === null ? "loading" : naira(balanceMinor / 100)}. Hide balance`
          }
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
          <span className="min-w-0 truncate">
            {balanceHidden ? "₦ ••••" : balanceMinor === null ? "₦ …" : naira(balanceMinor / 100)}
          </span>
          {balanceHidden ? (
            <EyeOff className="h-4 w-4 shrink-0 text-muted-foreground" />
          ) : (
            <Eye className="h-4 w-4 shrink-0 text-muted-foreground" />
          )}
        </Button>
        <Button
          variant="plain"
          size="none"
          onClick={() => {
            setMenu(!menu);
            setConfirmClear(false);
            setConfirmLogout(false);
          }}
          aria-label="Profile"
          aria-expanded={menu}
          className="glass flex h-11 w-11 items-center justify-center rounded-full border border-border text-foreground hover:bg-accent"
        >
          <span className="text-sm font-bold text-primary">{first.slice(0, 1)}</span>
        </Button>
        <ProfileSheet
          menu={menu}
          setMenu={setMenu}
          profileFull={profileFull}
          setProfileFull={setProfileFull}
          user={user}
          onOpen={openFromProfile}
          confirmClear={confirmClear}
          setConfirmClear={setConfirmClear}
          onClearChat={() => {
            reply.cancel();
            setPayment(null);
            setChatChoices([]);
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
            setLoggingOut(true);
            void logout().finally(() => {
              setLoggingOut(false);
              navigate({ to: "/auth", replace: true });
            });
          }}
        />
      </header>

      <main
        ref={scrollRef}
        onScroll={(event) => {
          followsBottom.current = isNearConversationBottom(event.currentTarget);
          if (followsBottom.current) setNewMessages(false);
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
            <NellaMascot className="chat-welcome-mascot mb-3 h-36 w-36 shrink-0 [@media(max-height:700px)]:h-24 [@media(max-height:700px)]:w-24" />
            <span className="mb-3 rounded-full bg-secondary px-3 py-1 text-[11px] font-semibold text-primary">
              YOUR MONEY, IN A CHAT
            </span>
            <h1 className="text-2xl font-extrabold">
              {greeting()}, {first} <span aria-hidden="true">👋</span>
            </h1>
            <p className="mt-2 max-w-xs text-sm leading-relaxed text-muted-foreground">
              I'm Nella. What can I help you with today?
            </p>
            <section aria-label="Payment actions" className="mt-6 w-full max-w-sm">
              <div className="grid grid-cols-2 gap-2.5">
                {QUICK_ACTIONS.map((action) => (
                  <QuickActionTile
                    key={action.label}
                    action={action}
                    onClick={() => runQuickAction(action)}
                    disabled={typing}
                  />
                ))}
              </div>
            </section>
            {FEATURES.voiceNotes && (
              <Button
                variant="ghost"
                className="mt-2 h-11"
                onClick={() => void startVoiceRecording()}
              >
                <Mic />
                Voice note
              </Button>
            )}
            <Button variant="link" className="mt-2 h-11" onClick={() => setPanel("services")}>
              All money services
              <ArrowUp className="rotate-45" />
            </Button>
            {user && !user.onboardingComplete && (
              <Button
                variant="ghost"
                className="h-11 text-xs text-muted-foreground"
                onClick={() =>
                  window.open(
                    "https://wa.me/2348079574994?text=" +
                      encodeURIComponent("Hi Nella, I'd like to finish opening my account."),
                    "_blank",
                  )
                }
              >
                <Shield />
                Finish opening your account
              </Button>
            )}
            <p className="mt-3 text-[11px] text-muted-foreground">
              Banking services by VFD Microfinance Bank · Nella is a product of Lantid Creative LTD
            </p>
          </div>
        ) : (
          <div
            role="log"
            aria-label="Conversation with Nella"
            aria-live="polite"
            className="space-y-5 py-5"
          >
            {msgs.length > visibleCount && (
              <Button
                variant="outline"
                className="h-11 w-full"
                onClick={() => {
                  const element = scrollRef.current;
                  const height = element?.scrollHeight ?? 0;
                  const top = element?.scrollTop ?? 0;
                  followsBottom.current = false;
                  setVisibleCount((count) => count + 40);
                  requestAnimationFrame(() => {
                    if (element) element.scrollTop = top + element.scrollHeight - height;
                  });
                }}
              >
                Earlier messages
              </Button>
            )}
            {msgs.slice(-visibleCount).map((m, index, shown) => {
              const g = groupInfo(shown, index);
              return (
                <div key={m.id} className={g.firstInGroup ? "" : "-mt-4"}>
                  {g.newDay && (
                    <p className="mb-4 text-center">
                      <span className="rounded-full bg-muted px-3 py-1 text-[11px] font-medium text-muted-foreground">
                        {dayLabel(m.at)}
                      </span>
                    </p>
                  )}
                  <div
                    id={`msg-${m.id}`}
                    className={`message-enter flex ${m.role === "user" ? "justify-end" : "justify-start"}`}
                  >
                    {m.role === "nella" &&
                      (g.lastInGroup ? (
                        <NellaMascot small className="mr-2 h-7 w-7 self-end" />
                      ) : (
                        <span className="mr-2 w-7 shrink-0" aria-hidden />
                      ))}
                    <div className="min-w-0 max-w-[85%]">
                      <MessageGestures
                        copyText={m.text}
                        mine={m.role === "user"}
                        reactions={m.reactions}
                        onReply={() => {
                          setReplyingTo(m);
                          inputRef.current?.focus();
                        }}
                        onReact={(emoji) =>
                          patch(m.id, (x) => ({
                            ...x,
                            reactions: toggleReaction(x.reactions, emoji),
                          }))
                        }
                      >
                        <MessageContent
                          m={m}
                          account={user}
                          onEditPreview={
                            payment?.field === "review" && m.id === latestPreviewId && !typing
                              ? (field) => {
                                  setApproval(null);
                                  send(`Change ${field === "destination" ? "number" : field}`);
                                }
                              : undefined
                          }
                        />
                      </MessageGestures>
                      {g.lastInGroup && (
                        <p
                          className={`text-[10px] text-muted-foreground ${m.role === "user" ? "text-right" : ""}`}
                        >
                          {new Date(m.at).toLocaleTimeString([], {
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </p>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
            {typing && (
              <div role="status" aria-label="Nella is replying" className="flex items-center gap-2">
                <NellaMascot small className="h-7 w-7" />
                <div className="glass flex gap-1 rounded-full px-4 py-3">
                  {[0, 1, 2].map((i) => (
                    <span
                      key={i}
                      className="h-2 w-2 animate-bounce rounded-full bg-primary-glow"
                      style={{ animationDelay: `${i * 120}ms` }}
                    />
                  ))}
                </div>
              </div>
            )}
            {!typing &&
              chatChoices.length > 0 &&
              (chatChoices.length > 4 ? (
                <div
                  className="glass ml-9 flex max-w-xs flex-col overflow-hidden rounded-2xl"
                  role="listbox"
                  aria-label="Choose an option"
                >
                  <p className="border-b border-border/60 px-4 py-2 text-xs font-medium text-muted-foreground">
                    Tap to choose
                  </p>
                  {chatChoices.length > 8 && (
                    <input
                      value={choiceQuery}
                      onChange={(e) => setChoiceQuery(e.target.value)}
                      placeholder="Search"
                      aria-label="Search options"
                      className="h-11 border-b border-border/60 bg-transparent px-4 text-base outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    />
                  )}
                  <div className="max-h-72 overflow-y-auto">
                    {filterChoices(chatChoices, choiceQuery).length === 0 && (
                      <p className="px-4 py-3 text-sm text-muted-foreground">
                        No match. Type it in the chat instead.
                      </p>
                    )}
                    {filterChoices(chatChoices, choiceQuery).map((choice) => (
                      <Button
                        variant="plain"
                        size="none"
                        key={choice}
                        type="button"
                        role="option"
                        aria-selected="false"
                        className="flex min-h-11 w-full items-center justify-between gap-2 whitespace-normal border-b border-border/40 px-4 py-2.5 text-left text-sm last:border-b-0 hover:bg-accent/50 active:bg-accent"
                        onClick={() => send(choice)}
                      >
                        <span className="min-w-0 flex-1">{choice}</span>
                        <ChevronRight
                          className="h-4 w-4 shrink-0 text-muted-foreground"
                          aria-hidden
                        />
                      </Button>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="flex flex-wrap gap-2 pl-9" aria-label="Chat replies">
                  {chatChoices.map((choice) => (
                    <Button
                      key={choice}
                      variant="outline"
                      className="min-h-11 max-w-full whitespace-normal"
                      onClick={() => send(choice)}
                    >
                      {choice}
                    </Button>
                  ))}
                </div>
              ))}
          </div>
        )}
      </main>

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
      {newMessages && (
        <Button
          variant="secondary"
          className="mx-auto my-2 h-11 shrink-0"
          onClick={() => {
            followsBottom.current = true;
            setNewMessages(false);
            scrollToLatest();
          }}
        >
          <ArrowDown />
          New messages
        </Button>
      )}
      <NellaServices
        panel={panel}
        onChange={closePanel}
        onBack={panelBack}
        depth={panelDepth}
        user={user}
      />
      <form
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          send(text);
        }}
        className="chat-composer mx-auto w-full max-w-2xl shrink-0 px-2 sm:px-5"
      >
        {pendingPhoto && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Send photo"
            className="photo-review fixed left-0 right-0 z-50 flex flex-col bg-foreground text-background"
          >
            <div className="flex items-center justify-between px-2 pt-[max(0.5rem,env(safe-area-inset-top))]">
              <Button
                variant="plain"
                size="none"
                type="button"
                onClick={() => {
                  clearPhoto();
                  setPhotoCaption("");
                }}
                aria-label="Discard photo"
                className="h-11 w-11 rounded-full hover:bg-background/10"
              >
                <X className="h-6 w-6" />
              </Button>
              <Button
                variant="plain"
                size="none"
                type="button"
                onClick={() => {
                  clearPhoto();
                  cameraInputRef.current?.click();
                }}
                className="h-11 rounded-full px-4 text-sm font-semibold hover:bg-background/10"
              >
                <Camera className="h-5 w-5" />
                Retake
              </Button>
            </div>
            <div className="flex min-h-0 flex-1 items-center justify-center p-2">
              <img
                src={pendingPhoto.url}
                alt="Photo to send"
                className="max-h-full max-w-full object-contain"
              />
            </div>
            <div className="flex items-end gap-2 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-2">
              <input
                value={photoCaption}
                onChange={(e) => setPhotoCaption(e.target.value.slice(0, 200))}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    sendPhoto();
                  }
                }}
                placeholder="Add a caption…"
                aria-label="Add a caption"
                className="h-12 min-w-0 flex-1 rounded-full bg-background/15 px-4 text-base text-background placeholder:text-background/60 outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
              <Button
                type="button"
                size="none"
                onClick={sendPhoto}
                disabled={typing}
                aria-label="Send photo"
                className="h-12 w-12 shrink-0 rounded-full"
              >
                <ArrowUp className="h-5 w-5" />
              </Button>
            </div>
          </div>
        )}
        {voiceMode === "recording" && (
          <div className="glass mb-2 flex items-center justify-between gap-3 rounded-2xl border border-border p-3">
            <p className="flex items-center gap-2 text-sm font-semibold">
              <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-destructive" /> Recording ·{" "}
              {recordingSeconds}s
            </p>
            <Button
              variant="plain"
              size="none"
              type="button"
              onClick={stopVoiceRecording}
              className="min-h-11 rounded-xl bg-primary px-4 py-2 text-sm font-bold text-primary-foreground"
            >
              Stop & review
            </Button>
            <Button
              variant="ghost"
              size="icon"
              type="button"
              aria-label="Cancel recording"
              title="Cancel recording"
              onClick={discardVoiceRecording}
              className="h-11 w-11 shrink-0"
            >
              <X />
            </Button>
          </div>
        )}
        {voiceMode === "starting" && (
          <p role="status" className="mb-2 text-sm text-muted-foreground">
            Waiting for microphone permission…
          </p>
        )}
        {voiceMode === "recording" && (
          <p className="mb-2 text-xs text-muted-foreground">Slide left to cancel</p>
        )}
        {voiceMode === "review" && (
          <div className="glass mb-2 space-y-2 rounded-2xl border border-border p-3">
            <p className="text-sm font-semibold">Review voice note · {voiceDuration}s</p>
            <audio
              controls
              src={voiceUrl}
              className="w-full"
              aria-label="Review voice note before sending"
            />
            <div className="flex flex-wrap justify-end gap-2">
              <Button
                variant="plain"
                size="none"
                type="button"
                onClick={discardVoiceRecording}
                className="min-h-11 rounded-xl border border-border px-3 py-2 text-sm font-semibold"
              >
                Discard
              </Button>
              <Button
                variant="plain"
                size="none"
                type="button"
                onClick={() => {
                  discardVoiceRecording();
                  void startVoiceRecording();
                }}
                className="min-h-11 rounded-xl border border-border px-3 py-2 text-sm font-semibold"
              >
                Record again
              </Button>
              <Button
                variant="plain"
                size="none"
                type="button"
                onClick={sendVoice}
                disabled={typing}
                className="min-h-11 rounded-xl bg-primary px-4 py-2 text-sm font-bold text-primary-foreground disabled:opacity-40"
              >
                Send voice note
              </Button>
            </div>
          </div>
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
        {offline && (
          <p
            role="status"
            className="mb-2 rounded-xl bg-muted px-3 py-2 text-sm font-medium text-foreground"
          >
            You’re offline. You can prepare details, but nothing is sent to Nella until you
            reconnect.
          </p>
        )}
        {payment &&
          (() => {
            const steps = paymentSteps(payment);
            const at = Math.max(1, steps.findIndex((step) => step.current) + 1);
            const label = steps[at - 1]?.label ?? "";
            return (
              <div className="mb-2 flex items-center gap-3 rounded-2xl border border-border bg-card px-3 py-2">
                <div className="min-w-0 flex-1">
                  <p className="flex items-baseline gap-1.5 text-[11px]">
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
          <p
            role="status"
            className="mb-2 rounded-xl border border-border bg-card px-3 py-2 text-sm text-foreground"
          >
            {notice}
          </p>
        )}
        {cameraOpen && (
          <NellaCamera
            onCapture={(file, url) => acceptPhoto(file, url)}
            onClose={() => setCameraOpen(false)}
            onFallback={() => {
              setCameraOpen(false);
              cameraInputRef.current?.click();
            }}
          />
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
        <div className="relative flex items-end gap-2">
          {photoMenu && (
            <div
              role="group"
              aria-label="Add a payment photo"
              className="glass absolute bottom-[calc(100%+0.5rem)] left-1 z-10 w-52 rounded-2xl border border-border p-2 shadow-glow"
              id="photo-options"
            >
              <p className="px-2 py-1 text-xs font-semibold text-muted-foreground">Add a photo</p>
              <Button
                variant="plain"
                size="none"
                type="button"
                className="flex min-h-11 w-full items-center gap-2 rounded-xl px-2 text-left text-sm font-medium hover:bg-accent"
                onClick={() => {
                  setPhotoMenu(false);
                  setPanel("services");
                }}
              >
                <Wallet className="h-4 w-4" />
                Money services
              </Button>
              <Button
                variant="plain"
                size="none"
                type="button"
                onClick={() => {
                  setPhotoMenu(false);
                  cameraInputRef.current?.click();
                }}
                className="flex min-h-11 w-full items-center gap-2 rounded-xl px-2 text-left text-sm font-medium hover:bg-accent"
              >
                <Camera className="h-4 w-4" /> Take a photo
              </Button>
              <Button
                variant="plain"
                size="none"
                type="button"
                onClick={() => {
                  setPhotoMenu(false);
                  galleryInputRef.current?.click();
                }}
                className="flex min-h-11 w-full items-center gap-2 rounded-xl px-2 text-left text-sm font-medium hover:bg-accent"
              >
                <ImagePlus className="h-4 w-4" /> Choose from photos
              </Button>
            </div>
          )}
          <div className="composer-field flex min-w-0 flex-1 items-end rounded-[24px] border border-border bg-card p-1">
            <Button
              variant="plain"
              size="none"
              type="button"
              onClick={() =>
                FEATURES.photoPayments ? setPhotoMenu((open) => !open) : setPanel("services")
              }
              aria-label={FEATURES.photoPayments ? "Add attachment" : "Money services"}
              aria-expanded={FEATURES.photoPayments ? photoMenu : undefined}
              aria-controls={FEATURES.photoPayments ? "photo-options" : undefined}
              title={FEATURES.photoPayments ? "Add attachment" : "Money services"}
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-accent"
            >
              {FEATURES.photoPayments ? (
                <Plus className="h-5 w-5" />
              ) : (
                <LayoutGrid className="h-5 w-5" />
              )}
            </Button>
            <textarea
              ref={inputRef}
              onFocus={() => {
                setPhotoMenu(false);
                if (followsBottom.current) requestAnimationFrame(() => scrollToLatest());
              }}
              disabled={voiceMode === "recording"}
              rows={1}
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (
                  shouldSendOnEnter(
                    { key: e.key, shiftKey: e.shiftKey, isComposing: e.nativeEvent.isComposing },
                    window.matchMedia("(pointer: coarse)").matches,
                  )
                ) {
                  e.preventDefault();
                  send(text);
                }
              }}
              placeholder="Message Nella…"
              aria-label="Message Nella"
              enterKeyHint="enter"
              className="composer-input min-w-0 flex-1 resize-none bg-transparent pl-1 pr-3 text-base text-foreground placeholder:text-muted-foreground outline-none"
            />
          </div>
          {text.trim() ? (
            <Button
              variant="plain"
              size="none"
              type="submit"
              disabled={typing}
              aria-label="Send message"
              onPointerDown={(event) => event.preventDefault()}
              className="mb-1 flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground disabled:opacity-40"
            >
              <ArrowUp className="h-5 w-5" />
            </Button>
          ) : !FEATURES.voiceNotes ? null : (
            <VoiceNoteControl
              mode={voiceMode}
              disabled={typing}
              start={() => void startVoiceRecording()}
              stop={stopVoiceRecording}
              discard={discardVoiceRecording}
            />
          )}
        </div>
      </form>
    </div>
  );
}

function QuickActionTile({
  action,
  onClick,
  disabled = false,
}: {
  action: QuickAction;
  onClick: () => void;
  disabled?: boolean;
}) {
  const Icon = action.icon;

  return (
    <Button
      variant="plain"
      size="none"
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="flex min-h-20 w-full items-center justify-start gap-3 whitespace-normal rounded-xl border border-border bg-card px-3 py-3 text-left text-foreground hover:border-primary/40 hover:bg-accent disabled:opacity-50"
    >
      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-primary/15 text-primary">
        <Icon className="h-5 w-5" />
      </span>
      <span className="min-w-0 text-sm font-semibold">{action.label}</span>
    </Button>
  );
}
