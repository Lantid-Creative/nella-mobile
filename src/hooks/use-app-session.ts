import { useEffect } from "react";
import { useNavigate } from "@tanstack/react-router";
import { NO_PERSONAL_EVENT, UNAUTHORIZED_EVENT } from "@/lib/api";
import { setNoPersonalNotice } from "@/lib/account-side";
import { setBusinessIntent } from "@/lib/business-api";
import { BUSINESS_RETURN_EVENT, initBusinessDeepLinks } from "@/lib/deep-links";
import { APP_RESUME_EVENT, isNativeShell, onAppStateChange } from "@/lib/native";

/**
 * App-wide session plumbing:
 *  - a session that can no longer be refreshed sends the customer to /auth
 *    (which explains why) from whatever screen they are on;
 *  - a personal-banking call refused for a business-only sign-in goes to the
 *    business side, which offers to open or link a personal account;
 *  - coming back to the foreground is announced as APP_RESUME_EVENT so the
 *    chat can refresh the account and settle unconfirmed payments;
 *  - the WhatsApp connect page's return link (creative.lantid.nella://business
 *    ?whatsapp=done) closes the in-app browser, opens the sales agent's setup
 *    and announces BUSINESS_RETURN_EVENT so it asks how the connection ended.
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
    const stopBusiness = initBusinessDeepLinks(() => {
      if (isNativeShell())
        void import("@capacitor/browser")
          .then(({ Browser }) => Browser.close())
          .catch(() => undefined);
      if (window.location.pathname.replace(/\/+$/, "") === "/business") {
        window.dispatchEvent(new Event(BUSINESS_RETURN_EVENT));
        return;
      }
      setBusinessIntent("agent");
      navigate({ to: "/business" });
    });
    return () => {
      window.removeEventListener(UNAUTHORIZED_EVENT, expired);
      window.removeEventListener(NO_PERSONAL_EVENT, noPersonal);
      stop();
      stopBusiness();
    };
  }, [navigate]);
}
