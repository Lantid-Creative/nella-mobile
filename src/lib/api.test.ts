import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ApiError,
  UNAUTHORIZED_EVENT,
  __resetForTests,
  balance,
  currentUser,
  initSession,
  signIn,
  signOut,
  storageSettled,
  takeSignedOutReason,
} from "./api";

const USER = {
  phone: "2348012345678",
  fullName: "Ada Obi",
  tier: 1,
  status: "active",
  accountNumber: "1000000001",
  bankName: "VFD",
  onboardingComplete: true,
  kycStep: 3,
};

type Handler = (url: string, init: RequestInit) => Response | Promise<Response>;

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function storeSession(expiresInMs: number, accessToken = "a1", refreshToken = "r1") {
  localStorage.setItem(
    "nella.auth.v1",
    JSON.stringify({ accessToken, refreshToken, expiresAt: Date.now() + expiresInMs, user: USER }),
  );
}

let fetchMock: ReturnType<typeof vi.fn>;
function route(handler: Handler) {
  fetchMock = vi.fn((input: RequestInfo | URL, init: RequestInit = {}) =>
    Promise.resolve(handler(String(input), init)),
  );
  vi.stubGlobal("fetch", fetchMock);
}
const calls = (part: string) =>
  fetchMock.mock.calls.filter(([url]) => String(url).includes(part)).length;
const header = (init: RequestInit, name: string) =>
  (init.headers as Record<string, string> | undefined)?.[name];

beforeEach(() => {
  localStorage.clear();
  __resetForTests();
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe("api session", () => {
  it("loads the stored session and keeps a stable device id", async () => {
    storeSession(10 * 60_000);
    route(() => json({}));
    await initSession();
    await storageSettled();
    expect(currentUser()?.phone).toBe(USER.phone);
    const id = localStorage.getItem("nella.device.v1");
    expect(id).toMatch(/^[0-9a-f]{32}$/);
  });

  it("sends the device id with authenticated calls", async () => {
    storeSession(10 * 60_000);
    route((url, init) => {
      expect(header(init, "authorization")).toBe("Bearer a1");
      expect(header(init, "x-nella-device")).toMatch(/^[0-9a-f]{32}$/);
      return json({
        balanceMinor: 100,
        currency: "NGN",
        accountNumber: "1",
        bankName: "VFD",
        asOf: "",
      });
    });
    await balance();
    expect(calls("/balance")).toBe(1);
  });

  it("refreshes once for many concurrent 401s (single flight)", async () => {
    storeSession(10 * 60_000);
    let refreshes = 0;
    route(async (url, init) => {
      if (url.includes("/auth/refresh")) {
        refreshes += 1;
        await new Promise((r) => setTimeout(r, 10));
        return json({ ok: true, accessToken: "a2", refreshToken: "r2", expiresIn: 900 });
      }
      if (header(init, "authorization") === "Bearer a1")
        return json({ error: { code: "unauthorized", message: "expired" } }, 401);
      return json({
        balanceMinor: 5,
        currency: "NGN",
        accountNumber: "1",
        bankName: "VFD",
        asOf: "",
      });
    });
    const results = await Promise.all([balance(), balance(), balance()]);
    expect(results.map((r) => r.balanceMinor)).toEqual([5, 5, 5]);
    expect(refreshes).toBe(1);
  });

  it("refreshes before the token runs out instead of waiting for a 401", async () => {
    storeSession(30_000);
    const order: string[] = [];
    route((url, init) => {
      if (url.includes("/auth/refresh")) {
        order.push("refresh");
        expect(JSON.parse(String(init.body))).toMatchObject({ refreshToken: "r1" });
        return json({ ok: true, accessToken: "a2", refreshToken: "r2", expiresIn: 900 });
      }
      order.push(header(init, "authorization") ?? "");
      return json({
        balanceMinor: 1,
        currency: "NGN",
        accountNumber: "1",
        bankName: "VFD",
        asOf: "",
      });
    });
    await balance();
    expect(order).toEqual(["refresh", "Bearer a2"]);
    await storageSettled();
    const stored = JSON.parse(localStorage.getItem("nella.auth.v1") || "{}");
    expect(stored.refreshToken).toBe("r2");
  });

  it("a refused refresh signs out and announces it", async () => {
    storeSession(10 * 60_000);
    const seen = vi.fn();
    window.addEventListener(UNAUTHORIZED_EVENT, seen);
    route((url) =>
      url.includes("/auth/refresh")
        ? json({ error: { code: "invalid_refresh", message: "no" } }, 401)
        : json({ error: { code: "unauthorized", message: "expired" } }, 401),
    );
    await expect(balance()).rejects.toMatchObject({ status: 401, code: "unauthorized" });
    expect(currentUser()).toBeNull();
    expect(seen).toHaveBeenCalledTimes(1);
    expect(takeSignedOutReason()).toMatch(/session expired/i);
    window.removeEventListener(UNAUTHORIZED_EVENT, seen);
  });

  it("an offline refresh keeps the session", async () => {
    storeSession(10 * 60_000);
    route((url) => {
      if (url.includes("/auth/refresh")) throw new TypeError("network down");
      return json({ error: { code: "unauthorized", message: "expired" } }, 401);
    });
    await expect(balance()).rejects.toMatchObject({ status: 0, code: "offline" });
    expect(currentUser()?.phone).toBe(USER.phone);
  });

  it("turns the error envelope into an ApiError", async () => {
    storeSession(10 * 60_000);
    route(() => json({ error: { code: "kyc_required", message: "Finish setup first." } }, 403));
    const error = await balance().catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      status: 403,
      code: "kyc_required",
      message: "Finish setup first.",
    });
  });

  it("falls back to a generic message when the body is not JSON", async () => {
    storeSession(10 * 60_000);
    route(() => new Response("<html>bad gateway</html>", { status: 502 }));
    await expect(balance()).rejects.toMatchObject({ status: 502, code: "http_502" });
  });

  it("sign-in stores the session; sign-out removes it before the server call", async () => {
    route((url) =>
      url.includes("/auth/login")
        ? json({ ok: true, accessToken: "a9", refreshToken: "r9", expiresIn: 900, user: USER })
        : json({ ok: true }),
    );
    await signIn("2348012345678", "1234");
    expect(currentUser()?.fullName).toBe("Ada Obi");
    await signOut();
    expect(currentUser()).toBeNull();
    expect(localStorage.getItem("nella.auth.v1")).toBeNull();
    expect(calls("/auth/logout")).toBe(1);
  });

  it("never signs in from a reply that granted no session", async () => {
    for (const body of [
      { ok: false, code: "bad_pin", message: "Wrong PIN. 4 tries left." },
      { ok: true, user: USER },
      {},
    ]) {
      route(() => json(body));
      await expect(signIn("2348012345678", "1234")).rejects.toBeInstanceOf(ApiError);
      expect(currentUser()).toBeNull();
      expect(localStorage.getItem("nella.auth.v1")).toBeNull();
    }
  });
});
