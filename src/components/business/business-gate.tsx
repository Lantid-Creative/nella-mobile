import { useCallback, useEffect, useRef, useState } from "react";
import { Building2, ChevronRight, MessageCircle, ShieldCheck, Store } from "lucide-react";
import {
  businessHome,
  closeBusiness,
  openBusiness,
  openedBusiness,
  sendBusinessCode,
  verifyBusinessCode,
  type BizHome,
  type OpenBusiness,
} from "@/lib/business-api";
import {
  BizButton,
  BizCard,
  BizError,
  BizField,
  BizLoading,
  BizScreen,
  errorWords,
  inputClass,
} from "./business-ui";
import { BusinessApply } from "./business-apply";
import { BusinessWorkspace } from "./business-workspace";

/**
 * Which door the number gets: its business (after a WhatsApp code once on this
 * phone), a choice of businesses, or the application.
 */
export function BusinessGate({ onPersonal }: { onPersonal: () => void }) {
  const [home, setHome] = useState<BizHome | null>(null);
  const [open, setOpen] = useState<OpenBusiness | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [applying, setApplying] = useState(false);
  const tried = useRef(false);

  const load = useCallback(async () => {
    setError(null);
    try {
      const [h, saved] = await Promise.all([businessHome(), openedBusiness()]);
      setHome(h);
      // Still a seat on this phone: straight back in. A seat that went (staff
      // removed, business suspended) closes it.
      if (saved && h.trusted && h.seats.some((s) => s.businessId === saved.business.id))
        setOpen(saved);
      else if (saved) await closeBusiness();
    } catch (e) {
      setError(errorWords(e));
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const enter = useCallback(async (businessId: string) => {
    setBusy(true);
    setError(null);
    try {
      setOpen(await openBusiness(businessId));
    } catch (e) {
      setError(errorWords(e));
    } finally {
      setBusy(false);
    }
  }, []);

  // One business and the phone already proved: open it without a tap.
  useEffect(() => {
    if (!home || open || tried.current) return;
    if (home.trusted && home.seats.length === 1) {
      tried.current = true;
      void enter(home.seats[0]!.businessId);
    }
  }, [home, open, enter]);

  if (open) {
    return (
      <BusinessWorkspace
        open={open}
        others={(home?.seats || []).filter((s) => s.businessId !== open.business.id)}
        onSwitch={(id) => {
          setOpen(null);
          void enter(id);
        }}
        onPersonal={onPersonal}
        onSignedOut={() => {
          setOpen(null);
          tried.current = true;
          void load();
        }}
      />
    );
  }

  if (applying && home) {
    return (
      <BusinessApply
        home={home}
        onBack={() => {
          setApplying(false);
          void load();
        }}
      />
    );
  }

  return (
    <BizScreen title="Nella for Business" onBack={onPersonal} backLabel="Back to personal">
      {!home ? (
        error ? (
          <div className="space-y-3">
            <BizError text={error} />
            <BizButton onClick={() => void load()}>Try again</BizButton>
          </div>
        ) : (
          <BizLoading />
        )
      ) : home.seats.length && !home.trusted ? (
        <CodeStep onDone={() => void load()} />
      ) : home.seats.length ? (
        <div className="space-y-3">
          <p className="text-sm text-muted-foreground">Choose a business to open.</p>
          {home.seats.map((s) => (
            <button
              key={s.businessId}
              type="button"
              disabled={busy}
              onClick={() => void enter(s.businessId)}
              className="flex min-h-16 w-full items-center gap-3 rounded-2xl border border-border bg-card px-4 text-left disabled:opacity-60"
            >
              <Store className="size-5 shrink-0 text-primary" />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-semibold">{s.name}</span>
                <span className="block text-xs text-muted-foreground">{s.role}</span>
              </span>
              <ChevronRight className="size-4 text-muted-foreground" />
            </button>
          ))}
          {busy ? <BizLoading /> : null}
          <BizError text={error} />
        </div>
      ) : (
        <NoBusiness home={home} onApply={() => setApplying(true)} />
      )}
    </BizScreen>
  );
}

/** The first time on this phone: a WhatsApp code proves the number, as on the website. */
function CodeStep({ onDone }: { onDone: () => void }) {
  const [sent, setSent] = useState(false);
  const [resent, setResent] = useState(false);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const send = async () => {
    setBusy(true);
    setError(null);
    try {
      await sendBusinessCode();
      setResent(sent);
      setSent(true);
      setCode("");
    } catch (e) {
      setError(errorWords(e));
    } finally {
      setBusy(false);
    }
  };
  const verify = async () => {
    setBusy(true);
    setError(null);
    try {
      await verifyBusinessCode(code.trim());
      onDone();
    } catch (e) {
      setError(errorWords(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="space-y-4">
      <BizCard className="flex gap-3">
        <ShieldCheck className="mt-0.5 size-5 shrink-0 text-primary" />
        <div>
          <p className="font-semibold">Confirm it’s you, once on this phone</p>
          <p className="mt-1 text-sm text-muted-foreground">
            We send a 6-digit code to your WhatsApp. After that, this phone opens your business
            without a code.
          </p>
        </div>
      </BizCard>
      {sent ? (
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            void verify();
          }}
        >
          <p role="status" className="text-sm text-muted-foreground">
            {resent
              ? "A new code is on its way. Use the newest one."
              : "Code sent. Open WhatsApp, then type the code here."}
          </p>
          <BizField label="Code from WhatsApp" hint="It expires in 10 minutes.">
            <input
              className={`${inputClass} text-center font-mono text-xl tracking-[0.4em]`}
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
              autoFocus
            />
          </BizField>
          <BizError text={error} />
          <BizButton type="submit" busy={busy} disabled={code.length !== 6}>
            Confirm
          </BizButton>
          <BizButton type="button" variant="ghost" onClick={() => void send()} disabled={busy}>
            Send a new code
          </BizButton>
        </form>
      ) : (
        <>
          <BizError text={error} />
          <BizButton busy={busy} onClick={() => void send()}>
            <MessageCircle />
            Send the code to my WhatsApp
          </BizButton>
        </>
      )}
    </div>
  );
}

const STATUS_WORDS: Record<string, string> = {
  PENDING_KYB:
    "With our team for review. We usually decide within one working day and tell you on WhatsApp.",
  AWAITING_OWNER:
    "Your business is ready. Send “hi” to Nella on WhatsApp from this number to switch it on.",
  SUSPENDED:
    "This business is suspended. Message our team from Help & support in your Nella menu and we will help.",
};

/** No business on this number yet: the application, or where it stands. */
function NoBusiness({ home, onApply }: { home: BizHome; onApply: () => void }) {
  const a = home.application;
  const status = a?.status && a.status !== "DRAFT" && a.status !== "REJECTED" ? a.status : null;
  return (
    <div className="space-y-4">
      <BizCard className="space-y-2">
        <Building2 className="size-6 text-primary" />
        <p className="text-lg font-bold">Run your business on Nella</p>
        <ul className="space-y-1.5 text-sm text-muted-foreground">
          <li>• A business bank account, invoices and payouts</li>
          <li>• The Nella sales agent answering customers on your own WhatsApp number</li>
          <li>• Orders, point of sale, bookings and an online shop</li>
        </ul>
      </BizCard>
      {status ? (
        <BizCard>
          <p className="font-semibold">{a?.name || "Your business"}</p>
          <p className="mt-1 text-sm text-muted-foreground">
            {home.notice || STATUS_WORDS[status] || "Your application is being handled."}
          </p>
        </BizCard>
      ) : home.canApply || a ? (
        <>
          {a?.status === "REJECTED" && a.note ? (
            <BizCard>
              <p className="font-semibold">Last time our team said</p>
              <p className="mt-1 text-sm text-muted-foreground">{a.note}</p>
            </BizCard>
          ) : null}
          <BizButton onClick={onApply}>
            {a?.status === "DRAFT"
              ? "Continue your application"
              : a?.status === "REJECTED"
                ? "Fix and apply again"
                : "Apply for a business"}
          </BizButton>
          <p className="text-center text-xs text-muted-foreground">
            About 5 minutes. Have your CAC certificate ready. Our team checks every application.
          </p>
        </>
      ) : (
        <BizCard>
          <p className="font-semibold">Opening soon</p>
          <p className="mt-1 text-sm text-muted-foreground">
            Business applications are not open to every number yet. We will tell you on WhatsApp as
            soon as you can apply.
          </p>
        </BizCard>
      )}
    </div>
  );
}
