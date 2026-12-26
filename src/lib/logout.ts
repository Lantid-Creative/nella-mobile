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
import { currentUser, signOut } from "./api";
import { clearLockSetting } from "./app-lock";
import { forgetBusiness } from "./business-api";
import { clearPending } from "./payment-reconcile";
import { unregisterPush } from "./push";
import { rememberAccount } from "./remembered-account";

export async function logout(): Promise<void> {
  // The sign-in page greets them by name and asks only for the PIN.
  const user = currentUser();
  if (user?.phone) {
    const national = user.phone.replace(/^234/, "0");
    if (/^0\d{10}$/.test(national)) rememberAccount(national, user.fullName);
  }
  try {
    // While the session is still valid: stop pushes to this phone first.
    await unregisterPush();
    // The business opened on this phone, and its WhatsApp proof, go too.
    await forgetBusiness();
    await signOut();
  } finally {
    clearLockSetting();
    clearPending();
  }
}
