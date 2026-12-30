import { Suspense, lazy, useEffect, useRef, useState, type ReactNode } from "react";
import {
  Bell,
  Bitcoin,
  CalendarClock,
  Gauge,
  Gift,
  HandCoins,
  Repeat,
  ChevronRight,
  CircleHelp,
  History,
  Languages,
  LogOut,
  Mail,
  Moon,
  ReceiptText,
  RotateCcw,
  ScrollText,
  Shield,
  Smartphone,
  Sun,
  Store,
  UsersRound,
  Wallet,
  X,
  type LucideIcon,
} from "lucide-react";
import { useNavigate } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { SheetSkeleton } from "@/components/chat/sheet-skeleton";
import { useBackHandler } from "@/hooks/use-back-handler";
import { storedLang } from "@/lib/converse";
import { LANGUAGES } from "@/lib/phrases";
import { ErrorBoundary } from "@/components/error-boundary";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import type { PublicUser } from "@/lib/api";
import type { AppPanel } from "@/lib/app-provisions";
import { formatPhone } from "@/lib/mobile-ux";
import { useTheme } from "@/lib/theme";
import type { SettingsSection } from "@/components/settings/settings-sheet";
import { EmailBadge } from "@/components/settings/email-flow";
import { maskEmail, useEmailState } from "@/lib/customer-email";
import { cryptoOfferedNow, knownCryptoOffer } from "@/lib/crypto-api";
import { clearLimits, levelName, myLimits, nairaLimit } from "@/lib/limits";

// "Limits" opens the upgrade screen; its code is fetched when the profile
// opens (below), so the first tap does not wait for it.
const loadUpgrade = () => import("@/components/upgrade-sheet");
const UpgradeSheet = lazy(() => loadUpgrade().then((m) => ({ default: m.UpgradeSheet })));

/** "Basic · ₦30,000" / "Standard · ₦100,000" / "Full": the level in customers' words. */
export function limitHint(perTransferKobo: number | null): string {
  return perTransferKobo === null
    ? levelName(null)
    : `${levelName(perTransferKobo)} · ${nairaLimit(perTransferKobo)}`;
}

/** Only when the server says crypto is open to this customer (asked once per account). */
function useCryptoOpen(phone: string): boolean {
  const [open, setOpen] = useState(() => knownCryptoOffer() === true);
  useEffect(() => {
    let live = true;
    void cryptoOfferedNow().then((v) => {
      if (live) setOpen(v);
    });
    return () => {
      live = false;
    };
  }, [phone]);
  return open;
}

/** The profile sheet behind the header avatar: account views, theme, clear chat, log out. */
export function ProfileSheet({
  menu,
  setMenu,
  profileFull,
  setProfileFull,
  user,
  onOpen,
  confirmClear,
  setConfirmClear,
  onClearChat,
  confirmLogout,
  setConfirmLogout,
  loggingOut,
  onLogout,
  onSettings,
  accounts,
  onLimits,
  onPrivacy,
}: {
  menu: boolean;
  setMenu: (open: boolean) => void;
  profileFull: boolean;
  setProfileFull: (full: boolean | ((full: boolean) => boolean)) => void;
  user: PublicUser;
  onOpen: (panel: AppPanel) => void;
  confirmClear: boolean;
  setConfirmClear: (confirm: boolean) => void;
  onClearChat: () => void;
  confirmLogout: boolean;
  setConfirmLogout: (confirm: boolean) => void;
  loggingOut: boolean;
  onLogout: () => void;
  /** Open a settings section (security, alerts, language, email). */
  onSettings: (section: SettingsSection) => void;
  /** The account switcher: Personal and the businesses, one tap apart. */
  accounts?: ReactNode;
  /**
   * Open the "Raise my limit" screen. Optional: without it the sheet opens
   * the upgrade screen itself, over the profile.
   */
  onLimits?: () => void;
  /**
   * Open Privacy & terms so that back returns to this profile
   * (app-profile-email-9). Optional: without it the row just navigates.
   */
  onPrivacy?: () => void;
}) {
  const theme = useTheme();
  const [raising, setRaising] = useState(false);
  // Bumped when the upgrade screen closes, so the Limits row reads the level again.
  const [limitsSeen, setLimitsSeen] = useState(0);
  const openLimits = onLimits ?? (() => setRaising(true));
  const cryptoOpen = useCryptoOpen(user.phone);
  const navigate = useNavigate();
  const language = LANGUAGES.find((l) => l.code === storedLang(user.phone))?.label;

  // The sheets a row opens are separate chunks: fetch them once the profile
  // is up and idle, so Security, Alerts and Limits open on the first tap.
  useEffect(() => {
    if (!menu) return;
    const id = window.setTimeout(() => {
      void loadUpgrade().catch(() => undefined);
      void import("@/components/settings/settings-sheet").catch(() => undefined);
    }, 400);
    return () => window.clearTimeout(id);
  }, [menu]);

  // "Log out" is the last row: its confirmation opened below the screen edge,
  // so it looked as if nothing had happened. Bring the buttons into view.
  const logoutConfirm = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (confirmLogout) logoutConfirm.current?.scrollIntoView?.({ block: "end" });
  }, [confirmLogout]);
  // Android back with a confirmation open closes the confirmation, not the whole profile.
  useBackHandler(menu && confirmLogout && !loggingOut, () => setConfirmLogout(false));
  useBackHandler(menu && confirmClear, () => setConfirmClear(false));
  const dragStart = useRef<number | null>(null);
  const draggedProfile = useRef(false);
  // Pull the sheet down from its content, like a native sheet: only while the
  // list is scrolled to the top, so scrolling the list is never hijacked.
  const pull = useRef<{ y: number; dy: number; sheet: HTMLElement } | null>(null);
  const followFinger = (sheet: HTMLElement, dy: number) => {
    sheet.style.transition = "none";
    sheet.style.translate = dy > 0 ? `0 ${dy}px` : "";
  };
  const releaseSheet = (sheet: HTMLElement, dy: number) => {
    sheet.style.transition = "translate 200ms cubic-bezier(0.2, 0.8, 0.2, 1)";
    sheet.style.translate = "";
    window.setTimeout(() => {
      sheet.style.transition = "";
    }, 220);
    if (dy <= 70) return;
    if (profileFull) setProfileFull(false);
    else setMenu(false);
  };
  return (
    <Dialog open={menu} onOpenChange={setMenu}>
      <DialogContent
        showCloseButton={false}
        className={`nella-profile ${profileFull ? "nella-profile-expanded" : ""} bottom-0 left-0 top-auto flex max-h-[calc(var(--app-height,100dvh)-1rem)] flex-col gap-0 overflow-hidden translate-x-0 translate-y-0 rounded-t-2xl p-0 transition-[height] duration-300 motion-reduce:transition-none sm:bottom-auto sm:left-1/2 sm:top-1/2 sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-xl`}
      >
        <Button
          variant="ghost"
          size="none"
          aria-label={profileFull ? "Show less" : "Show more"}
          aria-expanded={profileFull}
          className="flex h-11 w-full shrink-0 cursor-grab touch-none items-center justify-center rounded-none bg-background sm:hidden"
          onClick={() => {
            if (!draggedProfile.current) setProfileFull((f) => !f);
            draggedProfile.current = false;
          }}
          onPointerDown={(event) => {
            dragStart.current = event.clientY;
            draggedProfile.current = false;
            event.currentTarget.setPointerCapture(event.pointerId);
          }}
          onPointerMove={(event) => {
            if (dragStart.current === null) return;
            const dy = event.clientY - dragStart.current;
            if (Math.abs(dy) > 8) draggedProfile.current = true;
            const sheet = event.currentTarget.closest<HTMLElement>("[role=dialog]");
            if (sheet) followFinger(sheet, Math.max(0, dy));
          }}
          onPointerCancel={(event) => {
            dragStart.current = null;
            draggedProfile.current = true;
            const sheet = event.currentTarget.closest<HTMLElement>("[role=dialog]");
            if (sheet) releaseSheet(sheet, 0);
          }}
          onPointerUp={(event) => {
            const start = dragStart.current;
            dragStart.current = null;
            if (start === null) return;
            const dy = event.clientY - start;
            const sheet = event.currentTarget.closest<HTMLElement>("[role=dialog]");
            if (sheet) releaseSheet(sheet, 0);
            if (dy < -30) setProfileFull(true);
            else if (dy > 40) {
              if (profileFull) setProfileFull(false);
              else setMenu(false);
            }
          }}
        >
          <span className="h-1.5 w-10 rounded-full bg-muted-foreground/40" />
        </Button>
        <ErrorBoundary
          name="profile_sheet"
          resetKey={menu}
          variant="panel"
          className="mx-6 mb-[max(1.5rem,env(safe-area-inset-bottom))] w-auto"
          title="Couldn’t show your profile."
        >
          <div
            onScroll={(event) => {
              if (!profileFull && event.currentTarget.scrollTop > 24) setProfileFull(true);
            }}
            onTouchStart={(event) => {
              const sheet = event.currentTarget.closest<HTMLElement>("[role=dialog]");
              pull.current =
                sheet && event.touches.length === 1 && event.currentTarget.scrollTop <= 0
                  ? { y: event.touches[0]?.clientY ?? 0, dy: 0, sheet }
                  : null;
            }}
            onTouchMove={(event) => {
              const p = pull.current;
              if (!p) return;
              const dy = (event.touches[0]?.clientY ?? p.y) - p.y;
              // Moving up, or the list scrolled after all: it is a scroll, not a pull.
              if (dy < 0 || event.currentTarget.scrollTop > 0) {
                pull.current = null;
                followFinger(p.sheet, 0);
                return;
              }
              p.dy = dy;
              followFinger(p.sheet, dy);
            }}
            onTouchEnd={() => {
              const p = pull.current;
              pull.current = null;
              if (p) releaseSheet(p.sheet, p.dy);
            }}
            onTouchCancel={() => {
              const p = pull.current;
              pull.current = null;
              if (p) releaseSheet(p.sheet, 0);
            }}
            className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-none px-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:pt-6"
          >
            <div className="sticky top-0 z-10 -mx-6 flex items-start justify-between gap-3 bg-background px-6 pb-2 pt-1 shadow-[0_-12px_0_0_var(--background)]">
              <div className="min-w-0">
                <DialogTitle>Your profile</DialogTitle>
                <DialogDescription className="mt-1.5">
                  Your Nella account and app settings.
                </DialogDescription>
              </div>
              <Button
                variant="ghost"
                size="icon"
                className="-mr-3 -mt-2 h-11 w-11 shrink-0 rounded-full text-muted-foreground"
                aria-label="Close"
                onClick={() => setMenu(false)}
              >
                <X className="size-5!" />
              </Button>
            </div>
            <div className="flex items-start justify-between">
              <div>
                <p className="break-all font-bold">{user.fullName ?? "Nella account"}</p>
                <p className="text-xs text-muted-foreground">+234 {formatPhone(user.phone)}</p>
              </div>
            </div>
            {accounts ? (
              <section aria-label="Switch account" className="space-y-2">
                <h3 className="px-1 text-xs font-bold uppercase tracking-wide text-muted-foreground">
                  Switch account
                </h3>
                {accounts}
              </section>
            ) : null}
            <ConfirmEmailPrompt phone={user.phone} onConfirm={() => onSettings("email")} />
            <div className="my-3 h-px bg-border" />
            <div className="mb-2 flex min-h-11 flex-wrap items-center justify-between gap-x-3 gap-y-1">
              <span className="text-sm font-semibold" id="appearance-label">
                Appearance
              </span>
              <div
                role="radiogroup"
                aria-labelledby="appearance-label"
                className="flex rounded-full border border-border p-0.5"
              >
                {(
                  [
                    ["light", "Light", Sun],
                    ["dark", "Dark", Moon],
                    ["system", "Phone", Smartphone],
                  ] as const
                ).map(([value, label, Icon]) => (
                  <Button
                    key={value}
                    type="button"
                    variant="plain"
                    size="none"
                    role="radio"
                    aria-checked={theme.choice === value}
                    onClick={() => theme.setChoice(value)}
                    className={`flex h-11 items-center gap-1 rounded-full px-3 text-xs font-semibold ${theme.choice === value ? "bg-primary text-primary-foreground" : "text-muted-foreground"}`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    {label}
                  </Button>
                ))}
              </div>
            </div>
            {/* Grouped (28 Dec 2026): Money, Payments, Security, App — then Help and Log out last. */}
            <MenuGroup title="Money">
              <ProfileAction
                icon={Wallet}
                label="Account & funding"
                onClick={() => onOpen("account")}
              />
              {!user.onboardingComplete && (
                <ProfileAction
                  icon={Shield}
                  label="Complete account setup"
                  onClick={() => onOpen("onboarding")}
                />
              )}
              <LimitsAction phone={user.phone} refresh={limitsSeen} onClick={openLimits} />
              <ProfileAction
                icon={History}
                label="Activity & receipts"
                onClick={() => onOpen("activity")}
              />
              <ProfileAction
                icon={ReceiptText}
                label="Spending & statements"
                onClick={() => onOpen("insights")}
              />
              {cryptoOpen && (
                <ProfileAction
                  icon={Bitcoin}
                  label="Crypto · buy, sell & send"
                  onClick={() => onOpen("crypto")}
                />
              )}
            </MenuGroup>
            <MenuGroup title="Payments">
              <ProfileAction
                icon={UsersRound}
                label="Beneficiaries"
                onClick={() => onOpen("beneficiaries")}
              />
              {/* Two screens, kept side by side: everything that pays on a schedule. */}
              <ProfileAction
                icon={CalendarClock}
                label="Scheduled payments"
                onClick={() => onOpen("scheduled")}
              />
              <ProfileAction
                icon={Repeat}
                label="Recurring top-ups"
                onClick={() => onOpen("topups")}
              />
              <ProfileAction
                icon={HandCoins}
                label="Payment requests"
                onClick={() => onOpen("requests")}
              />
            </MenuGroup>
            <MenuGroup title="Security">
              <ProfileAction
                icon={Shield}
                label="Security, PIN & app lock"
                onClick={() => onSettings("security")}
              />
            </MenuGroup>
            <MenuGroup title="App">
              <ProfileAction
                icon={Bell}
                label="Alerts & notifications"
                onClick={() => onSettings("notifications")}
              />
              <ProfileAction
                icon={Languages}
                label="Language"
                onClick={() => onSettings("language")}
                hint={
                  language ? (
                    <span className="shrink-0 text-xs font-semibold text-muted-foreground">
                      {language}
                    </span>
                  ) : undefined
                }
              />
              <EmailAction onClick={() => onSettings("email")} />
              {accounts ? null : (
                <ProfileAction
                  icon={Store}
                  label="Nella for Business"
                  onClick={() => onOpen("business")}
                />
              )}
              <ProfileAction
                icon={Gift}
                label="Referrals & ambassadors"
                onClick={() => onOpen("referrals")}
              />
              {confirmClear ? (
                <div className="bg-muted p-3">
                  <p className="text-sm font-semibold">Clear this chat?</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    This removes the conversation saved on this phone.
                  </p>
                  <div className="mt-2 flex gap-2">
                    <Button
                      variant="plain"
                      size="none"
                      onClick={() => setConfirmClear(false)}
                      className="h-11 flex-1 rounded-lg border border-border text-sm font-semibold"
                    >
                      Keep chat
                    </Button>
                    <Button
                      variant="plain"
                      size="none"
                      onClick={onClearChat}
                      className="h-11 flex-1 rounded-lg bg-destructive text-sm font-semibold text-destructive-foreground"
                    >
                      Clear chat
                    </Button>
                  </div>
                </div>
              ) : (
                <ProfileAction
                  icon={RotateCcw}
                  label="Clear chat"
                  onClick={() => setConfirmClear(true)}
                />
              )}
            </MenuGroup>
            <div className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card">
              {/* The only way to read these once signed in (the log-in footer has the same links). */}
              <ProfileAction
                icon={ScrollText}
                label="Privacy & terms"
                onClick={() => {
                  if (onPrivacy) onPrivacy();
                  else void navigate({ to: "/privacy" });
                }}
              />
              <ProfileAction
                icon={CircleHelp}
                label="Help & support"
                onClick={() => onOpen("support")}
              />
              {!confirmLogout ? (
                <ProfileAction
                  icon={LogOut}
                  label="Log out"
                  onClick={() => setConfirmLogout(true)}
                />
              ) : (
                <div ref={logoutConfirm} className="bg-muted p-3">
                  <p className="text-sm font-semibold">Log out of Nella?</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Your chat stays on this phone. Log back in with your phone number and PIN to
                    pick up where you left off.
                  </p>
                  <div className="mt-2 flex gap-2">
                    <Button
                      variant="outline"
                      className="h-11 flex-1"
                      onClick={() => setConfirmLogout(false)}
                    >
                      Stay
                    </Button>
                    <Button
                      variant="destructive"
                      className="h-11 flex-1"
                      disabled={loggingOut}
                      onClick={onLogout}
                    >
                      Log out
                    </Button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </ErrorBoundary>
        {raising && (
          <Suspense fallback={<SheetSkeleton label="Opening Raise my limit" />}>
            <UpgradeSheet
              onSupport={() => {
                setRaising(false);
                onOpen("support");
              }}
              onClose={() => {
                setRaising(false);
                // A request may have been sent: read the level again.
                clearLimits();
                setLimitsSeen((n) => n + 1);
              }}
            />
          </Suspense>
        )}
      </DialogContent>
    </Dialog>
  );
}

const promptKey = (phone: string) => `nella.emailPrompt.${phone.replace(/\D/g, "").slice(-10)}`;

/** Has this account's confirm-your-email prompt been seen on this phone? */
export function emailPromptSeen(phone: string): boolean {
  try {
    return window.localStorage.getItem(promptKey(phone)) === "1";
  } catch {
    return false;
  }
}

function markEmailPromptSeen(phone: string): void {
  try {
    window.localStorage.setItem(promptKey(phone), "1");
  } catch {
    /* storage refused: it may show once more, nothing else */
  }
}

/**
 * One time, in the app only (app-profile-email-7): an email on file that was
 * never confirmed gets a card at the top of the profile. Tapping it opens the
 * Email step; either answer retires it. No WhatsApp or email is sent for it.
 */
export function ConfirmEmailPrompt({ phone, onConfirm }: { phone: string; onConfirm: () => void }) {
  const email = useEmailState();
  const [seen, setSeen] = useState(() => emailPromptSeen(phone));
  if (seen || !email.available || !email.email || email.verified) return null;
  const retire = () => {
    markEmailPromptSeen(phone);
    setSeen(true);
  };
  return (
    <section
      aria-label="Confirm your email"
      className="flex items-start gap-3 rounded-2xl border border-primary/25 bg-primary/10 p-3"
    >
      <Mail aria-hidden className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold text-foreground">
          Confirm {maskEmail(email.email)} to get your monthly wrap
        </p>
        <div className="mt-1 flex gap-2">
          <Button
            size="none"
            className="h-11 px-4 text-sm font-semibold"
            onClick={() => {
              retire();
              onConfirm();
            }}
          >
            Confirm email
          </Button>
          <Button
            variant="ghost"
            size="none"
            className="h-11 px-3 text-sm text-muted-foreground"
            onClick={retire}
          >
            Not now
          </Button>
        </div>
      </div>
    </section>
  );
}

/** "Email" with its state at a glance: Verified, Not verified, or Add email. */
function EmailAction({ onClick }: { onClick: () => void }) {
  const email = useEmailState();
  if (!email.available) return null;
  return (
    <ProfileAction
      icon={Mail}
      label="Email"
      onClick={onClick}
      hint={
        email.email ? (
          <EmailBadge verified={email.verified} />
        ) : (
          <span className="shrink-0 text-xs font-semibold text-primary">Add email</span>
        )
      }
    />
  );
}

/** A titled block of the menu: Money, Payments, Security, App. */
function MenuGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="space-y-1.5">
      <h3 className="px-1 text-xs font-bold uppercase tracking-wide text-muted-foreground">
        {title}
      </h3>
      <div className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card">
        {children}
      </div>
    </section>
  );
}

/**
 * "Limits" with the customer's level beside it (Basic ₦30,000 / Standard
 * ₦100,000 / Full), named from the server's per-transfer limit. Opens the
 * upgrade screen. While the level loads (or cannot be read) the row still works.
 */
function LimitsAction({
  phone,
  refresh,
  onClick,
}: {
  phone: string;
  refresh: number;
  onClick: () => void;
}) {
  const [hint, setHint] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void myLimits(phone)
      .then((card) => {
        if (live) setHint(limitHint(card.perTransferKobo));
      })
      .catch(() => {
        if (live) setHint(null);
      });
    return () => {
      live = false;
    };
  }, [phone, refresh]);
  return (
    <ProfileAction
      icon={Gauge}
      label="Limits"
      onClick={onClick}
      hint={
        hint ? (
          <span className="shrink-0 text-xs font-semibold tabular-nums text-muted-foreground">
            {hint}
          </span>
        ) : undefined
      }
    />
  );
}

function ProfileAction({
  icon: Icon,
  label,
  onClick,
  hint,
}: {
  icon: LucideIcon;
  label: string;
  onClick: () => void;
  hint?: ReactNode;
}) {
  return (
    <Button
      variant="plain"
      size="none"
      onClick={onClick}
      // `active:` is the pressed state: the row answers the finger at once,
      // before the screen it opens has mounted.
      className="flex min-h-12 w-full items-center justify-start gap-3 rounded-none px-3 py-2 text-left text-[15px] text-foreground transition-colors duration-75 hover:bg-accent active:bg-accent"
    >
      <Icon className="h-[18px] w-[18px] shrink-0 text-muted-foreground" />
      <span className="min-w-0 flex-1">{label}</span>
      {hint}
      <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground/70" />
    </Button>
  );
}
