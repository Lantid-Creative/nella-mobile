// Secrets on the device (Dec 2026).
//
// The session tokens and the device id live in the platform's protected
// store: the iOS Keychain (this device only, readable while unlocked) and an
// Android Keystore-encrypted preference file. The WebView's localStorage is
// readable by anything that can read the app's data folder (a rooted phone, a
// backup), so it only remains the fallback for the browser build.
//
// The first read of a key on a phone migrates any older localStorage copy
// into the protected store and deletes the localStorage copy.
import { isNativeShell } from "./native";

type Backend = {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  remove(key: string): Promise<void>;
};

function local(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

const webBackend: Backend = {
  async get(key) {
    return local()?.getItem(key) ?? null;
  },
  async set(key, value) {
    local()?.setItem(key, value);
  },
  async remove(key) {
    local()?.removeItem(key);
  },
};

let nativeBackend: Promise<Backend> | null = null;

function loadNativeBackend(): Promise<Backend> {
  nativeBackend ??= import("@aparajita/capacitor-secure-storage").then(
    async ({ SecureStorage, KeychainAccess }) => {
      // Keychain items never travel to another phone through a backup.
      await SecureStorage.setDefaultKeychainAccess(KeychainAccess.whenUnlockedThisDeviceOnly);
      return {
        get: (key) => SecureStorage.getItem(key),
        set: (key, value) => SecureStorage.setItem(key, value),
        remove: (key) => SecureStorage.removeItem(key),
      } satisfies Backend;
    },
  );
  return nativeBackend;
}

async function backend(): Promise<{ store: Backend; native: boolean }> {
  if (!isNativeShell()) return { store: webBackend, native: false };
  try {
    return { store: await loadNativeBackend(), native: true };
  } catch {
    // The plugin is missing (an old native shell): keep working on the web store.
    return { store: webBackend, native: false };
  }
}

/** Read a secret; on a phone, moves an older localStorage copy into the protected store. */
export async function secureGet(key: string): Promise<string | null> {
  const { store, native } = await backend();
  let value: string | null = null;
  try {
    value = await store.get(key);
  } catch {
    value = null;
  }
  if (!native) return value;
  const legacy = local()?.getItem(key) ?? null;
  if (legacy !== null) {
    if (value === null) {
      try {
        await store.set(key, legacy);
        value = legacy;
      } catch {
        // Could not move it: keep using the old copy rather than signing the customer out.
        return legacy;
      }
    }
    try {
      local()?.removeItem(key);
    } catch {
      /* nothing more to do */
    }
  }
  return value;
}

export async function secureSet(key: string, value: string): Promise<void> {
  const { store } = await backend();
  await store.set(key, value);
}

export async function secureRemove(key: string): Promise<void> {
  const { store, native } = await backend();
  try {
    await store.remove(key);
  } finally {
    if (native) {
      try {
        local()?.removeItem(key);
      } catch {
        /* nothing more to do */
      }
    }
  }
}
