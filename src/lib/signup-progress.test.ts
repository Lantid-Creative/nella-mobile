// A sign-up in progress survives leaving the app to read the code — but only
// the phone number, the step and the sign-up token are ever kept (30 minutes
// at most). The NIN, BVN, date of birth, address and PIN are never written.
import { beforeEach, describe, expect, it, vi } from "vitest";

const secure = new Map<string, string>();
let native = false;

vi.mock("./native", async (original) => ({
  ...(await original<typeof import("./native")>()),
  isNativeShell: () => native,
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

import {
  SIGNUP_RESUME_MS,
  clearSignupProgress,
  loadSignupProgress,
  saveSignupProgress,
  startSignup,
  verifySignup,
} from "./signup";

const KEY = "nella.signup.progress.v1";
const PHONE = "08030000901";
const TOKEN = "tok_abcdefghijklmnopqrstuvwxyz";
const T0 = 1_800_000_000_000;
const MIN = 60_000;

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

beforeEach(() => {
  native = false;
  secure.clear();
  localStorage.clear();
  sessionStorage.clear();
  vi.unstubAllGlobals();
});

describe("sign-up progress (browser: sessionStorage)", () => {
  it("resumes at the code step while the code can still be right", async () => {
    await saveSignupProgress(
      { phone: PHONE, step: "otp", token: "", tokenExpiresAt: 0, smsAvailable: true },
      T0,
    );
    expect(await loadSignupProgress(T0 + 5 * MIN)).toEqual({
      phone: PHONE,
      step: "otp",
      token: "",
      tokenExpiresAt: 0,
      smsAvailable: true,
      channel: "whatsapp",
      lostAnswers: false,
    });
    // Ten minutes on the code is dead: back to the number, kept filled in.
    expect(await loadSignupProgress(T0 + 11 * MIN)).toMatchObject({ phone: PHONE, step: "phone" });
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it("resumes at the NIN with the token, and says typed answers were not kept", async () => {
    await saveSignupProgress(
      {
        phone: PHONE,
        step: "address",
        token: TOKEN,
        tokenExpiresAt: T0 + 20 * MIN,
        smsAvailable: false,
      },
      T0,
    );
    expect(await loadSignupProgress(T0 + 3 * MIN)).toEqual({
      phone: PHONE,
      step: "nin",
      token: TOKEN,
      tokenExpiresAt: T0 + 20 * MIN,
      smsAvailable: false,
      channel: "whatsapp",
      lostAnswers: true,
    });
    // The token has run out: start again from the number.
    expect(await loadSignupProgress(T0 + 19.5 * MIN)).toMatchObject({
      step: "phone",
      token: "",
      lostAnswers: true,
    });
  });

  it("forgets everything after 30 minutes, and anything malformed", async () => {
    await saveSignupProgress(
      { phone: PHONE, step: "otp", token: "", tokenExpiresAt: 0, smsAvailable: false },
      T0,
    );
    expect(await loadSignupProgress(T0 + SIGNUP_RESUME_MS + 1)).toBeNull();
    expect(sessionStorage.getItem(KEY)).toBeNull();

    sessionStorage.setItem(KEY, "{not json");
    expect(await loadSignupProgress(T0)).toBeNull();
    sessionStorage.setItem(KEY, JSON.stringify({ phone: "123", step: "otp", savedAt: T0 }));
    expect(await loadSignupProgress(T0)).toBeNull();
    // Saved "in the future" (clock changed): not trusted.
    sessionStorage.setItem(KEY, JSON.stringify({ phone: PHONE, step: "otp", savedAt: T0 + MIN }));
    expect(await loadSignupProgress(T0)).toBeNull();
    expect(sessionStorage.getItem(KEY)).toBeNull();
  });

  it("never writes the NIN, BVN, date of birth, address or PIN", async () => {
    const sneaky = {
      phone: PHONE,
      step: "pinConfirm",
      token: TOKEN,
      tokenExpiresAt: T0 + 20 * MIN,
      smsAvailable: false,
      nin: "11111111111",
      bvn: "22222222222",
      dob: "1990-04-02",
      address: "12 Adeola Odeku Street, Lagos",
      pin: "1357",
    } as unknown as Parameters<typeof saveSignupProgress>[0];
    await saveSignupProgress(sneaky, T0);
    const raw = sessionStorage.getItem(KEY) ?? "";
    expect(Object.keys(JSON.parse(raw) as object).sort()).toEqual([
      "channel",
      "phone",
      "savedAt",
      "smsAvailable",
      "step",
      "token",
      "tokenExpiresAt",
    ]);
    for (const secret of ["11111111111", "22222222222", "1990-04-02", "Adeola", "1357"])
      expect(raw).not.toContain(secret);
    // And a stored copy that somehow carried them is not handed back.
    sessionStorage.setItem(KEY, JSON.stringify({ ...sneaky, savedAt: T0 }));
    const back = await loadSignupProgress(T0 + MIN);
    expect(Object.keys(back ?? {}).sort()).toEqual([
      "channel",
      "lostAnswers",
      "phone",
      "smsAvailable",
      "step",
      "token",
      "tokenExpiresAt",
    ]);
    expect(localStorage.length).toBe(0);
  });

  it("is removed on request", async () => {
    await saveSignupProgress(
      { phone: PHONE, step: "otp", token: "", tokenExpiresAt: 0, smsAvailable: false },
      T0,
    );
    await clearSignupProgress();
    expect(sessionStorage.getItem(KEY)).toBeNull();
    expect(await loadSignupProgress(T0)).toBeNull();
  });
});

describe("sign-up progress (phone: protected store)", () => {
  it("lives in the Keychain / Keystore, never in web storage, and survives a relaunch", async () => {
    native = true;
    await saveSignupProgress(
      {
        phone: PHONE,
        step: "nin",
        token: TOKEN,
        tokenExpiresAt: T0 + 20 * MIN,
        smsAvailable: false,
      },
      T0,
    );
    expect(secure.has(KEY)).toBe(true);
    expect(sessionStorage.length).toBe(0);
    expect(localStorage.length).toBe(0);
    // A relaunch: fresh module state, same protected store.
    vi.resetModules();
    const again = await import("./signup");
    expect(await again.loadSignupProgress(T0 + 2 * MIN)).toMatchObject({
      phone: PHONE,
      step: "nin",
      token: TOKEN,
      lostAnswers: false,
    });
    await again.clearSignupProgress();
    expect(secure.has(KEY)).toBe(false);
  });
});

describe("sign-up code by SMS", () => {
  it("asks for SMS only when told to, and reports what the server offers", async () => {
    const fetchMock = vi.fn((_input: RequestInfo | URL, _init: RequestInit = {}) =>
      Promise.resolve(json({ ok: true, expiresIn: 600, channel: "sms", sms: true })),
    );
    vi.stubGlobal("fetch", fetchMock);
    await expect(startSignup(PHONE, "sms")).resolves.toEqual({
      phone: PHONE,
      channel: "sms",
      smsAvailable: true,
    });
    expect(JSON.parse(String(fetchMock.mock.calls[0]![1]!.body))).toEqual({
      phone: PHONE,
      channel: "sms",
    });
  });

  it("carries the server's SMS offer on an unreachable WhatsApp, and the token lifetime", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() =>
        Promise.resolve(json({ ok: false, code: "unreachable", message: "x", sms: true })),
      ),
    );
    await expect(startSignup(PHONE)).rejects.toMatchObject({
      code: "unreachable",
      smsAvailable: true,
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.resolve(json({ ok: true, signupToken: TOKEN, expiresIn: 900 }))),
    );
    await expect(verifySignup(PHONE, "123456")).resolves.toEqual({
      signupToken: TOKEN,
      expiresIn: 900,
    });
  });
});
