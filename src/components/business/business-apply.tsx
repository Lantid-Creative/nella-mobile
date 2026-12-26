import { useRef, useState } from "react";
import { Camera, CheckCircle2, FileText } from "lucide-react";
import {
  cancelApplication,
  saveApplication,
  submitApplication,
  uploadCertificate,
  type BizApplication,
  type BizApplicationInput,
  type BizHome,
  type BizProducts,
} from "@/lib/business-api";
import { cn } from "@/lib/utils";
import {
  BizButton,
  BizCard,
  BizError,
  BizField,
  BizScreen,
  errorWords,
  inputClass,
} from "./business-ui";

/**
 * The business application, one question a screen: the same answers the
 * WhatsApp chat asks for, saved as they are given (so the owner can stop and
 * come back), checked by the server with the chat's own rules, then sent to
 * the same staff review.
 */
type Step =
  "products" | "name" | "reg" | "tin" | "address" | "date" | "document" | "review" | "done";
const ORDER: Step[] = ["products", "name", "reg", "tin", "address", "date", "document", "review"];

const PRODUCTS: Array<{ id: BizProducts; title: string; text: string; needsPersonal: boolean }> = [
  {
    id: "account",
    title: "Business account",
    text: "A Nella business bank account, invoices and payouts.",
    needsPersonal: true,
  },
  {
    id: "agent",
    title: "Sales agent only",
    text: "Nella answers your customers on your own WhatsApp number. Customers pay into your own bank.",
    needsPersonal: false,
  },
  {
    id: "both",
    title: "Both",
    text: "The business account and the sales agent.",
    needsPersonal: true,
  },
];

function firstStep(a: BizApplication | null): Step {
  if (!a || a.status !== "DRAFT") return "products";
  const m = a.missing;
  if (m.includes("products")) return "products";
  if (m.includes("name")) return "name";
  if (m.includes("regType") || m.includes("regNumber")) return "reg";
  if (m.includes("tin")) return "tin";
  if (m.includes("address")) return "address";
  if (m.includes("incorporatedOn")) return "date";
  if (m.includes("document")) return "document";
  return "review";
}

export function BusinessApply({ home, onBack }: { home: BizHome; onBack: () => void }) {
  const [app, setApp] = useState<BizApplication | null>(
    home.application?.status === "DRAFT" ? home.application : null,
  );
  const [step, setStep] = useState<Step>(
    firstStep(home.application?.status === "DRAFT" ? home.application : null),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const prior = home.application?.status === "REJECTED" ? home.application : null;
  const [form, setForm] = useState({
    products: (app?.products || prior?.products || "") as BizProducts | "",
    name: app?.name || prior?.name || "",
    regType: (app?.regType || prior?.regType || "") as "RC" | "BN" | "",
    regNumber: app?.regNumber || prior?.regNumber || "",
    tin: app?.tin ?? prior?.tin ?? "",
    address: app?.address || prior?.address || "",
    incorporatedOn: app?.incorporatedOn || prior?.incorporatedOn || "",
  });
  const fileRef = useRef<HTMLInputElement>(null);
  const index = ORDER.indexOf(step);

  const next = (s: Step) => {
    setError(null);
    const at = ORDER.indexOf(s);
    setStep(ORDER[at + 1] ?? "review");
  };
  const save = async (input: BizApplicationInput) => {
    setBusy(true);
    setError(null);
    try {
      const a = await saveApplication(input);
      setApp(a);
      next(step);
    } catch (e) {
      setError(errorWords(e));
    } finally {
      setBusy(false);
    }
  };
  const back = () => {
    setError(null);
    if (index > 0) setStep(ORDER[index - 1]!);
    else onBack();
  };

  const upload = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      setError("That file is too large. Choose one under 5 MB.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      setApp(await uploadCertificate(file, file.name || "cac-certificate"));
      setStep("review");
    } catch (e) {
      setError(errorWords(e));
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      setApp(await submitApplication());
      setStep("done");
    } catch (e) {
      setError(errorWords(e));
    } finally {
      setBusy(false);
    }
  };

  const stop = async () => {
    setBusy(true);
    try {
      await cancelApplication();
    } catch {
      /* already gone */
    } finally {
      setBusy(false);
      onBack();
    }
  };

  if (step === "done") {
    return (
      <BizScreen title="Application sent" onBack={onBack}>
        <div className="space-y-4 pt-6 text-center">
          <CheckCircle2 className="mx-auto size-12 text-primary" />
          <p className="text-lg font-bold">Submitted for review</p>
          <p className="text-sm text-muted-foreground">
            Our team checks {app?.name || "your business"} with the CAC, usually within one working
            day. We will message you on WhatsApp with the result, and your business will appear
            here.
          </p>
          <BizButton onClick={onBack}>Done</BizButton>
        </div>
      </BizScreen>
    );
  }

  const progress = Math.round(((index + 1) / ORDER.length) * 100);
  return (
    <BizScreen
      title="Apply for a business"
      subtitle={`Step ${index + 1} of ${ORDER.length}`}
      onBack={back}
    >
      <div className="mb-5 h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden="true">
        <div
          className="h-full rounded-full bg-primary transition-all"
          style={{ width: `${progress}%` }}
        />
      </div>
      {prior?.note && step === "products" ? (
        <BizCard className="mb-4">
          <p className="text-sm font-semibold">Last time our team said</p>
          <p className="mt-1 text-sm text-muted-foreground">{prior.note}</p>
          <p className="mt-2 text-xs text-muted-foreground">
            Your answers from last time are filled in. Fix what was wrong and send a fresh
            certificate.
          </p>
        </BizCard>
      ) : null}

      <div className="space-y-4">
        {step === "products" ? (
          <fieldset className="space-y-2">
            <legend className="mb-2 text-lg font-bold">What do you want from Nella?</legend>
            {PRODUCTS.map((p) => {
              const blocked = p.needsPersonal && !home.personalVerified;
              return (
                <button
                  key={p.id}
                  type="button"
                  aria-pressed={form.products === p.id}
                  disabled={blocked}
                  onClick={() => setForm({ ...form, products: p.id })}
                  className={cn(
                    "w-full rounded-2xl border px-4 py-3 text-left disabled:opacity-50",
                    form.products === p.id
                      ? "border-primary bg-primary/5"
                      : "border-border bg-card",
                  )}
                >
                  <span className="block font-semibold">{p.title}</span>
                  <span className="mt-0.5 block text-sm text-muted-foreground">{p.text}</span>
                  {blocked ? (
                    <span className="mt-1 block text-xs text-muted-foreground">
                      Needs a verified personal Nella account first.
                    </span>
                  ) : null}
                </button>
              );
            })}
            <BizError text={error} />
            <BizButton
              busy={busy}
              disabled={!form.products}
              onClick={() => void save({ products: form.products })}
            >
              Continue
            </BizButton>
          </fieldset>
        ) : null}

        {step === "name" ? (
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              void save({ name: form.name });
            }}
          >
            <BizField label="Business name" hint="As it is on your CAC registration.">
              <input
                className={inputClass}
                value={form.name}
                maxLength={80}
                autoFocus
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="e.g. Mama Put Kitchen Ltd"
              />
            </BizField>
            <BizError text={error} />
            <BizButton type="submit" busy={busy} disabled={form.name.trim().length < 2}>
              Continue
            </BizButton>
          </form>
        ) : null}

        {step === "reg" ? (
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              void save({ regType: form.regType, regNumber: form.regNumber });
            }}
          >
            <fieldset className="space-y-2">
              <legend className="mb-1 text-sm font-semibold">How is it registered?</legend>
              <div className="grid grid-cols-2 gap-2">
                {(["RC", "BN"] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    aria-pressed={form.regType === t}
                    onClick={() => setForm({ ...form, regType: t })}
                    className={cn(
                      "min-h-14 rounded-2xl border px-3 text-sm font-semibold",
                      form.regType === t ? "border-primary bg-primary/5" : "border-border bg-card",
                    )}
                  >
                    {t === "RC" ? "Company (RC)" : "Business name (BN)"}
                  </button>
                ))}
              </div>
            </fieldset>
            <BizField label={`${form.regType || "RC"} number`} hint="Just the digits.">
              <input
                className={inputClass}
                inputMode="numeric"
                value={form.regNumber}
                maxLength={12}
                onChange={(e) =>
                  setForm({ ...form, regNumber: e.target.value.replace(/[^\d]/g, "") })
                }
                placeholder={form.regType === "BN" ? "3456789" : "1234567"}
              />
            </BizField>
            <BizError text={error} />
            <BizButton
              type="submit"
              busy={busy}
              disabled={!form.regType || form.regNumber.length < 4}
            >
              Continue
            </BizButton>
          </form>
        ) : null}

        {step === "tin" ? (
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              void save({ tin: form.tin });
            }}
          >
            <BizField
              label="Tax ID number (TIN)"
              hint="8 to 14 digits. Leave it empty if you do not have one yet."
            >
              <input
                className={inputClass}
                inputMode="numeric"
                value={form.tin}
                maxLength={14}
                autoFocus
                onChange={(e) => setForm({ ...form, tin: e.target.value.replace(/[^\d]/g, "") })}
              />
            </BizField>
            <BizError text={error} />
            <BizButton type="submit" busy={busy}>
              {form.tin ? "Continue" : "Skip for now"}
            </BizButton>
          </form>
        ) : null}

        {step === "address" ? (
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              void save({ address: form.address });
            }}
          >
            <BizField label="Business address" hint="Street, city and state.">
              <textarea
                className={`${inputClass} h-24 py-2`}
                value={form.address}
                maxLength={200}
                autoFocus
                onChange={(e) => setForm({ ...form, address: e.target.value })}
                placeholder="14 Allen Avenue, Ikeja, Lagos"
              />
            </BizField>
            <BizError text={error} />
            <BizButton type="submit" busy={busy} disabled={form.address.trim().length < 8}>
              Continue
            </BizButton>
          </form>
        ) : null}

        {step === "date" ? (
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              void save({ incorporatedOn: form.incorporatedOn });
            }}
          >
            <BizField label="Date of registration" hint="The date on your CAC certificate.">
              <input
                type="date"
                className={inputClass}
                value={form.incorporatedOn}
                max={new Date().toISOString().slice(0, 10)}
                min="1960-01-01"
                onChange={(e) => setForm({ ...form, incorporatedOn: e.target.value })}
              />
            </BizField>
            <BizError text={error} />
            <BizButton type="submit" busy={busy} disabled={!form.incorporatedOn}>
              Continue
            </BizButton>
          </form>
        ) : null}

        {step === "document" ? (
          <div className="space-y-4">
            <p className="text-lg font-bold">Your CAC certificate</p>
            <p className="text-sm text-muted-foreground">
              A clear photo of the whole page, every word readable, or the PDF. Our team checks it
              before approving.
            </p>
            {app?.hasDoc ? (
              <BizCard className="flex items-center gap-3">
                <FileText className="size-5 text-primary" />
                <p className="flex-1 text-sm font-semibold">Certificate added</p>
              </BizCard>
            ) : null}
            <input
              ref={fileRef}
              type="file"
              accept="image/jpeg,image/png,application/pdf"
              className="sr-only"
              aria-label="Choose the CAC certificate"
              onChange={(e) => void upload(e.target.files?.[0])}
            />
            <BizError text={error} />
            <BizButton busy={busy} onClick={() => fileRef.current?.click()}>
              <Camera />
              {app?.hasDoc ? "Choose a different file" : "Take a photo or choose a file"}
            </BizButton>
            {app?.hasDoc ? (
              <BizButton variant="outline" onClick={() => setStep("review")}>
                Continue
              </BizButton>
            ) : null}
          </div>
        ) : null}

        {step === "review" ? (
          <div className="space-y-4">
            <p className="text-lg font-bold">Check and send</p>
            <BizCard className="divide-y divide-border p-0">
              {[
                ["For", PRODUCTS.find((p) => p.id === app?.products)?.title || "—", "products"],
                ["Name", app?.name || "—", "name"],
                [
                  "Registration",
                  app?.regType && app.regNumber ? `${app.regType} ${app.regNumber}` : "—",
                  "reg",
                ],
                ["TIN", app?.tin || "None yet", "tin"],
                ["Address", app?.address || "—", "address"],
                ["Registered", app?.incorporatedOn || "—", "date"],
                ["CAC certificate", app?.hasDoc ? "Added" : "Missing", "document"],
              ].map(([k, v, s]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setStep(s as Step)}
                  className="flex min-h-12 w-full items-center justify-between gap-3 px-4 py-2 text-left"
                >
                  <span className="text-sm text-muted-foreground">{k}</span>
                  <span className="text-right text-sm font-semibold">{v}</span>
                </button>
              ))}
            </BizCard>
            <p className="text-xs text-muted-foreground">Tap a line to change it.</p>
            <BizError text={error} />
            <BizButton busy={busy} disabled={!!app?.missing.length} onClick={() => void submit()}>
              Submit for review
            </BizButton>
            <BizButton variant="ghost" onClick={() => void stop()} disabled={busy}>
              Cancel the application
            </BizButton>
          </div>
        ) : null}
      </div>
    </BizScreen>
  );
}
