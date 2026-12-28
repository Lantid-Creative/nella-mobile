// Account safety in the app (28 Dec 2026): closing the account, raising the
// limit, forgot PIN at the log-in screen and the "News and offers" switches.
// Server: nella/src/lib/account-closure.ts, tier-upgrade.ts,
// pin-recovery-app.ts and marketing-consent.ts.
//
//   GET  /account/close                 → what stands in the way
//   POST /account/close { confirm, approval: { pin }, reason? }
//   GET  /upgrade                       → the tier, what the next one needs
//   POST /upgrade/document?kind=…       → a photo or PDF, raw body
//   POST /upgrade/submit { address, bvn?, proofId, idId? }
//   POST /auth/pin-reset/start|verify|complete (signed out)
//   GET/PUT /marketing/prefs { email, push, inapp, whatsapp, sms }
//
// The PIN, NIN and BVN typed for these live only in the screens' memory until
// the server answers; nothing here is stored on the phone.
import { ApiError, apiPublic, apiRequest, currentDeviceId } from "./api";

const BASE = "/api/mobile/v1";

const isObj = (v: unknown): v is Record<string, unknown> =>
  Boolean(v) && typeof v === "object" && !Array.isArray(v);
const str = (v: unknown): string => (typeof v === "string" ? v : "");
const json = (body: unknown): RequestInit => ({
  method: "POST",
  body: JSON.stringify(body),
  headers: { "content-type": "application/json" },
});

/** A refusal the server answers with HTTP 200 { ok: false, code, message }. */
export type Refused = { ok: false; code: string; message: string };
function refused(v: unknown, fallback: string): Refused | null {
  if (!isObj(v) || v["ok"] !== false) return null;
  return { ok: false, code: str(v["code"]) || "failed", message: str(v["message"]) || fallback };
}

// ----------------------------------------------------------- closing ----

export interface ClosureBlocker {
  key: "wallet" | "card" | "savings" | "transfers" | "business" | string;
  label: string;
  action: string;
  amountKobo?: number;
}

export interface ClosurePreflight {
  canClose: boolean;
  blockers: ClosureBlocker[];
  pending: { id: string; requestedAt: string } | null;
  emailOnFile: boolean;
}

export function readBlockers(v: unknown): ClosureBlocker[] {
  if (!Array.isArray(v)) return [];
  return v.flatMap((b): ClosureBlocker[] => {
    if (!isObj(b) || !str(b["label"])) return [];
    const amount = Number(b["amountKobo"]);
    return [
      {
        key: str(b["key"]) || "other",
        label: str(b["label"]),
        action: str(b["action"]),
        ...(Number.isFinite(amount) && amount > 0 ? { amountKobo: amount } : {}),
      },
    ];
  });
}

export async function closurePreflight(): Promise<ClosurePreflight> {
  const v = await apiRequest<unknown>(`${BASE}/account/close`);
  const o = isObj(v) ? v : {};
  const p = isObj(o["pending"]) ? o["pending"] : null;
  return {
    canClose: o["canClose"] === true,
    blockers: readBlockers(o["blockers"]),
    pending: p ? { id: str(p["id"]), requestedAt: str(p["requestedAt"]) } : null,
    emailOnFile: o["emailOnFile"] === true,
  };
}

export type CloseResult =
  { ok: true; message: string } | (Refused & { blockers?: ClosureBlocker[] });

export async function closeAccount(pin: string, reason: string): Promise<CloseResult> {
  const v = await apiRequest<unknown>(
    `${BASE}/account/close`,
    json({ confirm: true, approval: { pin }, ...(reason.trim() ? { reason: reason.trim() } : {}) }),
  );
  const no = refused(v, "Couldn’t close your account. Try again.");
  if (no) return { ...no, blockers: readBlockers(isObj(v) ? v["blockers"] : null) };
  return {
    ok: true,
    message: (isObj(v) && str(v["message"])) || "Your account is closing.",
  };
}

/** sessionStorage: the message the log-in screen shows once after a closure. */
export const CLOSED_NOTICE_KEY = "nella.closed.notice.v1";

// ----------------------------------------------------------- upgrade ----

export type UpgradeNeedKey = "bvn" | "address" | "proof_of_address" | "id_document";
export interface UpgradeNeed {
  key: UpgradeNeedKey;
  label: string;
  hint: string;
  optional?: boolean;
}
export interface UpgradeStatus {
  tier: string;
  perTransferKobo: number | null;
  top: boolean;
  next: { tier: string; perTransferKobo: number | null; needs: UpgradeNeed[] } | null;
  pending: { submittedAt: string } | null;
  last: { status: "rejected" | "more_info"; message: string } | null;
  business: boolean;
}

const NEED_KEYS: readonly UpgradeNeedKey[] = ["bvn", "address", "proof_of_address", "id_document"];

export function readUpgradeStatus(v: unknown): UpgradeStatus {
  const o = isObj(v) ? v : {};
  const n = isObj(o["next"]) ? o["next"] : null;
  const cap = (x: unknown) => (x === null ? null : Number.isFinite(Number(x)) ? Number(x) : null);
  const needs = n && Array.isArray(n["needs"]) ? n["needs"] : [];
  const last = isObj(o["last"]) ? o["last"] : null;
  return {
    tier: str(o["tier"]) || "Your account",
    perTransferKobo: cap(o["perTransferKobo"]),
    top: o["top"] === true,
    next: n
      ? {
          tier: str(n["tier"]) || "Next tier",
          perTransferKobo: cap(n["perTransferKobo"]),
          needs: needs.flatMap((x): UpgradeNeed[] => {
            if (!isObj(x)) return [];
            const key = NEED_KEYS.find((k) => k === x["key"]);
            if (!key) return [];
            return [
              {
                key,
                label: str(x["label"]) || key,
                hint: str(x["hint"]),
                ...(x["optional"] === true ? { optional: true } : {}),
              },
            ];
          }),
        }
      : null,
    pending: isObj(o["pending"]) ? { submittedAt: str(o["pending"]["submittedAt"]) } : null,
    last:
      last && (last["status"] === "rejected" || last["status"] === "more_info")
        ? { status: last["status"], message: str(last["message"]) }
        : null,
    business: o["business"] === true,
  };
}

export async function upgradeStatus(): Promise<UpgradeStatus> {
  return readUpgradeStatus(await apiRequest<unknown>(`${BASE}/upgrade`));
}

/** The upload limit the server keeps (kyc-docs.ts KYC_MAX_BYTES). */
export const UPGRADE_MAX_BYTES = 5_000_000;
export const UPGRADE_TYPES = ["image/jpeg", "image/png", "image/webp", "application/pdf"];

export async function uploadUpgradeDocument(
  kind: "proof_of_address" | "id_document",
  file: Blob,
  name: string,
): Promise<{ ok: true; id: string } | Refused> {
  if (file.size > UPGRADE_MAX_BYTES)
    return {
      ok: false,
      code: "too_large",
      message: "That file is over 5MB. Choose a smaller photo or PDF.",
    };
  const type = UPGRADE_TYPES.includes(file.type) ? file.type : "";
  if (!type)
    return {
      ok: false,
      code: "unsupported_media",
      message: "Choose a photo (JPG or PNG) or a PDF.",
    };
  const q = `?kind=${kind}&name=${encodeURIComponent(name.slice(0, 80))}`;
  const v = await apiRequest<unknown>(`${BASE}/upgrade/document${q}`, {
    method: "POST",
    body: file,
    headers: { "content-type": type },
    timeoutMs: 60_000,
  });
  const no = refused(v, "Couldn’t upload that file. Try again.");
  if (no) return no;
  const id = isObj(v) ? str(v["id"]) : "";
  return id
    ? { ok: true, id }
    : { ok: false, code: "failed", message: "Couldn’t upload that file. Try again." };
}

export async function submitUpgrade(input: {
  address: string;
  bvn?: string;
  proofId: string;
  idId?: string;
}): Promise<{ ok: true; message: string } | Refused> {
  const v = await apiRequest<unknown>(`${BASE}/upgrade/submit`, json(input));
  const no = refused(v, "Couldn’t send that. Try again.");
  if (no) return no;
  return {
    ok: true,
    message: (isObj(v) && str(v["message"])) || "Thank you. Our team will check it soon.",
  };
}

// -------------------------------------------------- forgot PIN (signed out) ----

export type PinResetStep = "phone" | "code" | "nin" | "bvn" | "pin" | "pinConfirm";

/** Which step an error belongs on. */
export function pinResetStepFor(code: string): PinResetStep | null {
  switch (code) {
    case "invalid_phone":
    case "no_account":
    case "business_login":
    case "not_verifiable":
    case "unreachable":
    case "invalid_token":
    case "invalid_device":
      return "phone";
    case "invalid_code":
      return "code";
    case "invalid_nin":
      return "nin";
    case "invalid_bvn":
      return "bvn";
    case "invalid_pin":
    case "weak_pin":
      return "pin";
    default:
      return null;
  }
}

export async function pinResetStart(phone: string): Promise<void> {
  await apiPublic(`${BASE}/auth/pin-reset/start`, json({ phone }));
}

export async function pinResetVerify(phone: string, code: string): Promise<string> {
  const deviceId = await currentDeviceId();
  const v = await apiPublic<unknown>(
    `${BASE}/auth/pin-reset/verify`,
    json({ phone, code, deviceId }),
  );
  const token = isObj(v) ? str(v["resetToken"]) : "";
  if (!token)
    throw new ApiError(
      0,
      "invalid_token",
      "Your reset timed out. Start again with your phone number.",
    );
  return token;
}

export async function pinResetComplete(input: {
  resetToken: string;
  nin: string;
  bvn: string;
  newPin: string;
}): Promise<string> {
  const deviceId = await currentDeviceId();
  const v = await apiPublic<unknown>(
    `${BASE}/auth/pin-reset/complete`,
    json({ ...input, deviceId }),
  );
  return (isObj(v) && str(v["message"])) || "Your PIN is reset.";
}

// ------------------------------------------------- news and offers ----

export type MarketingChannel = "push" | "email" | "sms" | "whatsapp" | "inapp";
export type MarketingPrefs = Record<MarketingChannel, boolean>;

/** Opt-out (owner, 28 Dec 2026): every channel is on until the customer turns it off. */
export const DEFAULT_MARKETING: MarketingPrefs = {
  push: true,
  email: true,
  sms: true,
  whatsapp: true,
  inapp: true,
};

export function readMarketingPrefs(v: unknown): MarketingPrefs {
  const o = isObj(v) ? v : {};
  const pick = (k: MarketingChannel) =>
    typeof o[k] === "boolean" ? (o[k] as boolean) : DEFAULT_MARKETING[k];
  return {
    push: pick("push"),
    email: pick("email"),
    sms: pick("sms"),
    whatsapp: pick("whatsapp"),
    inapp: pick("inapp"),
  };
}

export async function marketingPrefs(): Promise<MarketingPrefs> {
  return readMarketingPrefs(await apiRequest<unknown>(`${BASE}/marketing/prefs`));
}

export async function saveMarketingPrefs(patch: Partial<MarketingPrefs>): Promise<MarketingPrefs> {
  return readMarketingPrefs(
    await apiRequest<unknown>(`${BASE}/marketing/prefs`, {
      method: "PUT",
      body: JSON.stringify(patch),
      headers: { "content-type": "application/json" },
    }),
  );
}
