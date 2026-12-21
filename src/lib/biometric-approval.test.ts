import { createHmac } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  BIOMETRIC_TX_LIMIT_KOBO,
  base64urlToBytes,
  biometricAllowed,
  bytesToBase64url,
  computeProof,
  enrollBiometric,
  hmacSha256,
  isPinRequired,
  kindFromTypes,
  unlockBiometric,
} from "./biometric-approval";

describe("biometric proof", () => {
  it("matches the RFC 4231 HMAC-SHA256 test vector", async () => {
    const mac = await hmacSha256(new TextEncoder().encode("Jefe"), "what do ya want for nothing?");
    expect(Buffer.from(mac).toString("hex")).toBe(
      "5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843",
    );
  });

  it("signs challenge|purpose|reference with the secret's raw bytes, base64url", async () => {
    const raw = Buffer.alloc(32, 7);
    const secret = bytesToBase64url(new Uint8Array(raw));
    expect(base64urlToBytes(secret)).toEqual(new Uint8Array(raw));
    const proof = await computeProof(secret, "ch_123", "transfer", "NLM-REF-1");
    const expected = createHmac("sha256", raw)
      .update("ch_123|transfer|NLM-REF-1")
      .digest("base64url");
    expect(proof).toBe(expected);
    expect(proof).not.toMatch(/[+/=]/);
  });

  it("a different purpose or reference gives a different proof", async () => {
    const secret = bytesToBase64url(new Uint8Array(32).fill(1));
    const a = await computeProof(secret, "c", "transfer", "R1");
    expect(await computeProof(secret, "c", "bill", "R1")).not.toBe(a);
    expect(await computeProof(secret, "c", "transfer", "R2")).not.toBe(a);
  });
});

describe("what biometrics may approve", () => {
  it("money up to ₦5,000 total, card reveal always, card terminate never", () => {
    expect(biometricAllowed("transfer", BIOMETRIC_TX_LIMIT_KOBO)).toBe(true);
    expect(biometricAllowed("transfer", BIOMETRIC_TX_LIMIT_KOBO + 1)).toBe(false);
    expect(biometricAllowed("bill", undefined)).toBe(false);
    expect(biometricAllowed("card_reveal")).toBe(true);
    expect(biometricAllowed("card_terminate", 100)).toBe(false);
  });

  it("names the phone's own biometric", () => {
    expect(kindFromTypes([3])).toBe("fingerprint");
    expect(kindFromTypes([2])).toBe("face");
    expect(kindFromTypes([4])).toBe("face");
    expect(kindFromTypes([5])).toBe("iris");
    expect(kindFromTypes([3, 4])).toBe("biometric");
    expect(isPinRequired({ code: "pin_required" })).toBe(true);
    expect(isPinRequired({ code: "wrong_pin" })).toBe(false);
  });
});

describe("enrol and unlock", () => {
  beforeEach(() => localStorage.clear());

  it("keeps the secret and signs a fresh challenge after the OS prompt", async () => {
    const secret = bytesToBase64url(new Uint8Array(32).fill(9));
    const request = vi.fn(async (path: string, _init?: RequestInit) =>
      path.endsWith("/enroll")
        ? { ok: true, keyId: "k1", secret }
        : { challenge: "chal-1", expiresAt: "x" },
    );
    const enrolled = await enrollBiometric("8012345678", "1234", {
      request: request as never,
    });
    expect(enrolled).toEqual({ ok: true });
    expect(JSON.parse(String(request.mock.calls[0]?.[1]?.body))).toEqual({ pin: "1234" });

    const prompt = vi.fn(async () => ({ ok: true as const }));
    const unlocked = await unlockBiometric("8012345678", "Approve ₦2,000", {
      prompt,
      request: request as never,
    });
    expect(prompt).toHaveBeenCalledWith("Approve ₦2,000");
    if (!unlocked.ok) throw new Error("expected unlock");
    const approval = await unlocked.key.sign("transfer", "REF9");
    expect(approval).toEqual({
      biometric: {
        keyId: "k1",
        challenge: "chal-1",
        proof: await computeProof(secret, "chal-1", "transfer", "REF9"),
      },
    });
  });

  it("a cancelled prompt never releases the key", async () => {
    const secret = bytesToBase64url(new Uint8Array(32).fill(2));
    const request = vi.fn(async () => ({ ok: true, keyId: "k2", secret }));
    await enrollBiometric("8099999999", "1234", { request: request as never });
    const unlocked = await unlockBiometric("8099999999", "Approve", {
      prompt: async () => ({ ok: false, reason: "cancelled", message: "" }),
      request: request as never,
    });
    expect(unlocked.ok).toBe(false);
  });

  it("is not enrolled until a key is stored", async () => {
    const unlocked = await unlockBiometric("8000000000", "Approve", {
      prompt: async () => ({ ok: true }),
    });
    expect(unlocked).toMatchObject({ ok: false, reason: "not_enrolled" });
  });
});
