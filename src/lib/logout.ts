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
import { currentUser, endSessionLocally, hasPersonalAccount, logoutOnServer } from "./api";
import { clearLockSetting } from "./app-lock";
import { forgetBiometricLocally, revokeBiometricOnServer } from "./biometric-approval";
import { closeBusiness, forgetBusinessHome } from "./business-api";
import { clearInboxCursor } from "./converse";
import { clearPending } from "./payment-reconcile";
import { forgetPushLocally } from "./push";
import { rememberAccount } from "./remembered-account";
import { clearWhatsAppCursor } from "./whatsapp-sync";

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

/** A phone-side step with a time limit: a native plugin that never answers can’t hold it up. */
function within<T>(run: () => Promise<T>, fallback: T, ms = 1_500): Promise<T> {
  return new Promise<T>((resolve) => {
    const timer = setTimeout(() => resolve(fallback), ms);
    let step: Promise<T>;
    try {
      step = run();
    } catch {
      step = Promise.resolve(fallback);
    }
    step.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      () => {
        clearTimeout(timer);
        resolve(fallback);
      },
    );
  });
}

/**
 * Sign out at once (owner, 28 Dec 2026: "the log out is slow and drags
 * badly"). Everything on the phone goes now, with no network awaited; the
 * server is told afterwards in the background with the token captured first.
 * Its logout revokes the session, this device’s push tokens and the business
 * opened here, so push/remove and business/forget are not needed. If the app
 * is closed before that finishes, the tokens are already gone from the phone
 * and the session runs out on the server.
 */
export async function logout(): Promise<void> {
  // The sign-in page greets them by name and asks only for the PIN.
  const user = currentUser();
  const phone = user?.phone ?? "";
  if (user?.phone) {
    const national = user.phone.replace(/^234/, "0");
    // A business-only sign-in is remembered as one: its Forgot PIN is the WhatsApp code.
    if (/^0\d{10}$/.test(national))
      rememberAccount(national, user.fullName, !hasPersonalAccount(user));
  }
  const [token, keyId] = await Promise.all([
    within(endSessionLocally, null),
    phone ? within(() => forgetBiometricLocally(phone), null) : Promise.resolve(null),
    within(closeBusiness, undefined),
  ]);
  forgetBusinessHome();
  forgetPushLocally();
  clearLockSetting();
  clearPending();
  if (phone) {
    clearInboxCursor(phone);
    clearWhatsAppCursor(phone);
  }
  if (token)
    void (async () => {
      if (keyId) await revokeBiometricOnServer(keyId, token);
      await logoutOnServer(token);
    })().catch(() => undefined);
}
