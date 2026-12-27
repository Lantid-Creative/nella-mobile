// Signing out of Nella on this device (Dec 2026).
//
// The session ends here and on the server, and what would act for the
// customer goes with it: push registration, the app-lock setting and any
// payment record still waiting to be confirmed.
//
// The chat transcript stays (owner, Dec 2026): signing back in brings the
// conversation back. It is saved per phone number (another customer signing
// in on this phone never sees it) and holds plain words only, with amounts
// and account numbers masked (chat-store.ts). clearAllChats() remains for
// removing them on purpose.
import { currentUser, hasPersonalAccount, signOut } from "./api";
import { clearLockSetting } from "./app-lock";
import { forgetBusiness } from "./business-api";
import { clearPending } from "./payment-reconcile";
import { unregisterPush } from "./push";
import { rememberAccount } from "./remembered-account";

/**
 * A clean-up step that may not hold up signing out: a native plugin that never
 * answers or a slow network used to leave the session on the phone, and the
 * sign-in page then sent the customer straight back to the chat (owner, 27 Dec
 * 2026: "log out is not working").
 */
export function bestEffort(step: () => Promise<unknown>, ms = 4_000): Promise<void> {
  return new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, ms);
    let run: Promise<unknown>;
    try {
      run = step();
    } catch {
      run = Promise.resolve();
    }
    run.then(
      () => {
        clearTimeout(timer);
        resolve();
      },
      () => {
        clearTimeout(timer);
        resolve();
      },
    );
  });
}

export async function logout(): Promise<void> {
  // The sign-in page greets them by name and asks only for the PIN.
  const user = currentUser();
  if (user?.phone) {
    const national = user.phone.replace(/^234/, "0");
    // A business-only sign-in is remembered as one: its Forgot PIN is the WhatsApp code.
    if (/^0\d{10}$/.test(national))
      rememberAccount(national, user.fullName, !hasPersonalAccount(user));
  }
  try {
    // While the session is still valid: stop pushes to this phone first, and
    // the business opened on this phone (with its WhatsApp proof) goes too.
    // Both at once, each with a time limit: neither can stop the sign-out.
    await Promise.all([bestEffort(unregisterPush), bestEffort(forgetBusiness)]);
  } finally {
    // signOut drops the session on the phone first, then tells the server.
    await bestEffort(signOut, 9_000);
    clearLockSetting();
    clearPending();
  }
}
