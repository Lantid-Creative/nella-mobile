// Signing out of Nella on this device (Dec 2026).
//
// The session ends here and on the server, and everything this device kept
// for the customer goes with it: push registration, chat transcripts, the
// app-lock setting and any payment record still waiting to be confirmed.
import { signOut } from "./api";
import { clearLockSetting } from "./app-lock";
import { clearAllChats } from "./chat-store";
import { clearPending } from "./payment-reconcile";
import { unregisterPush } from "./push";

export async function logout(): Promise<void> {
  try {
    // While the session is still valid: stop pushes to this phone first.
    await unregisterPush();
    await signOut();
  } finally {
    clearAllChats();
    clearLockSetting();
    clearPending();
  }
}
