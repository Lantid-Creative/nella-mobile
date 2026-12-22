import { useEffect, useState } from "react";
import { BellOff, BellRing } from "lucide-react";
import { Button } from "@/components/ui/button";
import { onAppStateChange } from "@/lib/native";
import { enablePushFromSettings, pushPermission, type PushPermission } from "@/lib/push";

/**
 * Settings → Alerts: whether this phone actually lets Nella notify (Dec 2026
 * push audit). The toggles below only choose WHAT Nella sends; if the phone
 * blocks notifications, none of it arrives, so say so and offer the way back:
 * the system dialog if it was never answered, the phone's own settings once
 * it said no. Re-checked when the customer comes back from those settings.
 * Shows nothing in the browser build (no push there).
 */
export function PhoneNotifications() {
  const [state, setState] = useState<PushPermission | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    const check = () =>
      void pushPermission().then((s) => {
        if (active) setState(s);
      });
    check();
    const stop = onAppStateChange((on) => {
      if (on) check();
    });
    return () => {
      active = false;
      stop();
    };
  }, []);

  if (state === null || state === "unavailable") return null;

  if (state === "granted") {
    return (
      <p className="mb-4 flex items-center gap-2 rounded-2xl border border-border bg-card px-4 py-3 text-sm text-muted-foreground">
        <BellRing className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
        Notifications are on for this phone.
      </p>
    );
  }

  const denied = state === "denied";
  return (
    <div className="mb-4 rounded-2xl border border-border bg-card p-4">
      <p className="flex items-center gap-2 text-sm font-bold text-foreground">
        <BellOff className="h-4 w-4 shrink-0 text-destructive" aria-hidden="true" />
        Notifications are off on this phone
      </p>
      <p className="mt-1 text-sm text-muted-foreground">
        {denied
          ? "Your phone is blocking Nella's alerts, so you won't hear when money lands or a payment finishes. Open your phone's settings, tap Notifications and allow them."
          : "Turn them on to hear when money lands, a payment finishes or someone signs in to your account."}
      </p>
      <Button
        className="mt-3 h-11 w-full"
        disabled={busy}
        onClick={() => {
          setBusy(true);
          void enablePushFromSettings()
            .then(setState)
            .finally(() => setBusy(false));
        }}
      >
        {denied ? "Open phone settings" : "Turn on notifications"}
      </Button>
    </div>
  );
}
