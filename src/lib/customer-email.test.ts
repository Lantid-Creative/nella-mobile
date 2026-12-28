import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { __resetForTests, currentUser, initSession, readPublicUser } from "./api";
import {
  emailReceipt,
  emailState,
  maskEmail,
  resendEmailCode,
  saveEmail,
  verifyEmail,
} from "./customer-email";

const USER = {
  phone: "2348012345678",
  fullName: "Ada Obi",
  tier: 1,
  status: "active",
  accountNumber: "1000000001",
  bankName: "VFD",
  onboardingComplete: true,
  kycStep: 3,
  email: "ada@gmail.com",
  emailVerified: false,
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

let calls: { url: string; method: string; body: unknown }[] = [];
function route(handler: (url: string) => Response) {
  calls = [];
  vi.stubGlobal(
    "fetch",
    vi.fn((input: RequestInfo | URL, init: RequestInit = {}) => {
      calls.push({
        url: String(input),
        method: init.method ?? "GET",
        body: init.body ? (JSON.parse(String(init.body)) as unknown) : undefined,
      });
      return Promise.resolve(handler(String(input)));
    }),
  );
}

function signIn(user: Record<string, unknown>) {
  localStorage.setItem(
    "nella.auth.v1",
    JSON.stringify({
      accessToken: "a1",
      refreshToken: "r1",
      expiresAt: Date.now() + 3_600_000,
      user,
    }),
  );
}

beforeEach(async () => {
  localStorage.clear();
  __resetForTests();
  signIn(USER);
  await initSession();
});
afterEach(() => vi.unstubAllGlobals());

describe("customer email", () => {
  it("reads email and emailVerified from the session user; an older server sends neither", () => {
    expect(readPublicUser(USER)).toMatchObject({ email: "ada@gmail.com", emailVerified: false });
    expect(readPublicUser({ ...USER, emailVerified: true }).emailVerified).toBe(true);
    const old = readPublicUser({ phone: "2348012345678" });
    expect(old.email).toBeNull();
    expect(old.emailVerified).toBe(false);
    // Verified without an address is not verified.
    expect(readPublicUser({ phone: "1", email: "", emailVerified: true }).emailVerified).toBe(
      false,
    );
  });

  it("hides email features on a business-only sign-in", async () => {
    __resetForTests();
    localStorage.clear();
    signIn({ ...USER, hasPersonal: false });
    await initSession();
    expect(emailState().available).toBe(false);
  });

  it("saves a new address unverified and keeps the code timing", async () => {
    route(() =>
      json({ ok: true, email: "new@gmail.com", verified: false, codeSent: true, expiresIn: 600 }),
    );
    const r = await saveEmail("new@gmail.com");
    expect(calls[0]).toMatchObject({ method: "PUT", body: { email: "new@gmail.com" } });
    expect(calls[0]!.url).toMatch(/\/api\/mobile\/v1\/profile\/email$/);
    expect(r).toMatchObject({ ok: true, codeSent: true, expiresIn: 600, verified: false });
    expect(currentUser()).toMatchObject({ email: "new@gmail.com", emailVerified: false });
  });

  it("passes on a typo suggestion and a code that could not be sent", async () => {
    route(() =>
      json({
        ok: false,
        code: "email_typo",
        message: "Did you mean ada@gmail.com?",
        suggestion: "ada@gmail.com",
      }),
    );
    expect(await saveEmail("ada@gmial.com")).toMatchObject({
      ok: false,
      code: "email_typo",
      suggestion: "ada@gmail.com",
    });
    route(() =>
      json({
        ok: true,
        email: "ada@gmail.com",
        verified: false,
        codeSent: false,
        codeError: { code: "rate_limited", message: "Too many codes asked for." },
      }),
    );
    expect(await saveEmail("ada@gmail.com")).toMatchObject({
      ok: true,
      codeSent: false,
      codeError: { code: "rate_limited" },
    });
  });

  it("marks the session verified once the code is right", async () => {
    route(() =>
      json({
        ok: false,
        code: "invalid_code",
        message: "That code is wrong or has expired. Ask for a new one.",
      }),
    );
    expect(await verifyEmail("111111")).toMatchObject({ ok: false, code: "invalid_code" });
    expect(currentUser()?.emailVerified).toBe(false);
    route(() => json({ ok: true, email: "ada@gmail.com", verified: true }));
    expect(await verifyEmail("482913")).toEqual({ ok: true, email: "ada@gmail.com" });
    expect(calls[0]).toMatchObject({ method: "POST", body: { code: "482913" } });
    expect(currentUser()?.emailVerified).toBe(true);
  });

  it("resend: a refusal keeps the server's words", async () => {
    route(() =>
      json({
        ok: false,
        code: "rate_limited",
        message: "Too many codes asked for. Wait an hour and try again.",
      }),
    );
    expect(await resendEmailCode()).toEqual({
      ok: false,
      code: "rate_limited",
      message: "Too many codes asked for. Wait an hour and try again.",
    });
  });

  it("emails a receipt and maps the refusals", async () => {
    route(() => json({ ok: true, to: "ad***@gmail.com" }));
    expect(await emailReceipt("NLTX7Q2A")).toEqual({ ok: true, to: "ad***@gmail.com" });
    expect(calls[0]).toMatchObject({ method: "POST", body: { reference: "NLTX7Q2A" } });
    expect(calls[0]!.url).toMatch(/\/receipt\/email$/);

    route(() =>
      json({ error: { code: "rate_limited", message: "Too many emails just now." } }, 429),
    );
    const capped = await emailReceipt("NLTX7Q2A");
    expect(capped).toMatchObject({ ok: false, code: "rate_limited" });

    signIn({ ...USER, emailVerified: true });
    route(() =>
      json(
        { error: { code: "no_verified_email", message: "Add and confirm your email first." } },
        409,
      ),
    );
    expect(await emailReceipt("NLTX7Q2A")).toMatchObject({ ok: false, code: "no_verified_email" });
    expect(currentUser()?.emailVerified).toBe(false);
  });

  it("masks like the server", () => {
    expect(maskEmail("tobi@gmail.com")).toBe("to***@gmail.com");
    expect(maskEmail("a@x.io")).toBe("a***@x.io");
    expect(maskEmail(null)).toBe("your email");
  });
});
