// Email in Settings (28 Dec 2026): add or change the address, then type the
// 6-digit code the server emailed to it. The same flow opens on top of a
// receipt ("Email me this receipt") when the email isn't confirmed yet, and
// hands back to the receipt once it is. API: src/lib/customer-email.ts.
import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  BadgeCheck,
  CircleAlert,
  ClipboardPaste,
  Mail,
  MailCheck,
  PartyPopper,
  RotateCw,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  SheetGrabber,
} from "@/components/ui/dialog";
import { DigitBoxes, codeFromText } from "@/components/auth-fields";
import {
  EMAIL_CODE_LENGTH,
  EMAIL_CODE_TRIES,
  emailFailure,
  looksLikeEmail,
  resendEmailCode,
  saveEmail,
  useEmailState,
  verifyEmail,
} from "@/lib/customer-email";
import { RESEND_AFTER_SEC } from "@/lib/signup";
import { useBackHandler } from "@/hooks/use-back-handler";
import { cn } from "@/lib/utils";

/** The one line on why an email is worth adding (owner, 28 Dec 2026). */
export const EMAIL_WHY = "Get your monthly wrap, receipts and security alerts by email.";

const FIELD =
  "h-12 w-full rounded-xl border border-input bg-card px-4 text-base text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring";

/** "Verified" / "Not verified" pill beside an address. */
export function EmailBadge({ verified, className }: { verified: boolean; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-xs font-bold",
        verified
          ? "bg-primary/15 text-primary"
          : "bg-amber-500/15 text-amber-700 dark:text-amber-300",
        className,
      )}
    >
      {verified ? (
        <BadgeCheck aria-hidden className="h-3.5 w-3.5" />
      ) : (
        <CircleAlert aria-hidden className="h-3.5 w-3.5" />
      )}
      {verified ? "Verified" : "Not verified"}
    </span>
  );
}

type Step = "view" | "edit" | "code" | "done";
type Note = { tone: "ok" | "error" | "info"; text: string } | null;

const clock = (sec: number) => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;

export function EmailFlow({
  onVerified,
  start,
}: {
  /** Called once a code confirms the address (the receipt sheet sends right after). */
  onVerified?: (email: string) => void;
  /** Open straight on a step: "code" when an unconfirmed address is on file. */
  start?: "edit" | "code";
}) {
  const state = useEmailState();
  const [step, setStep] = useState<Step>(start ?? "view");
  const [draft, setDraft] = useState(state.email ?? "");
  const [suggestion, setSuggestion] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<Note>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);
  // The live code: when it stops working and when another may be asked for.
  const [expiresAt, setExpiresAt] = useState<number | null>(null);
  const [resendAt, setResendAt] = useState(0);
  const [tries, setTries] = useState(0);
  // True only once the server said a code is on its way (or still live): a
  // failed send must never read "Enter the code we sent" (app-profile-email-1).
  const [sent, setSent] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const codeRef = useRef<HTMLInputElement>(null);

  // Hardware back on the code or edit step goes back a step, not out of
  // Settings with the progress lost (app-profile-email-6).
  const home: Step = start ?? "view";
  useBackHandler((step === "code" || step === "edit") && step !== home, () => go(home));

  useEffect(() => {
    if (step !== "code") return;
    const id = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(id);
  }, [step]);

  const resendIn = Math.max(0, Math.ceil((resendAt - now) / 1000));
  const expiresIn = expiresAt === null ? null : Math.max(0, Math.ceil((expiresAt - now) / 1000));
  const expired = expiresIn === 0;
  const lockedOut = tries >= EMAIL_CODE_TRIES;

  const codeStarted = (seconds: number, resendAfter = RESEND_AFTER_SEC) => {
    setExpiresAt(Date.now() + seconds * 1000);
    setResendAt(Date.now() + resendAfter * 1000);
    setTries(0);
    setCode("");
    setSent(true);
    setNow(Date.now());
  };

  /** No live code: the boxes give way to "Try again" (app-profile-email-1). */
  const notSent = () => {
    setSent(false);
    setExpiresAt(null);
    setResendAt(0);
    setTries(0);
    setCode("");
  };

  const go = (next: Step) => {
    setNote(null);
    setSuggestion("");
    setConfirmRemove(false);
    setStep(next);
  };

  const save = async (value: string) => {
    const email = value.trim();
    if (!looksLikeEmail(email)) {
      setNote({ tone: "error", text: "That email doesn’t look right. Check it and try again." });
      return;
    }
    setBusy(true);
    setNote(null);
    setSuggestion("");
    try {
      const r = await saveEmail(email);
      if (!r.ok) {
        setNote({ tone: "error", text: r.message });
        if (r.suggestion) setSuggestion(r.suggestion);
        return;
      }
      if (r.verified && r.email) {
        // The same confirmed address again: nothing to type.
        setStep("done");
        onVerified?.(r.email);
        return;
      }
      setStep("code");
      if (r.codeSent) {
        codeStarted(r.expiresIn);
        setNote(null);
      } else {
        notSent();
        setNote({
          tone: "error",
          text: r.codeError?.message || "Your email is saved, but we couldn’t send the code yet.",
        });
      }
    } catch (e: unknown) {
      setNote({ tone: "error", text: emailFailure(e, "Couldn’t save your email. Try again.") });
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    setBusy(true);
    setNote(null);
    try {
      const r = await saveEmail(null);
      if (r.ok) {
        setDraft("");
        setConfirmRemove(false);
        setStep("view");
        setNote({ tone: "ok", text: "Email removed. You can add one any time." });
      } else setNote({ tone: "error", text: r.message });
    } catch (e: unknown) {
      setNote({ tone: "error", text: emailFailure(e, "Couldn’t remove your email. Try again.") });
    } finally {
      setBusy(false);
    }
  };

  const check = async (value: string) => {
    if (busy || value.length !== EMAIL_CODE_LENGTH) return;
    if (lockedOut) return;
    if (expired) {
      setCode("");
      setNote({ tone: "error", text: "That code has expired. Tap “Send a new code” below." });
      return;
    }
    setBusy(true);
    setNote(null);
    try {
      const r = await verifyEmail(value);
      if (r.ok) {
        setStep("done");
        onVerified?.(r.email);
        return;
      }
      setCode("");
      if (r.code === "no_email") {
        go("edit");
        setNote({ tone: "error", text: "Add your email first." });
        return;
      }
      // The server answers wrong, expired and used codes alike; we know the
      // clock and the count, so say which.
      const used = tries + 1;
      setTries(used);
      if (expiresAt !== null && Date.now() >= expiresAt)
        setNote({ tone: "error", text: "That code has expired. Tap “Send a new code” below." });
      else if (used >= EMAIL_CODE_TRIES)
        setNote({
          tone: "error",
          // "Below" is a countdown until the minute is up: say so, so nobody hunts for a button.
          text:
            resendAt > Date.now()
              ? "Too many tries on that code. You can ask for a new one when the timer below ends."
              : "Too many tries on that code. Tap “Send a new code” below.",
        });
      else {
        const left = EMAIL_CODE_TRIES - used;
        setNote({
          tone: "error",
          text: `That code isn’t right. Check the email and try again — ${left} ${left === 1 ? "try" : "tries"} left.`,
        });
      }
      window.setTimeout(() => codeRef.current?.focus(), 0);
    } catch (e: unknown) {
      setCode("");
      setNote({ tone: "error", text: emailFailure(e, "Couldn’t check the code. Try again.") });
    } finally {
      setBusy(false);
    }
  };

  /**
   * Ask the server for a code. `first`: nothing was sent in this sheet yet, so
   * a code still live on the server is reused rather than ended
   * (app-profile-email-2): reopening the screen no longer kills the code in
   * the customer's inbox, nor uses up the hour's three.
   */
  const resend = async (first = false) => {
    setBusy(true);
    setNote(null);
    try {
      const r = await resendEmailCode(first ? { reuse: true } : {});
      if (r.ok && r.reused) {
        codeStarted(r.expiresIn, r.resendIn ?? 0);
        const at = r.sentAt ? new Date(r.sentAt) : null;
        const when =
          at && Number.isFinite(at.getTime())
            ? ` at ${at.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`
            : "";
        setNote({
          tone: "ok",
          text: `We already emailed you a code${when}. It still works: enter it below.`,
        });
        window.setTimeout(() => codeRef.current?.focus(), 0);
      } else if (r.ok) {
        codeStarted(r.expiresIn);
        setNote({
          tone: "ok",
          text: first
            ? "Code sent. It usually arrives within a minute."
            : "New code sent. The old one won’t work any more.",
        });
        window.setTimeout(() => codeRef.current?.focus(), 0);
      } else if (r.code === "already_verified") {
        setStep("done");
        if (state.email) onVerified?.(state.email);
      } else if (r.code === "no_email") {
        go("edit");
      } else {
        // The server ends the old code before it sends: nothing live now.
        notSent();
        setNote({ tone: "error", text: r.message });
      }
    } catch (e: unknown) {
      setNote({ tone: "error", text: emailFailure(e, "Couldn’t send a new code. Try again.") });
    } finally {
      setBusy(false);
    }
  };

  // "Paste code": reads the clipboard where the phone allows it; otherwise the
  // boxes are focused so a long-press offers Paste (the field takes the digits
  // out of whatever was copied).
  const pasteCode = async () => {
    let text = "";
    try {
      text = (await navigator.clipboard?.readText?.()) ?? "";
    } catch {
      /* not allowed here: fall back to the keyboard's own Paste */
    }
    const value = codeFromText(text, EMAIL_CODE_LENGTH);
    if (value.length === EMAIL_CODE_LENGTH) {
      setCode(value);
      void check(value);
      return;
    }
    codeRef.current?.focus();
    setNote({
      tone: "info",
      text: text
        ? "No 6-digit code in what you copied. Copy just the code from the email and try again."
        : "Press and hold the boxes, then tap Paste.",
    });
  };

  // Opened straight on the code step (a receipt asked for an unconfirmed
  // email): send a fresh code, since none was sent from this sheet. Before
  // 30 Dec 2026 the sheet said "we sent" without sending anything.
  const autoSent = useRef(false);
  useEffect(() => {
    if (start !== "code" || autoSent.current || !state.email || state.verified) return;
    autoSent.current = true;
    void resend(true);
    // Once, on open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const noteLine = note && (
    <p
      role={note.tone === "error" ? "alert" : "status"}
      className={cn(
        "text-sm leading-snug",
        note.tone === "error"
          ? "text-destructive"
          : note.tone === "ok"
            ? "text-primary"
            : "text-muted-foreground",
      )}
    >
      {note.text}
    </p>
  );

  if (step === "done")
    return (
      <div className="flex flex-col items-center gap-2 px-2 py-4 text-center" role="status">
        <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-primary/15 text-primary">
          <PartyPopper aria-hidden className="h-7 w-7" />
        </span>
        <p className="text-base font-bold text-foreground">Your email is confirmed</p>
        <p className="break-all text-sm text-muted-foreground">{state.email}</p>
        <p className="text-xs leading-snug text-muted-foreground">
          Your monthly wrap, receipts and security alerts can land there now.
        </p>
        {!onVerified && (
          <Button variant="outline" className="mt-2 h-11 w-full" onClick={() => go("view")}>
            Done
          </Button>
        )}
      </div>
    );

  if (step === "edit")
    return (
      <form
        className="space-y-3 p-2"
        noValidate
        onSubmit={(event: FormEvent) => {
          event.preventDefault();
          void save(draft);
        }}
      >
        <p className="text-sm font-semibold text-foreground">
          {state.email ? "Change your email" : "Add your email"}
        </p>
        <p className="text-xs leading-snug text-muted-foreground">
          {EMAIL_WHY} We’ll send a 6-digit code to confirm it’s yours.
        </p>
        <input
          type="email"
          inputMode="email"
          autoComplete="email"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="send"
          autoFocus
          placeholder="you@example.com"
          aria-label="Email address"
          disabled={busy}
          value={draft}
          onChange={(e) => {
            setDraft(e.target.value.slice(0, 254));
            setNote(null);
            setSuggestion("");
          }}
          className={FIELD}
        />
        {noteLine}
        {suggestion && (
          <Button
            type="button"
            variant="outline"
            className="h-11 w-full justify-start truncate"
            disabled={busy}
            onClick={() => {
              setDraft(suggestion);
              void save(suggestion);
            }}
          >
            Use {suggestion}
          </Button>
        )}
        <div className="flex gap-2">
          {state.email && (
            <Button
              type="button"
              variant="outline"
              className="h-11"
              disabled={busy}
              onClick={() => {
                setDraft(state.email ?? "");
                go("view");
              }}
            >
              Cancel
            </Button>
          )}
          <Button type="submit" className="h-11 flex-1" disabled={busy || !draft.trim()}>
            {busy ? "Sending code…" : "Send me a code"}
          </Button>
        </div>
      </form>
    );

  if (step === "code") {
    // Nothing on its way: no boxes to type into, "Try again" instead
    // (app-profile-email-1). While the first send is out, the boxes wait.
    const failed = !sent && !busy && note?.tone === "error";
    return (
      <div className="space-y-3 p-2">
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/15 text-primary">
            <MailCheck aria-hidden className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <p className="text-sm font-semibold text-foreground">
              {failed ? "We couldn’t send a code yet" : "Check your inbox"}
            </p>
            <p className="text-xs leading-snug text-muted-foreground">
              {failed ? (
                <>
                  Your email{" "}
                  <span className="break-all font-semibold text-foreground">{state.email}</span> is
                  saved. Try again to get your 6-digit code.
                </>
              ) : (
                <>
                  {sent ? "Enter the 6-digit code we sent to" : "Sending a 6-digit code to"}{" "}
                  <span className="break-all font-semibold text-foreground">{state.email}</span>.
                  Not there? Peek in spam or promotions.
                </>
              )}
            </p>
          </div>
        </div>
        {!failed && (
          <DigitBoxes
            label="6-digit email code"
            length={EMAIL_CODE_LENGTH}
            value={code}
            inputRef={codeRef}
            autoComplete="one-time-code"
            disabled={busy || lockedOut || expired || !sent}
            // The keyboard stays up after "Code sent" and a wrong code (app-profile-email-5).
            keepFocus
            invalid={note?.tone === "error" && !code}
            onNoCode={() =>
              setNote({
                tone: "info",
                text: "No 6-digit code in what you copied. Copy just the code from the email and try again.",
              })
            }
            onChange={(v) => {
              setCode(v);
              if (note?.tone === "error") setNote(null);
              if (v.length === EMAIL_CODE_LENGTH) void check(v);
            }}
          />
        )}
        {!failed && (
          <Button
            type="button"
            variant="outline"
            className="h-11 w-full gap-2"
            disabled={busy || lockedOut || expired || !sent}
            onClick={() => void pasteCode()}
          >
            <ClipboardPaste aria-hidden className="h-4 w-4" /> Paste code
          </Button>
        )}
        {failed && (
          <Button type="button" className="h-11 w-full gap-2" onClick={() => void resend(true)}>
            <RotateCw aria-hidden className="h-4 w-4" /> Try again
          </Button>
        )}
        {expiresIn !== null && expiresIn > 0 && !lockedOut && (
          <p className="text-xs tabular-nums text-muted-foreground" aria-live="off">
            This code works for {clock(expiresIn)} more.
          </p>
        )}
        {noteLine}
        {!note && expired && (
          <p role="alert" className="text-sm text-destructive">
            That code has expired. Ask for a new one below.
          </p>
        )}
        <div className="flex flex-wrap items-center justify-between gap-x-2 text-sm">
          <Button
            variant="plain"
            size="none"
            className="h-11 px-0 font-semibold text-muted-foreground underline-offset-4 hover:underline"
            disabled={busy}
            onClick={() => {
              setDraft(state.email ?? "");
              go("edit");
            }}
          >
            Wrong email?
          </Button>
          {/* Only once a code is out: not during the first send, and a failed
              send has its own "Try again" above (app-profile-email-13). */}
          {!sent ? null : resendIn > 0 ? (
            <span className="tabular-nums text-muted-foreground" aria-live="polite">
              Send again in {clock(resendIn)}
            </span>
          ) : (
            <Button
              variant="plain"
              size="none"
              className="h-11 gap-1.5 px-0 font-bold text-primary"
              disabled={busy}
              onClick={() => void resend(false)}
            >
              <RotateCw className="h-4 w-4" /> Send a new code
            </Button>
          )}
        </div>
      </div>
    );
  }

  // view
  if (!state.email)
    return (
      <div className="space-y-3 p-2">
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/15 text-primary">
            <Mail aria-hidden className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <p className="text-sm font-semibold text-foreground">No email yet</p>
            <p className="text-xs leading-snug text-muted-foreground">{EMAIL_WHY}</p>
          </div>
        </div>
        {noteLine}
        <Button className="h-11 w-full" onClick={() => go("edit")}>
          Add email
        </Button>
      </div>
    );

  return (
    <div className="space-y-3 p-2">
      <div className="flex items-center gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/15 text-primary">
          <Mail aria-hidden className="h-5 w-5" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-foreground">{state.email}</p>
          <EmailBadge verified={state.verified} className="mt-1" />
        </div>
      </div>
      {!state.verified && (
        <p className="text-xs leading-snug text-muted-foreground">
          Confirm it with a 6-digit code we email you. {EMAIL_WHY}
        </p>
      )}
      {noteLine}
      {!state.verified && (
        <Button
          className="h-11 w-full"
          disabled={busy}
          onClick={() => {
            // Ask the server: a code still live is reused (opens on the boxes,
            // nothing emailed), otherwise a new one goes out (app-profile-email-2).
            go("code");
            notSent();
            void resend(true);
          }}
        >
          {busy ? "Sending code…" : "Send me a code"}
        </Button>
      )}
      {confirmRemove ? (
        <div className="rounded-xl bg-muted p-3">
          <p className="text-sm font-semibold">Remove this email?</p>
          <p className="mt-1 text-xs text-muted-foreground">
            Your monthly wrap, emailed receipts and security emails stop until you add one again.
          </p>
          <div className="mt-2 flex gap-2">
            <Button
              variant="outline"
              className="h-11 flex-1"
              disabled={busy}
              onClick={() => setConfirmRemove(false)}
            >
              Keep it
            </Button>
            <Button
              variant="destructive"
              className="h-11 flex-1"
              disabled={busy}
              onClick={() => void remove()}
            >
              {busy ? "Removing…" : "Remove"}
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex gap-2">
          <Button
            variant="outline"
            className="h-11 flex-1"
            disabled={busy}
            onClick={() => {
              setDraft(state.email ?? "");
              go("edit");
            }}
          >
            Change email
          </Button>
          <Button
            variant="ghost"
            className="h-11 text-muted-foreground"
            disabled={busy}
            onClick={() => setConfirmRemove(true)}
          >
            Remove
          </Button>
        </div>
      )}
    </div>
  );
}

/**
 * The email flow as its own sheet, on top of whatever asked for it (a
 * receipt). Closes itself once the address is confirmed and tells the caller.
 */
export function EmailSheet({
  title,
  description,
  onClose,
  onVerified,
}: {
  title: string;
  description: string;
  onClose: () => void;
  onVerified: (email: string) => void;
}) {
  const state = useEmailState();
  const start = state.email && !state.verified ? "code" : "edit";
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="nella-approval left-0 top-auto bottom-0 max-h-[calc(var(--app-height,100dvh)-1rem)] overflow-y-auto translate-x-0 translate-y-0 rounded-t-3xl px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-6 sm:bottom-auto sm:left-1/2 sm:top-1/2 sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-2xl">
        <SheetGrabber className="absolute left-1/2 top-0 h-6 w-32 -translate-x-1/2" />
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>{description}</DialogDescription>
        <div className="-mx-2 mt-1">
          <EmailFlow
            start={start}
            onVerified={(email) => {
              // Let "confirmed" show for a beat, then hand back.
              window.setTimeout(() => onVerified(email), 900);
            }}
          />
        </div>
        <Button variant="ghost" className="h-11 w-full" onClick={onClose}>
          Not now
        </Button>
      </DialogContent>
    </Dialog>
  );
}
