// "News and offers" (28 Dec 2026): marketing consent per channel. Opt-out
// (owner policy): every channel is on until the customer turns it off. These
// switches never affect payment alerts, security alerts, codes or statements.
// Server: GET/PUT /api/mobile/v1/marketing/prefs (marketing-consent.ts).
import { useEffect, useState } from "react";
import { Megaphone } from "lucide-react";
import { ApiError } from "@/lib/api";
import {
  DEFAULT_MARKETING,
  marketingPrefs,
  saveMarketingPrefs,
  type MarketingChannel,
  type MarketingPrefs,
} from "@/lib/account-safety";
import { ToggleRow } from "./toggle-row";

const CHANNELS: { key: MarketingChannel; label: string; description: string }[] = [
  { key: "push", label: "Notifications", description: "Offers and new features on this phone." },
  { key: "inapp", label: "In the app", description: "Offers shown in your chat with Nella." },
  { key: "email", label: "Email", description: "Our newsletter and offers." },
  { key: "sms", label: "SMS", description: "Offers by text message." },
  { key: "whatsapp", label: "WhatsApp", description: "Offers on WhatsApp." },
];

export function NewsAndOffers({ emailVerified }: { emailVerified: boolean }) {
  const [prefs, setPrefs] = useState<MarketingPrefs | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let live = true;
    void marketingPrefs()
      .then((p) => live && setPrefs(p))
      .catch(() => live && setPrefs(DEFAULT_MARKETING));
    return () => {
      live = false;
    };
  }, []);

  const save = (patch: Partial<MarketingPrefs>) => {
    if (!prefs) return;
    const before = prefs;
    setPrefs({ ...prefs, ...patch });
    setSaving(true);
    setError("");
    void saveMarketingPrefs(patch)
      .then(setPrefs)
      .catch((e: unknown) => {
        setPrefs(before);
        setError(e instanceof ApiError ? e.message : "Couldn’t save that. Try again.");
      })
      .finally(() => setSaving(false));
  };

  if (!prefs) return null;
  const anyOn = CHANNELS.some((c) => prefs[c.key]);
  return (
    <section className="mb-5">
      <h3 className="mb-1 flex items-center gap-2 px-2 text-xs font-bold uppercase tracking-wide text-muted-foreground">
        <Megaphone className="h-3.5 w-3.5" />
        News and offers
      </h3>
      <div className="rounded-2xl border border-border bg-card p-1">
        <ToggleRow
          label="News and offers"
          description="New features and offers from Nella. Payment and security alerts always come through."
          checked={anyOn}
          disabled={saving}
          onChange={(on) =>
            save(Object.fromEntries(CHANNELS.map((c) => [c.key, on])) as MarketingPrefs)
          }
        />
        {anyOn && (
          <div className="border-t border-border pl-2">
            {CHANNELS.map((c) => (
              <ToggleRow
                key={c.key}
                label={c.label}
                description={
                  c.key === "email" && !emailVerified
                    ? "We only email a verified address. Add or verify yours under Email."
                    : c.description
                }
                checked={prefs[c.key]}
                disabled={saving}
                onChange={(on) => save({ [c.key]: on })}
              />
            ))}
          </div>
        )}
        {error && (
          <p role="alert" className="px-2 pb-2 text-sm text-destructive">
            {error}
          </p>
        )}
      </div>
    </section>
  );
}
