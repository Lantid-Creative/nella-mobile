// Signing in on a phone the account has not used: the server holds the
// sign-in (`code_required`) until the WhatsApp code is confirmed.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, __resetForTests, currentUser } from "./api";
import { finishSignInWithCode, signInWithPin } from "./signin-code";

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

let fetchMock: ReturnType<typeof vi.fn>;
function route(handler: (url: string, body: Record<string, unknown>) => Response) {
  fetchMock = vi.fn((input: RequestInfo | URL, init: RequestInit = {}) =>
    Promise.resolve(
      handler(String(input), JSON.parse(String(init.body ?? "{}")) as Record<string, unknown>),
    ),
  );
  vi.stubGlobal("fetch", fetchMock);
}
const bodyOf = (i: number) =>
  JSON.parse(String((fetchMock.mock.calls[i]![1] as RequestInit).body)) as Record<string, unknown>;

const SESSION = {
  ok: true,
  accessToken: "access-token",
  refreshToken: "refresh-token",
  expiresIn: 900,
  user: { phone: "2348030000901", fullName: "ADA OBI", onboardingComplete: true },
};

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  __resetForTests();
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe("signInWithPin, code reuse", () => {
  it("reads a reused code and its time left, and sends resend only when asked", async () => {
    route(() =>
      json({
        ok: false,
        code: "code_required",
        loginToken: "hold-2",
        expiresIn: 412,
        reused: true,
      }),
    );
    const out = await signInWithPin("08030000901", "1357");
    expect(out).toMatchObject({ step: "code", loginToken: "hold-2", expiresIn: 412, reused: true });
    await signInWithPin("08030000901", "1357", { resend: true });
    expect(bodyOf(1)["resend"]).toBe(true);
  });
});

describe("signInWithPin", () => {
  it("tells the server it can show the code step, and signs straight in on a known phone", async () => {
    route(() => json(SESSION));
    const out = await signInWithPin("08030000901", "1357");
    expect(out.step).toBe("done");
    expect(fetchMock.mock.calls[0]![0]).toMatch(/\/api\/mobile\/v1\/auth\/login$/);
    expect(bodyOf(0)).toMatchObject({
      phone: "08030000901",
      pin: "1357",
      capabilities: ["signin_code", "signin_code_reuse"],
    });
    // "resend" is sent only when the customer asks for another code.
    expect("resend" in bodyOf(0)).toBe(false);
    expect(String(bodyOf(0)["deviceId"])).toMatch(/^[0-9a-f]{32}$/);
    expect(currentUser()?.phone).toBe("2348030000901");
  });

  it("stops at the code step on a new phone, without a session", async () => {
    route(() =>
      json({
        ok: false,
        code: "code_required",
        loginToken: "hold-token-1",
        expiresIn: 600,
        message: "We sent a code to your WhatsApp.",
      }),
    );
    const out = await signInWithPin("08030000901", "1357");
    expect(out).toEqual({
      step: "code",
      loginToken: "hold-token-1",
      expiresIn: 600,
      message: "We sent a code to your WhatsApp.",
      channel: "whatsapp",
      reused: false,
    });
    expect(currentUser()).toBeNull();
    // Signing in writes neither the PIN nor the hold token; the log-in screen
    // keeps the hold for the code's lifetime itself (saveSignInHold, tested in
    // src/test/fix-app-auth-profile.test.tsx), and never the PIN.
    const stored = JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage });
    expect(stored).not.toContain("hold-token-1");
    expect(stored).not.toContain("1357");
  });

  it("refuses a code step that came without a hold token", async () => {
    route(() => json({ ok: false, code: "code_required" }));
    await expect(signInWithPin("08030000901", "1357")).rejects.toMatchObject({
      code: "bad_response",
    });
    expect(currentUser()).toBeNull();
  });

  it("passes refusals through as ApiError", async () => {
    route(() => json({ error: { code: "invalid_credentials", message: "Wrong PIN." } }, 401));
    const err = await signInWithPin("08030000901", "9999").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ status: 401, code: "invalid_credentials" });
  });
});

describe("finishSignInWithCode", () => {
  it("checks the code shape before calling the server", async () => {
    route(() => json(SESSION));
    await expect(finishSignInWithCode("hold-token-1", "12345")).rejects.toMatchObject({
      code: "invalid_code",
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("finishes the held sign-in with the code", async () => {
    route(() => json(SESSION));
    const { user } = await finishSignInWithCode("hold-token-1", "123456");
    expect(user.phone).toBe("2348030000901");
    expect(fetchMock.mock.calls[0]![0]).toMatch(/\/api\/mobile\/v1\/auth\/login-code$/);
    expect(bodyOf(0)).toMatchObject({ loginToken: "hold-token-1", code: "123456" });
    expect(String(bodyOf(0)["deviceId"])).toMatch(/^[0-9a-f]{32}$/);
    expect(currentUser()?.phone).toBe("2348030000901");
  });

  it("reports a wrong or expired code and stays signed out", async () => {
    route(() => json({ error: { code: "invalid_code", message: "That code is not right." } }, 422));
    await expect(finishSignInWithCode("hold-token-1", "000000")).rejects.toMatchObject({
      status: 422,
      code: "invalid_code",
    });
    route(() => json({ error: { code: "code_expired", message: "Expired." } }, 422));
    await expect(finishSignInWithCode("hold-token-1", "000000")).rejects.toMatchObject({
      code: "code_expired",
    });
    expect(currentUser()).toBeNull();
  });
});
