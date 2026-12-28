import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { __resetForTests, currentUser, initSession } from "./api";
import { logout } from "./logout";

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

beforeEach(() => {
  localStorage.clear();
  __resetForTests();
  localStorage.setItem(
    "nella.auth.v1",
    JSON.stringify({
      accessToken: "a1",
      refreshToken: "r1",
      expiresAt: Date.now() + 900_000,
      user: USER,
    }),
  );
  localStorage.setItem(
    "nella.chat.v2.2348012345678",
    JSON.stringify([{ id: "m1", role: "user", text: "hi", at: 1 }]),
  );
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("logout (owner, 28 Dec 2026: sign-out dragged)", () => {
  it("leaves at once while the network hangs, then tells the server with the captured token", async () => {
    const seen: { url: string; auth: string | undefined }[] = [];
    // Every request hangs forever: a dead connection.
    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL, init: RequestInit = {}) => {
        seen.push({
          url: String(input),
          auth: (init.headers as Record<string, string> | undefined)?.["authorization"],
        });
        return new Promise<Response>(() => undefined);
      }),
    );
    await initSession();
    expect(currentUser()?.phone).toBe(USER.phone);

    const started = Date.now();
    await logout();
    expect(Date.now() - started).toBeLessThan(500);

    expect(currentUser()).toBeNull();
    expect(localStorage.getItem("nella.auth.v1")).toBeNull();
    // The chat stays on the phone.
    expect(localStorage.getItem("nella.chat.v2.2348012345678")).toContain("hi");
    // The server half runs in the background with the token taken before it left.
    await vi.waitFor(() => expect(seen.some((c) => c.url.includes("/auth/logout"))).toBe(true));
    expect(seen.find((c) => c.url.includes("/auth/logout"))?.auth).toBe("Bearer a1");
    // No push/remove or business/forget: the server's logout does that.
    expect(seen.some((c) => /push\/remove|business\/forget/.test(c.url))).toBe(false);
  });
});
