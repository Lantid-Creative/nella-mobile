import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { __resetForTests } from "./api";
import {
  SignupError,
  ageOn,
  cleanAddress,
  cleanReferral,
  completeSignup,
  dobProblem,
  latestAdultDob,
  startSignup,
  toSignupError,
  verifySignup,
  weakPinReason,
} from "./signup";

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

let fetchMock: ReturnType<typeof vi.fn>;
function route(handler: (url: string, init: RequestInit) => Response) {
  fetchMock = vi.fn((input: RequestInfo | URL, init: RequestInit = {}) =>
    Promise.resolve(handler(String(input), init)),
  );
  vi.stubGlobal("fetch", fetchMock);
}
const bodyOf = (i: number) => JSON.parse(String(fetchMock.mock.calls[i]![1].body)) as unknown;

beforeEach(() => {
  localStorage.clear();
  __resetForTests();
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe("weakPinReason (mirrors the server)", () => {
  it.each([
    ["1234", "it is a straight run of digits"],
    ["4321", "it is a straight run of digits"],
    ["6789", "it is a straight run of digits"],
    ["0000", "all four digits are the same"],
    ["1111", "all four digits are the same"],
    ["1212", "it repeats the same two digits"],
    ["2580", "it is a well-known keypad pattern"],
    ["0852", "it is a well-known keypad pattern"],
    ["12a4", "it must be exactly 4 digits"],
    ["123", "it must be exactly 4 digits"],
  ])("refuses %s", (pin, reason) => {
    expect(weakPinReason(pin)).toBe(reason);
  });

  it("refuses the birth year", () => {
    expect(weakPinReason("1994", "1994-05-02")).toBe("it is your birth year");
    expect(weakPinReason("1994")).toBeNull();
  });

  it.each(["1357", "2468", "8023", "1243", "9071"])("accepts %s", (pin) => {
    expect(weakPinReason(pin, "1990-01-01")).toBeNull();
  });
});

describe("date of birth", () => {
  const today = new Date(2026, 11, 21);
  it("counts whole years", () => {
    expect(ageOn("2008-12-21", today)).toBe(18);
    expect(ageOn("2008-12-22", today)).toBe(17);
    expect(ageOn("2026-02-30", today)).toBeNull();
    expect(ageOn("21/12/2008", today)).toBeNull();
  });
  it("needs 18+", () => {
    expect(dobProblem("2008-12-21", today)).toBeNull();
    expect(dobProblem("2008-12-22", today)).toMatch(/18 or older/);
    expect(dobProblem("", today)).toMatch(/day, month and year/);
    expect(dobProblem("1994-02-31", today)).toMatch(/doesn.t exist/);
    expect(dobProblem("1850-01-01", today)).toMatch(/year/);
  });
  it("gives the date input its max", () => {
    expect(latestAdultDob(today)).toBe("2008-12-21");
  });
});

describe("address and referral", () => {
  it("tidies addresses", () => {
    expect(cleanAddress("  12  Adeola   Odeku St, Lagos ")).toBe("12 Adeola Odeku St, Lagos");
    expect(cleanAddress("Lagos")).toBeNull();
    expect(cleanAddress("1234567890123")).toBeNull();
  });
  it("normalizes referral codes", () => {
    expect(cleanReferral("")).toBeUndefined();
    expect(cleanReferral(" ada 23 ")).toBe("ADA23");
    expect(cleanReferral("a!")).toBeNull();
  });
});

describe("sign-up client", () => {
  it("starts with a normalized phone and the device header", async () => {
    route(() => json({ ok: true }));
    await expect(startSignup("0803 123 4567")).resolves.toEqual({
      phone: "08031234567",
      channel: "whatsapp",
      smsAvailable: false,
    });
    const [url, init] = fetchMock.mock.calls[0]! as [string, RequestInit];
    expect(url).toMatch(/\/api\/mobile\/v1\/signup\/start$/);
    expect(bodyOf(0)).toEqual({ phone: "08031234567" });
    expect((init.headers as Record<string, string>)["x-nella-device"]).toMatch(/^[0-9a-f]{32}$/);
  });

  it("refuses a bad phone without calling the server", async () => {
    route(() => json({ ok: true }));
    await expect(startSignup("12345")).rejects.toMatchObject({ code: "invalid_phone" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("maps server error codes to friendly messages and steps", async () => {
    route(() => json({ error: { code: "account_exists", message: "exists" } }, 409));
    const err = await startSignup("08031234567").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(SignupError);
    expect(err).toMatchObject({ code: "account_exists", step: "phone" });
    expect((err as Error).message).toMatch(/already has a Nella account/);
  });

  it("treats ok:false business refusals as errors", async () => {
    route(() => json({ ok: false, code: "code_expired", message: "expired" }));
    await expect(verifySignup("08031234567", "123456")).rejects.toMatchObject({
      code: "code_expired",
      step: "otp",
    });
  });

  it("returns the sign-up token", async () => {
    route(() => json({ ok: true, signupToken: "tok" }));
    await expect(verifySignup("08031234567", "123456")).resolves.toEqual({
      signupToken: "tok",
      expiresIn: 1200,
    });
    expect(bodyOf(0)).toEqual({ phone: "08031234567", code: "123456" });
  });

  it("checks details locally before completing", async () => {
    route(() => json({ ok: true }));
    const base = {
      signupToken: "tok",
      nin: "12345678901",
      dob: "1990-04-02",
      bvn: "22345678901",
      address: "12 Adeola Odeku Street, Lagos",
      pin: "1357",
    };
    await expect(completeSignup({ ...base, pin: "1111" })).rejects.toMatchObject({
      code: "weak_pin",
      step: "pin",
    });
    await expect(completeSignup({ ...base, pin: "1990" })).rejects.toMatchObject({
      code: "weak_pin",
    });
    await expect(completeSignup({ ...base, nin: "123" })).rejects.toMatchObject({ step: "nin" });
    await expect(completeSignup({ ...base, dob: "2015-01-01" })).rejects.toMatchObject({
      step: "dob",
    });
    await expect(completeSignup({ ...base, referral: "!!" })).rejects.toMatchObject({
      step: "referral",
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("completes and returns the session", async () => {
    const session = {
      ok: true,
      accessToken: "a",
      refreshToken: "r",
      expiresIn: 900,
      user: { phone: "2348031234567", fullName: "ADA OBI" },
    };
    route(() => json(session));
    const res = await completeSignup({
      signupToken: "tok",
      nin: "12345678901",
      dob: "1990-04-02",
      bvn: "22345678901",
      address: " 12 Adeola  Odeku Street, Lagos ",
      pin: "1357",
      referral: "ada23",
    });
    expect(res.accessToken).toBe("a");
    expect(bodyOf(0)).toEqual({
      signupToken: "tok",
      nin: "12345678901",
      dob: "1990-04-02",
      bvn: "22345678901",
      address: "12 Adeola Odeku Street, Lagos",
      pin: "1357",
      referral: "ADA23",
    });
  });

  it("says something useful when the network is down", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.reject(new TypeError("fail"))),
    );
    const err = toSignupError(await startSignup("08031234567").catch((e: unknown) => e));
    expect(err.code).toBe("offline");
    expect(err.message).toMatch(/offline/);
  });

  it("explains errors it does not recognise", () => {
    const err = toSignupError(
      Object.assign(new (class extends Error {})("boom"), { status: 500, code: "x" }),
    );
    expect(err.message).toMatch(/Couldn’t reach Nella/);
  });
});
