// Approving with the phone's biometrics (app v2, Dec 2026).
//
// Whatever the phone offers — fingerprint, face or iris — through the
// operating system's own prompt (@aparajita/capacitor-biometric-auth). It is a
// second way to approve, never the only one: the 4-digit PIN always works,
// and the server decides what biometrics may approve (see
// docs/app-v2-contract.md "Approval"):
//
//   - money movements whose total (amount + fee) is ≤ ₦5,000, within a daily
//     biometric total — above that the server answers `pin_required` and the
//     approval sheet asks for the PIN for the SAME quote;
//   - revealing the virtual card's details, always;
//   - never terminating the card (PIN only).
//
// Enrolment sends the PIN once to /security/biometric/enroll and keeps the
// returned secret in the phone's protected store (Keychain / Keystore), keyed
// by phone number. The secret is only read after a successful OS prompt, and
// each approval signs a fresh single-use server challenge:
//
//   proof = base64url(HMAC-SHA256(secret, `${challenge}|${purpose}|${reference}`))
//
// The HMAC key is the secret's 32 raw bytes (the base64url string decoded).
import { ApiError, apiPublic, apiRequest } from "./api";
import type { Approval, ApprovalPurpose } from "./cards";
import { isNativeShell } from "./native";
import { secureGet, secureRemove, secureSet } from "./secure-store";

const BASE = "/api/mobile/v1/security/biometric";

/** Biometrics may approve a money movement up to this total (₦5,000), in kobo. */
export const BIOMETRIC_TX_LIMIT_KOBO = 500_000;

export type BiometricKind = "face" | "fingerprint" | "iris" | "biometric";

export type BiometricSupport = { available: boolean; kind: BiometricKind };

/** "fingerprint", "face", "iris" — or "biometrics" when the phone has several. */
export function biometricLabel(kind: BiometricKind): string {
  return kind === "face"
    ? "face"
    : kind === "fingerprint"
      ? "fingerprint"
      : kind === "iris"
        ? "iris"
        : "biometrics";
}

/** Map the plugin's BiometryType numbers (see its definitions) to what we show. */
export function kindFromTypes(types: number[]): BiometricKind {
  const distinct = new Set(
    types.flatMap((t): BiometricKind[] =>
      t === 2 || t === 4
        ? ["face"]
        : t === 1 || t === 3
          ? ["fingerprint"]
          : t === 5
            ? ["iris"]
            : [],
    ),
  );
  return distinct.size === 1 ? [...distinct][0]! : "biometric";
}

/** What this phone offers for approvals. The browser build offers nothing. */
export async function biometricSupport(): Promise<BiometricSupport> {
  if (!isNativeShell()) return { available: false, kind: "biometric" };
  try {
    const { BiometricAuth } = await import("@aparajita/capacitor-biometric-auth");
    const result = await BiometricAuth.checkBiometry();
    const types = (result.biometryTypes?.length ? result.biometryTypes : [result.biometryType]).map(
      Number,
    );
    return { available: result.isAvailable, kind: kindFromTypes(types) };
  } catch {
    return { available: false, kind: "biometric" };
  }
}

/** Purpose and total decide whether biometrics may be offered at all. */
export function biometricAllowed(purpose: ApprovalPurpose, totalKobo?: number | null): boolean {
  // Closing and unfreezing a card are PIN-only: the server checks the PIN itself.
  if (purpose === "card_terminate" || purpose === "card_unfreeze") return false;
  if (purpose === "card_reveal") return true;
  if (typeof totalKobo !== "number" || !Number.isFinite(totalKobo) || totalKobo <= 0) return false;
  return totalKobo <= BIOMETRIC_TX_LIMIT_KOBO;
}

// ---------------------------------------------------------------------------
// Encoding and the proof (pure, tested with a known HMAC vector)

export function base64urlToBytes(value: string): Uint8Array {
  const b64 = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = b64 + "=".repeat((4 - (b64.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export function bytesToBase64url(bytes: Uint8Array): string {
  let binary = "";
  bytes.forEach((b) => (binary += String.fromCharCode(b)));
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export async function hmacSha256(key: Uint8Array, message: string): Promise<Uint8Array> {
  const cryptoKey = await crypto.subtle.importKey(
    "raw",
    key as BufferSource,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign(
    "HMAC",
    cryptoKey,
    new TextEncoder().encode(message) as BufferSource,
  );
  return new Uint8Array(signature);
}

/** base64url(HMAC-SHA256(secret, `${challenge}|${purpose}|${reference}`)). */
export async function computeProof(
  secret: string,
  challenge: string,
  purpose: ApprovalPurpose,
  reference: string,
): Promise<string> {
  const mac = await hmacSha256(base64urlToBytes(secret), `${challenge}|${purpose}|${reference}`);
  return bytesToBase64url(mac);
}

// ---------------------------------------------------------------------------
// The key on this phone

type StoredKey = { keyId: string; secret: string };

const KEY = (phone: string) => `nella.biometric.v1.${phone}`;
/**
 * "On" marker, kept in the protected store too (an older build kept it in
 * localStorage; secureGet moves it across on the first read). Screens read it
 * synchronously from memory, filled by loadBiometricFlag() at start-up (the
 * app lock does it, components/app-lock.tsx) and by every change here. Not
 * read yet counts as off, so the PIN is offered: the safe side.
 */
const FLAG = (phone: string) => `nella.biometric.on.${phone}`;
const flags = new Map<string, boolean>();

function readFlag(phone: string): boolean {
  return flags.get(phone) === true;
}

async function writeFlag(phone: string, on: boolean): Promise<void> {
  flags.set(phone, on);
  try {
    if (on) await secureSet(FLAG(phone), "1");
    else await secureRemove(FLAG(phone));
  } catch {
    /* the key itself (readKey) is the source of truth */
  }
}

/** Read this customer's marker from the device once per launch. Never throws. */
export async function loadBiometricFlag(phone: string | null | undefined): Promise<void> {
  if (!phone || flags.has(phone)) return;
  let on = false;
  try {
    on = (await secureGet(FLAG(phone))) === "1";
  } catch {
    on = false;
  }
  // A change made while we were reading wins.
  if (!flags.has(phone)) flags.set(phone, on);
}

/** Tests only: forget what was read, as a fresh launch would. */
export function __resetBiometricFlagsForTests(): void {
  flags.clear();
}

/** Quick, synchronous: did this customer turn on biometric approvals on this phone? */
export function biometricEnabled(phone: string | null | undefined): boolean {
  return !!phone && isNativeShell() && readFlag(phone);
}

async function readKey(phone: string): Promise<StoredKey | null> {
  try {
    const raw = await secureGet(KEY(phone));
    if (!raw) return null;
    const v = JSON.parse(raw) as Partial<StoredKey>;
    return typeof v.keyId === "string" && typeof v.secret === "string" && v.keyId && v.secret
      ? { keyId: v.keyId, secret: v.secret }
      : null;
  } catch {
    return null;
  }
}

async function forgetKey(phone: string): Promise<void> {
  await writeFlag(phone, false);
  try {
    await secureRemove(KEY(phone));
  } catch {
    /* nothing more to do */
  }
}

export type PromptResult =
  | { ok: true }
  | { ok: false; reason: "cancelled" | "fallback" | "locked_out" | "unavailable"; message: string };

/** The OS biometric prompt. Device PIN/pattern is not accepted for money: the Nella PIN is the fallback. */
export async function promptBiometric(reason: string): Promise<PromptResult> {
  if (!isNativeShell())
    return { ok: false, reason: "unavailable", message: "Biometrics work in the Nella phone app." };
  try {
    const { BiometricAuth } = await import("@aparajita/capacitor-biometric-auth");
    await BiometricAuth.authenticate({
      reason,
      cancelTitle: "Use PIN",
      allowDeviceCredential: false,
      iosFallbackTitle: "Use Nella PIN",
      androidTitle: "Approve with Nella",
      androidSubtitle: reason,
      androidConfirmationRequired: false,
    });
    return { ok: true };
  } catch (error) {
    const code = String((error as { code?: unknown })?.code ?? "");
    if (code === "userCancel" || code === "appCancel" || code === "systemCancel")
      return { ok: false, reason: "cancelled", message: "" };
    if (code === "userFallback") return { ok: false, reason: "fallback", message: "" };
    if (code === "biometryLockout")
      return {
        ok: false,
        reason: "locked_out",
        message: "Biometrics are locked after too many tries. Use your PIN.",
      };
    if (code === "authenticationFailed")
      return {
        ok: false,
        reason: "cancelled",
        message: "That didn’t match. Try again or use your PIN.",
      };
    return {
      ok: false,
      reason: "unavailable",
      message: "Biometrics aren’t available right now. Use your PIN.",
    };
  }
}

/**
 * Turn on biometric approvals: the OS prompt first (so the customer proves the
 * biometric works), then the PIN goes to the server once, then the secret is
 * kept in the protected store.
 */
export async function enrollBiometric(
  phone: string,
  pin: string,
  deps: { request?: typeof apiRequest; store?: typeof secureSet } = {},
): Promise<{ ok: true } | { ok: false; message: string }> {
  const request = deps.request ?? apiRequest;
  const store = deps.store ?? secureSet;
  const res = await request<{ ok?: boolean; keyId?: unknown; secret?: unknown; message?: unknown }>(
    `${BASE}/enroll`,
    { method: "POST", body: JSON.stringify({ pin }) },
  );
  if (!res.ok || typeof res.keyId !== "string" || typeof res.secret !== "string")
    return {
      ok: false,
      message:
        typeof res.message === "string" && res.message
          ? res.message
          : "Couldn’t turn on biometric approvals. Try again.",
    };
  try {
    await store(KEY(phone), JSON.stringify({ keyId: res.keyId, secret: res.secret }));
  } catch {
    // Could not keep the secret: take the server key back so nothing dangles.
    await request(`${BASE}/revoke`, {
      method: "POST",
      body: JSON.stringify({ keyId: res.keyId }),
    }).catch(() => {});
    return { ok: false, message: "This phone couldn’t store the key safely. Use your PIN." };
  }
  await writeFlag(phone, true);
  return { ok: true };
}

/** Turn biometric approvals off on this phone, here and on the server. */
/** Sign-out, phone half: the key leaves this phone. Returns its id for the server half. */
export async function forgetBiometricLocally(phone: string): Promise<string | null> {
  const key = await readKey(phone);
  await forgetKey(phone);
  return key?.keyId ?? null;
}

/**
 * Sign-out, server half: revoke the key with the token captured before the
 * session left the phone. Best effort, never throws.
 */
export async function revokeBiometricOnServer(keyId: string, accessToken: string): Promise<void> {
  try {
    await apiPublic(`${BASE}/revoke`, {
      method: "POST",
      headers: { authorization: `Bearer ${accessToken}` },
      body: JSON.stringify({ keyId }),
      timeoutMs: 6_000,
    });
  } catch {
    /* the server also revokes on PIN change, reset and freeze */
  }
}

export async function revokeBiometric(phone: string): Promise<void> {
  const key = await readKey(phone);
  await forgetKey(phone);
  try {
    await apiRequest(`${BASE}/revoke`, {
      method: "POST",
      body: JSON.stringify(key ? { keyId: key.keyId } : {}),
    });
  } catch {
    /* the server also revokes on PIN change, reset and freeze */
  }
}

/** A key unlocked by a successful OS prompt; it signs fresh challenges until dropped. */
export type UnlockedKey = {
  keyId: string;
  sign: (purpose: ApprovalPurpose, reference: string) => Promise<Approval>;
};

export type UnlockFailure =
  "cancelled" | "fallback" | "locked_out" | "unavailable" | "not_enrolled";

export type UnlockResult =
  { ok: true; key: UnlockedKey } | { ok: false; reason: UnlockFailure; message: string };

/**
 * Prompt, then release the stored secret. Each `sign` asks the server for a
 * new single-use challenge, so a re-check after a lost answer gets a fresh
 * proof without another prompt.
 */
export async function unlockBiometric(
  phone: string,
  reason: string,
  deps: { prompt?: typeof promptBiometric; request?: typeof apiRequest } = {},
): Promise<UnlockResult> {
  const stored = await readKey(phone);
  if (!stored) {
    await writeFlag(phone, false);
    return {
      ok: false,
      reason: "not_enrolled",
      message: "Biometric approvals are off on this phone.",
    };
  }
  const prompt = await (deps.prompt ?? promptBiometric)(reason);
  if (!prompt.ok) return prompt;
  const request = deps.request ?? apiRequest;
  return {
    ok: true,
    key: {
      keyId: stored.keyId,
      sign: async (purpose, reference) => {
        const res = await request<{
          ok?: boolean;
          challenge?: unknown;
          code?: unknown;
          message?: unknown;
        }>(`${BASE}/challenge`, { method: "POST", body: JSON.stringify({}) });
        const challenge = typeof res?.challenge === "string" ? res.challenge : "";
        if (!challenge) {
          // HTTP 200 {ok:false, code:"not_enrolled"}: the server no longer knows this
          // phone's key (PIN changed, reset, freeze). Forget it and use the PIN.
          if (res?.code === "not_enrolled") await forgetKey(phone);
          throw new ApiError(
            409,
            typeof res?.code === "string" ? res.code : "no_challenge",
            typeof res?.message === "string" && res.message
              ? res.message
              : "Biometric approval isn’t available right now. Use your PIN.",
          );
        }
        const proof = await computeProof(stored.secret, challenge, purpose, reference);
        return { biometric: { keyId: stored.keyId, challenge, proof } };
      },
    },
  };
}

/** The server refused the biometric approval and wants the PIN for this one. */
export function isPinRequired(value: { code?: string | undefined } | unknown): boolean {
  return (
    !!value && typeof value === "object" && (value as { code?: unknown }).code === "pin_required"
  );
}

/** The server no longer knows this key (revoked on PIN change, reset, freeze): forget it. */
export async function forgetIfRevoked(phone: string, code: string | undefined): Promise<boolean> {
  if (code !== "biometric_revoked" && code !== "unknown_key" && code !== "biometric_invalid")
    return false;
  await forgetKey(phone);
  return true;
}

// ---------------------------------------------------------------------------
// The one-time offer after the first PIN payment

const OFFERED = (phone: string) => `nella.biometric.offered.${phone}`;

export function shouldOfferBiometric(phone: string): boolean {
  if (!isNativeShell() || readFlag(phone)) return false;
  try {
    return localStorage.getItem(OFFERED(phone)) !== "1";
  } catch {
    return false;
  }
}

export function markBiometricOffered(phone: string): void {
  try {
    localStorage.setItem(OFFERED(phone), "1");
  } catch {
    /* asked again next time: harmless */
  }
}
