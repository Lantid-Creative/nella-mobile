// "Email me this receipt" (owner, 28 Dec 2026), beside "Download PDF receipt".
// The server emails the same receipt PDF to the customer's VERIFIED address
// (POST /receipt/email). Not verified yet: the email sheet opens on top of the
// receipt, and once the code is confirmed the receipt goes out from here.
import { useEffect, useRef, useState } from "react";
import { Loader2, Mail, MailCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Toast } from "@/components/cards/parts";
import { EmailSheet } from "@/components/settings/email-flow";
import { emailFailure, emailReceipt, useEmailState } from "@/lib/customer-email";

export function ReceiptEmailButton({ reference }: { reference: string }) {
  const email = useEmailState();
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  const [sentTo, setSentTo] = useState("");
  const [note, setNote] = useState<{ tone: "error" | "info"; text: string } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );
  // Personal accounts only: a business sign-in is refused by the endpoint.
  if (!reference || !email.available) return null;

  const send = async () => {
    setBusy(true);
    setNote(null);
    setSentTo("");
    try {
      const r = await emailReceipt(reference);
      if (r.ok) {
        setSentTo(r.to);
        if (timer.current) clearTimeout(timer.current);
        timer.current = setTimeout(() => setSentTo(""), 4500);
      } else if (r.code === "no_verified_email") setAsking(true);
      else setNote({ tone: r.code === "rate_limited" ? "info" : "error", text: r.message });
    } catch (e: unknown) {
      setNote({
        tone: "error",
        text: emailFailure(e, "We couldn’t send the email. Try again, or download the PDF."),
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <Button
        variant="outline"
        className="h-12 w-full rounded-full font-semibold"
        disabled={busy}
        onClick={() => (email.verified ? void send() : setAsking(true))}
      >
        {busy ? <Loader2 className="animate-spin" /> : sentTo ? <MailCheck /> : <Mail />}
        {busy ? "Sending…" : "Email me this receipt"}
      </Button>
      <Toast message={sentTo ? `Sent to ${sentTo}` : ""} />
      {note && (
        <p
          role={note.tone === "error" ? "alert" : "status"}
          className={`mt-1 text-xs ${note.tone === "error" ? "text-destructive" : "text-muted-foreground"}`}
        >
          {note.text}
        </p>
      )}
      {asking && (
        <EmailSheet
          title={email.email ? "Confirm your email first" : "Where should we send it?"}
          description="We only email receipts to an address you’ve confirmed. It takes a minute, and we’ll send this one right after."
          onClose={() => setAsking(false)}
          onVerified={() => {
            setAsking(false);
            void send();
          }}
        />
      )}
    </div>
  );
}
