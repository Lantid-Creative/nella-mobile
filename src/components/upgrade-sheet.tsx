// "Raise my limit" (28 Dec 2026): what the next tier allows and needs, then
// the address, a proof of address (photo or PDF) and, when we have none, the
// BVN. It goes to our compliance team; when they approve, the tier goes up and
// the customer hears it in the chat and by push. Server: tier-upgrade.ts.
import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { Check, FileText, Gauge, Loader2, Upload, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  SheetGrabber,
  useSheetDrag,
} from "@/components/ui/dialog";
import { money } from "@/components/cards/parts";
import { prepareSnap } from "@/components/composer/image-prep";
import { ApiError, currentUser } from "@/lib/api";
import { levelName } from "@/lib/limits";
import { RowsSkeleton, TryAgain } from "@/components/load-state";
import {
  submitUpgrade,
  upgradeStatus,
  uploadUpgradeDocument,
  UPGRADE_TYPES,
  type UpgradeStatus,
} from "@/lib/account-safety";

const FIELD =
  "mt-1 w-full rounded-xl border border-input bg-card px-4 text-base text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring";

type Doc = { id: string; name: string } | null;

/**
 * What was typed and uploaded, kept in memory for this launch only and per
 * account: going back (or the profile closing) used to throw away the address
 * and both uploads, and every upload again counts toward the daily cap. Never
 * the BVN, and nothing here is written to the phone.
 */
const drafts = new Map<string, { address: string; proof: Doc; idDoc: Doc }>();
const draftKey = () => currentUser()?.phone ?? "";

/** What still stops "Send for review", in the order the form asks for it. */
export function upgradeMissing(input: {
  address: string;
  proof: boolean;
  needsBvn: boolean;
  bvn: string;
  uploading: boolean;
}): string {
  if (input.uploading) return "Wait for the upload to finish.";
  if (input.needsBvn && !/^\d{11}$/.test(input.bvn)) return "Enter your 11-digit BVN.";
  if (input.address.trim().length < 10)
    return "Write your full home address: house number, street, town and state.";
  if (!input.proof) return "Add your proof of address.";
  return "";
}
const cap = (kobo: number | null) => (kobo === null ? "any amount" : `up to ${money(kobo)}`);
const failure = (e: unknown, fallback: string) => (e instanceof ApiError ? e.message : fallback);

/** A frozen account can't change its limit; only support can unfreeze it (app-profile-email-10). */
export const FROZEN_UPGRADE_WORDS =
  "Your account is frozen, so your limit can’t change. Only our support team can unfreeze it.";

export function UpgradeSheet({
  onClose,
  onSupport,
}: {
  onClose: () => void;
  /** Open in-app support (the frozen-account answer links to it). */
  onSupport?: () => void;
}) {
  const drag = useSheetDrag();
  // The account status comes from the server's me(), never the device.
  const frozen = String(currentUser()?.status ?? "").toUpperCase() === "FROZEN";
  const [status, setStatus] = useState<UpgradeStatus | null>(null);
  const [loadError, setLoadError] = useState("");
  const [draft] = useState(() => drafts.get(draftKey()));
  const [address, setAddress] = useState(draft?.address ?? "");
  const [bvn, setBvn] = useState("");
  const [proof, setProof] = useState<Doc>(draft?.proof ?? null);
  const [idDoc, setIdDoc] = useState<Doc>(draft?.idDoc ?? null);
  const [uploading, setUploading] = useState<"proof_of_address" | "id_document" | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  // Nothing to apply for: already on the top level, or frozen.
  const stop = frozen || !!status?.top;

  // A failed load is never a dead end: "Try again" asks once more.
  const load = () => {
    setLoadError("");
    void upgradeStatus()
      .then(setStatus)
      .catch((e: unknown) => setLoadError(failure(e, "Couldn’t load your limit.")));
  };
  useEffect(load, []);

  // Keep the draft as it changes (dropped once the request is sent).
  useEffect(() => {
    const key = draftKey();
    if (!key || done) return;
    if (address || proof || idDoc) drafts.set(key, { address, proof, idDoc });
    else drafts.delete(key);
  }, [address, proof, idDoc, done]);

  const needs = status?.next?.needs ?? [];
  const needsBvn = needs.some((n) => n.key === "bvn");
  const missing = upgradeMissing({
    address,
    proof: Boolean(proof),
    needsBvn,
    bvn,
    uploading: Boolean(uploading),
  });
  const ready = !missing;
  // The level names the menu uses (Basic, Standard, Full), not the server's "Tier 1".
  const levelNow = status ? levelName(status.perTransferKobo) : "";
  const levelNext = status?.next ? levelName(status.next.perTransferKobo) : "";

  const pick = async (kind: "proof_of_address" | "id_document", file: File | undefined) => {
    if (!file) return;
    setError("");
    setUploading(kind);
    try {
      const body = file.type.startsWith("image/") ? await prepareSnap(file) : file;
      const r = await uploadUpgradeDocument(kind, body, file.name || kind);
      if (!r.ok) {
        setError(r.message);
        return;
      }
      (kind === "proof_of_address" ? setProof : setIdDoc)({
        id: r.id,
        name: file.name || "Document",
      });
    } catch (e) {
      setError(failure(e, "Couldn’t upload that file. Try again."));
    } finally {
      setUploading(null);
    }
  };

  const send = async () => {
    if (!ready || busy || !proof) return;
    setBusy(true);
    setError("");
    try {
      const r = await submitUpgrade({
        address: address.trim(),
        ...(needsBvn ? { bvn } : {}),
        proofId: proof.id,
        ...(idDoc ? { idId: idDoc.id } : {}),
      });
      if (r.ok) {
        setBvn("");
        drafts.delete(draftKey());
        setDone(r.message);
      } else setError(r.message);
    } catch (e) {
      setError(failure(e, "Couldn’t send that. Try again."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        showCloseButton={false}
        className="nella-profile nella-profile-expanded bottom-0 left-0 top-auto flex flex-col gap-0 overflow-hidden translate-x-0 translate-y-0 rounded-t-3xl p-0 sm:bottom-auto sm:left-1/2 sm:top-1/2 sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-2xl"
      >
        <SheetGrabber />
        <div {...drag} className="shrink-0 px-5 pt-1 sm:pt-6">
          <div className="-mr-2 flex items-center gap-2">
            <Gauge className="h-5 w-5 text-primary" aria-hidden />
            <DialogTitle className="min-w-0 flex-1">Raise my limit</DialogTitle>
            <Button
              variant="ghost"
              size="icon"
              className="h-11 w-11 shrink-0 text-muted-foreground"
              aria-label="Close"
              onClick={onClose}
            >
              <X />
            </Button>
          </div>
          <DialogDescription>
            {status
              ? `You’re on ${levelNow}: ${cap(status.perTransferKobo)} per transfer.`
              : "Your transfer limit."}
          </DialogDescription>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-4">
          {!status && !loadError && <RowsSkeleton label="Loading your limit" />}
          {loadError && !status && (
            <div className="py-4 text-center">
              <p role="alert" className="text-sm text-destructive">
                {loadError}
              </p>
              <TryAgain onRetry={load} className="mt-3" />
            </div>
          )}
          {status && done && (
            <div role="status" className="rounded-2xl bg-primary/10 p-4 text-sm leading-relaxed">
              <p className="flex items-center gap-2 font-bold text-primary">
                <Check className="h-4 w-4" /> Sent to our team
              </p>
              <p className="mt-1">{done}</p>
            </div>
          )}
          {status && !done && status.business && (
            <p className="text-sm text-muted-foreground">
              Business limits are set when your business is reviewed.
            </p>
          )}
          {status && !done && !status.business && status.top && (
            <p className="rounded-2xl bg-muted p-4 text-sm">
              You’re on Full, the highest level. You can send any amount per transfer.
            </p>
          )}
          {status && !done && !status.business && !status.top && frozen && (
            <div role="status" className="rounded-2xl bg-muted p-4 text-sm leading-relaxed">
              <p>{FROZEN_UPGRADE_WORDS}</p>
              {onSupport && (
                <Button className="mt-3 h-11 w-full" onClick={onSupport}>
                  Talk to support
                </Button>
              )}
            </div>
          )}
          {status && !done && !status.business && !stop && status.pending && (
            <p className="rounded-2xl bg-muted p-4 text-sm leading-relaxed">
              Our team is checking your documents. We’ll tell you in the chat as soon as your limit
              is raised, usually within 1 working day.
            </p>
          )}
          {status && !done && !status.business && !stop && !status.pending && status.next && (
            <div className="space-y-4">
              <div className="rounded-2xl border border-primary/30 bg-primary/5 p-4">
                <p className="text-sm font-bold">
                  {levelNext}: {cap(status.next.perTransferKobo)} per transfer
                </p>
                <ul className="mt-2 space-y-1 text-sm text-muted-foreground">
                  {needs.map((n) => (
                    <li key={n.key}>
                      • {n.label}
                      {n.optional ? " (optional)" : ""}
                    </li>
                  ))}
                </ul>
              </div>
              {status.last && (
                <p
                  role="alert"
                  className="rounded-2xl bg-amber-500/10 p-3 text-sm text-amber-800 dark:text-amber-200"
                >
                  {status.last.message}
                </p>
              )}
              {needsBvn && (
                <label className="block text-xs font-semibold text-muted-foreground">
                  BVN
                  <input
                    inputMode="numeric"
                    autoComplete="off"
                    value={bvn}
                    onChange={(e) => setBvn(e.target.value.replace(/\D/g, "").slice(0, 11))}
                    className={`${FIELD} h-12 tabular-nums`}
                  />
                  <span className="mt-1 block font-normal">
                    {needs.find((n) => n.key === "bvn")?.hint}
                  </span>
                </label>
              )}
              <label className="block text-xs font-semibold text-muted-foreground">
                Home address
                <textarea
                  rows={2}
                  maxLength={160}
                  autoComplete="street-address"
                  placeholder="12 Awolowo Road, Ikoyi, Lagos"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  className={`${FIELD} py-3`}
                />
                <span className="mt-1 block font-normal">
                  {needs.find((n) => n.key === "address")?.hint ||
                    "House number, street, town and state."}
                </span>
              </label>
              <FilePick
                label="Proof of address"
                hint={needs.find((n) => n.key === "proof_of_address")?.hint ?? ""}
                doc={proof}
                busy={uploading === "proof_of_address"}
                disabled={Boolean(uploading) || busy}
                onPick={(f) => void pick("proof_of_address", f)}
              />
              <FilePick
                label="A photo of your ID (optional)"
                hint={needs.find((n) => n.key === "id_document")?.hint ?? ""}
                doc={idDoc}
                busy={uploading === "id_document"}
                disabled={Boolean(uploading) || busy}
                onPick={(f) => void pick("id_document", f)}
              />
              {error && (
                <p role="alert" className="text-sm text-destructive">
                  {error}
                </p>
              )}
              <Button className="h-12 w-full" disabled={!ready || busy} onClick={() => void send()}>
                {busy ? "Sending…" : "Send for review"}
              </Button>
              {missing && !busy && (
                <p role="status" className="-mt-2 text-center text-xs text-muted-foreground">
                  {missing}
                </p>
              )}
              <p className="text-xs leading-relaxed text-muted-foreground">
                Our team checks every document by hand. Your documents are kept securely as the law
                requires and are never shared beyond our partner bank.
              </p>
            </div>
          )}
          <Button variant="outline" className="mt-6 h-11 w-full" onClick={onClose}>
            Close
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function FilePick({
  label,
  hint,
  doc,
  busy,
  disabled,
  onPick,
}: {
  label: string;
  hint: string;
  doc: Doc;
  busy: boolean;
  disabled: boolean;
  onPick: (file: File | undefined) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <div>
      <p className="text-xs font-semibold text-muted-foreground">{label}</p>
      {hint && <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>}
      <input
        ref={input}
        type="file"
        accept={UPGRADE_TYPES.join(",")}
        className="sr-only"
        tabIndex={-1}
        aria-hidden
        onChange={(e: ChangeEvent<HTMLInputElement>) => {
          onPick(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      <Button
        type="button"
        variant="outline"
        disabled={disabled}
        className="mt-2 h-12 w-full justify-start gap-2"
        onClick={() => input.current?.click()}
      >
        {busy ? (
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
        ) : doc ? (
          <FileText className="h-4 w-4 text-primary" aria-hidden />
        ) : (
          <Upload className="h-4 w-4" aria-hidden />
        )}
        <span className="min-w-0 flex-1 truncate text-left">
          {busy ? "Uploading…" : doc ? doc.name : "Take a photo or choose a file"}
        </span>
        {doc && !busy && <span className="text-xs text-primary">Change</span>}
      </Button>
    </div>
  );
}
