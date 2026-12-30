// The sales agent's setup, in the app (owner, 27 Dec 2026: "signed-in app
// users must never need WhatsApp"). One checklist driven by the server's
// agentSetup answer: add the sales agent → confirm the owner's NIN → choose
// and pay a plan → connect the WhatsApp Business number → switch Nella on →
// live, with pause and resume.
//
// Connecting the number is Meta's own login and consent, which only runs on a
// web page Meta allows: the app asks for a one-time link (15 minutes, this
// business only), opens it in the in-app browser, and when the browser closes
// (or the app comes back, or the page sends the owner back with
// creative.lantid.nella://business?whatsapp=done) asks how it ended.
import { useCallback, useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Check,
  CircleHelp,
  ExternalLink,
  Lock,
  Pause,
  Play,
  RefreshCw,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { biz, naira, type BizConnectLink } from "@/lib/business-api";
import {
  AGENT_STEP_WORDS,
  agentChecklist,
  agentSetupFinished,
  connectOutcome,
  currentAgentStep,
  type AgentSetup,
  type AgentSetupStep,
} from "@/lib/business-setup";
import { BUSINESS_RETURN_EVENT } from "@/lib/deep-links";
import { APP_RESUME_EVENT, isNativeShell } from "@/lib/native";
import { ElevenDigits } from "@/components/signup-flow";
import { cn } from "@/lib/utils";
import { CopyButton, copyText } from "@/components/cards/parts";
import {
  BizButton,
  BizCard,
  BizError,
  BizLoading,
  BizScreen,
  errorWords,
  phoneWords,
  whenLagos,
} from "./business-ui";
import { Approvals } from "./business-money";
import { BizSupportSheet } from "./business-bank";

const setupKey = (businessId: string) => ["biz", businessId, "agentSetup"];

/** "Finish setting up your sales agent": Today and Chats, until it is live. */
export function AgentSetupNudge({
  businessId,
  onOpen,
}: {
  businessId: string;
  onOpen: () => void;
}) {
  const q = useQuery({ queryKey: setupKey(businessId), queryFn: biz.agentSetup, retry: false });
  const s = q.data;
  if (!s || agentSetupFinished(s)) return null;
  const next = currentAgentStep(s);
  const done = s.steps.filter((x) => x.done).length;
  return (
    <button
      type="button"
      onClick={onOpen}
      className="flex w-full items-center gap-3 rounded-2xl border border-primary/30 bg-primary/5 px-4 py-3 text-left"
    >
      <Sparkles className="size-5 shrink-0 text-primary" />
      <span className="min-w-0 flex-1">
        <span className="block font-semibold">
          {s.state === "number_problem"
            ? "Your WhatsApp number needs attention"
            : "Finish setting up your sales agent"}
        </span>
        <span className="block text-xs text-muted-foreground">
          {done} of {s.steps.length} done{next ? ` · Next: ${AGENT_STEP_WORDS[next].title}` : ""}
        </span>
      </span>
      <span className="shrink-0 text-sm font-semibold text-primary">Continue</span>
    </button>
  );
}

export function AgentSetupScreen({
  businessId,
  businessName,
  onBack,
}: {
  businessId: string;
  businessName: string;
  onBack: () => void;
}) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: setupKey(businessId), queryFn: biz.agentSetup, retry: false });
  const [helpOpen, setHelpOpen] = useState(false);
  const changed = useCallback(() => {
    void qc.invalidateQueries({ queryKey: setupKey(businessId) });
    void qc.invalidateQueries({ queryKey: ["biz", businessId, "agentStatus"] });
  }, [qc, businessId]);
  const s = q.data;
  // The step to do now sits under the finished ones: bring it into view when
  // the screen opens part-way through, and after each step is done.
  const currentRef = useRef<HTMLLIElement>(null);
  // (Not for a number problem: its headline says what happened.)
  const currentId =
    s && !agentSetupFinished(s) && s.state !== "number_problem" ? currentAgentStep(s) : null;
  useEffect(() => {
    if (!currentId || currentId === "add_agent") return;
    currentRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [currentId]);
  return (
    <BizScreen title="Sales agent" subtitle={businessName} onBack={onBack}>
      {q.isLoading ? <BizLoading /> : null}
      {q.error ? (
        <div className="space-y-3">
          <BizError text={errorWords(q.error)} />
          <BizButton onClick={() => void q.refetch()}>Try again</BizButton>
        </div>
      ) : null}
      {s ? (
        <div className="space-y-4">
          <Headline setup={s} />
          {agentSetupFinished(s) ? (
            <LivePanel businessId={businessId} setup={s} onChanged={changed} />
          ) : null}
          {/* Once live, five ticked steps say nothing: the checklist goes. */}
          <ol
            className={cn("space-y-2", agentSetupFinished(s) && "hidden")}
            aria-label="Sales agent setup"
          >
            {agentChecklist(s).map((row, i) => (
              <li
                key={row.id}
                ref={row.status === "current" ? currentRef : undefined}
                className={cn(
                  "scroll-mt-20 rounded-2xl border bg-card",
                  row.status === "current" ? "border-primary/50" : "border-border",
                )}
              >
                <div className="flex items-start gap-3 px-4 py-3">
                  <span
                    className={cn(
                      "mt-0.5 grid size-7 shrink-0 place-items-center rounded-full text-xs font-bold",
                      row.status === "done"
                        ? "bg-primary text-primary-foreground"
                        : row.status === "current"
                          ? "border-2 border-primary text-primary"
                          : "border border-border text-muted-foreground",
                    )}
                    aria-hidden
                  >
                    {row.status === "done" ? <Check className="size-4" /> : i + 1}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p
                      className={cn(
                        "font-semibold",
                        row.status === "todo" && "text-muted-foreground",
                      )}
                    >
                      {AGENT_STEP_WORDS[row.id].title}
                      <span className="sr-only">
                        {row.status === "done"
                          ? " (done)"
                          : row.status === "current"
                            ? " (to do now)"
                            : " (later)"}
                      </span>
                    </p>
                    {row.status !== "done" ? (
                      <p className="mt-0.5 text-sm text-muted-foreground">
                        {AGENT_STEP_WORDS[row.id].text}
                      </p>
                    ) : null}
                  </div>
                </div>
                {row.status === "current" ? (
                  <div className="border-t border-border px-4 py-3">
                    <StepPanel
                      step={row.id}
                      businessId={businessId}
                      businessName={businessName}
                      setup={s}
                      onChanged={changed}
                    />
                  </div>
                ) : null}
              </li>
            ))}
          </ol>
          <BizButton variant="ghost" onClick={() => setHelpOpen(true)}>
            <CircleHelp />
            Questions? Message our team
          </BizButton>
        </div>
      ) : null}
      <BizSupportSheet open={helpOpen} onClose={() => setHelpOpen(false)} />
    </BizScreen>
  );
}

function Headline({ setup: s }: { setup: AgentSetup }) {
  const done = s.steps.filter((x) => x.done).length;
  const number = s.channel?.displayPhone ? phoneWords(s.channel.displayPhone) : null;
  if (s.state === "live")
    return (
      <BizCard className="border-emerald-500/40 bg-emerald-500/5">
        <p className="font-semibold">Nella is answering your customers</p>
        <p className="mt-1 text-sm text-muted-foreground">
          {number ? `On ${number}. ` : ""}Chats that need you show on the Chats tab.
        </p>
      </BizCard>
    );
  if (s.state === "paused")
    return (
      <BizCard className="border-amber-500/50 bg-amber-500/5">
        <p className="font-semibold">Nella is paused</p>
        <p className="mt-1 text-sm text-muted-foreground">
          Customers who message {number ?? "your number"} are not answered by Nella until you switch
          it back on
          {s.pausedAt ? ` (paused ${whenLagos(s.pausedAt)})` : ""}.
        </p>
      </BizCard>
    );
  if (s.state === "stopped_by_nella")
    return (
      <BizCard className="border-amber-500/50 bg-amber-500/5">
        <p className="font-semibold">Nella has paused every sales agent for a moment</p>
        <p className="mt-1 text-sm text-muted-foreground">
          This is on our side, not yours. Your chats are with you meanwhile, and Nella starts
          answering again by itself.
        </p>
      </BizCard>
    );
  if (s.state === "number_problem")
    return (
      <BizCard className="border-destructive/30 bg-destructive/5">
        <p className="font-semibold">Your WhatsApp number needs attention</p>
        <p className="mt-1 text-sm text-muted-foreground">
          {number ?? "The number"} is linked but not working with Nella. Connect it again below.
        </p>
      </BizCard>
    );
  return (
    <BizCard className="space-y-2">
      <p className="font-semibold">Set up your sales agent</p>
      <p className="text-sm text-muted-foreground">
        {done
          ? `${done} of ${s.steps.length} done. Pick up where you left off below.`
          : "Nella answers customers on your own WhatsApp Business number, takes orders and bookings, and hands a chat to you when it needs you."}
      </p>
      <div className="flex gap-1" aria-label={`${done} of ${s.steps.length} done`}>
        {s.steps.map((x) => (
          <span
            key={x.id}
            className={cn("h-1.5 flex-1 rounded-full", x.done ? "bg-primary" : "bg-muted")}
          />
        ))}
      </div>
    </BizCard>
  );
}

function StepPanel({
  step,
  businessId,
  businessName,
  setup,
  onChanged,
}: {
  step: AgentSetupStep;
  businessId: string;
  businessName: string;
  setup: AgentSetup;
  onChanged: () => void;
}) {
  switch (step) {
    case "add_agent":
      return <AddAgent businessId={businessId} businessName={businessName} onChanged={onChanged} />;
    case "verify_owner":
      return <VerifyOwner onChanged={onChanged} />;
    case "choose_plan":
      return <ChoosePlan businessId={businessId} setup={setup} onChanged={onChanged} />;
    case "connect_number":
      return <ConnectNumber businessId={businessId} setup={setup} onChanged={onChanged} />;
    case "switch_on":
      return <SwitchOn onChanged={onChanged} />;
  }
}

/** One action button with its own busy and error. */
function useAction(onDone: () => void) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // A ref, not the rendered `busy`: two taps inside one frame must not both
  // start (paying a plan from the account twice makes two approvals).
  const flying = useRef(false);
  const run = async (fn: () => Promise<unknown>) => {
    if (flying.current) return;
    flying.current = true;
    setBusy(true);
    setError(null);
    try {
      await fn();
      onDone();
    } catch (e) {
      setError(errorWords(e));
    } finally {
      flying.current = false;
      setBusy(false);
    }
  };
  return { busy, error, run, setError };
}

function AddAgent({
  businessId,
  businessName,
  onChanged,
}: {
  businessId: string;
  businessName: string;
  onChanged: () => void;
}) {
  const qc = useQueryClient();
  const a = useAction(() => {
    // The tabs change with the business's products (Chats appears).
    void qc.invalidateQueries({ queryKey: ["biz", businessId, "me"] });
    onChanged();
  });
  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">
        {businessName} keeps its bank account; the sales agent is added beside it. Nothing is
        charged until you choose a plan.
      </p>
      <BizError text={a.error} />
      <BizButton busy={a.busy} onClick={() => void a.run(() => biz.agentUseSalesAgent())}>
        Add the sales agent
      </BizButton>
    </div>
  );
}

function VerifyOwner({ onChanged }: { onChanged: () => void }) {
  const [nin, setNin] = useState("");
  const [left, setLeft] = useState<number | null>(null);
  const a = useAction(onChanged);
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (nin.length !== 11) return;
        void a.run(async () => {
          const r = await biz.agentVerifyOwner(nin);
          setNin("");
          if (r && r.needed && !r.verifiedAt) {
            setLeft(typeof r.triesLeft === "number" ? r.triesLeft : null);
            throw new Error("That NIN did not match the owner’s details. Check it and try again.");
          }
        });
      }}
    >
      <ElevenDigits label="Owner’s NIN" value={nin} onChange={setNin} />
      <BizError text={a.error} />
      {left !== null ? (
        <p className="text-xs text-muted-foreground">
          {left} {left === 1 ? "try" : "tries"} left today.
        </p>
      ) : null}
      <BizButton type="submit" busy={a.busy} disabled={nin.length !== 11}>
        Confirm
      </BizButton>
      <p className="flex gap-2 text-xs text-muted-foreground">
        <ShieldCheck className="size-4 shrink-0" />
        Checked once with the national register. Nella keeps the result, not the number.
      </p>
    </form>
  );
}

function ChoosePlan({
  businessId,
  setup,
  onChanged,
}: {
  businessId: string;
  setup: AgentSetup;
  onChanged: () => void;
}) {
  const qc = useQueryClient();
  const plans = useQuery({ queryKey: ["biz", businessId, "agentPlans"], queryFn: biz.agentPlans });
  const [cycle, setCycle] = useState<"month" | "year">("month");
  const [code, setCode] = useState<string | null>(null);
  const [sent, setSent] = useState<string | null>(null);
  const [paying, setPaying] = useState<"account" | "transfer" | null>(null);
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["biz", businessId, "agentPlans"] });
    void qc.invalidateQueries({ queryKey: ["biz", businessId, "approvals"] });
    onChanged();
  };
  const a = useAction(refresh);
  if (plans.isLoading) return <BizLoading />;
  if (plans.error) return <BizError text={errorWords(plans.error)} />;
  const p = plans.data!;
  const t = p.pendingTransfer;
  const offer = p.offers.find((o) => o.code === code) ?? p.offers[0];
  const price = offer ? (cycle === "year" ? offer.yearMinor : offer.monthMinor) : null;
  return (
    <div className="space-y-3">
      {setup.planEnded || p.endedPlan ? (
        <p className="text-sm">
          Your <b>{p.endedPlan || "last"}</b> plan has ended. Choose one to keep Nella answering.
        </p>
      ) : null}
      {/* A plan paid from the business account waits here for the owner's PIN. */}
      <Approvals businessId={businessId} />
      {sent ? (
        <p role="status" className="rounded-xl bg-primary/10 px-3 py-2 text-sm text-primary">
          {sent}
        </p>
      ) : null}
      {t ? (
        <div className="space-y-2 rounded-xl border border-border p-3 text-sm">
          <p className="font-semibold">
            Waiting for your transfer: {t.planName}, 1 {t.cycle}
          </p>
          <dl className="space-y-1">
            <KV
              label="Amount"
              value={naira(t.amountMinor)}
              copy={String(t.amountMinor / 100)}
              copyLabel="Copy the amount"
            />
            <KV label="To" value={`${t.bank.accountName} · ${t.bank.bankName}`} />
            <KV
              label="Account number"
              value={t.bank.accountNo}
              mono
              copy={t.bank.accountNo}
              copyLabel="Copy the account number"
            />
            <KV
              label="Narration (must include)"
              value={t.code}
              mono
              copy={t.code}
              copyLabel="Copy the narration code"
            />
            <KV label="Code expires" value={whenLagos(t.expiresAt)} />
          </dl>
          <p className="text-xs text-muted-foreground">
            Send exactly this amount with the code in the narration. The plan starts when the money
            reaches Nella’s account.
          </p>
          <BizButton variant="outline" className="h-11" onClick={refresh}>
            <RefreshCw />
            I’ve paid, check again
          </BizButton>
        </div>
      ) : null}
      {p.offers.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          Plans are not on sale yet. We will tell you here before anything changes.
        </p>
      ) : (
        <>
          <div
            role="tablist"
            aria-label="How often"
            className="grid grid-cols-2 rounded-xl bg-muted p-1"
          >
            {(["month", "year"] as const).map((c) => (
              <button
                key={c}
                type="button"
                role="tab"
                aria-selected={cycle === c}
                onClick={() => setCycle(c)}
                className={cn(
                  "h-10 rounded-lg text-sm font-semibold",
                  cycle === c ? "bg-background shadow-sm" : "text-muted-foreground",
                )}
              >
                {c === "month" ? "Monthly" : "Yearly"}
              </button>
            ))}
          </div>
          <div className="space-y-2" role="radiogroup" aria-label="Plan">
            {p.offers.map((o) => {
              const each = cycle === "year" ? o.yearMinor : o.monthMinor;
              const on = offer?.code === o.code;
              return (
                <button
                  key={o.code}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  disabled={!each}
                  onClick={() => setCode(o.code)}
                  className={cn(
                    "flex w-full items-start justify-between gap-3 rounded-xl border px-3 py-3 text-left disabled:opacity-50",
                    on ? "border-primary bg-primary/5" : "border-border",
                  )}
                >
                  <span className="min-w-0">
                    <span className="block font-semibold">
                      {o.name}
                      {o.discounted ? (
                        <span className="ml-2 text-xs text-primary">{o.discounted}% off</span>
                      ) : null}
                    </span>
                    <span className="block text-xs text-muted-foreground">
                      {quota(o.quotas.repliesPerMonth, "Nella replies a month")} ·{" "}
                      {quota(o.quotas.agentProducts, "products")}
                    </span>
                  </span>
                  <span className="shrink-0 text-sm font-bold">
                    {each ? naira(each) : "—"}
                    <span className="block text-right text-xs font-normal text-muted-foreground">
                      {each ? (cycle === "year" ? "a year" : "a month") : "not offered"}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
          <BizError text={a.error} />
          {offer && !price ? (
            <p className="text-sm text-muted-foreground">
              {offer.name} is not sold by the {cycle === "year" ? "year" : "month"}. Choose{" "}
              {cycle === "year" ? "Monthly" : "Yearly"} above, or another plan.
            </p>
          ) : null}
          {offer && price ? (
            <div className="space-y-2">
              {p.payFromAccount ? (
                <BizButton
                  className="h-auto min-h-12 whitespace-normal py-2 leading-snug"
                  busy={a.busy && paying === "account"}
                  disabled={a.busy}
                  onClick={() =>
                    void a.run(async () => {
                      setPaying("account");
                      await biz.agentPlanPayAccount(offer.code, cycle);
                      setSent(
                        "Approve the payment with your PIN under “Waiting for your PIN” above. The plan starts once it goes through.",
                      );
                    })
                  }
                >
                  Pay {naira(price)} from the business account
                </BizButton>
              ) : null}
              <BizButton
                variant={p.payFromAccount ? "outline" : "default"}
                busy={a.busy && paying === "transfer"}
                disabled={a.busy}
                onClick={() =>
                  void a.run(async () => {
                    setPaying("transfer");
                    await biz.agentPlanPayTransfer(offer.code, cycle);
                    setSent(null);
                  })
                }
              >
                Pay {naira(price)} by transfer
              </BizButton>
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}

const quota = (n: number | null, what: string) =>
  n === null ? `Unlimited ${what}` : `${n.toLocaleString("en-NG")} ${what}`;

function KV({
  label,
  value,
  mono,
  copy,
  copyLabel,
}: {
  label: string;
  value: string;
  mono?: boolean;
  /** The exact text to copy (an account number or narration code retyped by hand goes wrong). */
  copy?: string;
  copyLabel?: string;
}) {
  const [copied, setCopied] = useState<"" | "yes" | "no">("");
  return (
    <div className="flex items-center justify-between gap-3">
      <dt className="shrink-0 text-muted-foreground">{label}</dt>
      <dd
        className={cn(
          "flex min-w-0 items-center gap-1 break-words text-right font-semibold",
          mono && "font-mono",
        )}
      >
        <span className="min-w-0 select-text break-words">{value}</span>
        {copy ? (
          <CopyButton
            copied={copied === "yes"}
            label={copyLabel || `Copy ${label}`}
            onCopy={() =>
              void copyText(copy).then((ok) => {
                setCopied(ok ? "yes" : "no");
                setTimeout(() => setCopied(""), 1800);
              })
            }
          />
        ) : null}
        {copied === "no" ? (
          <span role="status" className="sr-only">
            Could not copy. Long-press to select.
          </span>
        ) : null}
      </dd>
    </div>
  );
}

// The connect link last asked for, per business, so coming back to this
// screen (or the app resuming) can still ask how it ended.
const lastLinks = new Map<string, BizConnectLink>();

/** Open the connect page: the in-app browser in the app, a new tab in the browser build. */
async function openConnectPage(url: string, onClosed: () => void): Promise<() => void> {
  // Only a web page (https, or http on a local dev server): never a
  // javascript:, data: or other scheme from a bad answer.
  if (!/^(?:https:\/\/|http:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?\/)/i.test(url)) return () => {};
  if (isNativeShell()) {
    try {
      const { Browser } = await import("@capacitor/browser");
      const handle = await Browser.addListener("browserFinished", onClosed);
      await Browser.open({ url, presentationStyle: "popover" });
      return () => void handle.remove();
    } catch {
      /* plugin missing: the system browser below */
    }
  }
  window.open(url, "_blank", "noopener,noreferrer");
  return () => {};
}

function ConnectNumber({
  businessId,
  setup,
  onChanged,
}: {
  businessId: string;
  setup: AgentSetup;
  onChanged: () => void;
}) {
  const [link, setLink] = useState<BizConnectLink | null>(() => lastLinks.get(businessId) ?? null);
  const [opening, setOpening] = useState(false);
  const [checking, setChecking] = useState(false);
  const [outcome, setOutcome] = useState<ReturnType<typeof connectOutcome> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const alive = useRef(true);
  const stopBrowser = useRef<() => void>(() => {});
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      stopBrowser.current();
    };
  }, []);

  const check = useCallback(
    async (ticketId: string) => {
      setChecking(true);
      setError(null);
      try {
        // The page may still be finishing with Meta: look a few times.
        for (let i = 0; i < 5 && alive.current; i++) {
          const s = await biz.agentConnectLinkStatus(ticketId);
          const o = connectOutcome(s);
          if (!alive.current) return;
          setOutcome(o);
          if (s.status === "CONNECTED") {
            lastLinks.delete(businessId);
            onChanged();
            return;
          }
          if (s.status !== "PENDING" || !s.opened || s.lastError) return;
          await new Promise((r) => setTimeout(r, 2000));
        }
      } catch (e) {
        if (alive.current) setError(errorWords(e));
      } finally {
        if (alive.current) setChecking(false);
      }
    },
    [businessId, onChanged],
  );

  // Back from the connect page: the browser closed, the app came back, or the page's return link.
  useEffect(() => {
    if (!link) return;
    const again = () => void check(link.ticketId);
    window.addEventListener(APP_RESUME_EVENT, again);
    window.addEventListener(BUSINESS_RETURN_EVENT, again);
    return () => {
      window.removeEventListener(APP_RESUME_EVENT, again);
      window.removeEventListener(BUSINESS_RETURN_EVENT, again);
    };
  }, [link, check]);

  const usable = link && new Date(link.expiresAt).getTime() - Date.now() > 30_000 ? link : null;

  const connect = async (fresh: boolean) => {
    if (opening) return;
    setOpening(true);
    setError(null);
    setOutcome(null);
    try {
      const l = !fresh && usable ? usable : await biz.agentConnectLink();
      lastLinks.set(businessId, l);
      setLink(l);
      stopBrowser.current();
      stopBrowser.current = await openConnectPage(l.url, () => void check(l.ticketId));
    } catch (e) {
      setError(errorWords(e));
    } finally {
      setOpening(false);
    }
  };

  if (!setup.connectAvailable) {
    return (
      <p className="text-sm text-muted-foreground">
        Connecting a WhatsApp number from the app is not available yet. We will tell you here as
        soon as it is.
      </p>
    );
  }

  return (
    <div className="space-y-3">
      <ul className="space-y-1.5 text-sm text-muted-foreground">
        <li className="flex gap-2">
          <Lock className="mt-0.5 size-4 shrink-0 text-primary" />
          Meta’s own login and consent open on a secure usenella.com page.
        </li>
        <li className="flex gap-2">
          <Check className="mt-0.5 size-4 shrink-0 text-primary" />
          Log in with the Facebook account that manages your business, and choose your WhatsApp
          Business number.
        </li>
        <li className="flex gap-2">
          <Check className="mt-0.5 size-4 shrink-0 text-primary" />
          When it’s done, close the page or tap “Back to Nella”. You come back here.
        </li>
      </ul>
      {outcome ? (
        <p
          role="status"
          className={cn(
            "rounded-xl px-3 py-2 text-sm",
            outcome.tone === "ok"
              ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
              : outcome.tone === "wait"
                ? "bg-muted"
                : "bg-destructive/10 text-destructive",
          )}
        >
          {outcome.message}
        </p>
      ) : null}
      <BizError text={error} />
      <BizButton
        busy={opening}
        disabled={checking}
        onClick={() => void connect(!!outcome?.again && outcome.tone === "error")}
      >
        <ExternalLink />
        {link && outcome?.again ? "Connect again" : "Connect my number"}
      </BizButton>
      {link ? (
        <BizButton
          variant="outline"
          busy={checking}
          disabled={opening}
          onClick={() => void check(link.ticketId)}
        >
          <RefreshCw />
          I’ve finished, check now
        </BizButton>
      ) : null}
      <p className="text-xs text-muted-foreground">
        The link works once and for 15 minutes. Your number keeps working in the WhatsApp Business
        app on your phone.
      </p>
    </div>
  );
}

function SwitchOn({ onChanged }: { onChanged: () => void }) {
  const a = useAction(onChanged);
  return (
    <div className="space-y-3">
      <BizError text={a.error} />
      <BizButton
        busy={a.busy}
        onClick={() =>
          void a.run(async () => {
            // Every other setting stays as it is (hours, away message, takeover).
            const st = await biz.agentStatus();
            const { pausedAt: _pausedAt, ...rest } = st.settings;
            await biz.agentSettingsSave({ ...rest, enabled: true, paused: false });
          })
        }
      >
        <Play />
        Switch Nella on
      </BizButton>
    </div>
  );
}

function LivePanel({
  businessId,
  setup: s,
  onChanged,
}: {
  businessId: string;
  setup: AgentSetup;
  onChanged: () => void;
}) {
  const qc = useQueryClient();
  const a = useAction(() => {
    void qc.invalidateQueries({ queryKey: ["biz", businessId, "agentStatus"] });
    onChanged();
  });
  if (s.state === "stopped_by_nella") return null;
  const paused = s.state === "paused";
  return (
    <div className="space-y-2">
      <BizError text={a.error} />
      <BizButton
        variant={paused ? "default" : "outline"}
        busy={a.busy}
        onClick={() => void a.run(() => biz.agentPause(!paused))}
      >
        {paused ? <Play /> : <Pause />}
        {paused ? "Switch Nella back on" : "Pause Nella"}
      </BizButton>
      {!paused ? (
        <p className="text-center text-xs text-muted-foreground">
          Pause it when you want to answer every chat yourself.
        </p>
      ) : null}
    </div>
  );
}
