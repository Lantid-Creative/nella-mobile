import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { LockKeyhole } from "lucide-react";
import { Button } from "@/components/ui/button";
import { NellaMascot } from "@/components/nella-mascot";
import { useBackHandler } from "@/hooks/use-back-handler";
import { currentUser, initSession } from "@/lib/api";
import { lockEnabled, shouldRelock, verifyDeviceOwner } from "@/lib/app-lock";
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

  useEffect(() => {
    if (!isNativeShell()) return;
    let cancelled = false;
    void initSession().then(() => {
      if (cancelled || !lockEnabled(currentUser()?.phone)) return;
      setLocked(true);
      void unlock();
    });
    const stop = onAppStateChange((active) => {
      if (prompting.current) return;
      if (!active) {
        awayAt.current ??= Date.now();
        return;
      }
      const away = awayAt.current;
      awayAt.current = null;
      if (lockEnabled(currentUser()?.phone) && shouldRelock(away)) {
        setLocked(true);
        void unlock();
      }
    });
    return () => {
      cancelled = true;
      stop();
    };
  }, [unlock]);

  // Locked: back must not close or open anything behind the lock — it leaves
  // the app, as on the phone's own lock screen.
  useBackHandler(locked, () => {
    if (isNativeShell()) void import("@capacitor/app").then(({ App }) => App.exitApp());
  });

  if (!locked) return null;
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
    </div>
  );
}
