// "Choose from contacts" beside a phone-number field (src/lib/contacts.ts):
// the phone's own picker hands back the one contact tapped; nothing else is
// read. Hidden in the browser build. A refusal only shows a short note — the
// field beside it keeps working.
import { useState } from "react";
import { BookUser } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CONTACTS_DENIED, canPickContact, pickContact } from "@/lib/contacts";

export function ContactButton({
  onPick,
  className = "",
  label = "Choose from contacts",
}: {
  /** The number chosen, as "08031234567", and the contact's name (never sent anywhere). */
  onPick: (phone: string, name: string) => void;
  className?: string;
  label?: string;
}) {
  const [note, setNote] = useState("");
  const [options, setOptions] = useState<{ name: string; phones: string[] } | null>(null);
  if (!canPickContact()) return null;
  const choose = async () => {
    setNote("");
    setOptions(null);
    const result = await pickContact();
    if (result.kind === "picked") {
      if (result.phones.length === 1) onPick(result.phones[0]!, result.name);
      else setOptions({ name: result.name, phones: result.phones });
    } else if (result.kind === "no_number")
      setNote(
        `${result.name || "That contact"} has no Nigerian mobile number saved. Type the number instead.`,
      );
    else if (result.kind === "denied") setNote(CONTACTS_DENIED);
    else if (result.kind === "failed")
      setNote("Your contacts couldn’t be opened. Type the number instead.");
  };
  return (
    <div className={className}>
      <Button
        type="button"
        variant="ghost"
        className="h-11 px-2 text-sm font-semibold text-primary"
        onClick={() => void choose()}
      >
        <BookUser />
        {label}
      </Button>
      {options && (
        <div className="mt-1 flex flex-wrap gap-2" role="group" aria-label="Which number?">
          {options.phones.map((phone) => (
            <Button
              key={phone}
              type="button"
              variant="outline"
              className="h-11 rounded-full px-4 tabular-nums"
              onClick={() => {
                setOptions(null);
                onPick(phone, options.name);
              }}
            >
              {phone}
            </Button>
          ))}
        </div>
      )}
      {note && (
        <p role="status" className="mt-1 text-xs leading-relaxed text-muted-foreground">
          {note}
        </p>
      )}
    </div>
  );
}
