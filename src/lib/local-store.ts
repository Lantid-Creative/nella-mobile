// Non-secret device storage (localStorage) with a visible warning when a write fails.
// Secrets (tokens, device id) never go here: they use secure-store.ts.
export const STORAGE_NOTICE =
  "Nella couldn’t save this change on this device. It may be lost when you close the app.";

export function storageWarning() {
  window.dispatchEvent(new CustomEvent("nella-storage-warning", { detail: STORAGE_NOTICE }));
}

export function readStoredValue(key: string): unknown {
  try {
    const value = localStorage.getItem(key);
    return value === null ? undefined : JSON.parse(value);
  } catch {
    storageWarning();
    return undefined;
  }
}

export function writeStoredValue(key: string, value: unknown): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    storageWarning();
    return false;
  }
}

export function removeStoredValue(key: string): boolean {
  try {
    localStorage.removeItem(key);
    return true;
  } catch {
    storageWarning();
    return false;
  }
}
