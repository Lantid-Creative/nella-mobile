// The account switcher (owner, 27 Dec 2026): Personal and every business this
// login can open, one tap apart; "Add a business on another number" for a
// business on a different number; "Apply for a business" for a personal-only
// customer; and, for a business-only sign-in, the two ways to a personal
// account. Shown inline at the top of the profile sheet and as a sheet from
// the business header.
import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useBackHandler } from "@/hooks/use-back-handler";
import {
  ArrowLeft,
  Building2,
  Check,
  ChevronRight,
  Link2,
  Loader2,
  Plus,
  RotateCw,
  Store,
  Trash2,
  UserRound,
  X,
  type LucideIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  SheetGrabber,
} from "@/components/ui/dialog";
import { DigitBoxes, PhoneField } from "@/components/auth-fields";
import type { PublicUser } from "@/lib/api";
import { hasPersonalAccount } from "@/lib/api";
import { switcherEntries, type SideName, type SwitcherEntry } from "@/lib/account-side";
import {
  businessHomeFresh,
  cachedBusinessHome,
  loadBusinessHome,
  onBusinessHome,
  sendLinkCode,
  unlinkNumber,
  verifyLinkCode,
  type BizHome,
  type BizLink,
} from "@/lib/business-api";
import {
  linkNumberProblem,
  linkPersonalAccount,
  linkPersonalProblem,
  type LinkStep,
} from "@/lib/business-signin";
import { formatPhone, normalizePhone } from "@/lib/mobile-ux";
import { countdownWords } from "@/lib/business-setup";
import { OTP_LENGTH, RESEND_AFTER_SEC } from "@/lib/signup";
import { cn } from "@/lib/utils";

/** "+234 803 123 4567" for any stored shape. */
export function phoneShown(phone: string | null | undefined): string {
  const f = formatPhone(String(phone ?? ""));
  return f ? `+234 ${f}` : "";
}

/**
 * The business home for this login: the cached one at once, a fresh one in
 * the background while `active` (at most every 30 s), shared by every screen.
 */
export function useBusinessHome(phone: string | null | undefined, active: boolean) {
  const [home, setHome] = useState<BizHome | null>(() => cachedBusinessHome(phone));
  const [failed, setFailed] = useState(false);
  useEffect(() => onBusinessHome(setHome), []);
  useEffect(() => {
    setHome(cachedBusinessHome(phone));
  }, [phone]);
  const reload = useCallback(() => {
    setFailed(false);
    return loadBusinessHome()
      .then((h) => h)
      .catch(() => {
        setFailed(true);
        return null;
      });
  }, []);
  useEffect(() => {
    if (!active || !phone || businessHomeFresh(phone, 30_000)) return;
    void reload();
  }, [active, phone, reload]);
  return { home, failed, reload };
}

// ---------------------------------------------------------------- the list --

function Row({
  icon: Icon,
  title,
  subtitle,
  active,
  badge,
  tone = "default",
  onClick,
  disabled,
}: {
  icon: LucideIcon;
  title: string;
  subtitle?: string | undefined;
  active?: boolean;
  badge?: string | undefined;
  tone?: "default" | "primary";
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-current={active ? "true" : undefined}
      className={cn(
        "flex min-h-[60px] w-full items-center gap-3 px-3 py-2 text-left transition-colors hover:bg-accent disabled:opacity-60",
        active && "bg-primary/[0.06]",
      )}
    >
      <span
        className={cn(
          "flex h-10 w-10 shrink-0 items-center justify-center rounded-full",
          active || tone === "primary"
            ? "bg-primary text-primary-foreground"
            : "bg-primary/10 text-primary",
        )}
      >
        <Icon className="h-[18px] w-[18px]" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="line-clamp-2 break-words text-[15px] font-semibold leading-snug text-foreground">
          {title}
        </span>
        {subtitle ? (
          <span className="line-clamp-2 break-words text-xs text-muted-foreground">{subtitle}</span>
        ) : null}
      </span>
      {badge ? (
        <span className="shrink-0 rounded-full bg-amber-500/15 px-2 py-0.5 text-xs font-bold text-amber-700 dark:text-amber-300">
          {badge}
        </span>
      ) : null}
      {active ? (
        <Check aria-label="Open now" className="h-5 w-5 shrink-0 text-primary" />
      ) : (
        <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground/70" />
      )}
    </button>
  );
}

export function AccountList({
  user,
  home,
  current,
  failed,
  busyId,
  onPick,
}: {
  user: PublicUser;
  home: BizHome | null;
  current: { side: SideName; businessId?: string | null };
  failed?: boolean;
  /** A business being opened: its row shows it. */
  busyId?: string | null;
  onPick: (entry: SwitcherEntry) => void;
}) {
  // Still loading: a "looking" row; could not load: one door to the business side.
  const loading = !home && !failed;
  const entries = switcherEntries({ hasPersonal: hasPersonalAccount(user), home, current }).filter(
    (e) => !(loading && e.kind === "business-home"),
  );
  const accounts: SwitcherEntry[] = entries.filter(
    (e) => e.kind === "personal" || e.kind === "business" || e.kind === "business-home",
  );
  const more = entries.filter((e) => !accounts.includes(e));
  return (
    <div className="space-y-3">
      {accounts.length || loading ? (
        <div className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card">
          {accounts.map((e) => (
            <EntryRow key={entryKey(e)} entry={e} user={user} busyId={busyId} onPick={onPick} />
          ))}
          {loading ? (
            <div className="flex min-h-[60px] items-center gap-3 px-3 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" /> Looking for your businesses…
            </div>
          ) : null}
        </div>
      ) : null}
      {more.length ? (
        <div className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card">
          {more.map((e) => (
            <EntryRow key={entryKey(e)} entry={e} user={user} busyId={busyId} onPick={onPick} />
          ))}
        </div>
      ) : null}
    </div>
  );
}

function entryKey(e: SwitcherEntry): string {
  return e.kind === "business" ? `b-${e.businessId}` : e.kind;
}

function EntryRow({
  entry: e,
  user,
  busyId,
  onPick,
}: {
  entry: SwitcherEntry;
  user: PublicUser;
  busyId?: string | null | undefined;
  onPick: (entry: SwitcherEntry) => void;
}) {
  const pick = () => onPick(e);
  switch (e.kind) {
    case "personal":
      return (
        <Row
          icon={UserRound}
          title="Personal"
          subtitle={[user.fullName, phoneShown(user.phone)].filter(Boolean).join(" · ")}
          active={e.active}
          onClick={pick}
        />
      );
    case "business":
      return (
        <Row
          icon={busyId === e.businessId ? Loader2 : Store}
          title={e.name}
          subtitle={[e.role, e.linkedPhone ? `on ··${e.linkedPhone.slice(-4)}` : null]
            .filter(Boolean)
            .join(" · ")}
          active={e.active}
          badge={e.needsCode && !e.active ? "Needs a code" : undefined}
          onClick={pick}
          disabled={!!busyId}
        />
      );
    case "business-home":
      return (
        <Row
          icon={Store}
          title="Nella for Business"
          subtitle="Open your business, or apply for one"
          onClick={pick}
        />
      );
    case "add-number":
      return (
        <Row
          icon={Plus}
          title="Add a business on another number"
          subtitle="We send a WhatsApp code to that number"
          onClick={pick}
        />
      );
    case "apply":
      return (
        <Row
          icon={Building2}
          title={e.label}
          subtitle={
            e.activate
              ? "Confirm it’s yours"
              : e.inReview
                ? "See where it stands"
                : "A business account in about 5 minutes"
          }
          onClick={pick}
        />
      );
    case "open-personal":
      return (
        <Row
          icon={UserRound}
          tone="primary"
          title="Open a personal account"
          subtitle="Send money, pay bills and save — NIN, BVN and address"
          onClick={pick}
        />
      );
    case "link-personal":
      return (
        <Row
          icon={Link2}
          title="Link my personal account"
          subtitle="I already have Nella on another number"
          onClick={pick}
        />
      );
  }
}

// --------------------------------------------------------------- the sheet --

export type SwitcherView =
  | { view: "list" }
  | { view: "add"; phone?: string | undefined }
  | { view: "link-personal" }
  | { view: "numbers" };

export function AccountSwitcherSheet({
  open,
  onOpenChange,
  user,
  current,
  initialView = { view: "list" },
  busyId,
  onPick,
  onLinkedPersonal,
  footer,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  user: PublicUser;
  current: { side: SideName; businessId?: string | null };
  initialView?: SwitcherView;
  busyId?: string | null;
  /** A row was tapped (add-number, link-personal and numbers are handled here). */
  onPick: (entry: SwitcherEntry) => void;
  /** "Link my personal account" worked: the session is the personal number's now. */
  onLinkedPersonal: (user: PublicUser) => void;
  /** Extra actions under the list (a business-only sign-in's settings and log out). */
  footer?: ReactNode;
}) {
  const [view, setView] = useState<SwitcherView>(initialView);
  useEffect(() => {
    if (open) setView(initialView);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  // Hardware back inside a sub-view returns to the list, not out of the sheet.
  useBackHandler(open && view.view !== "list", () => setView({ view: "list" }));
  const { home, failed, reload } = useBusinessHome(user.phone, open);

  const title =
    view.view === "add"
      ? view.phone
        ? "Confirm this number"
        : "Add a business number"
      : view.view === "link-personal"
        ? "Link my personal account"
        : view.view === "numbers"
          ? "Business numbers"
          : "Switch account";
  const description =
    view.view === "add"
      ? "Its businesses join this sign-in, one tap away."
      : view.view === "link-personal"
        ? "Sign in with the number and PIN of your personal Nella account. Your business moves in with it."
        : view.view === "numbers"
          ? "Numbers whose businesses you can open from this sign-in."
          : hasPersonalAccount(user)
            ? "Your personal account and your businesses, one tap apart."
            : "Your businesses, and a personal account when you want one.";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton={false}
        className="nella-sheet left-0 top-auto flex max-h-[calc(var(--app-height,100dvh)-1rem)] flex-col gap-0 overflow-hidden translate-x-0 translate-y-0 rounded-t-3xl p-0 sm:left-1/2 sm:max-w-md sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-2xl"
      >
        <SheetGrabber />
        <div className="flex shrink-0 items-start gap-2 px-5 pb-3 pt-1 sm:pt-5">
          {view.view !== "list" ? (
            <Button
              variant="ghost"
              size="icon"
              className="-ml-2 h-11 w-11 shrink-0 rounded-full"
              aria-label="Back"
              onClick={() => setView({ view: "list" })}
            >
              <ArrowLeft />
            </Button>
          ) : null}
          <div className="min-w-0 flex-1 pt-2">
            <DialogTitle className="text-lg font-extrabold">{title}</DialogTitle>
            <DialogDescription className="mt-1 text-sm leading-relaxed">
              {description}
            </DialogDescription>
          </div>
          <Button
            variant="ghost"
            size="icon"
            className="-mr-2 h-11 w-11 shrink-0 rounded-full text-muted-foreground"
            aria-label="Close"
            onClick={() => onOpenChange(false)}
          >
            <X className="size-5!" />
          </Button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
          {view.view === "list" ? (
            <div className="space-y-3">
              <AccountList
                user={user}
                home={home}
                current={current}
                failed={failed}
                busyId={busyId ?? null}
                onPick={(e) => {
                  if (e.kind === "add-number") setView({ view: "add" });
                  else if (e.kind === "link-personal") setView({ view: "link-personal" });
                  else onPick(e);
                }}
              />
              {failed && !home ? (
                <button
                  type="button"
                  onClick={() => void reload()}
                  className="flex h-11 w-full items-center justify-center gap-1.5 rounded-xl text-sm font-semibold text-primary"
                >
                  <RotateCw className="h-4 w-4" /> Couldn’t load your businesses. Try again
                </button>
              ) : null}
              {home?.links.length ? (
                <button
                  type="button"
                  onClick={() => setView({ view: "numbers" })}
                  className="flex h-11 w-full items-center justify-center rounded-xl text-sm font-semibold text-muted-foreground"
                >
                  Manage business numbers ({home.links.length})
                </button>
              ) : null}
              {footer}
            </div>
          ) : view.view === "add" ? (
            <AddNumberForm
              fixedPhone={view.phone}
              onDone={() => {
                void reload();
                setView({ view: "list" });
              }}
            />
          ) : view.view === "link-personal" ? (
            <LinkPersonalForm onDone={onLinkedPersonal} />
          ) : (
            <LinkedNumbers
              links={home?.links ?? []}
              onAdd={() => setView({ view: "add" })}
              onChanged={() => void reload()}
            />
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

// ------------------------------------------------ add a business number --

const ERROR_BOX =
  "step-enter rounded-2xl bg-destructive/10 p-3 text-sm leading-relaxed text-destructive";

/**
 * A business on another number: that number gets the business WhatsApp code
 * and its businesses join this sign-in. With `fixedPhone`, the number is
 * already linked and this phone only needs to confirm it once.
 */
export function AddNumberForm({
  fixedPhone,
  onDone,
}: {
  fixedPhone?: string | undefined;
  onDone: (link: BizLink | null) => void;
}) {
  const [step, setStep] = useState<LinkStep>("phone");
  const [phone, setPhone] = useState(() => (fixedPhone ? formatPhone(fixedPhone) : ""));
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [badPhone, setBadPhone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [resendAt, setResendAt] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (step !== "code") return;
    const id = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(id);
  }, [step]);
  // A wrong code: focus returns to the boxes once they are enabled again.
  const codeRef = useRef<HTMLInputElement>(null);
  const wasBusy = useRef(false);
  useEffect(() => {
    if (wasBusy.current && !busy && step === "code") codeRef.current?.focus();
    wasBusy.current = busy;
  }, [busy, step]);
  const resendIn = Math.max(0, Math.ceil((resendAt - now) / 1000));
  const number = normalizePhone(phone);

  const fail = (err: unknown) => {
    const p = linkNumberProblem(err);
    if (p.step) setStep(fixedPhone && p.step === "phone" ? "phone" : p.step);
    setBadPhone(p.step === "phone" && !fixedPhone);
    setCode("");
    setError(p.message);
  };
  const send = async () => {
    if (!number) {
      setBadPhone(true);
      setError("Enter the business's phone number, e.g. 803 123 4567.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await sendLinkCode(number);
      setResendAt(Date.now() + RESEND_AFTER_SEC * 1000);
      setNow(Date.now());
      setCode("");
      setStep("code");
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };
  const verify = async (value: string) => {
    if (busy || !number) return;
    setBusy(true);
    setError("");
    try {
      onDone(await verifyLinkCode(number, value));
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };

  if (step === "phone")
    return (
      <form
        className="space-y-4"
        noValidate
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          void send();
        }}
      >
        {fixedPhone ? (
          <p className="rounded-2xl bg-muted px-4 py-3 text-sm leading-relaxed">
            This phone hasn’t opened the businesses on{" "}
            <span className="font-bold tabular-nums">{phoneShown(fixedPhone)}</span> yet. We’ll send
            a 6-digit code to that number on WhatsApp — once, on this phone.
          </p>
        ) : (
          <>
            <div className="space-y-2">
              <span className="block text-sm font-semibold">The business’s phone number</span>
              <PhoneField
                value={phone}
                autoFocus
                invalid={Boolean(error) && badPhone}
                onChange={(v) => {
                  setPhone(v);
                  setError("");
                  setBadPhone(false);
                }}
              />
            </div>
            <p className="text-xs leading-relaxed text-muted-foreground">
              The number the business is on with Nella (you’re its owner or on its team). The code
              goes to that number’s WhatsApp.
            </p>
          </>
        )}
        {error ? (
          <p role="alert" className={ERROR_BOX}>
            {error}
          </p>
        ) : null}
        <Button
          type="submit"
          disabled={busy || !number}
          className="h-13 w-full rounded-2xl text-base font-bold"
        >
          {busy ? <Loader2 className="animate-spin" /> : null}
          {busy ? "Sending…" : "Send the code"}
        </Button>
      </form>
    );
  return (
    <form
      className="space-y-4"
      noValidate
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        if (code.length === OTP_LENGTH) void verify(code);
      }}
    >
      <p className="text-sm leading-relaxed text-muted-foreground">
        Enter the 6-digit code we sent to{" "}
        <span className="font-bold tabular-nums text-foreground">{phoneShown(number)}</span> on
        WhatsApp. It expires in 10 minutes.
      </p>
      <DigitBoxes
        label="6-digit code"
        length={OTP_LENGTH}
        value={code}
        autoComplete="one-time-code"
        disabled={busy}
        inputRef={codeRef}
        invalid={Boolean(error) && !code}
        onChange={(v) => {
          setCode(v);
          setError("");
          if (v.length === OTP_LENGTH) void verify(v);
        }}
      />
      {error ? (
        <p role="alert" className={ERROR_BOX}>
          {error}
        </p>
      ) : null}
      <div className="flex items-center justify-between gap-2 text-sm">
        {fixedPhone ? (
          <span />
        ) : (
          <button
            type="button"
            className="flex h-11 items-center font-semibold text-muted-foreground"
            disabled={busy}
            onClick={() => {
              setError("");
              setStep("phone");
            }}
          >
            Wrong number?
          </button>
        )}
        {resendIn > 0 ? (
          <span className="tabular-nums text-muted-foreground" aria-live="polite">
            Send again in {countdownWords(resendIn)}
          </span>
        ) : (
          <button
            type="button"
            className="flex h-11 items-center gap-1.5 font-bold text-primary"
            disabled={busy}
            onClick={() => void send()}
          >
            <RotateCw className="h-4 w-4" /> Send the code again
          </button>
        )}
      </div>
      <Button
        type="submit"
        disabled={busy || code.length !== OTP_LENGTH}
        className="h-13 w-full rounded-2xl text-base font-bold"
      >
        {busy ? <Loader2 className="animate-spin" /> : null}
        {busy ? "Checking…" : "Confirm"}
      </Button>
    </form>
  );
}

// ----------------------------------------------- link my personal account --

/** A business-only sign-in joins the personal Nella account on another number. */
export function LinkPersonalForm({ onDone }: { onDone: (user: PublicUser) => void }) {
  const [phone, setPhone] = useState("");
  const [pin, setPin] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const number = normalizePhone(phone);
  const submit = async (value = pin) => {
    if (busy) return;
    if (!number) {
      setError("Enter the phone number of your personal Nella account, e.g. 803 123 4567.");
      return;
    }
    if (!/^\d{4}$/.test(value)) {
      setError("Enter the 4-digit PIN of that account.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const user = await linkPersonalAccount(number, value);
      setPin("");
      onDone(user);
    } catch (err) {
      setPin("");
      setError(linkPersonalProblem(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <form
      className="space-y-4"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <div className="space-y-2">
        <span className="block text-sm font-semibold">Phone number of your personal account</span>
        <PhoneField
          value={phone}
          autoFocus
          onChange={(v) => {
            setPhone(v);
            setError("");
          }}
        />
      </div>
      <div className="space-y-2">
        <span className="block text-sm font-semibold">Its PIN</span>
        <DigitBoxes
          label="4-digit PIN of that account"
          length={4}
          secret
          autoFocus={false}
          autoComplete="current-password"
          disabled={busy}
          invalid={Boolean(error) && !pin}
          value={pin}
          onChange={(v) => {
            // No auto-submit: linking changes how this person signs in, so it
            // waits for the button under the note that says so.
            setPin(v);
            setError("");
          }}
        />
      </div>
      {error ? (
        <p role="alert" className={ERROR_BOX}>
          {error}
        </p>
      ) : null}
      <p className="text-xs leading-relaxed text-muted-foreground">
        From now on you sign in with that number and its PIN. This business number’s own PIN stops
        working, and its businesses show here under your personal account.
      </p>
      <Button
        type="submit"
        disabled={busy || !number || pin.length !== 4}
        className="h-13 w-full rounded-2xl text-base font-bold"
      >
        {busy ? <Loader2 className="animate-spin" /> : null}
        {busy ? "Linking…" : "Link my personal account"}
      </Button>
    </form>
  );
}

// ------------------------------------------------- linked numbers, managed --

export function LinkedNumbers({
  links,
  onAdd,
  onChanged,
}: {
  links: BizLink[];
  onAdd: () => void;
  onChanged: () => void;
}) {
  const [confirming, setConfirming] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const remove = async (phone: string) => {
    setBusy(phone);
    setError("");
    try {
      await unlinkNumber(phone);
      setConfirming(null);
      onChanged();
    } catch (err) {
      setError(linkNumberProblem(err).message);
    } finally {
      setBusy(null);
    }
  };
  return (
    <div className="space-y-3">
      {links.length ? (
        <div className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card">
          {links.map((l) => (
            <div key={l.phone} className="px-3 py-3">
              <div className="flex items-center gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
                  <Store className="h-[18px] w-[18px]" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[15px] font-semibold tabular-nums">
                    {phoneShown(l.phone)}
                  </p>
                  <p className="truncate text-xs text-muted-foreground">
                    {l.businesses === 1 ? "1 business" : `${l.businesses} businesses`}
                    {" · "}
                    {l.how === "merge" ? "joined from its own sign-in" : "added with a code"}
                    {l.trusted ? "" : " · needs a code on this phone"}
                  </p>
                </div>
                {confirming !== l.phone ? (
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-11 w-11 shrink-0 rounded-full text-muted-foreground"
                    aria-label={`Remove ${phoneShown(l.phone)}`}
                    onClick={() => {
                      setError("");
                      setConfirming(l.phone);
                    }}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                ) : null}
              </div>
              {confirming === l.phone ? (
                <div className="mt-3 rounded-xl bg-muted p-3">
                  <p className="text-sm font-semibold">Remove this number?</p>
                  <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                    Its businesses leave this sign-in and close on every phone that opened them
                    through it. Nothing in the businesses changes; you can add it again with a code.
                  </p>
                  <div className="mt-2 flex gap-2">
                    <Button
                      variant="outline"
                      className="h-11 flex-1"
                      disabled={busy === l.phone}
                      onClick={() => setConfirming(null)}
                    >
                      Keep
                    </Button>
                    <Button
                      variant="destructive"
                      className="h-11 flex-1"
                      disabled={busy === l.phone}
                      onClick={() => void remove(l.phone)}
                    >
                      {busy === l.phone ? <Loader2 className="animate-spin" /> : null}
                      Remove
                    </Button>
                  </div>
                </div>
              ) : null}
            </div>
          ))}
        </div>
      ) : (
        <p className="rounded-2xl border border-dashed border-border px-4 py-6 text-center text-sm text-muted-foreground">
          No other numbers yet.
        </p>
      )}
      {error ? (
        <p role="alert" className={ERROR_BOX}>
          {error}
        </p>
      ) : null}
      <Button variant="outline" className="h-12 w-full rounded-2xl font-bold" onClick={onAdd}>
        <Plus /> Add a business on another number
      </Button>
    </div>
  );
}
