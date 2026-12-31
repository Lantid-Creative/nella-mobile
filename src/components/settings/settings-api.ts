// Settings endpoints the profile sheet uses (app v2, Dec 2026): PIN change and
// reset, signed-in devices, notification preferences. See
// docs/app-v2-contract.md "Security" and "Notifications". The PIN, NIN and
// BVN typed here go straight to the server and are never kept.
import { apiRequest } from "@/lib/api";

const BASE = "/api/mobile/v1";

export type Result = { ok: true; message?: string } | { ok: false; message: string; code?: string };

function result(value: unknown, fallback: string): Result {
  const v = (value && typeof value === "object" ? value : {}) as {
    ok?: unknown;
    message?: unknown;
    code?: unknown;
  };
  if (v.ok === false)
    return {
      ok: false,
      message: typeof v.message === "string" && v.message ? v.message : fallback,
      ...(typeof v.code === "string" ? { code: v.code } : {}),
    };
  return { ok: true, ...(typeof v.message === "string" ? { message: v.message } : {}) };
}

/** Rejects PINs anyone could guess before the server sees them (the server has the final say). */
export function weakPin(pin: string): string | null {
  if (!/^\d{4}$/.test(pin)) return "Your PIN must be 4 digits.";
  if (/^(\d)\1{3}$/.test(pin)) return "Avoid four of the same digit.";
  if ("0123456789".includes(pin) || "9876543210".includes(pin))
    return "Avoid a run like 1234 or 4321.";
  return null;
}

export async function changePin(oldPin: string, newPin: string): Promise<Result> {
  return result(
    await apiRequest(`${BASE}/security/pin/change`, {
      method: "POST",
      body: JSON.stringify({ oldPin, newPin }),
    }),
    "Couldn’t change your PIN.",
  );
}

export async function resetPin(nin: string, bvn: string, newPin: string): Promise<Result> {
  return result(
    await apiRequest(`${BASE}/security/pin/reset`, {
      method: "POST",
      body: JSON.stringify({ nin, bvn, newPin }),
    }),
    "Couldn’t reset your PIN.",
  );
}

export type DeviceSession = {
  id: string;
  device: string;
  createdAt: string;
  lastSeenAt: string;
  current: boolean;
};

export async function sessions(): Promise<DeviceSession[]> {
  const res = await apiRequest<{ sessions?: unknown }>(`${BASE}/security/sessions`);
  if (!Array.isArray(res.sessions)) return [];
  return res.sessions.flatMap((raw): DeviceSession[] => {
    if (!raw || typeof raw !== "object") return [];
    const v = raw as Record<string, unknown>;
    if (typeof v["id"] !== "string") return [];
    return [
      {
        id: v["id"],
        device: typeof v["device"] === "string" && v["device"] ? v["device"] : "Unknown device",
        createdAt: typeof v["createdAt"] === "string" ? v["createdAt"] : "",
        lastSeenAt: typeof v["lastSeenAt"] === "string" ? v["lastSeenAt"] : "",
        current: v["current"] === true,
      },
    ];
  });
}

export async function revokeSession(id: string): Promise<Result> {
  return result(
    await apiRequest(`${BASE}/security/sessions/revoke`, {
      method: "POST",
      body: JSON.stringify({ id }),
    }),
    "Couldn’t sign that device out.",
  );
}

export type NotificationPrefs = {
  credits: boolean;
  payouts: boolean;
  card: boolean;
  reminders: boolean;
  insights: boolean;
  showAmounts: boolean;
  /** The monthly wrap email with the statement PDF (server default on; sent only to a verified address). */
  emailStatements: boolean;
};

export const DEFAULT_PREFS: NotificationPrefs = {
  credits: true,
  payouts: true,
  card: true,
  reminders: true,
  insights: true,
  // The server's default for a customer who never saved settings (31 Dec 2026).
  showAmounts: true,
  emailStatements: true,
};

export function readPrefs(value: unknown): NotificationPrefs {
  const raw = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  const v = (raw["prefs"] && typeof raw["prefs"] === "object" ? raw["prefs"] : raw) as Record<
    string,
    unknown
  >;
  const pick = (key: keyof NotificationPrefs) =>
    typeof v[key] === "boolean" ? (v[key] as boolean) : DEFAULT_PREFS[key];
  return {
    credits: pick("credits"),
    payouts: pick("payouts"),
    card: pick("card"),
    reminders: pick("reminders"),
    insights: pick("insights"),
    showAmounts: pick("showAmounts"),
    emailStatements: pick("emailStatements"),
  };
}

export async function notificationPrefs(): Promise<NotificationPrefs> {
  return readPrefs(await apiRequest(`${BASE}/notifications/prefs`));
}

export async function saveNotificationPrefs(prefs: NotificationPrefs): Promise<Result> {
  return result(
    await apiRequest(`${BASE}/notifications/prefs`, {
      method: "PUT",
      body: JSON.stringify(prefs),
    }),
    "Couldn’t save your notification settings.",
  );
}
