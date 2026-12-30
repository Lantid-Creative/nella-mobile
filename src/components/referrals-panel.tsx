// Referrals and ambassadors in the app (owner, 27 Dec 2026: "complete their
// builds... not to go to support please"). Your own invite code with its
// earnings and withdrawal, and the ambassador programme: apply in the app,
// see the review, and once accepted your level, referrals and payouts.
import { useEffect, useState, type FormEvent } from "react";
import { Award, Loader2, Megaphone, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ReferralCard } from "@/components/cards/help";
import { LoadFailed } from "@/components/load-state";
import { apiRequest, ApiError } from "@/lib/api";
import { referrals as fetchReferrals } from "@/lib/api-v2";
import type { CardContext, ReferralCard as ReferralData } from "@/lib/cards";
import { naira } from "@/lib/chat-store";

export interface AmbassadorStatus {
  status: "none" | "pending" | "rejected" | "ambassador" | "closed";
  eligible: boolean;
  reason: string;
  reapplyAt?: string;
  ambassador?: {
    level: string;
    referrals: number;
    earningsKobo: number;
    paidOutKobo: number;
    payouts: { at: string; amountKobo: number; reference: string }[];
  };
}

const STATUSES = new Set(["none", "pending", "rejected", "ambassador", "closed"]);

/** Reads the server's answer defensively: an older server never breaks the screen. */
export function readAmbassador(value: unknown): AmbassadorStatus {
  const v = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  const status = STATUSES.has(String(v["status"]))
    ? (String(v["status"]) as AmbassadorStatus["status"])
    : "none";
  const a =
    v["ambassador"] && typeof v["ambassador"] === "object"
      ? (v["ambassador"] as Record<string, unknown>)
      : null;
  const num = (x: unknown) => (Number.isFinite(Number(x)) ? Number(x) : 0);
  return {
    status,
    eligible: v["eligible"] === true,
    reason: typeof v["reason"] === "string" ? v["reason"] : "",
    ...(typeof v["reapplyAt"] === "string" ? { reapplyAt: v["reapplyAt"] } : {}),
    ...(a
      ? {
          ambassador: {
            level: typeof a["level"] === "string" ? a["level"] : "Spark",
            referrals: num(a["referrals"]),
            earningsKobo: num(a["earningsKobo"]),
            paidOutKobo: num(a["paidOutKobo"]),
            payouts: Array.isArray(a["payouts"])
              ? (a["payouts"] as Record<string, unknown>[]).map((p) => ({
                  at: String(p["at"] ?? ""),
                  amountKobo: num(p["amountKobo"]),
                  reference: String(p["reference"] ?? ""),
                }))
              : [],
          },
        }
      : {}),
  };
}

export async function ambassadorStatus(): Promise<AmbassadorStatus> {
  return readAmbassador(await apiRequest<unknown>("/api/mobile/v1/ambassador"));
}

export async function applyAmbassador(input: {
  representing: string;
  campus?: string;
  motivation: string;
}): Promise<string> {
  const res = await apiRequest<{ message?: string }>("/api/mobile/v1/ambassador/apply", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(input),
  });
  return res.message || "Application sent. We’ll tell you here when it has been reviewed.";
}

const words = (e: unknown, fallback: string) =>
  e instanceof ApiError && e.message ? e.message : fallback;

export function ReferralsPanel() {
  const [card, setCard] = useState<ReferralData | "none" | null>(null);
  const [cardNote, setCardNote] = useState("");
  const [note, setNote] = useState("");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    setCard(null);
    fetchReferrals()
      .then((c) => live && setCard(c))
      .catch((e: unknown) => {
        if (!live) return;
        setCard("none");
        setCardNote(words(e, "Your invite code could not be loaded right now."));
      });
    return () => {
      live = false;
    };
  }, [attempt]);
  const ctx: CardContext = {
    say: () => undefined,
    post: (text) => setNote(text),
    approve: async () => null,
  };
  return (
    <div className="space-y-5">
      {card === null ? (
        <div className="flex h-40 items-center justify-center rounded-2xl border border-border">
          <Loader2
            className="h-5 w-5 animate-spin text-muted-foreground"
            aria-label="Loading your invite code"
          />
        </div>
      ) : card === "none" ? (
        <LoadFailed
          className="rounded-2xl border border-border px-4"
          text={cardNote || "Your invite code could not be loaded right now."}
          onRetry={() => setAttempt((n) => n + 1)}
        />
      ) : (
        <ReferralCard card={card} ctx={ctx} />
      )}
      {note && (
        <p className="rounded-xl bg-primary/10 px-3 py-2 text-sm font-semibold text-primary">
          {note}
        </p>
      )}
      <AmbassadorSection />
    </div>
  );
}

function AmbassadorSection() {
  const [s, setS] = useState<AmbassadorStatus | null>(null);
  const [error, setError] = useState("");
  const [form, setForm] = useState(false);
  // The server's own confirmation after applying ("…We review within 3 days."),
  // shown in place of the fixed line (app-profile-email-12).
  const [applied, setApplied] = useState("");
  const load = () => {
    setError("");
    ambassadorStatus()
      .then(setS)
      .catch((e: unknown) =>
        setError(words(e, "The ambassador programme could not be loaded right now.")),
      );
  };
  useEffect(load, []);

  return (
    <section
      className="space-y-3 rounded-2xl border border-border bg-card p-4"
      aria-label="Nella ambassadors"
    >
      <div className="flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
          <Award className="h-5 w-5" />
        </span>
        <div>
          <h3 className="text-sm font-bold">Nella ambassadors</h3>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Represent Nella on your campus, at work or in your community. Ambassadors earn for every
            person they bring who starts banking, and move up levels as they grow.
          </p>
        </div>
      </div>
      {error ? (
        <div className="space-y-2">
          <p className="text-sm text-destructive">{error}</p>
          <Button variant="outline" className="h-11 w-full" onClick={load}>
            Try again
          </Button>
        </div>
      ) : s === null ? (
        <div className="flex h-16 items-center justify-center">
          <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-label="Loading" />
        </div>
      ) : s.status === "ambassador" && s.ambassador ? (
        <AmbassadorDashboard a={s.ambassador} />
      ) : s.status === "pending" ? (
        <p role="status" className="rounded-xl bg-muted px-3 py-2.5 text-sm">
          <b>Application under review.</b>{" "}
          {applied ||
            "The team usually decides within a few days. You’ll get a notification here the moment it’s done."}
        </p>
      ) : s.status === "closed" ? (
        <p className="rounded-xl bg-muted px-3 py-2.5 text-sm">
          Applications are closed right now. Check back soon. Your invite code above still earns.
        </p>
      ) : form ? (
        <ApplyForm
          onDone={(message) => {
            setForm(false);
            setS({ ...s, status: "pending" });
            setError("");
            setApplied(typeof message === "string" ? message.trim() : "");
          }}
          onCancel={() => setForm(false)}
        />
      ) : (
        <div className="space-y-2">
          {s.status === "rejected" && (
            <p className="text-xs text-muted-foreground">
              Your last application was not accepted
              {s.reapplyAt
                ? `. You can apply again from ${new Date(s.reapplyAt).toLocaleDateString([], { day: "numeric", month: "short" })}.`
                : "."}
            </p>
          )}
          {!s.eligible && s.reason && <p className="text-xs text-muted-foreground">{s.reason}</p>}
          <Button
            className="h-12 w-full rounded-full font-bold"
            disabled={!s.eligible}
            onClick={() => setForm(true)}
          >
            <Megaphone />
            Apply to be an ambassador
          </Button>
        </div>
      )}
    </section>
  );
}

function AmbassadorDashboard({ a }: { a: NonNullable<AmbassadorStatus["ambassador"]> }) {
  const due = Math.max(0, a.earningsKobo - a.paidOutKobo);
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2 rounded-xl bg-primary/10 px-3 py-2.5 text-primary">
        <Sparkles className="h-4 w-4" />
        <p className="text-sm font-bold">You’re a Nella ambassador · {a.level}</p>
      </div>
      <dl className="grid grid-cols-3 gap-2 text-center">
        {(
          [
            ["Referrals", String(a.referrals)],
            ["Earned", naira(a.earningsKobo / 100)],
            ["Paid out", naira(a.paidOutKobo / 100)],
          ] as const
        ).map(([k, v]) => (
          <div key={k} className="rounded-xl bg-muted/70 px-2 py-2">
            <dt className="text-xs text-muted-foreground">{k}</dt>
            <dd className="text-sm font-extrabold tabular-nums">{v}</dd>
          </div>
        ))}
      </dl>
      {due > 0 && (
        <p className="text-xs text-muted-foreground">
          {naira(due / 100)} is due to you. Ambassador earnings are paid into your Nella account by
          the team.
        </p>
      )}
      {a.payouts.length > 0 && (
        <div>
          <p className="mb-1 text-xs font-semibold text-muted-foreground">Payouts</p>
          <ul className="divide-y divide-border text-sm">
            {a.payouts.slice(0, 10).map((p) => (
              <li key={p.reference || p.at} className="flex justify-between gap-3 py-2">
                <span className="text-muted-foreground">
                  {p.at
                    ? new Date(p.at).toLocaleDateString([], {
                        day: "numeric",
                        month: "short",
                        year: "numeric",
                      })
                    : ""}
                </span>
                <span className="font-semibold tabular-nums">{naira(p.amountKobo / 100)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function ApplyForm({
  onDone,
  onCancel,
}: {
  onDone: (message: string) => void;
  onCancel: () => void;
}) {
  const [representing, setRepresenting] = useState("");
  const [campus, setCampus] = useState("");
  const [motivation, setMotivation] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const ready = representing.trim().length >= 2 && motivation.trim().length >= 20;
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!ready || busy) return;
    setBusy(true);
    setError("");
    try {
      onDone(
        await applyAmbassador({
          representing: representing.trim(),
          ...(campus.trim() ? { campus: campus.trim() } : {}),
          motivation: motivation.trim(),
        }),
      );
    } catch (err: unknown) {
      setError(words(err, "That didn’t go through. Try again."));
    } finally {
      setBusy(false);
    }
  };
  const field =
    "mt-1 w-full rounded-xl border border-border bg-background px-3.5 text-base text-foreground outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/25";
  return (
    <form className="space-y-3" onSubmit={(e) => void submit(e)}>
      <label className="block text-xs font-semibold text-muted-foreground">
        Where will you represent Nella?
        <input
          className={`${field} h-12`}
          value={representing}
          maxLength={160}
          placeholder="e.g. UNILAG, my office, Yaba market"
          onChange={(e) => setRepresenting(e.target.value)}
        />
      </label>
      <label className="block text-xs font-semibold text-muted-foreground">
        Campus or city (optional)
        <input
          className={`${field} h-12`}
          value={campus}
          maxLength={120}
          placeholder="e.g. Akoka, Lagos"
          onChange={(e) => setCampus(e.target.value)}
        />
      </label>
      <label className="block text-xs font-semibold text-muted-foreground">
        Why do you want to join?
        <textarea
          className={`${field} min-h-28 py-3`}
          value={motivation}
          maxLength={1000}
          placeholder="Tell us who you’d bring to Nella and how (20 characters or more)."
          onChange={(e) => setMotivation(e.target.value)}
        />
        <span className="mt-1 block text-right text-xs font-normal">
          {motivation.trim().length}/20+
        </span>
      </label>
      {error && <p className="text-sm text-destructive">{error}</p>}
      <div className="flex gap-2">
        <Button type="button" variant="outline" className="h-12 flex-1" onClick={onCancel}>
          Cancel
        </Button>
        <Button
          type="submit"
          className="h-12 flex-[2] rounded-full font-bold"
          disabled={!ready || busy}
        >
          {busy ? <Loader2 className="animate-spin" /> : null}
          Send application
        </Button>
      </div>
    </form>
  );
}
