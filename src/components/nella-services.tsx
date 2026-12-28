import { Link } from "@tanstack/react-router";
import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Bell,
  Check,
  CircleHelp,
  Copy,
  FileText,
  Landmark,
  LockKeyhole,
  Pencil,
  ReceiptText,
  ScanFace,
  Share2,
  ShieldCheck,
  Trash2,
  Wallet,
  X,
} from "lucide-react";
import type { PaymentField } from "@/lib/chat-payments";
import {
  lockEnabled,
  lockSupport,
  setLockEnabled,
  verifyDeviceOwner,
  type LockSupport,
} from "@/lib/app-lock";
import { APP_RESUME_EVENT, isNativeShell } from "@/lib/native";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  SheetGrabber,
  useSheetDrag,
} from "@/components/ui/dialog";
import { useBackHandler } from "@/hooks/use-back-handler";
import { shareText } from "@/components/cards/parts";
import { NellaMascot } from "@/components/nella-mascot";
import { ReceiptImage } from "@/components/chat/receipt-image";
import { StatementDownload } from "@/components/statement-download";
import { ReferralsPanel } from "@/components/referrals-panel";
import { RequestsPanel } from "@/components/requests-panel";
import { TopupsPanel } from "@/components/topups-panel";
import { ScheduledPanel, SupportPanel } from "@/components/menu-panels";
import { ReceiptPdfButton } from "@/components/receipt-pdf-button";
import { ReceiptEmailButton } from "@/components/receipt-email-button";
import { ErrorBoundary } from "@/components/error-boundary";
import { BillsMorePanel } from "@/components/bills-more";
import type { ExtraBillApproval } from "@/lib/bills-extra";
import { naira } from "@/lib/chat-store";
import { spending } from "@/lib/api-v2";
import {
  ApiError,
  balance as fetchBalance,
  beneficiaries as fetchBeneficiaries,
  freezeAccount,
  history as fetchHistory,
  receipt as fetchReceipt,
  removeBeneficiary,
  type Beneficiary,
  type PublicUser,
  type ReceiptPreview as ApiReceipt,
  type Transaction,
} from "@/lib/api";
import { SERVICE_LABELS, type AppPanel, type ReceiptPreview } from "@/lib/app-provisions";
import { settingsShortcut } from "@/lib/settings-shortcuts";

const SUPPORT_EMAIL = "support@usenella.com";

const TITLES: Record<AppPanel, string> = {
  ...SERVICE_LABELS,
  services: "What would you like to do?",
  more_bills: "Betting, internet & exam PINs",
  account: "Your Nella account",
  onboarding: "Your account",
  activity: "Activity & receipts",
  notifications: "Notifications",
  beneficiaries: "Your beneficiaries",
  scheduled: "Scheduled payments",
  security: "Security & PIN",
  support: "Help & support",
  insights: "Spending & statements",
  business: "Nella for business",
  referrals: "Referrals & ambassadors",
  crypto: "Crypto",
  requests: "Payment requests",
  topups: "Recurring top-ups",
};
/**
 * The menu shows what is possible; the chat does it all (owner, 27 Dec 2026:
 * "one can just ask nella in chat without even going to menu"). Each screen
 * carries a line to say it in chat instead, and a tap sends it.
 */
export const ASK_NELLA: Partial<Record<AppPanel, string[]>> = {
  activity: ["Receipt for my last transfer", "Show my transactions this week"],
  insights: ["Statement for last month", "Where did my money go this month?"],
  beneficiaries: ["Show my saved recipients"],
  scheduled: ["Show my scheduled payments"],
  referrals: ["My referral code", "Withdraw my referral bonus"],
  account: ["What’s my account number?", "My balance"],
  notifications: ["Turn off insight alerts"],
  security: ["Freeze my account"],
  support: ["Talk to a person"],
};
const FIELD =
  "mt-2 h-12 w-full min-w-0 rounded-lg border border-input bg-card px-3 text-base outline-none focus:border-primary focus:ring-2 focus:ring-ring/20";
type SupportDraft = { category: string; reference: string; details: string };

const errorText = (error: unknown, fallback: string) =>
  error instanceof ApiError ? error.message : fallback;

export function NellaServices({
  panel,
  onChange,
  onBack,
  depth,
  user,
  onAsk,
  onOpenSettings,
  onBillQuoted,
  openFreeze = false,
}: {
  panel: AppPanel | null;
  onChange: (panel: AppPanel | null) => void;
  onBack: () => void;
  depth: number;
  user: PublicUser;
  /** Open Security with "Freeze my account" already showing (from Settings → Emergency). */
  openFreeze?: boolean;
  /** Close the menu and say this to Nella in the chat. */
  onAsk?: (text: string) => void;
  /** Close the menu and open a Settings section (PIN, alerts). */
  onOpenSettings?: (section: "security" | "notifications") => void;
  /** A betting, internet or exam PIN quote is ready: close and open the approval sheet. */
  onBillQuoted?: (approval: ExtraBillApproval) => void;
}) {
  const [support, setSupport] = useState<SupportDraft>({
    category: "Transfer issue",
    reference: "",
    details: "",
  });
  const bodyRef = useRef<HTMLDivElement>(null);
  const drag = useSheetDrag();
  // A "Freeze my account" chip opens the freeze right here (28 Dec 2026).
  const [freezeNow, setFreezeNow] = useState(false);
  useEffect(() => {
    setSupport({ category: "Transfer issue", reference: "", details: "" });
  }, [user.phone]);
  useEffect(() => {
    if (bodyRef.current) bodyRef.current.scrollTop = 0;
    setFreezeNow(false);
  }, [panel]);
  // Chips that are a settings screen open it instead of going to the chat.
  const tapAsk = (t: string) => {
    const shortcut = settingsShortcut(t);
    if (shortcut === "alerts" && onOpenSettings) onOpenSettings("notifications");
    else if (shortcut === "freeze") setFreezeNow(true);
    else onAsk?.(t);
  };
  return (
    <Dialog
      open={panel !== null}
      onOpenChange={(open) => {
        if (!open) onChange(null);
      }}
    >
      <DialogContent
        className="nella-sheet left-0 top-auto flex max-h-[calc(var(--app-height,100dvh)-1rem)] flex-col gap-0 overflow-hidden translate-x-0 translate-y-0 rounded-t-3xl p-0 sm:left-1/2 sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-xl"
        onEscapeKeyDown={(event) => {
          // Back (and Escape) steps back to the view this one was opened
          // from — the profile, or the previous panel — before closing.
          if (depth > 1) {
            event.preventDefault();
            onBack();
          }
        }}
      >
        <SheetGrabber />
        <header
          {...drag}
          className="grid shrink-0 touch-none grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2 border-b border-border px-3 pb-2 pt-1"
        >
          <Button
            variant="ghost"
            size="icon"
            className="h-11 w-11"
            aria-label="Back"
            onClick={() => (depth > 0 ? onBack() : onChange(null))}
          >
            <ArrowLeft />
          </Button>
          <div className="min-w-0">
            <DialogTitle className="break-words text-base leading-snug">
              {panel ? TITLES[panel] : "Nella"}
            </DialogTitle>
            <DialogDescription className="sr-only">Your Nella account</DialogDescription>
          </div>
          <Button
            variant="ghost"
            size="icon"
            className="h-11 w-11"
            aria-label="Close"
            onClick={() => onChange(null)}
          >
            <X />
          </Button>
        </header>
        <div
          ref={bodyRef}
          className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-4"
        >
          <ErrorBoundary
            name={`services_panel:${panel ?? "none"}`}
            resetKey={panel}
            variant="panel"
          >
            {panel && onAsk && ASK_NELLA[panel] ? (
              <div className="mb-4 rounded-2xl bg-primary/5 px-3.5 py-3">
                <p className="text-xs font-semibold text-muted-foreground">
                  Or just ask Nella in the chat:
                </p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {ASK_NELLA[panel]!.map((t) => (
                    <Button
                      key={t}
                      variant="plain"
                      size="none"
                      onClick={() => tapAsk(t)}
                      className="tap-44 h-9 rounded-full border border-primary/30 bg-background px-3 text-xs font-semibold text-primary hover:bg-primary/10"
                    >
                      “{t}”
                    </Button>
                  ))}
                </div>
              </div>
            ) : null}
            <PanelBody
              panel={panel}
              onChange={onChange}
              user={user}
              support={support}
              setSupport={setSupport}
              onOpenSettings={onOpenSettings}
              onBillQuoted={onBillQuoted}
              openFreeze={openFreeze || freezeNow}
            />
          </ErrorBoundary>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function PanelBody({
  panel,
  onChange,
  user,
  support,
  setSupport,
  onOpenSettings,
  onBillQuoted,
  openFreeze,
}: {
  onOpenSettings?: ((section: "security" | "notifications") => void) | undefined;
  onBillQuoted?: ((approval: ExtraBillApproval) => void) | undefined;
  openFreeze: boolean;
  support: SupportDraft;
  setSupport: Dispatch<SetStateAction<SupportDraft>>;
  panel: AppPanel | null;
  onChange: (panel: AppPanel | null) => void;
  user: PublicUser;
}) {
  const { category: supportCategory, reference, details } = support;
  const setSupportCategory = (category: string) =>
    setSupport((previous) => ({ ...previous, category }));
  const setReference = (reference: string) =>
    setSupport((previous) => ({ ...previous, reference }));
  const setDetails = (details: string) => setSupport((previous) => ({ ...previous, details }));
  const [securityStep, setSecurityStep] = useState("");
  useEffect(() => {
    setSecurityStep("");
  }, [user.phone]);
  useEffect(() => {
    if (openFreeze) setSecurityStep("Freeze my account");
  }, [openFreeze]);
  if (panel === null) return null;
  if (panel in SERVICE_LABELS || panel === "services") return null;
  if (panel === "more_bills")
    return <BillsMorePanel phone={user.phone} onQuoted={(a) => onBillQuoted?.(a)} />;
  if (panel === "onboarding")
    return (
      <div className="space-y-5">
        <div className="flex items-center gap-3">
          <NellaMascot small className="h-16 w-16" />
          <div>
            <p className="font-bold">Hi, {(user.fullName ?? "").split(" ")[0] || "there"}.</p>
            <p className="mt-1 text-sm text-muted-foreground">
              {user.onboardingComplete
                ? "Your Nella account is open and ready."
                : "Your account is still being set up. Tell Nella “finish my account” in the chat, or message the team below."}
            </p>
          </div>
        </div>
        <div className="border-l-2 border-primary pl-4">
          <p className="flex items-center gap-2 text-sm font-bold">
            <Check className="h-4 w-4 text-primary" /> Phone &amp; PIN
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            +234 {user.phone.slice(-10)} · your PIN is never shown or sent in chat
          </p>
        </div>
        <div className="border-l-2 border-border pl-4">
          <p className="text-sm font-bold">Identity verification</p>
          <p className="mt-1 text-xs text-muted-foreground">
            {user.onboardingComplete
              ? "Completed — your Nella account is active."
              : "Nella asks for what is still needed (NIN, BVN, address) right in the chat."}
          </p>
        </div>
        <Info
          title="Never share your PIN or OTP"
          text="Nella will never ask for your PIN in chat or on a call. If someone does, stop and contact support."
        />
        <Button className="h-12 w-full" onClick={() => onChange("support")}>
          Message the Nella team
          <ArrowRight />
        </Button>
      </div>
    );
  if (panel === "account") return <AccountPanel user={user} onChange={onChange} />;
  if (panel === "activity")
    return (
      <ActivityPanel
        onReport={(ref) => {
          setSupport((previous) => ({ ...previous, category: "Transfer issue", reference: ref }));
          onChange("support");
        }}
      />
    );
  if (panel === "beneficiaries") return <BeneficiariesPanel onChange={onChange} />;
  if (panel === "notifications")
    return (
      <div className="space-y-4">
        <Empty
          icon={Bell}
          title="Alerts arrive in chat"
          text="Payment confirmations, receipts and alerts come from Nella right here in the chat, with a notification on your phone."
        />
        <div className="divide-y divide-border">
          {[
            "Money received & funding",
            "Transfer sent, failed or reversed",
            "Airtime, data & bill results",
            "Electricity token & receipts",
            "Account & verification updates",
            "Support replies",
          ].map((label) => (
            <div key={label} className="flex items-start gap-3 py-3 text-sm">
              <Bell className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
              <span>{label}</span>
            </div>
          ))}
        </div>
        {onOpenSettings ? (
          <Button
            variant="outline"
            className="h-12 w-full"
            onClick={() => onOpenSettings("notifications")}
          >
            Choose which alerts you get
            <ArrowRight />
          </Button>
        ) : null}
      </div>
    );
  if (panel === "scheduled") return <ScheduledPanel onMakePayment={() => onChange("transfer")} />;
  if (panel === "security")
    return (
      <div className="space-y-4">
        <Info
          title="Keep your PIN private"
          text="Nella never asks for your PIN in chat, by email or on a call. Your PIN is only entered in the secure approval sheet when you pay."
        />
        <AppLockSetting user={user} />
        <div className="divide-y divide-border">
          {onOpenSettings ? (
            <Action
              label="Change or reset your PIN, biometrics"
              onClick={() => onOpenSettings("security")}
            />
          ) : null}
          <Action label="Freeze my account" onClick={() => setSecurityStep("Freeze my account")} />
        </div>
        {securityStep === "Freeze my account" && (
          <FreezeAccount user={user} onHelp={() => onChange("support")} />
        )}
      </div>
    );
  if (panel === "support")
    return <SupportPanel reference={reference} category={supportCategory} email={SUPPORT_EMAIL} />;
  if (panel === "insights") return <InsightsPanel onChange={onChange} />;
  if (panel === "referrals") return <ReferralsPanel />;
  if (panel === "requests") return <RequestsPanel />;
  if (panel === "topups") return <TopupsPanel user={user} />;
  return (
    <div className="space-y-4">
      <Info
        title="Nella for business"
        text="Invoice, collection and bulk-payment tools are arranged with our team rather than from inside this app."
      />
      {[
        "Invoices & payment requests",
        "Payroll & bulk transfers",
        "Collections & reconciliation",
        "Staff roles & approvals",
      ].map((label) => (
        <div
          key={label}
          className="flex items-center justify-between gap-3 border-b border-border py-3"
        >
          <p className="text-sm font-semibold">{label}</p>
          <span className="shrink-0 text-xs text-muted-foreground">Via support</span>
        </div>
      ))}
      <Button className="h-12 w-full" asChild>
        <Link to="/business">
          Open Nella for Business
          <ArrowRight />
        </Link>
      </Button>
    </div>
  );
}

function AccountPanel({
  user,
  onChange,
}: {
  user: PublicUser;
  onChange: (panel: AppPanel | null) => void;
}) {
  const [balanceMinor, setBalanceMinor] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState("");
  useEffect(() => {
    let active = true;
    fetchBalance()
      .then((b) => {
        if (active) setBalanceMinor(b.balanceMinor);
      })
      .catch((e: unknown) => {
        if (active) setError(errorText(e, "Your balance could not be loaded right now."));
      });
    return () => {
      active = false;
    };
  }, [user.phone]);

  const copy = async (label: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(label);
      setTimeout(() => setCopied(""), 2000);
    } catch {
      setCopied("");
    }
  };

  const details = [
    `Account name: ${user.fullName ?? ""}`,
    `Bank: ${user.bankName}`,
    `Account number: ${user.accountNumber ?? ""}`,
  ].join("\n");
  const share = async () => {
    // The system share sheet (native app or Web Share); otherwise copy all three lines.
    const result = await shareText(details, "My Nella account details");
    if (result === "copied") {
      setCopied("all");
      setTimeout(() => setCopied(""), 2000);
    }
  };

  return (
    <div className="space-y-5">
      <div className="border-b border-border py-4">
        <Wallet className="mb-3 h-7 w-7 text-primary" />
        <p className="text-sm text-muted-foreground">Available balance</p>
        <p className="mt-1 break-all text-2xl font-extrabold tabular-nums">
          {balanceMinor === null ? (error ? "Unavailable" : "Loading…") : naira(balanceMinor / 100)}
        </p>
        {error && <p className="mt-1 text-xs text-destructive">{error}</p>}
      </div>
      <p className="text-sm font-semibold">Account details for bank transfers</p>
      <dl className="space-y-3 text-sm">
        {(
          [
            ["Account holder", user.fullName ?? "—"],
            ["Bank", user.bankName],
            ["Account number", user.accountNumber ?? "—"],
          ] as [string, string][]
        ).map(([key, value]) => (
          <div key={key} className="flex items-start justify-between gap-3">
            <dt className="shrink-0 text-muted-foreground">{key}</dt>
            <dd className="flex min-w-0 items-center gap-1 text-right font-semibold">
              <span className="min-w-0 break-all">{value}</span>
              {key === "Account number" && value !== "—" && (
                <Button
                  variant="ghost"
                  size="icon"
                  className="-my-1 h-11 w-11 shrink-0 rounded-full"
                  aria-label={`Copy ${key.toLowerCase()}`}
                  onClick={() => void copy(key, value)}
                >
                  {copied === key ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                </Button>
              )}
            </dd>
          </div>
        ))}
      </dl>
      {user.accountNumber && (
        <Button variant="outline" className="h-12 w-full" onClick={() => void share()}>
          <Share2 />
          {copied === "all" ? "Copied — paste it anywhere" : "Share account details"}
        </Button>
      )}
      <Info
        title="Fund with a bank transfer"
        text="Send money to your account number above from any Nigerian bank. It lands in this Nella wallet and can be spent in chat."
      />
      <Button className="h-12 w-full" onClick={() => onChange("transfer")}>
        Send money
        <ArrowRight />
      </Button>
    </div>
  );
}

function ActivityPanel({ onReport }: { onReport: (reference: string) => void }) {
  const [rows, setRows] = useState<Transaction[] | null>(null);
  const topRef = useRef<HTMLDivElement>(null);
  const [error, setError] = useState("");
  const [receipt, setReceipt] = useState<ApiReceipt | null>(null);
  const [receiptRef, setReceiptRef] = useState("");
  const [receiptError, setReceiptError] = useState("");
  const [loadingRef, setLoadingRef] = useState("");
  // Android back from a receipt returns to the list, like the "All activity" button.
  useBackHandler(receipt !== null, () => setReceipt(null));

  useEffect(() => {
    let active = true;
    fetchHistory(1, 30)
      .then((page) => {
        if (active) setRows(page.transactions);
      })
      .catch((e: unknown) => {
        if (active) setError(errorText(e, "Your activity could not be loaded right now."));
      });
    return () => {
      active = false;
    };
  }, []);

  const reportFrom = (shown: ApiReceipt) => {
    const reference = shown.rows.find(([key]) => key === "Reference")?.[1] ?? "";
    onReport(reference);
  };

  const open = async (reference: string) => {
    setLoadingRef(reference);
    setReceiptError("");
    try {
      setReceipt(await fetchReceipt(reference));
      setReceiptRef(reference);
      requestAnimationFrame(() => topRef.current?.scrollIntoView({ block: "start" }));
    } catch (e: unknown) {
      setReceiptError(errorText(e, "That receipt could not be loaded."));
    } finally {
      setLoadingRef("");
    }
  };

  if (error) return <Empty icon={ReceiptText} title="Activity unavailable" text={error} />;
  if (rows === null) return <RowsSkeleton label="Loading your activity" />;
  if (!rows.length)
    return (
      <Empty
        icon={ReceiptText}
        title="No payments yet"
        text="Anything you send or receive with Nella will show up here with its receipt."
      />
    );

  if (receipt)
    return (
      <div ref={topRef} className="space-y-4">
        <Button
          variant="ghost"
          className="h-11 px-0 text-sm font-semibold"
          onClick={() => setReceipt(null)}
        >
          <ArrowLeft />
          All activity
        </Button>
        {/* The same receipt picture as WhatsApp, with Share; the details
            stand in while it loads or if the picture cannot be made. */}
        <ReceiptImage
          reference={receiptRef || receipt.rows.find(([key]) => key === "Reference")?.[1] || ""}
          fallback={
            <div className="rounded-xl border border-border bg-card p-4">
              <p className="text-xs font-bold text-muted-foreground">RECEIPT</p>
              <p className="mt-1 break-words text-sm font-semibold">{receipt.title}</p>
              <p className="mt-1 text-2xl font-extrabold tabular-nums">{naira(receipt.amount)}</p>
              <dl className="mt-4 space-y-2.5 text-sm">
                {receipt.rows.map(([key, value]) => (
                  <div key={key} className="flex justify-between gap-3">
                    <dt className="shrink-0 text-muted-foreground">{key}</dt>
                    <dd className="min-w-0 break-all text-right font-semibold">{value}</dd>
                  </div>
                ))}
              </dl>
            </div>
          }
        />
        <ReceiptPdfButton
          reference={receiptRef || receipt.rows.find(([key]) => key === "Reference")?.[1] || ""}
        />
        <ReceiptEmailButton
          reference={receiptRef || receipt.rows.find(([key]) => key === "Reference")?.[1] || ""}
        />
        <Button variant="outline" className="h-12 w-full" onClick={() => void reportFrom(receipt)}>
          <CircleHelp />
          Report a problem with this payment
        </Button>
      </div>
    );

  return (
    <div ref={topRef} className="space-y-4">
      {receiptError && <p className="text-sm text-destructive">{receiptError}</p>}
      <div className="divide-y divide-border">
        {rows.map((t) => (
          <Button
            key={t.id}
            variant="plain"
            size="none"
            className="flex min-h-14 w-full items-center justify-between gap-3 rounded-none py-3 text-left"
            onClick={() => void open(t.reference)}
          >
            <span className="min-w-0">
              <span className="block truncate text-sm font-semibold">{t.description}</span>
              <span className="mt-0.5 block text-xs text-muted-foreground">
                {new Date(t.createdAt).toLocaleDateString([], {
                  day: "numeric",
                  month: "short",
                  year: "numeric",
                })}{" "}
                · {t.reference}
              </span>
            </span>
            <span className="shrink-0 text-right">
              <span
                className={`block text-sm font-bold tabular-nums ${t.type === "credit" ? "text-primary" : ""}`}
              >
                {t.type === "credit" ? "+" : "−"}
                {naira(t.amountMinor / 100)}
              </span>
              <span className="text-[11px] text-muted-foreground">
                {loadingRef === t.reference ? "Opening…" : "Receipt"}
              </span>
            </span>
          </Button>
        ))}
      </div>
    </div>
  );
}

function BeneficiariesPanel({ onChange }: { onChange: (panel: AppPanel | null) => void }) {
  const [rows, setRows] = useState<Beneficiary[] | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  // A remove asks once ("Keep / Remove") — one stray tap never deletes a payee.
  const [confirming, setConfirming] = useState("");

  useEffect(() => {
    let active = true;
    fetchBeneficiaries()
      .then((list) => {
        if (active) setRows(list);
      })
      .catch((e: unknown) => {
        if (active) setError(errorText(e, "Your beneficiaries could not be loaded right now."));
      });
    return () => {
      active = false;
    };
  }, []);

  const remove = async (b: Beneficiary) => {
    setBusy(`${b.account}.${b.bank}`);
    setError("");
    try {
      await removeBeneficiary(b.account, b.bank);
      setRows((current) =>
        (current ?? []).filter((x) => !(x.account === b.account && x.bank === b.bank)),
      );
    } catch (e: unknown) {
      setError(errorText(e, "That beneficiary could not be removed."));
    } finally {
      setBusy("");
    }
  };

  if (error && !rows)
    return <Empty icon={Landmark} title="Beneficiaries unavailable" text={error} />;
  if (rows === null) return <RowsSkeleton label="Loading your beneficiaries" />;
  if (!rows.length)
    return (
      <div className="space-y-5">
        <Empty
          icon={Landmark}
          title="No saved beneficiaries"
          text="A recipient is saved automatically after your first payment to them, so their details are here the next time you send."
        />
        <Button className="h-12 w-full" onClick={() => onChange("transfer")}>
          Send money in chat
          <ArrowRight />
        </Button>
      </div>
    );

  return (
    <div className="space-y-4">
      {error && <p className="text-sm text-destructive">{error}</p>}
      <div className="divide-y divide-border">
        {rows.map((b) => (
          <div key={`${b.account}.${b.bank}`} className="flex items-center gap-3 py-3">
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-semibold">{b.name}</span>
              <span className="mt-0.5 block truncate text-xs text-muted-foreground">
                {b.account} · {b.bank}
              </span>
            </span>
            {confirming === `${b.account}.${b.bank}` ? (
              <span className="flex shrink-0 items-center gap-1">
                <Button
                  variant="ghost"
                  className="h-11 rounded-full px-3 text-sm"
                  onClick={() => setConfirming("")}
                >
                  Keep
                </Button>
                <Button
                  variant="destructive"
                  className="h-11 rounded-full px-3 text-sm"
                  disabled={busy === `${b.account}.${b.bank}`}
                  onClick={() => void remove(b)}
                >
                  {busy === `${b.account}.${b.bank}` ? "Removing…" : "Remove"}
                </Button>
              </span>
            ) : (
              <Button
                variant="ghost"
                size="icon"
                className="h-11 w-11 shrink-0 rounded-full text-muted-foreground"
                aria-label={`Remove ${b.name}`}
                onClick={() => setConfirming(`${b.account}.${b.bank}`)}
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            )}
          </div>
        ))}
      </div>
      <Button className="h-12 w-full" onClick={() => onChange("transfer")}>
        Send money in chat
        <ArrowRight />
      </Button>
    </div>
  );
}

function InsightsPanel({ onChange }: { onChange: (panel: AppPanel | null) => void }) {
  // This month's totals, as the chat's spending card counts them; the
  // latest payments only if that cannot be read.
  const [totals, setTotals] = useState<{ inMinor: number; outMinor: number; label: string } | null>(
    null,
  );
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    spending("month")
      .then((card) => {
        if (active)
          setTotals({
            inMinor: card.totalInKobo,
            outMinor: card.totalOutKobo,
            label: card.label || "This month",
          });
      })
      .catch(() =>
        fetchHistory(1, 100).then((page) => {
          if (!active) return;
          const inMinor = page.transactions
            .filter((t) => t.type === "credit")
            .reduce((n, t) => n + Number(t.amountMinor), 0);
          const outMinor = page.transactions
            .filter((t) => t.type === "debit")
            .reduce((n, t) => n + Number(t.amountMinor), 0);
          const n = page.transactions.length;
          setTotals({ inMinor, outMinor, label: `Your last ${n} payment${n === 1 ? "" : "s"}` });
        }),
      )
      .catch((e: unknown) => {
        if (active) setError(errorText(e, "Your spending could not be loaded right now."));
      });
    return () => {
      active = false;
    };
  }, []);

  return (
    <div className="space-y-5">
      <p className="text-sm font-semibold text-muted-foreground">
        {totals ? totals.label : error ? "Money in and out" : "Adding up your money…"}
      </p>
      <dl className="divide-y divide-border text-sm">
        {(
          [
            ["Money in", totals ? naira(totals.inMinor / 100) : "…"],
            ["Money out", totals ? naira(totals.outMinor / 100) : "…"],
          ] as [string, string][]
        ).map(([key, value]) => (
          <div key={key} className="flex justify-between gap-3 py-3">
            <dt className="text-muted-foreground">{key}</dt>
            <dd className="font-semibold tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      {error && <p className="text-sm text-destructive">{error}</p>}
      <StatementDownload kind="account" />
      <StatementDownload kind="card" />
      <Button variant="outline" className="h-12 w-full" onClick={() => onChange("activity")}>
        <ReceiptText />
        View activity &amp; receipts
      </Button>
    </div>
  );
}

/** The emergency stop: lost phone, SIM swap, a payment you did not make. */
function FreezeAccount({ user, onHelp }: { user: PublicUser; onHelp: () => void }) {
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(
    user.status === "FROZEN"
      ? "Your account is frozen, so no money can leave it. Only our support team can unfreeze it, after checking it is you."
      : "",
  );
  const [error, setError] = useState("");
  // Only support can undo it, so a stray tap must not freeze the account.
  const [sure, setSure] = useState(false);
  // It opens below the fold of the half-height sheet: bring it on screen, or
  // the tap on "Freeze my account" looks like it did nothing.
  const boxRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    boxRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [sure]);
  const freeze = async () => {
    setBusy(true);
    setError("");
    try {
      const result = await freezeAccount();
      setDone(result.message);
      // The chat re-reads the account so its banner and payments follow.
      window.dispatchEvent(new Event(APP_RESUME_EVENT));
    } catch (e: unknown) {
      setError(errorText(e, "Your account could not be frozen. Message support right away."));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div ref={boxRef} role="status" className="scroll-mb-4 space-y-3 border-t border-border pt-4">
      <h3 className="font-bold">Freeze my account</h3>
      {done ? (
        <p className="text-sm leading-relaxed text-foreground">{done}</p>
      ) : (
        <>
          <p className="text-sm leading-relaxed text-muted-foreground">
            Lost your phone, or see a payment you did not make? Freezing stops all money leaving
            your account straight away. Money can still come in. To unfreeze, contact support.
          </p>
          {sure ? (
            <div className="space-y-2 rounded-2xl bg-destructive/5 p-3">
              <p className="text-sm font-semibold">
                Freeze it now? Only our support team can unfreeze it.
              </p>
              <Button
                variant="destructive"
                className="h-12 w-full"
                disabled={busy}
                onClick={() => void freeze()}
              >
                <LockKeyhole />
                {busy ? "Freezing…" : "Yes, freeze my account"}
              </Button>
              <Button
                variant="ghost"
                className="h-11 w-full"
                disabled={busy}
                onClick={() => setSure(false)}
              >
                Don’t freeze
              </Button>
            </div>
          ) : (
            <Button variant="destructive" className="h-12 w-full" onClick={() => setSure(true)}>
              <LockKeyhole />
              Freeze my account now
            </Button>
          )}
        </>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <Button variant="outline" className="h-11 w-full" onClick={onHelp}>
        <CircleHelp />
        Message support
      </Button>
    </div>
  );
}

/** The last few payments, so a problem report names the right one. */
function RecentPaymentPicker({
  reference,
  onPick,
}: {
  reference: string;
  onPick: (reference: string) => void;
}) {
  const [rows, setRows] = useState<Transaction[] | null>(null);
  useEffect(() => {
    let active = true;
    fetchHistory(1, 5)
      .then((page) => {
        if (active) setRows(page.transactions);
      })
      .catch(() => {
        if (active) setRows([]);
      });
    return () => {
      active = false;
    };
  }, []);
  if (!rows?.length) return null;
  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-semibold">Which payment is it about?</legend>
      {rows.map((t) => {
        const picked = reference === t.reference;
        return (
          <Button
            key={t.id}
            type="button"
            variant="plain"
            size="none"
            aria-pressed={picked}
            onClick={() => onPick(picked ? "" : t.reference)}
            className={`flex min-h-11 w-full items-center justify-between gap-3 rounded-lg border px-3 py-2 text-left text-sm ${picked ? "border-primary bg-primary/10" : "border-border"}`}
          >
            <span className="min-w-0">
              <span className="block truncate font-semibold">{t.description}</span>
              <span className="block text-xs text-muted-foreground">
                {new Date(t.createdAt).toLocaleDateString([], { day: "numeric", month: "short" })}
              </span>
            </span>
            <span className="shrink-0 font-bold tabular-nums">
              {t.type === "credit" ? "+" : "−"}
              {naira(t.amountMinor / 100)}
            </span>
          </Button>
        );
      })}
    </fieldset>
  );
}

function AppLockSetting({ user }: { user: PublicUser }) {
  const [support, setSupport] = useState<LockSupport | null>(null);
  const [enabled, setEnabled] = useState(() => lockEnabled(user.phone));
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  useEffect(() => {
    let active = true;
    void lockSupport().then((result) => {
      if (active) setSupport(result);
    });
    return () => {
      active = false;
    };
  }, []);
  // The browser build has no app lock: say nothing rather than offer it.
  if (!isNativeShell()) return null;
  const toggle = async () => {
    setBusy(true);
    setMessage("");
    try {
      if (enabled) {
        if (!(await setLockEnabled(user.phone, false))) {
          setMessage("Nella couldn’t save this setting on this phone.");
          return;
        }
        setEnabled(false);
        setMessage("App lock is off. Nella opens without asking for your device unlock.");
        return;
      }
      // Prove it works before relying on it.
      if (!(await verifyDeviceOwner("Turn on app lock for Nella."))) {
        setMessage("App lock was not turned on.");
        return;
      }
      if (!(await setLockEnabled(user.phone, true))) {
        setMessage("Nella couldn’t save this setting on this phone.");
        return;
      }
      setEnabled(true);
      setMessage(
        "App lock is on. Nella asks for your biometrics or screen lock when it opens and after 5 minutes away.",
      );
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="rounded-xl border border-border p-4">
      <div className="flex items-center gap-3">
        <ScanFace className="h-6 w-6 shrink-0 text-primary" />
        <div className="min-w-0">
          <p className="text-sm font-bold">App lock</p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {support === null
              ? "Checking this phone…"
              : support.available
                ? "Ask for your phone’s biometrics or screen lock when Nella opens. Payments still need your Nella PIN, and you can always sign in with your phone number and PIN instead."
                : support.reason}
          </p>
        </div>
      </div>
      {support?.available && (
        <Button
          variant={enabled ? "outline" : "default"}
          className="mt-3 h-11 w-full"
          disabled={busy}
          onClick={() => void toggle()}
        >
          {busy ? "Waiting for your phone…" : enabled ? "Turn off app lock" : "Turn on app lock"}
        </Button>
      )}
      {message && (
        <p role="status" className="mt-3 text-xs leading-relaxed text-muted-foreground">
          {message}
        </p>
      )}
    </div>
  );
}

export function PaymentPreviewCard({
  receipt,
  onEdit,
}: {
  receipt: ReceiptPreview;
  onEdit?: ((field: PaymentField) => void) | undefined;
}) {
  const fieldFor = (key: string): PaymentField =>
    key === "Bank" || key === "Provider"
      ? "provider"
      : key === "Narration"
        ? "narration"
        : key === "Plan / package"
          ? "plan"
          : "destination";
  return (
    <div className="rounded-lg border border-border bg-card p-4">
      <p className="text-xs font-bold text-muted-foreground">PAYMENT BREAKDOWN</p>
      <h3 className="mt-2 text-sm font-semibold">{receipt.title}</h3>
      <div className="mt-1 flex items-center justify-between gap-2">
        <p className="min-w-0 break-all text-2xl font-extrabold">{naira(receipt.amount)}</p>
        {onEdit && (
          <Button
            variant="ghost"
            size="icon"
            aria-label="Edit amount"
            title="Edit amount"
            className="h-11 w-11 shrink-0"
            onClick={() => onEdit("amount")}
          >
            <Pencil className="h-4 w-4" />
          </Button>
        )}
      </div>
      <dl className="mt-3 space-y-2 text-xs">
        {receipt.rows
          .filter(([key]) =>
            [
              "Recipient account",
              "Phone number",
              "Meter number",
              "Smartcard number",
              "Bank",
              "Provider",
              "Narration",
              "Plan / package",
              "Account name",
            ].includes(key),
          )
          .map(([key, value]) => (
            <div key={key} className="flex items-center justify-between gap-3">
              <dt className="text-muted-foreground">{key}</dt>
              <dd className="flex min-w-0 items-center gap-1 text-right font-semibold">
                <span className="min-w-0 break-all">{value}</span>
                {onEdit && key !== "Account name" && (
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-11 w-11 shrink-0"
                    aria-label={`Edit ${key.toLowerCase()}`}
                    title={`Edit ${key.toLowerCase()}`}
                    onClick={() => onEdit(fieldFor(key))}
                  >
                    <Pencil className="h-4 w-4" />
                  </Button>
                )}
              </dd>
            </div>
          ))}
      </dl>
      <p className="mt-3 text-xs text-muted-foreground">
        {onEdit
          ? "Not sent · No money has moved."
          : // An older breakdown sits above "Paid" or "Cancelled": it is never the result.
            "Breakdown before approval · not a receipt."}
      </p>
    </div>
  );
}
function Action({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <Button
      variant="ghost"
      className="h-12 w-full justify-between rounded-none px-0"
      onClick={onClick}
    >
      {label}
      <ArrowRight />
    </Button>
  );
}
function Info({ title, text }: { title: string; text: string }) {
  return (
    <div className="border-l-2 border-primary bg-secondary/50 px-3 py-3">
      <p className="flex items-center gap-2 text-xs font-bold">
        <ShieldCheck className="h-4 w-4 shrink-0 text-primary" />
        {title}
      </p>
      <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">{text}</p>
    </div>
  );
}
/** Placeholder rows while a list loads, instead of a line of text. */
function RowsSkeleton({ label }: { label: string }) {
  return (
    <div role="status" aria-label={label} className="divide-y divide-border">
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className="flex items-center justify-between gap-3 py-4">
          <span className="flex-1 space-y-2">
            <span className="block h-3.5 w-2/3 animate-pulse rounded-full bg-muted" />
            <span className="block h-3 w-1/3 animate-pulse rounded-full bg-muted" />
          </span>
          <span className="h-3.5 w-16 animate-pulse rounded-full bg-muted" />
        </div>
      ))}
    </div>
  );
}
function Empty({ icon: Icon, title, text }: { icon: typeof Bell; title: string; text: string }) {
  return (
    <div className="py-6 text-center">
      <Icon className="mx-auto mb-3 h-8 w-8 text-primary" />
      <h3 className="font-bold">{title}</h3>
      <p className="mx-auto mt-2 max-w-xs text-sm leading-relaxed text-muted-foreground">{text}</p>
    </div>
  );
}
