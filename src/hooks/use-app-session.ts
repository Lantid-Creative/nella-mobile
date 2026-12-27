import { useEffect } from "react";
import { useNavigate } from "@tanstack/react-router";
import { NO_PERSONAL_EVENT, UNAUTHORIZED_EVENT } from "@/lib/api";
import { setNoPersonalNotice } from "@/lib/account-side";
import { APP_RESUME_EVENT, onAppStateChange } from "@/lib/native";

/**
 * App-wide session plumbing:
 *  - a session that can no longer be refreshed sends the customer to /auth
 *    (which explains why) from whatever screen they are on;
 *  - a personal-banking call refused for a business-only sign-in goes to the
 *    business side, which offers to open or link a personal account;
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
    const noPersonal = () => {
      if (window.location.pathname.replace(/\/+$/, "") === "/business") return;
      setNoPersonalNotice(
        "That needs a personal Nella account. Open one here, or link the one you have on another number.",
      );
      navigate({ to: "/business", replace: true });
    };
    window.addEventListener(NO_PERSONAL_EVENT, noPersonal);
    const stop = onAppStateChange((active) => {
      if (active) window.dispatchEvent(new Event(APP_RESUME_EVENT));
    });
    return () => {
      window.removeEventListener(UNAUTHORIZED_EVENT, expired);
      window.removeEventListener(NO_PERSONAL_EVENT, noPersonal);
      stop();
    };
  }, [navigate]);
}
