// Saved payees changed somewhere (Beneficiaries sheet, Saved payees card):
// the chat re-reads its payee list, so "Send money" never offers a payee the
// customer just removed (audit 2, app-money-views-8).
export const PAYEES_CHANGED = "nella-payees-changed";

export function announcePayeesChanged(): void {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(PAYEES_CHANGED));
}
