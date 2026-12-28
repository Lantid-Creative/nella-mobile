// Chat lines and menu chips that are really a settings screen (28 Dec 2026):
// "Turn off insight alerts" opens Alerts, "Freeze my account" opens the
// freeze, "Delete my account" opens the closure, "Raise my limit" opens the
// upgrade. The screen does the job with its own confirmation, so none of these
// is ever sent to the chat as text. The server understands the same words
// (nella/src/lib/understand.ts settingsAsk) for older app versions.

export type SettingsShortcut = "alerts" | "freeze" | "delete_account" | "upgrade";

const ALERTS =
  /\b(?:turn|switch|shut)\s+(?:off|on)\s+(?:my\s+|the\s+)?(?:morning\s+|daily\s+)?insights?(?:\s+(?:alerts?|notifications?|messages?))?\b|\b(?:turn|switch)\s+(?:my\s+|the\s+)?(?:morning\s+|daily\s+)?insights?(?:\s+(?:alerts?|notifications?|messages?))?\s+(?:back\s+)?(?:off|on)\b|\b(?:stop|disable|mute|pause)\s+(?:my\s+|the\s+)?(?:morning\s+|daily\s+)?insights?\b|\bno\s+more\s+(?:morning\s+|daily\s+)?insights?\b|^(?:my\s+)?(?:alert|notification)\s+settings$/i;
const FREEZE =
  /\b(?:freeze|block|lock)\s+(?:my\s+|the\s+)?(?:nella\s+)?(?:account|wallet|money)\b|\bfreeze\s+(?:everything|it\s+all)\b/i;
const DELETE =
  /\b(?:delete|close|deactivate|remove|cancel)\s+(?:my\s+|the\s+)?(?:nella\s+)?account\b|\bdelete\s+my\s+data\b/i;
const UPGRADE =
  /^(?:please\s+|pls\s+|abeg\s+)?(?:(?:i\s+want\s+to\s+)?upgrade(?:\s+my)?(?:\s+(?:account|tier|limits?))?|raise\s+my\s+(?:transfer\s+)?limits?|increase\s+my\s+(?:transfer\s+)?limits?|(?:i\s+want\s+(?:a\s+)?)?higher\s+limits?|move\s+to\s+tier\s*2)\s*[.!?]*$/i;

/** The screen a typed line or a chip stands for, or null. Pure. */
export function settingsShortcut(raw: string): SettingsShortcut | null {
  const text = (raw || "").replace(/\s+/g, " ").trim();
  if (!text || text.length > 80) return null;
  // "Unfreeze", "unblock" and "unlock" are for support, not the freeze screen.
  if (/\bun-?(?:freeze|block|lock)\b/i.test(text)) return null;
  if (
    DELETE.test(text) &&
    !/\b(?:card|goal|budget|beneficiar|recipient|payee|schedule)/i.test(text)
  )
    return "delete_account";
  if (FREEZE.test(text)) return "freeze";
  if (ALERTS.test(text)) return "alerts";
  if (UPGRADE.test(text)) return "upgrade";
  return null;
}
