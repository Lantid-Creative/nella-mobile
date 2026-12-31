// "News and offers" (28 Dec 2026): marketing consent per channel. Opt-out
// (owner policy): every channel is on until the customer turns it off. These
// switches never affect payment alerts, security alerts, codes or statements.
// Server: GET/PUT /api/mobile/v1/marketing/prefs (marketing-consent.ts).
import { useEffect, useRef, useState } from "react";
import { Megaphone } from "lucide-react";
import { ApiError } from "@/lib/api";
import {
  marketingPrefs,
  saveMarketingPrefs,
  type MarketingChannel,
  type MarketingPrefs,
} from "@/lib/account-safety";
import { TryAgain } from "@/components/load-state";
import { ToggleRow } from "./toggle-row";

const CHANNELS: { key: MarketingChannel; label: string; description: string }[] = [
  { key: "push", label: "Notifications", description: "Offers and new features on this phone." },
  { key: "inapp", label: "In the app", description: "Offers shown in your chat with Nella." },
  { key: "email", label: "Email", description: "Our newsletter and offers." },
];
// Owner decision (30 Dec 2026): marketing goes by email, push and in-app only,
// so there are no SMS or WhatsApp switches promising offers there. Turning
// News and offers off still says no to those two as well.
const HIDDEN_OFF: MarketingChannel[] = ["sms", "whatsapp"];

export function NewsAndOffers({ emailVerified }: { emailVerified: boolean }) {
  const [prefs, setPrefs] = useState<MarketingPrefs | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  // A failed load shows "Try again", never every channel switched on: that
  // looked as if the customer's own choices had been undone, and saving one
  // switch from that state would have been a guess.
  const [loadFailed, setLoadFailed] = useState(false);
  const live = useRef(true);
  const load = () => {
    setLoadFailed(false);
    void marketingPrefs()
      .then((p) => live.current && setPrefs(p))
      .catch(() => live.current && setLoadFailed(true));
  };
  useEffect(() => {
    live.current = true;
    load();
    return () => {
      live.current = false;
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

  if (!prefs && loadFailed)
    return (
      <section className="mb-5 px-2">
        <p role="alert" className="text-sm text-muted-foreground">
          Couldn’t load your News and offers settings.
        </p>
        <TryAgain onRetry={load} className="mt-2" />
      </section>
    );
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
            save(
              Object.fromEntries([
                ...CHANNELS.map((c) => [c.key, on]),
                ...(on ? [] : HIDDEN_OFF.map((k) => [k, false])),
              ]) as Partial<MarketingPrefs>,
            )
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
