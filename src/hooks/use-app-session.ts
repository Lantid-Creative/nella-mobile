import { useEffect } from "react";
import { useNavigate } from "@tanstack/react-router";
import { UNAUTHORIZED_EVENT } from "@/lib/api";
import { APP_RESUME_EVENT, onAppStateChange } from "@/lib/native";

/**
 * App-wide session plumbing:
 *  - a session that can no longer be refreshed sends the customer to /auth
 *    (which explains why) from whatever screen they are on;
 *  - coming back to the foreground is announced as APP_RESUME_EVENT so the
 *    chat can refresh the account and settle unconfirmed payments.
 */
export function useAppSession() {
  const navigate = useNavigate();
  useEffect(() => {
    const expired = () => {
      if (window.location.pathname.replace(/\/+$/, "") !== "/auth")
        navigate({ to: "/auth", replace: true });
    };
    window.addEventListener(UNAUTHORIZED_EVENT, expired);
    const stop = onAppStateChange((active) => {
      if (active) window.dispatchEvent(new Event(APP_RESUME_EVENT));
    });
    return () => {
      window.removeEventListener(UNAUTHORIZED_EVENT, expired);
      stop();
    };
  }, [navigate]);
}
