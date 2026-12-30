import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { LockKeyhole, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { NellaMascot } from "@/components/nella-mascot";
import { useBackHandler } from "@/hooks/use-back-handler";
import { currentUser, initSession } from "@/lib/api";
import {
  SIGNED_IN_EVENT,
  loadLockSetting,
  lockOfferSeen,
  lockState,
  lockSupport,
  markLockOfferSeen,
  setLockEnabled,
  shouldRelock,
  verifyDeviceOwner,
} from "@/lib/app-lock";
import { loadBiometricFlag } from "@/lib/biometric-approval";
import { logout } from "@/lib/logout";
import { isNativeShell, onAppStateChange } from "@/lib/native";

/**
 * Covers the app until the device owner unlocks it — at launch, and when
 * Nella comes back after five minutes away — when the customer turned the app
 * lock on. The way out is always to sign out and sign in with phone and PIN.
 */
export function AppLock() {
  const navigate = useNavigate();
  const [locked, setLocked] = useState(false);
  // Native: covered from the first paint until the lock setting has been read
  // from the protected store (a few ms), so nothing private shows unlocked.
  const [pending, setPending] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const awayAt = useRef<number | null>(null);
  const prompting = useRef(false);

  const unlock = useCallback(async () => {
    if (prompting.current) return;
    prompting.current = true;
    setBusy(true);
    setMessage("");
    try {
      const ok = await verifyDeviceOwner("Unlock Nella to see your money.");
      if (ok) setLocked(false);
      else
        setMessage("Nella is still locked. Try again, or sign in with your phone number and PIN.");
    } finally {
      // The system prompt sends the app to the background and back; that
      // trip must not count as time away.
      awayAt.current = null;
      prompting.current = false;
      setBusy(false);
    }
  }, []);

  // Layout effect: the cover is up before the first frame is painted.
  useLayoutEffect(() => {
    if (!isNativeShell()) return;
    let cancelled = false;
    let settled = false;
    setPending(true);
    const settle = (state: "on" | "off" | "unknown") => {
      if (cancelled || settled) return;
      settled = true;
      setPending(false);
      // Unknown counts as locked: the device unlock, or sign in again.
      if (state === "off") return;
      setLocked(true);
      void unlock();
    };
    // A protected store that never answers must not hold the app on a blank
    // screen: after 3 s the lock screen (device unlock, or sign in again)
    // replaces the cover, unless we know nobody is signed in.
    let sessionRead = false;
    const fallback = window.setTimeout(() => {
      const user = currentUser();
      settle(user ? lockState(user.phone) : sessionRead ? "off" : "unknown");
    }, 3_000);
    void Promise.all([
      initSession().then(() => {
        sessionRead = true;
      }),
      loadLockSetting(),
    ])
      .then(() => {
        const phone = currentUser()?.phone;
        // Biometric approvals' marker, read once now so the approval sheet knows.
        void loadBiometricFlag(phone);
        settle(lockState(phone));
      })
      .catch(() => settle(currentUser() ? "unknown" : "off"))
      .finally(() => window.clearTimeout(fallback));
    const stop = onAppStateChange((active) => {
      if (prompting.current) return;
      if (!active) {
        awayAt.current ??= Date.now();
        return;
      }
      const away = awayAt.current;
      awayAt.current = null;
      if (lockState(currentUser()?.phone) !== "off" && shouldRelock(away)) {
        setLocked(true);
        void unlock();
      }
    });
    return () => {
      cancelled = true;
      window.clearTimeout(fallback);
      stop();
    };
  }, [unlock]);

  // Locked: back must not close or open anything behind the lock — it leaves
  // the app, as on the phone's own lock screen.
  useBackHandler(locked, () => {
    if (isNativeShell()) void import("@capacitor/app").then(({ App }) => App.exitApp());
  });

  if (pending && !locked)
    return (
      <div
        aria-hidden="true"
        // data-app-lock: notification taps wait for this to go, as for the lock.
        data-app-lock=""
        className="splash-surface pointer-events-auto fixed inset-0 z-[100]"
      />
    );
  // Unlocked: the one-time "turn on app lock?" offer may show after a sign-in.
  if (!locked) return <AppLockOffer />;
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Nella is locked"
      // data-app-lock: a notification tap waits for this to go before it
      // opens a sheet (src/lib/notification-route.ts). pointer-events-auto: a
      // modal sheet left open underneath turns pointer events off on <body>,
      // and the Unlock button must still work.
      data-app-lock=""
      className="splash-surface pointer-events-auto fixed inset-0 z-[100] flex flex-col items-center justify-center px-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-[max(1rem,env(safe-area-inset-top))] text-center"
    >
      <NellaMascot className="h-32 w-32" />
      <h1 className="mt-6 flex items-center gap-2 text-xl font-extrabold text-sidebar-foreground">
        <LockKeyhole className="h-5 w-5" /> Nella is locked
      </h1>
      <p className="mt-2 max-w-xs text-sm text-sidebar-foreground/70">
        Use your phone’s biometrics or screen lock to continue.
      </p>
      {message && (
        <p role="alert" className="mt-4 max-w-xs text-sm text-sidebar-foreground">
          {message}
        </p>
      )}
      <Button className="mt-8 h-12 w-full max-w-xs" disabled={busy} onClick={() => void unlock()}>
        {busy ? "Waiting for your phone…" : "Unlock"}
      </Button>
      <Button
        variant="ghost"
        className="mt-2 h-11 w-full max-w-xs text-sidebar-foreground"
        disabled={busy}
        onClick={() => {
          void logout().finally(() => {
            setLocked(false);
            navigate({ to: "/auth", replace: true });
          });
        }}
      >
        Sign in with phone number and PIN instead
      </Button>
      <p className="mt-2 max-w-xs text-center text-xs leading-relaxed text-sidebar-foreground/60">
        This logs you out and turns app lock off on this phone. You can turn it on again under
        Security, PIN &amp; app lock.
      </p>
    </div>
  );
}

/** How long after a sign-in the offer waits, so the chat is on screen first. */
export const LOCK_OFFER_DELAY_MS = 2_500;

/**
 * The one-time app-lock offer (28 Dec 2026). After a customer signs in on a
 * phone that can do a device unlock, and app lock is off, a small card offers
 * it once. "Not now" (or closing it) is final: it is marked as seen the moment
 * it appears and never comes back; the switch stays in Settings → Security.
 * Mounted by <AppLock /> (already in the root), so no screen has to host it.
 */
export function AppLockOffer() {
  const [phone, setPhone] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [done, setDone] = useState(false);

  useEffect(() => {
    if (!isNativeShell()) return;
    let timer: number | undefined;
    let live = true;
    const consider = async () => {
      const user = currentUser();
      if (!live || !user || lockOfferSeen()) return;
      await loadLockSetting();
      if (!live || lockState(user.phone) !== "off") return;
      if (!(await lockSupport()).available) return;
      // Someone else signed in, or it was shown meanwhile.
      if (!live || currentUser()?.phone !== user.phone || lockOfferSeen()) return;
      markLockOfferSeen();
      setMessage("");
      setDone(false);
      setPhone(user.phone);
    };
    const onSignIn = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => void consider(), LOCK_OFFER_DELAY_MS);
    };
    window.addEventListener(SIGNED_IN_EVENT, onSignIn);
    return () => {
      live = false;
      window.clearTimeout(timer);
      window.removeEventListener(SIGNED_IN_EVENT, onSignIn);
    };
  }, []);

  const close = () => setPhone(null);
  // Android back closes the offer first.
  useBackHandler(phone !== null, close);

  if (!phone) return null;
  const turnOn = async () => {
    setBusy(true);
    setMessage("");
    try {
      // Prove the device unlock works before relying on it.
      if (!(await verifyDeviceOwner("Turn on app lock for Nella."))) {
        setMessage("App lock was not turned on. You can turn it on in Settings → Security.");
        return;
      }
      // Signed out, or another account, while the phone was asking.
      if (currentUser()?.phone !== phone) return close();
      if (!(await setLockEnabled(phone, true))) {
        setMessage("Nella couldn’t save this setting on this phone.");
        return;
      }
      setDone(true);
      window.setTimeout(close, 2_200);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div
      role="dialog"
      aria-label="Lock Nella when you’re away?"
      data-testid="app-lock-offer"
      // pointer-events-auto: an open sheet turns pointer events off on <body>.
      className="step-enter pointer-events-auto fixed inset-x-3 top-[calc(env(safe-area-inset-top)+4.25rem)] z-[60] mx-auto max-w-sm rounded-2xl border border-border bg-card p-4 shadow-[0_18px_48px_-18px_rgb(0_0_0/45%)]"
    >
      <div className="flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary/12 text-primary">
          <LockKeyhole className="h-5 w-5" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-bold">
            {done ? "App lock is on" : "Lock Nella when you’re away?"}
          </p>
          <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
            {done
              ? "Nella asks for your phone’s biometrics or screen lock when it opens and after 5 minutes away."
              : "Nella can ask for your phone’s biometrics or screen lock when it opens. Payments are still approved one by one."}
          </p>
          {message && (
            <p role="status" className="mt-2 text-xs leading-relaxed text-foreground">
              {message}
            </p>
          )}
        </div>
        <Button
          variant="ghost"
          size="icon"
          className="-mr-2 -mt-2 h-11 w-11 shrink-0 rounded-full text-muted-foreground"
          aria-label="Close"
          disabled={busy}
          onClick={close}
        >
          <X className="size-4!" />
        </Button>
      </div>
      {!done && (
        <div className="mt-3 flex gap-2">
          <Button variant="outline" className="h-11 flex-1" disabled={busy} onClick={close}>
            Not now
          </Button>
          <Button className="h-11 flex-1" disabled={busy} onClick={() => void turnOn()}>
            {busy ? "Waiting for your phone…" : "Turn on"}
          </Button>
        </div>
      )}
    </div>
  );
}
