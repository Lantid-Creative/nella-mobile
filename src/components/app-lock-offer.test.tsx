// The one-time app-lock offer: after a sign-in on a phone that can do a
// device unlock, with app lock off, a card offers it — once per phone, ever.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const secure = new Map<string, string>();
const authenticate = vi.fn(async () => {});
const biometry = { isAvailable: true };
let native = true;
let user: { phone: string } | null = { phone: "8030000901" };

vi.mock("@/lib/native", async (original) => ({
  ...(await original<typeof import("@/lib/native")>()),
  isNativeShell: () => native,
  onAppStateChange: () => () => {},
}));
vi.mock("@/lib/api", async (original) => ({
  ...(await original<typeof import("@/lib/api")>()),
  currentUser: () => user,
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
  BiometricAuth: { authenticate, checkBiometry: async () => biometry },
}));
vi.mock("@tanstack/react-router", () => ({ useNavigate: () => () => {} }));

const OFFER_KEY = "nella.applock.offered.v1";

async function mount() {
  const { AppLockOffer, LOCK_OFFER_DELAY_MS } = await import("./app-lock");
  const lock = await import("@/lib/app-lock");
  const view = render(<AppLockOffer />);
  const signIn = async () => {
    act(() => lock.announceSignIn());
    await act(async () => {
      await vi.advanceTimersByTimeAsync(LOCK_OFFER_DELAY_MS + 50);
    });
  };
  return { view, lock, signIn };
}
const offer = () => screen.queryByTestId("app-lock-offer");

beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers();
  secure.clear();
  localStorage.clear();
  authenticate.mockClear();
  biometry.isAvailable = true;
  native = true;
  user = { phone: "8030000901" };
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("AppLockOffer", () => {
  it("shows nothing until someone signs in, then offers once", async () => {
    const { signIn } = await mount();
    expect(offer()).toBeNull();
    await signIn();
    expect(offer()).not.toBeNull();
    expect(screen.getByText("Lock Nella when you’re away?")).toBeTruthy();
    // Marked as seen the moment it appears.
    expect(localStorage.getItem(OFFER_KEY)).toBe("1");

    // "Not now" is final: the next sign-in does not bring it back.
    fireEvent.click(screen.getByRole("button", { name: "Not now" }));
    expect(offer()).toBeNull();
    await signIn();
    expect(offer()).toBeNull();
  });

  it("is not shown again after a relaunch", async () => {
    localStorage.setItem(OFFER_KEY, "1");
    const { signIn } = await mount();
    await signIn();
    expect(offer()).toBeNull();
  });

  it("turns app lock on after the phone proves its unlock works", async () => {
    const { signIn, lock } = await mount();
    await signIn();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Turn on" }));
      await vi.advanceTimersByTimeAsync(10);
    });
    expect(authenticate).toHaveBeenCalledTimes(1);
    expect(lock.lockEnabled("8030000901")).toBe(true);
    expect(screen.getByText("App lock is on")).toBeTruthy();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2_500);
    });
    expect(offer()).toBeNull();
  });

  it("leaves app lock off when the device unlock is cancelled", async () => {
    authenticate.mockRejectedValueOnce(new Error("cancelled"));
    const { signIn, lock } = await mount();
    await signIn();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Turn on" }));
      await vi.advanceTimersByTimeAsync(10);
    });
    expect(lock.lockEnabled("8030000901")).toBe(false);
    expect(screen.getByRole("status").textContent).toMatch(/Settings → Security/);
  });

  it("is not offered when app lock is already on", async () => {
    secure.set("nella.applock.v1", JSON.stringify({ phone: "8030000901", enabled: true }));
    const { signIn } = await mount();
    await signIn();
    expect(offer()).toBeNull();
    // Not used up: nothing was shown.
    expect(localStorage.getItem(OFFER_KEY)).toBeNull();
  });

  it("is not offered on a phone without a device unlock, in a browser, or signed out", async () => {
    biometry.isAvailable = false;
    let m = await mount();
    await m.signIn();
    expect(offer()).toBeNull();
    m.view.unmount();

    biometry.isAvailable = true;
    user = null;
    m = await mount();
    await m.signIn();
    expect(offer()).toBeNull();
    m.view.unmount();

    user = { phone: "8030000901" };
    native = false;
    m = await mount();
    await m.signIn();
    expect(offer()).toBeNull();
    expect(localStorage.getItem(OFFER_KEY)).toBeNull();
  });
});
