// The app-lock setting and the biometric-approval marker live in the
// protected store on the phone (Keychain / Keystore), not in localStorage.
import { act, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const secure = new Map<string, string>();
const authenticate = vi.fn(() => new Promise<void>(() => {}));

vi.mock("./native", async (original) => ({
  ...(await original<typeof import("./native")>()),
  isNativeShell: () => true,
  onAppStateChange: () => () => {},
}));
vi.mock("@aparajita/capacitor-secure-storage", () => ({
  KeychainAccess: { whenUnlockedThisDeviceOnly: 0 },
  SecureStorage: {
    setDefaultKeychainAccess: async () => {},
    getItem: async (key: string) => secure.get(key) ?? null,
    setItem: async (key: string, value: string) => void secure.set(key, value),
    removeItem: async (key: string) => void secure.delete(key),
  },
}));
vi.mock("@aparajita/capacitor-biometric-auth", () => ({
  BiometricAuth: { authenticate, checkBiometry: async () => ({ isAvailable: true }) },
}));
vi.mock("@tanstack/react-router", () => ({ useNavigate: () => () => {} }));

const PHONE = "8012345678";
const LOCK_KEY = "nella.applock.v1";
const FLAG_KEY = `nella.biometric.on.${PHONE}`;

beforeEach(() => {
  vi.resetModules();
  secure.clear();
  localStorage.clear();
  authenticate.mockClear();
});

describe("app-lock setting", () => {
  it("is unknown until read, then moves an old localStorage copy into the protected store", async () => {
    localStorage.setItem(LOCK_KEY, JSON.stringify({ phone: PHONE, enabled: true }));
    const lock = await import("./app-lock");
    expect(lock.lockState(PHONE)).toBe("unknown");
    expect(lock.lockEnabled(PHONE)).toBe(false);
    await lock.loadLockSetting();
    expect(lock.lockState(PHONE)).toBe("on");
    expect(localStorage.getItem(LOCK_KEY)).toBeNull();
    expect(JSON.parse(secure.get(LOCK_KEY) ?? "null")).toEqual({ phone: PHONE, enabled: true });
  });

  it("is saved to and cleared from the protected store only", async () => {
    const lock = await import("./app-lock");
    await lock.loadLockSetting();
    expect(lock.lockState(PHONE)).toBe("off");
    expect(await lock.setLockEnabled(PHONE, true)).toBe(true);
    expect(lock.lockEnabled(PHONE)).toBe(true);
    expect(localStorage.getItem(LOCK_KEY)).toBeNull();
    expect(secure.has(LOCK_KEY)).toBe(true);
    expect(lock.lockEnabled("8099999999")).toBe(false);
    lock.clearLockSetting();
    expect(lock.lockState(PHONE)).toBe("off");
    await vi.waitFor(() => expect(secure.has(LOCK_KEY)).toBe(false));
  });

  it("a change made while the first read is in flight wins", async () => {
    secure.set(LOCK_KEY, JSON.stringify({ phone: PHONE, enabled: true }));
    const lock = await import("./app-lock");
    const reading = lock.loadLockSetting();
    lock.clearLockSetting();
    await reading;
    expect(lock.lockState(PHONE)).toBe("off");
  });
});

describe("biometric-approval marker", () => {
  it("reads as off until loaded, and migrates the old localStorage copy", async () => {
    localStorage.setItem(FLAG_KEY, "1");
    const bio = await import("./biometric-approval");
    expect(bio.biometricEnabled(PHONE)).toBe(false);
    await bio.loadBiometricFlag(PHONE);
    expect(bio.biometricEnabled(PHONE)).toBe(true);
    expect(localStorage.getItem(FLAG_KEY)).toBeNull();
    expect(secure.get(FLAG_KEY)).toBe("1");
  });

  it("is cleared from the protected store when the key leaves the phone", async () => {
    secure.set(FLAG_KEY, "1");
    const bio = await import("./biometric-approval");
    await bio.loadBiometricFlag(PHONE);
    await bio.forgetBiometricLocally(PHONE);
    expect(bio.biometricEnabled(PHONE)).toBe(false);
    expect(secure.has(FLAG_KEY)).toBe(false);
  });
});

describe("<AppLock />", () => {
  const signIn = () =>
    secure.set(
      "nella.auth.v1",
      JSON.stringify({
        accessToken: "test-access",
        refreshToken: "test-refresh",
        expiresAt: Date.now() + 3_600_000,
        user: { phone: PHONE },
      }),
    );

  it("covers the app until the setting is read, then asks for the device unlock", async () => {
    signIn();
    secure.set(LOCK_KEY, JSON.stringify({ phone: PHONE, enabled: true }));
    const { AppLock } = await import("@/components/app-lock");
    const { container } = render(<AppLock />);
    // Before any read has finished: covered, not yet the lock screen.
    expect(container.querySelector("[data-app-lock]")).not.toBeNull();
    expect(await screen.findByText("Nella is locked")).toBeTruthy();
    await vi.waitFor(() => expect(authenticate).toHaveBeenCalled());
  });

  it("lifts the cover when the lock is off", async () => {
    signIn();
    const { AppLock } = await import("@/components/app-lock");
    const { container } = render(<AppLock />);
    expect(container.querySelector("[data-app-lock]")).not.toBeNull();
    await vi.waitFor(() => expect(container.querySelector("[data-app-lock]")).toBeNull());
    expect(authenticate).not.toHaveBeenCalled();
  });

  it("shows the lock screen when the protected store never answers", async () => {
    vi.useFakeTimers();
    try {
      signIn();
      const lock = await import("./app-lock");
      vi.spyOn(lock, "loadLockSetting").mockReturnValue(new Promise(() => {}));
      const { AppLock } = await import("@/components/app-lock");
      render(<AppLock />);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(3_100);
      });
      expect(screen.getByText("Nella is locked")).toBeTruthy();
    } finally {
      vi.useRealTimers();
    }
  });
});
