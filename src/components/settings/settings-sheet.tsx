import { useEffect, useState, type ChangeEvent, type FormEvent, type ReactNode } from "react";
import {
  ArrowLeft,
  Bell,
  ChevronDown,
  KeyRound,
  Languages,
  Mail,
  MonitorSmartphone,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  SheetGrabber,
  useSheetDrag,
} from "@/components/ui/dialog";
import { BiometricIcon } from "@/components/chat/biometric-icon";
import { ErrorBoundary } from "@/components/error-boundary";
import { ApiError, type PublicUser } from "@/lib/api";
import { isNativeShell } from "@/lib/native";
import { useEmailState } from "@/lib/customer-email";
import { EmailFlow } from "./email-flow";
import {
  biometricEnabled,
  biometricLabel,
  biometricSupport,
  revokeBiometric,
  type BiometricSupport,
} from "@/lib/biometric-approval";
import { setLanguage, storedLang, type Lang } from "@/lib/converse";
import { LANGUAGES } from "@/lib/phrases";
import { BiometricEnroll } from "./biometric-enroll";
import {
  DEFAULT_PREFS,
  changePin,
  notificationPrefs,
  resetPin,
  revokeSession,
  saveNotificationPrefs,
  sessions as fetchSessions,
  weakPin,
  type DeviceSession,
  type NotificationPrefs,
} from "./settings-api";
import { ToggleRow } from "./toggle-row";
import { PhoneNotifications } from "./phone-notifications";
import { DeleteAccountSheet } from "./delete-account";
import { NewsAndOffers } from "./news-and-offers";

export type SettingsSection = "security" | "notifications" | "language" | "email";

const SECTIONS: { key: SettingsSection; label: string }[] = [
  { key: "security", label: "Security" },
  { key: "notifications", label: "Alerts" },
  { key: "language", label: "Language" },
  { key: "email", label: "Email" },
];

const failure = (error: unknown, fallback: string) =>
  error instanceof ApiError ? error.message : fallback;

const FIELD =
  "h-12 w-full rounded-xl border border-input bg-card px-4 text-base text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring";

/** Settings behind the profile sheet: security, alerts, language and email. */
export function SettingsSheet({
  user,
  section,
  onSection,
  onClose,
  onBack,
  onFreeze,
  onLanguage,
  onAsk,
}: {
  user: PublicUser;
  section: SettingsSection;
  onSection: (section: SettingsSection) => void;
  onClose: () => void;
  /** Back to the profile menu it was opened from (owner, 27 Dec 2026). */
  onBack?: () => void;
  /** The emergency freeze lives in the existing security view. */
  onFreeze: () => void;
  /** Close settings and say this in the chat (moving money out before a closure). */
  onAsk?: (text: string) => void;
  onLanguage: (lang: Lang) => void;
}) {
  const drag = useSheetDrag();
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        showCloseButton={false}
        className="nella-profile nella-profile-expanded bottom-0 left-0 top-auto flex flex-col gap-0 overflow-hidden translate-x-0 translate-y-0 rounded-t-3xl p-0 sm:bottom-auto sm:left-1/2 sm:top-1/2 sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-2xl"
      >
        <SheetGrabber />
        <div {...drag} className="shrink-0 px-5 pt-1 sm:pt-6">
          {/* Back, title and close on one row, like the other menu screens. */}
          <div className="-mr-2 flex items-center gap-2">
            {onBack ? (
              <Button
                variant="ghost"
                size="icon"
                className="-ml-2 h-11 w-11 shrink-0"
                aria-label="Back to your profile"
                onClick={onBack}
              >
                <ArrowLeft />
              </Button>
            ) : null}
            <DialogTitle className="min-w-0 flex-1">Settings</DialogTitle>
            <Button
              variant="ghost"
              size="icon"
              className="h-11 w-11 shrink-0 text-muted-foreground"
              aria-label="Close"
              onClick={onClose}
            >
              <X />
            </Button>
          </div>
          <DialogDescription>How Nella keeps your money safe and talks to you.</DialogDescription>
          <div
            role="tablist"
            aria-label="Settings sections"
            className="mt-4 flex gap-1 overflow-x-auto rounded-full border border-border p-1"
          >
            {SECTIONS.map((s) => (
              <Button
                key={s.key}
                role="tab"
                aria-selected={section === s.key}
                variant="plain"
                size="none"
                onClick={() => onSection(s.key)}
                className={`h-11 flex-1 rounded-full px-3 text-xs font-semibold ${section === s.key ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-accent"}`}
              >
                {s.label}
              </Button>
            ))}
          </div>
        </div>
        <div
          role="tabpanel"
          className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-4"
        >
          <ErrorBoundary name={`settings:${section}`} resetKey={section} variant="panel">
            {section === "security" && (
              <SecuritySettings user={user} onFreeze={onFreeze} onAsk={onAsk} />
            )}
            {section === "notifications" && (
              <NotificationSettings onEmail={() => onSection("email")} />
            )}
            {section === "language" && (
              <LanguageSettings phone={user.phone} onLanguage={onLanguage} />
            )}
            {section === "email" && <EmailSettings />}
          </ErrorBoundary>
          <Button variant="outline" className="mt-6 h-11 w-full" onClick={onClose}>
            Close
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function Group({ title, icon, children }: { title: string; icon: ReactNode; children: ReactNode }) {
  return (
    <section className="mb-5">
      <h3 className="mb-1 flex items-center gap-2 px-2 text-xs font-bold uppercase tracking-wide text-muted-foreground">
        {icon}
        {title}
      </h3>
      <div className="rounded-2xl border border-border bg-card p-1">{children}</div>
    </section>
  );
}

function Expandable({
  title,
  icon,
  children,
}: {
  title: string;
  icon: ReactNode;
  children: (close: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <Button
        variant="plain"
        size="none"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="flex min-h-12 w-full items-center justify-start gap-3 rounded-xl px-2 text-left text-sm font-semibold text-foreground hover:bg-accent"
      >
        <span className="text-muted-foreground">{icon}</span>
        <span className="flex-1">{title}</span>
        <ChevronDown
          className={`transition-transform duration-150 motion-reduce:transition-none ${open ? "rotate-180" : ""}`}
        />
      </Button>
      {open && <div className="px-2 pb-3 pt-1">{children(() => setOpen(false))}</div>}
    </div>
  );
}

function PinInput({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <label className="block text-xs font-semibold text-muted-foreground">
      {label}
      <input
        type="password"
        inputMode="numeric"
        autoComplete="off"
        maxLength={4}
        value={value}
        onChange={(e) => onChange(e.target.value.replace(/\D/g, "").slice(0, 4))}
        className={`${FIELD} mt-1 text-center tracking-[0.5em] tabular-nums`}
      />
    </label>
  );
}

function SecuritySettings({
  user,
  onFreeze,
  onAsk,
}: {
  user: PublicUser;
  onFreeze: () => void;
  onAsk?: ((text: string) => void) | undefined;
}) {
  const [closing, setClosing] = useState(false);
  const [support, setSupport] = useState<BiometricSupport | null>(null);
  const [enabled, setEnabled] = useState(() => biometricEnabled(user.phone));
  const [enrolling, setEnrolling] = useState(false);
  const [bioBusy, setBioBusy] = useState(false);
  const [devices, setDevices] = useState<DeviceSession[] | null>(null);
  const [devicesError, setDevicesError] = useState("");

  useEffect(() => {
    void biometricSupport().then(setSupport);
    void fetchSessions()
      .then(setDevices)
      .catch((e: unknown) => setDevicesError(failure(e, "Couldn’t load your devices.")));
  }, []);

  const label = support ? biometricLabel(support.kind) : "biometrics";
  return (
    <>
      <Group title="Approvals" icon={<ShieldCheck className="h-3.5 w-3.5" />}>
        <ToggleRow
          icon={<BiometricIcon kind={support?.kind ?? "biometric"} className="h-5 w-5" />}
          label={`Approve with ${label}`}
          description={
            support && !support.available
              ? isNativeShell()
                ? "Turn on fingerprint or face unlock in your phone’s settings first, then come back here."
                : "Approving with biometrics works in the Nella phone app."
              : "Payments up to ₦5,000 and showing your card details. Larger payments still need your PIN."
          }
          checked={enabled}
          disabled={bioBusy || (!enabled && !support?.available)}
          onChange={(next) => {
            if (next) setEnrolling(true);
            else {
              setBioBusy(true);
              void revokeBiometric(user.phone).finally(() => {
                setEnabled(false);
                setBioBusy(false);
              });
            }
          }}
        />
        {enrolling && support && (
          <BiometricEnroll
            phone={user.phone}
            kind={support.kind}
            onDone={(on) => {
              setEnrolling(false);
              setEnabled(on || biometricEnabled(user.phone));
            }}
          />
        )}
      </Group>

      <Group title="PIN" icon={<KeyRound className="h-3.5 w-3.5" />}>
        <Expandable title="Change PIN" icon={<KeyRound className="h-4 w-4" />}>
          {(close) => (
            <ChangePin
              onChanged={() => {
                // The server revokes biometric keys on a PIN change: forget ours.
                void revokeBiometric(user.phone).finally(() => setEnabled(false));
                close();
              }}
            />
          )}
        </Expandable>
        <Expandable
          title="Forgot PIN? Reset with NIN and BVN"
          icon={<ShieldAlert className="h-4 w-4" />}
        >
          {(close) => (
            <ResetPin
              onReset={() => {
                void revokeBiometric(user.phone).finally(() => setEnabled(false));
                close();
              }}
            />
          )}
        </Expandable>
      </Group>

      <Group title="Signed-in devices" icon={<MonitorSmartphone className="h-3.5 w-3.5" />}>
        {devices === null && !devicesError && (
          <p className="px-2 py-3 text-sm text-muted-foreground">Loading…</p>
        )}
        {devicesError && <p className="px-2 py-3 text-sm text-destructive">{devicesError}</p>}
        {devices?.length === 0 && (
          <p className="px-2 py-3 text-sm text-muted-foreground">No other devices.</p>
        )}
        {devices?.map((d) => (
          <DeviceRow
            key={d.id}
            device={d}
            onRevoked={() => setDevices((list) => list?.filter((x) => x.id !== d.id) ?? null)}
          />
        ))}
      </Group>

      <Group title="Emergency" icon={<ShieldAlert className="h-3.5 w-3.5" />}>
        <Button
          variant="plain"
          size="none"
          onClick={onFreeze}
          className="flex min-h-12 w-full items-center justify-start gap-3 rounded-xl px-2 text-left text-sm font-semibold text-destructive hover:bg-destructive/10"
        >
          <ShieldAlert className="h-4 w-4" />
          Freeze my account
        </Button>
      </Group>

      <Group title="Your account" icon={<Trash2 className="h-3.5 w-3.5" />}>
        <Button
          variant="plain"
          size="none"
          onClick={() => setClosing(true)}
          className="flex min-h-12 w-full items-center justify-start gap-3 rounded-xl px-2 text-left text-sm font-semibold text-foreground hover:bg-accent"
        >
          <Trash2 className="h-4 w-4 text-muted-foreground" />
          Delete my account
        </Button>
      </Group>
      {closing && (
        <DeleteAccountSheet user={user} onClose={() => setClosing(false)} onAsk={onAsk} />
      )}
    </>
  );
}

function DeviceRow({ device, onRevoked }: { device: DeviceSession; onRevoked: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const seen = device.lastSeenAt ? new Date(device.lastSeenAt) : null;
  return (
    <div className="flex min-h-14 items-center gap-3 px-2 py-2">
      <MonitorSmartphone className="h-5 w-5 shrink-0 text-muted-foreground" />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold">{device.device}</p>
        <p className="text-xs text-muted-foreground">
          {device.current
            ? "This phone"
            : seen && !Number.isNaN(seen.getTime())
              ? `Last active ${seen.toLocaleDateString([], { day: "numeric", month: "short" })}`
              : "Signed in"}
        </p>
        {error && <p className="text-xs text-destructive">{error}</p>}
      </div>
      {!device.current && (
        <Button
          variant="outline"
          size="none"
          disabled={busy}
          className="h-11 shrink-0 rounded-full px-3 text-xs font-semibold"
          onClick={() => {
            setBusy(true);
            setError("");
            void revokeSession(device.id)
              .then((r) => (r.ok ? onRevoked() : setError(r.message)))
              .catch((e: unknown) => setError(failure(e, "Couldn’t sign it out.")))
              .finally(() => setBusy(false));
          }}
        >
          Sign out
        </Button>
      )}
    </div>
  );
}

function ChangePin({ onChanged }: { onChanged: () => void }) {
  const [oldPin, setOld] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const weak = weakPin(next);
    if (oldPin.length !== 4) return setMessage({ ok: false, text: "Enter your current PIN." });
    if (weak) return setMessage({ ok: false, text: weak });
    if (next !== confirm) return setMessage({ ok: false, text: "The new PINs don’t match." });
    if (next === oldPin) return setMessage({ ok: false, text: "Pick a PIN you haven’t used." });
    setBusy(true);
    setMessage(null);
    void changePin(oldPin, next)
      .then((r) => {
        setMessage({ ok: r.ok, text: r.ok ? "Your PIN is changed." : r.message });
        if (r.ok) {
          setOld("");
          setNext("");
          setConfirm("");
          window.setTimeout(onChanged, 1200);
        }
      })
      .catch((e: unknown) =>
        setMessage({ ok: false, text: failure(e, "Couldn’t change your PIN.") }),
      )
      .finally(() => setBusy(false));
  };
  return (
    <form onSubmit={submit} className="space-y-3">
      <PinInput label="Current PIN" value={oldPin} onChange={setOld} />
      <PinInput label="New PIN" value={next} onChange={setNext} />
      <PinInput label="Confirm new PIN" value={confirm} onChange={setConfirm} />
      {message && (
        <p
          role={message.ok ? "status" : "alert"}
          className={`text-sm ${message.ok ? "text-primary" : "text-destructive"}`}
        >
          {message.text}
        </p>
      )}
      <Button type="submit" className="h-12 w-full" disabled={busy}>
        {busy ? "Changing…" : "Change PIN"}
      </Button>
      <p className="text-xs text-muted-foreground">
        Changing your PIN turns off biometric approvals on every phone. Turn them on again after.
      </p>
    </form>
  );
}

function ResetPin({ onReset }: { onReset: () => void }) {
  const [nin, setNin] = useState("");
  const [bvn, setBvn] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!/^\d{11}$/.test(nin)) return setMessage({ ok: false, text: "Your NIN is 11 digits." });
    if (!/^\d{11}$/.test(bvn)) return setMessage({ ok: false, text: "Your BVN is 11 digits." });
    const weak = weakPin(next);
    if (weak) return setMessage({ ok: false, text: weak });
    if (next !== confirm) return setMessage({ ok: false, text: "The new PINs don’t match." });
    setBusy(true);
    setMessage(null);
    void resetPin(nin, bvn, next)
      .then((r) => {
        setMessage({
          ok: r.ok,
          text: r.ok
            ? r.message || "Your PIN is reset. For your safety, transfers pause for 24 hours."
            : r.message,
        });
        if (r.ok) {
          setNin("");
          setBvn("");
          setNext("");
          setConfirm("");
          window.setTimeout(onReset, 2500);
        }
      })
      .catch((e: unknown) =>
        setMessage({ ok: false, text: failure(e, "Couldn’t reset your PIN.") }),
      )
      .finally(() => setBusy(false));
  };
  const digits = (set: (v: string) => void) => (e: ChangeEvent<HTMLInputElement>) =>
    set(e.target.value.replace(/\D/g, "").slice(0, 11));
  return (
    <form onSubmit={submit} className="space-y-3">
      <p className="text-xs text-muted-foreground">
        We check your NIN and BVN against your account. After a reset, transfers pause for 24 hours
        to keep your money safe. Nothing you type here is kept on this phone.
      </p>
      <label className="block text-xs font-semibold text-muted-foreground">
        NIN
        <input
          inputMode="numeric"
          autoComplete="off"
          value={nin}
          onChange={digits(setNin)}
          className={`${FIELD} mt-1 tabular-nums`}
        />
      </label>
      <label className="block text-xs font-semibold text-muted-foreground">
        BVN
        <input
          inputMode="numeric"
          autoComplete="off"
          value={bvn}
          onChange={digits(setBvn)}
          className={`${FIELD} mt-1 tabular-nums`}
        />
      </label>
      <PinInput label="New PIN" value={next} onChange={setNext} />
      <PinInput label="Confirm new PIN" value={confirm} onChange={setConfirm} />
      {message && (
        <p
          role={message.ok ? "status" : "alert"}
          className={`text-sm ${message.ok ? "text-primary" : "text-destructive"}`}
        >
          {message.text}
        </p>
      )}
      <Button type="submit" className="h-12 w-full" disabled={busy}>
        {busy ? "Checking…" : "Reset PIN"}
      </Button>
    </form>
  );
}

const PREF_ROWS: { key: keyof NotificationPrefs; label: string; description: string }[] = [
  { key: "credits", label: "Money received", description: "When money lands in your account." },
  {
    key: "payouts",
    label: "Payment results",
    description: "When a transfer or bill payment finishes.",
  },
  {
    key: "card",
    label: "Card activity",
    description: "Spends, refunds and declines on your Nella card.",
  },
  { key: "reminders", label: "Reminders", description: "Bills due soon and scheduled transfers." },
  {
    key: "insights",
    label: "Morning insight",
    description: "One short note a day when there’s something worth knowing.",
  },
];

function NotificationSettings({ onEmail }: { onEmail: () => void }) {
  const email = useEmailState();
  const [prefs, setPrefs] = useState<NotificationPrefs | null>(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    void notificationPrefs()
      .then(setPrefs)
      .catch((e: unknown) => {
        setError(failure(e, "Couldn’t load your alert settings."));
        setPrefs(DEFAULT_PREFS);
      });
  }, []);
  const update = (key: keyof NotificationPrefs, value: boolean) => {
    if (!prefs) return;
    const before = prefs;
    const next = { ...prefs, [key]: value };
    setPrefs(next);
    setSaving(true);
    setError("");
    void saveNotificationPrefs(next)
      .then((r) => {
        if (!r.ok) {
          setPrefs(before);
          setError(r.message);
        }
      })
      .catch((e: unknown) => {
        setPrefs(before);
        setError(failure(e, "Couldn’t save that. Try again."));
      })
      .finally(() => setSaving(false));
  };
  if (!prefs) return <p className="text-sm text-muted-foreground">Loading…</p>;
  return (
    <>
      <PhoneNotifications />
      <Group title="Tell me about" icon={<Bell className="h-3.5 w-3.5" />}>
        {PREF_ROWS.map((row) => (
          <ToggleRow
            key={row.key}
            label={row.label}
            description={row.description}
            checked={prefs[row.key]}
            disabled={saving}
            onChange={(v) => update(row.key, v)}
          />
        ))}
      </Group>
      <Group title="Privacy" icon={<ShieldCheck className="h-3.5 w-3.5" />}>
        <ToggleRow
          label="Show amounts and names in alerts"
          description="Off: alerts just say “You received money” — no amount, no names — so people near your phone can’t see them. Security alerts always come through."
          checked={prefs.showAmounts}
          disabled={saving}
          onChange={(v) => update("showAmounts", v)}
        />
      </Group>
      {email.available && (
        <Group title="By email" icon={<Mail className="h-3.5 w-3.5" />}>
          {/* Only a confirmed address gets mail, so until then the switch
              shows off and points at the email screen. */}
          <ToggleRow
            label="Monthly wrap by email"
            description={
              email.verified
                ? "A fun recap of your month, with your statement PDF attached."
                : "Verify your email to get this"
            }
            checked={email.verified && prefs.emailStatements}
            disabled={saving || !email.verified}
            onChange={(v) => update("emailStatements", v)}
          />
          {!email.verified && (
            <Button
              variant="plain"
              size="none"
              onClick={onEmail}
              className="mb-1 ml-2 flex h-11 items-center gap-1.5 px-0 text-sm font-bold text-primary"
            >
              <Mail className="h-4 w-4" />
              {email.email ? "Verify my email" : "Add my email"}
            </Button>
          )}
        </Group>
      )}
      <NewsAndOffers emailVerified={email.available && email.verified} />
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <p className="px-2 text-xs text-muted-foreground">
        Alerts also stay in your chat with Nella. To stop all alerts, turn notifications off for
        Nella in your phone’s settings.
      </p>
    </>
  );
}

function LanguageSettings({
  phone,
  onLanguage,
}: {
  phone: string;
  onLanguage: (lang: Lang) => void;
}) {
  const [lang, setLang] = useState<Lang>(() => storedLang(phone));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const choose = (next: Lang) => {
    if (next === lang || busy) return;
    const before = lang;
    setLang(next);
    setBusy(true);
    setError("");
    void setLanguage(phone, next)
      .then(() => onLanguage(next))
      .catch((e: unknown) => {
        setLang(before);
        setError(failure(e, "Couldn’t change the language. Try again."));
      })
      .finally(() => setBusy(false));
  };
  return (
    <Group title="Nella speaks" icon={<Languages className="h-3.5 w-3.5" />}>
      <div role="radiogroup" aria-label="Language" className="space-y-1">
        {LANGUAGES.map(({ code: value, label, sub }) => (
          <Button
            key={value}
            role="radio"
            aria-checked={lang === value}
            variant="plain"
            size="none"
            disabled={busy}
            onClick={() => choose(value)}
            className="flex min-h-14 w-full items-center justify-start gap-3 rounded-xl px-2 text-left hover:bg-accent"
          >
            <span
              aria-hidden
              className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 ${lang === value ? "border-primary" : "border-muted-foreground/50"}`}
            >
              {lang === value && <span className="h-2.5 w-2.5 rounded-full bg-primary" />}
            </span>
            <span>
              <span className="block text-sm font-semibold text-foreground">{label}</span>
              <span className="block text-xs text-muted-foreground">{sub}</span>
            </span>
          </Button>
        ))}
      </div>
      {error && <p className="px-2 pb-2 text-sm text-destructive">{error}</p>}
    </Group>
  );
}

/**
 * Email (28 Dec 2026): the address on file from the session user (/me), its
 * Verified / Not verified state, and add / change → 6-digit code. A business-
 * only sign-in never gets here (the endpoints refuse it).
 */
function EmailSettings() {
  const email = useEmailState();
  if (!email.available)
    return (
      <p className="px-2 text-sm text-muted-foreground">
        Email is part of a personal Nella account.
      </p>
    );
  return (
    <Group title="Email" icon={<Mail className="h-3.5 w-3.5" />}>
      <EmailFlow />
    </Group>
  );
}

/**
 * Security for a business-only sign-in (27 Dec 2026): change the app PIN and
 * see the signed-in devices. No biometric approval, NIN/BVN reset or account
 * freeze — those belong to a personal account. A forgotten PIN is reset with
 * the WhatsApp code from the sign-in screen.
 */
export function BusinessSecuritySettings() {
  const [devices, setDevices] = useState<DeviceSession[] | null>(null);
  const [devicesError, setDevicesError] = useState("");
  useEffect(() => {
    void fetchSessions()
      .then(setDevices)
      .catch((e: unknown) => setDevicesError(failure(e, "Couldn’t load your devices.")));
  }, []);
  return (
    <>
      <Group title="PIN" icon={<KeyRound className="h-3.5 w-3.5" />}>
        <Expandable title="Change PIN" icon={<KeyRound className="h-4 w-4" />}>
          {(close) => <ChangePin onChanged={close} />}
        </Expandable>
        <p className="px-2 pb-2 text-xs leading-relaxed text-muted-foreground">
          Forgot it? Log out, then tap “Forgot PIN?” — we send a code to your WhatsApp.
        </p>
      </Group>
      <Group title="Signed-in devices" icon={<MonitorSmartphone className="h-3.5 w-3.5" />}>
        {devices === null && !devicesError && (
          <p className="px-2 py-3 text-sm text-muted-foreground">Loading…</p>
        )}
        {devicesError && <p className="px-2 py-3 text-sm text-destructive">{devicesError}</p>}
        {devices?.length === 0 && (
          <p className="px-2 py-3 text-sm text-muted-foreground">No other devices.</p>
        )}
        {devices?.map((d) => (
          <DeviceRow
            key={d.id}
            device={d}
            onRevoked={() => setDevices((list) => list?.filter((x) => x.id !== d.id) ?? null)}
          />
        ))}
      </Group>
    </>
  );
}
