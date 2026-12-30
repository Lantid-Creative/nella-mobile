import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import {
  Building2,
  ChevronDown,
  CircleHelp,
  KeyRound,
  Link2,
  LogOut,
  MessageCircle,
  Plus,
  ShieldCheck,
  UserRound,
  X,
} from "lucide-react";
import { ApiError, hasPersonalAccount, type PublicUser } from "@/lib/api";
import {
  lastSide,
  rememberSide,
  seatTrusted,
  takeNoPersonalNotice,
  type SwitcherEntry,
} from "@/lib/account-side";
import {
  cachedBusinessHome,
  closeBusiness,
  forgetBusinessHome,
  loadBusinessHome,
  onBusinessHome,
  openBusiness,
  openedBusiness,
  openedBusinessNow,
  sendBusinessCode,
  takeBusinessIntent,
  verifyBusinessCode,
  type BizHome,
  type BizSeat,
  type OpenBusiness,
} from "@/lib/business-api";
import { logout } from "@/lib/logout";
import { useBackHandler } from "@/hooks/use-back-handler";
import { rememberAccount } from "@/lib/remembered-account";
import { SUPPORT_EMAIL } from "@/lib/store-links";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle, SheetGrabber } from "@/components/ui/dialog";
import {
  AccountList,
  AccountSwitcherSheet,
  AddNumberForm,
  type SwitcherView,
} from "@/components/account-switcher";
import { OpenPersonalFlow } from "@/components/open-personal-flow";
import { SupportPanel } from "@/components/menu-panels";
import { BusinessSecuritySettings } from "@/components/settings/settings-sheet";
import {
  BizButton,
  BizCard,
  BizError,
  BizField,
  BizLoading,
  BizScreen,
  errorWords,
  inputClass,
} from "./business-ui";
import { BusinessApply } from "./business-apply";
import { ActivationCard } from "./business-activate";
import { BusinessWorkspace, type BizPage } from "./business-workspace";

/** The seat may be opened on this phone now. */
const usable = (home: BizHome, id: string): boolean => {
  const seat = home.seats.find((s) => s.businessId === id);
  return !!seat && seatTrusted(seat, home);
};

/**
 * The owner number of an open business that is linked into this login (an
 * Owner seat on another number), or null (audit 2, app-business-2): its
 * payments wait for that number's PIN, so the app does not say "approve it here".
 */
export function linkedOwnerPhone(home: BizHome | null, open: OpenBusiness): string | null {
  const seat = home?.seats.find((s) => s.businessId === open.business.id);
  return seat?.linked && seat.role === "Owner" && seat.phone ? seat.phone : null;
}

/**
 * Which door the login gets: its business (after a WhatsApp code once on this
 * phone), a choice of businesses (its own number's and linked numbers'), or
 * the application. The business used last opens at once; going to the
 * personal side keeps it open, so coming back is instant.
 */
export function BusinessGate({
  user,
  onPersonal,
  onUserChange,
  onLoggedOut,
}: {
  user: PublicUser;
  onPersonal: () => void;
  /** The account changed (a personal account was opened or linked). */
  onUserChange: (user: PublicUser) => void;
  onLoggedOut: () => void;
}) {
  const personal = hasPersonalAccount(user);
  const wanted = useRef<string | null>(lastSide(user.phone)?.businessId ?? null);
  const intent = useRef(takeBusinessIntent());
  const [home, setHome] = useState<BizHome | null>(() => cachedBusinessHome(user.phone));
  const [open, setOpen] = useState<OpenBusiness | null>(() => {
    // Back from the personal side: the business open before is still open.
    const now = openedBusinessNow();
    return now && (!wanted.current || wanted.current === now.business.id) ? now : null;
  });
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [applying, setApplying] = useState(intent.current === "apply");
  // Opening a personal account: from the switcher (then the personal side), or
  // from the business bank account (then back to it, to finish opening).
  const [openingPersonal, setOpeningPersonal] = useState<false | "personal" | "bank">(false);
  const [resumePage, setResumePage] = useState<BizPage | null>(
    intent.current === "agent" ? "agent" : null,
  );
  // "Your business application" (in review): where it stands.
  const [statusView, setStatusView] = useState(intent.current === "status");
  const [codeFor, setCodeFor] = useState<BizSeat | null>(null);
  const [switcher, setSwitcher] = useState<SwitcherView | null>(null);
  const [panel, setPanel] = useState<"security" | "support" | null>(null);
  const [notice, setNotice] = useState(() => takeNoPersonalNotice());
  const tried = useRef(false);

  useEffect(() => onBusinessHome(setHome), []);
  // Android back steps out of the application status and a code step first.
  useBackHandler(statusView, () => setStatusView(false));
  useBackHandler(!!codeFor && (home?.seats.length ?? 0) > 1, () => setCodeFor(null));

  const load = useCallback(async () => {
    setError(null);
    try {
      const [h, saved] = await Promise.all([loadBusinessHome(), openedBusiness()]);
      setHome(h);
      setOpen((cur) => {
        const candidate = cur ?? saved;
        if (!candidate) return null;
        // A seat that went (staff removed, suspended, number unlinked) closes it.
        if (!usable(h, candidate.business.id)) {
          void closeBusiness();
          return null;
        }
        if (!cur && wanted.current && wanted.current !== candidate.business.id) return null;
        return candidate;
      });
    } catch (e) {
      setError(errorWords(e));
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  // The workspace on screen is the side to reopen next launch.
  const openId = open?.business.id;
  useEffect(() => {
    if (openId) rememberSide(user.phone, "business", openId);
  }, [openId, user.phone]);

  const enter = useCallback(
    async (businessId: string) => {
      setBusyId(businessId);
      setError(null);
      try {
        const next = await openBusiness(businessId);
        setCodeFor(null);
        setOpen(next);
        setSwitcher(null);
      } catch (e) {
        if (e instanceof ApiError && e.code === "code_needed") {
          const seat = home?.seats.find((s) => s.businessId === businessId) ?? null;
          setSwitcher(null);
          setOpen(null);
          setCodeFor(seat ?? { businessId, name: "Your business", role: "Owner" });
        } else setError(errorWords(e));
      } finally {
        setBusyId(null);
      }
    },
    [home],
  );

  // The business used last, or the only one: open it without a tap.
  useEffect(() => {
    if (!home || open || tried.current || applying || codeFor || statusView) return;
    tried.current = true;
    const target =
      home.seats.find((s) => s.businessId === wanted.current) ??
      (home.seats.length === 1 ? home.seats[0] : undefined);
    if (!target) return;
    if (seatTrusted(target, home)) void enter(target.businessId);
    else setCodeFor(target);
  }, [home, open, applying, codeFor, statusView, enter]);

  const pick = (e: SwitcherEntry) => {
    switch (e.kind) {
      case "personal":
        setSwitcher(null);
        onPersonal();
        return;
      case "business":
        if (e.active) {
          setSwitcher(null);
          return;
        }
        wanted.current = e.businessId;
        setResumePage(null);
        if (e.needsCode) {
          setSwitcher(null);
          setOpen(null);
          setCodeFor(home?.seats.find((s) => s.businessId === e.businessId) ?? null);
        } else void enter(e.businessId);
        return;
      case "apply":
        setSwitcher(null);
        if (e.inReview) setStatusView(true);
        else setApplying(true);
        return;
      case "open-personal":
        setSwitcher(null);
        setOpeningPersonal("personal");
        return;
      case "add-number":
        setSwitcher({ view: "add" });
        return;
      case "link-personal":
        setSwitcher({ view: "link-personal" });
        return;
      case "business-home":
        void load();
        return;
    }
  };

  const linkedPersonal = (next: PublicUser) => {
    // The personal number's session replaced the business-only one: its
    // businesses (this number's among them, now linked) reload.
    const keep = open?.business.id ?? wanted.current;
    setSwitcher(null);
    const national = next.phone.replace(/^234/, "0");
    if (/^0\d{10}$/.test(national)) rememberAccount(national, next.fullName, false);
    rememberSide(next.phone, "business", keep);
    wanted.current = keep;
    forgetBusinessHome();
    void closeBusiness();
    setOpen(null);
    setHome(null);
    setNotice(null);
    tried.current = false;
    onUserChange(next);
    void load();
  };

  const [loggingOut, setLoggingOut] = useState(false);
  const signOut = () => {
    if (loggingOut) return;
    setLoggingOut(true);
    void logout().finally(() => {
      setLoggingOut(false);
      onLoggedOut();
    });
  };

  // A business-only sign-in's own settings live on the business side.
  const businessOnlyActions = (close: () => void): ReactNode =>
    personal ? null : (
      <BusinessOnlyActions
        loggingOut={loggingOut}
        onSecurity={() => {
          close();
          setPanel("security");
        }}
        onSupport={() => {
          close();
          setPanel("support");
        }}
        onLogout={signOut}
      />
    );

  const current = { side: "business" as const, businessId: open?.business.id ?? null };
  const sheets = (
    <>
      <AccountSwitcherSheet
        open={switcher !== null}
        onOpenChange={(o) => !o && setSwitcher(null)}
        user={user}
        current={current}
        initialView={switcher ?? { view: "list" }}
        busyId={busyId}
        onPick={pick}
        onLinkedPersonal={linkedPersonal}
        footer={businessOnlyActions(() => setSwitcher(null))}
      />
      <Dialog open={panel !== null} onOpenChange={(o) => !o && setPanel(null)}>
        <DialogContent
          showCloseButton={false}
          className="nella-sheet left-0 top-auto flex max-h-[calc(var(--app-height,100dvh)-1rem)] flex-col gap-0 overflow-hidden translate-x-0 translate-y-0 rounded-t-3xl p-0 sm:left-1/2 sm:max-w-md sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-2xl"
        >
          <SheetGrabber />
          <div className="flex shrink-0 items-center gap-2 px-5 pb-3 pt-1 sm:pt-5">
            <DialogTitle className="min-w-0 flex-1 text-lg font-extrabold">
              {panel === "security" ? "Security & PIN" : "Help & support"}
            </DialogTitle>
            <Button
              variant="ghost"
              size="icon"
              className="-mr-2 h-11 w-11 shrink-0 rounded-full text-muted-foreground"
              aria-label="Close"
              onClick={() => setPanel(null)}
            >
              <X className="size-5!" />
            </Button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
            {panel === "security" ? <BusinessSecuritySettings /> : null}
            {panel === "support" ? (
              <SupportPanel category="Something else" email={SUPPORT_EMAIL} />
            ) : null}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );

  if (openingPersonal) {
    const forBank = openingPersonal === "bank";
    return (
      <OpenPersonalFlow
        thenBank={forBank}
        onCancel={() => {
          setOpeningPersonal(false);
          if (forBank) setResumePage("bank");
        }}
        onDone={(next) => {
          onUserChange(next);
          setOpeningPersonal(false);
          if (forBank) {
            // Back to the business bank account, now that there is a personal one.
            setResumePage("bank");
            return;
          }
          rememberSide(next.phone, "personal");
          onPersonal();
        }}
      />
    );
  }

  // A business our team set up for this number: "Is this your business?"
  const activationCard = home?.activation ? (
    <ActivationCard
      key={home.activation.businessId}
      activation={home.activation}
      trusted={home.trusted}
      renderCode={(done) => <CodeStep onDone={done} />}
      onOpen={(id) => {
        setStatusView(false);
        wanted.current = id;
        void load().then(() => enter(id));
      }}
      onReload={() => void load()}
    />
  ) : null;

  if (applying && home) {
    return (
      <BusinessApply
        home={home}
        onBack={() => {
          setApplying(false);
          void load();
        }}
      />
    );
  }

  if (statusView && home) {
    return (
      <BizScreen
        title="Your business application"
        onBack={() => setStatusView(false)}
        backLabel="Back"
      >
        <NoBusiness
          home={home}
          activation={activationCard}
          onApply={() => (setStatusView(false), setApplying(true))}
        />
      </BizScreen>
    );
  }

  if (open) {
    return (
      <>
        <BusinessWorkspace
          key={open.business.id}
          open={open}
          linkedOwner={linkedOwnerPhone(home, open)}
          onSwitcher={(view) => setSwitcher(view ?? { view: "list" })}
          onPersonal={personal ? onPersonal : undefined}
          initialPage={resumePage}
          onOpenPersonal={personal ? undefined : () => setOpeningPersonal("bank")}
          onSignedOut={() => {
            setOpen(null);
            tried.current = true;
            void load();
          }}
          menuExtra={businessOnlyActions}
        />
        {sheets}
      </>
    );
  }

  const others = (home?.seats.length ?? 0) > 1;
  return (
    <BizScreen
      title="Nella for Business"
      {...(personal ? { onBack: onPersonal } : {})}
      backLabel="Back to personal"
      center={
        <button
          type="button"
          onClick={() => setSwitcher({ view: "list" })}
          className="mx-auto flex min-h-11 min-w-0 max-w-full items-center gap-1 rounded-full px-3 hover:bg-accent"
          aria-label="Nella for Business. Switch account"
        >
          <span className="truncate text-base font-bold">Nella for Business</span>
          <ChevronDown aria-hidden className="size-4 shrink-0 text-muted-foreground" />
        </button>
      }
    >
      {notice ? (
        <NoPersonalNotice
          text={notice}
          onOpen={() => {
            setNotice(null);
            setOpeningPersonal("personal");
          }}
          onLink={() => {
            setNotice(null);
            setSwitcher({ view: "link-personal" });
          }}
        />
      ) : null}
      {!home ? (
        error ? (
          <div className="space-y-3">
            <BizError text={error} />
            <BizButton onClick={() => void load()}>Try again</BizButton>
          </div>
        ) : (
          <BizLoading />
        )
      ) : codeFor ? (
        <div className="space-y-3">
          {codeFor.linked && codeFor.phone ? (
            <>
              <p className="break-words text-lg font-bold">Open {codeFor.name} on this phone</p>
              <AddNumberForm
                fixedPhone={codeFor.phone}
                onDone={() => {
                  const id = codeFor.businessId;
                  void load().then(() => enter(id));
                }}
              />
            </>
          ) : (
            <CodeStep
              onDone={() => {
                const id = codeFor.businessId;
                void load().then(() => enter(id));
              }}
            />
          )}
          {others ? (
            <BizButton variant="ghost" onClick={() => setCodeFor(null)}>
              Choose another business
            </BizButton>
          ) : null}
        </div>
      ) : home.seats.length ? (
        <div className="space-y-3">
          {activationCard}
          <p className="text-sm text-muted-foreground">Choose a business to open.</p>
          <AccountList
            user={user}
            home={home}
            current={{ side: "business", businessId: null }}
            busyId={busyId}
            onPick={(e) => {
              if (e.kind === "add-number") setSwitcher({ view: "add" });
              else if (e.kind === "link-personal") setSwitcher({ view: "link-personal" });
              else pick(e);
            }}
          />
          <BizError text={error} />
        </div>
      ) : (
        <>
          <NoBusiness home={home} activation={activationCard} onApply={() => setApplying(true)} />
          <BizButton
            variant="outline"
            className="mt-3"
            onClick={() => setSwitcher({ view: "add" })}
          >
            <Plus />
            My business is on another number
          </BizButton>
          {!personal ? (
            <div className="mt-3 space-y-2">
              <BizButton variant="outline" onClick={() => setOpeningPersonal("personal")}>
                <UserRound />
                Open a personal account
              </BizButton>
              <BizButton variant="ghost" onClick={() => setSwitcher({ view: "link-personal" })}>
                <Link2 />
                Link my personal account
              </BizButton>
            </div>
          ) : null}
        </>
      )}
      {!personal ? <div className="mt-6">{businessOnlyActions(() => undefined)}</div> : null}
      {sheets}
    </BizScreen>
  );
}

/** Security, help and log out for a business-only sign-in. */
function BusinessOnlyActions({
  loggingOut,
  onSecurity,
  onSupport,
  onLogout,
}: {
  loggingOut: boolean;
  onSecurity: () => void;
  onSupport: () => void;
  onLogout: () => void;
}) {
  const [confirm, setConfirm] = useState(false);
  return (
    <div className="space-y-2">
      <div className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card">
        <ActionRow icon={KeyRound} label="Security & PIN" onClick={onSecurity} />
        <ActionRow icon={CircleHelp} label="Help & support" onClick={onSupport} />
        <ActionRow icon={LogOut} label="Log out" onClick={() => setConfirm(true)} />
      </div>
      {confirm ? (
        <div className="rounded-xl bg-muted p-3">
          <p className="text-sm font-semibold">Log out of Nella?</p>
          <p className="mt-1 text-xs text-muted-foreground">
            Log back in with your phone number and PIN. This phone will ask for a WhatsApp code once
            before it opens your business again.
          </p>
          <div className="mt-2 flex gap-2">
            <Button variant="outline" className="h-11 flex-1" onClick={() => setConfirm(false)}>
              Stay
            </Button>
            <Button
              variant="destructive"
              className="h-11 flex-1"
              disabled={loggingOut}
              onClick={onLogout}
            >
              {loggingOut ? "Logging out…" : "Log out"}
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function ActionRow({
  icon: Icon,
  label,
  onClick,
}: {
  icon: typeof KeyRound;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex min-h-12 w-full items-center gap-3 px-3 text-left text-[15px] hover:bg-accent"
    >
      <Icon className="h-[18px] w-[18px] shrink-0 text-muted-foreground" />
      <span className="min-w-0 flex-1">{label}</span>
    </button>
  );
}

/** A personal-banking screen was asked for on a business-only sign-in. */
function NoPersonalNotice({
  text,
  onOpen,
  onLink,
}: {
  text: string;
  onOpen: () => void;
  onLink: () => void;
}) {
  return (
    <BizCard className="mb-4 space-y-3 border-primary/30 bg-primary/5">
      <div className="flex gap-3">
        <UserRound className="mt-0.5 size-5 shrink-0 text-primary" />
        <p className="text-sm leading-relaxed">{text}</p>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <BizButton className="h-11" onClick={onOpen}>
          Open one
        </BizButton>
        <BizButton className="h-11" variant="outline" onClick={onLink}>
          Link mine
        </BizButton>
      </div>
    </BizCard>
  );
}

/** The first time on this phone: a WhatsApp code proves the number, as on the website. */
function CodeStep({ onDone }: { onDone: () => void }) {
  const [sent, setSent] = useState(false);
  const [resent, setResent] = useState(false);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const send = async () => {
    setBusy(true);
    setError(null);
    try {
      await sendBusinessCode();
      setResent(sent);
      setSent(true);
      setCode("");
    } catch (e) {
      setError(errorWords(e));
    } finally {
      setBusy(false);
    }
  };
  const verify = async () => {
    setBusy(true);
    setError(null);
    try {
      await verifyBusinessCode(code.trim());
      onDone();
    } catch (e) {
      setError(errorWords(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="space-y-4">
      <BizCard className="flex gap-3">
        <ShieldCheck className="mt-0.5 size-5 shrink-0 text-primary" />
        <div>
          <p className="font-semibold">Confirm it’s you, once on this phone</p>
          <p className="mt-1 text-sm text-muted-foreground">
            We send a 6-digit code to your WhatsApp. After that, this phone opens your business
            without a code.
          </p>
        </div>
      </BizCard>
      {sent ? (
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            void verify();
          }}
        >
          <p role="status" className="text-sm text-muted-foreground">
            {resent
              ? "A new code is on its way. Use the newest one."
              : "Code sent. Open WhatsApp, then type the code here."}
          </p>
          <BizField label="Code from WhatsApp" hint="It expires in 10 minutes.">
            <input
              className={`${inputClass} text-center font-mono text-xl tracking-[0.4em]`}
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
              autoFocus
            />
          </BizField>
          <BizError text={error} />
          <BizButton type="submit" busy={busy} disabled={code.length !== 6}>
            Confirm
          </BizButton>
          <BizButton type="button" variant="ghost" onClick={() => void send()} disabled={busy}>
            Send a new code
          </BizButton>
        </form>
      ) : (
        <>
          <BizError text={error} />
          <BizButton busy={busy} onClick={() => void send()}>
            <MessageCircle />
            Send the code to my WhatsApp
          </BizButton>
        </>
      )}
    </div>
  );
}

const STATUS_WORDS: Record<string, string> = {
  PENDING_KYB:
    "With our team for review. We usually decide within one working day and tell you here in the app.",
  AWAITING_OWNER: "Your business is ready. Confirm it’s yours here in the app to switch it on.",
  SUSPENDED:
    "This business is suspended. Message our team from Help & support in your Nella menu and we will help.",
};

/** No business on this number yet: the application, or where it stands. */
function NoBusiness({
  home,
  activation,
  onApply,
}: {
  home: BizHome;
  /** "Is this your business?" for a business our team set up for this number. */
  activation?: ReactNode;
  onApply: () => void;
}) {
  const a = home.application;
  const status = a?.status && a.status !== "DRAFT" && a.status !== "REJECTED" ? a.status : null;
  if (activation) return <div className="space-y-4">{activation}</div>;
  return (
    <div className="space-y-4">
      <BizCard className="space-y-2">
        <Building2 className="size-6 text-primary" />
        <p className="text-lg font-bold">Run your business on Nella</p>
        <ul className="space-y-1.5 text-sm text-muted-foreground">
          <li>• A business bank account, invoices and payouts</li>
          <li>• The Nella sales agent answering customers on your own WhatsApp number</li>
          <li>• Orders, point of sale, bookings and an online shop</li>
        </ul>
      </BizCard>
      {status ? (
        <BizCard>
          <p className="font-semibold">{a?.name || "Your business"}</p>
          <p className="mt-1 text-sm text-muted-foreground">
            {home.notice || STATUS_WORDS[status] || "Your application is being handled."}
          </p>
        </BizCard>
      ) : home.canApply || a ? (
        <>
          {a?.status === "REJECTED" && a.note ? (
            <BizCard>
              <p className="font-semibold">Last time our team said</p>
              <p className="mt-1 text-sm text-muted-foreground">{a.note}</p>
            </BizCard>
          ) : null}
          <BizButton onClick={onApply}>
            {a?.status === "DRAFT"
              ? "Continue your application"
              : a?.status === "REJECTED"
                ? "Fix and apply again"
                : "Apply for a business"}
          </BizButton>
          <p className="text-center text-xs text-muted-foreground">
            About 5 minutes. Have your CAC certificate ready. Our team checks every application.
          </p>
        </>
      ) : (
        <BizCard>
          <p className="font-semibold">Opening soon</p>
          <p className="mt-1 text-sm text-muted-foreground">
            Business applications are not open to every number yet. We will tell you here in the app
            as soon as you can apply.
          </p>
        </BizCard>
      )}
    </div>
  );
}
