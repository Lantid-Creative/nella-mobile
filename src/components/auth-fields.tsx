// Fields shared by sign-in and sign-up (Dec 2026 redesign).
//
// - PhoneField: one rounded field with the Nigerian code built in; people type
//   the 10 digits after +234 (a leading 0 or 234 is dropped as they type).
// - DigitBoxes: N boxes backed by one real input, so paste, WhatsApp/SMS code
//   autofill and the keyboard's delete key all just work.
// - DobFields: day / month / year boxes instead of the Android date picker,
//   which opens on today's year and makes people scroll back decades.
import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { formatPhone } from "@/lib/mobile-ux";
import { cn } from "@/lib/utils";

export function PhoneField({
  value,
  onChange,
  autoFocus = false,
  invalid = false,
  describedBy,
}: {
  value: string;
  onChange: (formatted: string) => void;
  autoFocus?: boolean;
  invalid?: boolean;
  describedBy?: string | undefined;
}) {
  return (
    <div
      className={cn(
        "flex h-14 w-full items-center rounded-2xl border bg-card transition-shadow focus-within:border-primary focus-within:ring-4 focus-within:ring-primary/10",
        invalid ? "border-destructive/60" : "border-input",
      )}
    >
      <span className="flex h-full shrink-0 items-center gap-1.5 border-r border-border pl-4 pr-3 text-base font-semibold">
        <NigeriaFlag />
        +234
      </span>
      <input
        aria-label="Phone number"
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        className="h-full min-w-0 flex-1 bg-transparent px-3 text-lg font-semibold tracking-wide tabular-nums text-foreground outline-none placeholder:font-medium placeholder:text-muted-foreground/70"
        inputMode="tel"
        enterKeyHint="next"
        autoComplete="tel-national"
        autoFocus={autoFocus}
        placeholder="707 443 0088"
        value={value}
        onChange={(e) => onChange(formatPhone(e.target.value))}
      />
    </div>
  );
}

/** Drawn, because many Android phones and Windows have no flag emoji (it shows "NG"). */
function NigeriaFlag() {
  return (
    <svg
      aria-hidden
      viewBox="0 0 3 2"
      className="h-3.5 w-5 shrink-0 overflow-hidden rounded-[3px] shadow-[0_0_0_1px_rgb(0_0_0/12%)]"
    >
      <rect width="1" height="2" x="0" fill="#008751" />
      <rect width="1" height="2" x="1" fill="#ffffff" />
      <rect width="1" height="2" x="2" fill="#008751" />
    </svg>
  );
}

export function DigitBoxes({
  label,
  length,
  value,
  onChange,
  secret = false,
  disabled = false,
  autoFocus = true,
  autoComplete = "off",
  invalid = false,
  inputRef,
}: {
  label: string;
  length: number;
  value: string;
  onChange: (v: string) => void;
  secret?: boolean;
  disabled?: boolean;
  autoFocus?: boolean;
  autoComplete?: string;
  invalid?: boolean;
  /** For callers that move focus back here themselves (e.g. after a wrong PIN). */
  inputRef?: RefObject<HTMLInputElement | null>;
}) {
  const ownRef = useRef<HTMLInputElement>(null);
  const ref = inputRef ?? ownRef;
  const [focused, setFocused] = useState(autoFocus);
  const boxes = useMemo(() => Array.from({ length }, (_, i) => value[i] ?? ""), [length, value]);
  return (
    <div className="relative" onClick={() => ref.current?.focus()}>
      <input
        ref={ref}
        aria-label={label}
        aria-invalid={invalid || undefined}
        className="absolute inset-0 z-10 h-full w-full cursor-text opacity-0"
        inputMode="numeric"
        enterKeyHint="done"
        pattern="\d*"
        type={secret ? "password" : "text"}
        autoComplete={autoComplete}
        autoFocus={autoFocus}
        disabled={disabled}
        maxLength={length}
        value={value}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onChange={(e) => onChange(e.target.value.replace(/\D/g, "").slice(0, length))}
      />
      <div
        className={cn(
          "grid gap-2.5",
          length === 4 ? "mx-auto max-w-72 grid-cols-4" : "grid-cols-6",
        )}
      >
        {boxes.map((digit, i) => {
          const active = focused && !disabled && i === Math.min(value.length, length - 1);
          return (
            <div
              key={i}
              aria-hidden="true"
              className={cn(
                "flex aspect-square max-h-16 items-center justify-center rounded-2xl border-2 bg-card text-2xl font-extrabold tabular-nums transition-all duration-150",
                invalid
                  ? "border-destructive/50"
                  : active
                    ? "border-primary ring-4 ring-primary/10"
                    : digit
                      ? "border-primary/40"
                      : "border-input",
                disabled && "opacity-60",
              )}
            >
              {digit ? (
                secret ? (
                  <span className="h-3.5 w-3.5 rounded-full bg-foreground" />
                ) : (
                  digit
                )
              ) : active ? (
                <span className="h-6 w-0.5 animate-pulse rounded bg-primary" />
              ) : null}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** "1994-03-07" ⇄ day / month / year boxes. Emits "" until all three are complete. */
export function DobFields({ value, onChange }: { value: string; onChange: (iso: string) => void }) {
  const initial = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  const [day, setDay] = useState(initial?.[3] ?? "");
  const [month, setMonth] = useState(initial?.[2] ?? "");
  const [year, setYear] = useState(initial?.[1] ?? "");
  const monthRef = useRef<HTMLInputElement>(null);
  const yearRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const d = Number(day);
    const m = Number(month);
    const complete = day.length >= 1 && month.length >= 1 && year.length === 4 && d >= 1 && m >= 1;
    onChange(complete ? `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}` : "");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [day, month, year]);

  const box =
    "h-16 w-full min-w-0 rounded-2xl border-2 border-input bg-card text-center text-2xl font-extrabold tabular-nums text-foreground outline-none transition-shadow placeholder:text-lg placeholder:font-semibold placeholder:text-muted-foreground/60 focus:border-primary focus:ring-4 focus:ring-primary/10";
  const part = (label: string, children: React.ReactNode) => (
    <label className="block min-w-0">
      <span className="mb-1.5 block text-center text-xs font-semibold uppercase tracking-wide text-muted-foreground">
        {label}
      </span>
      {children}
    </label>
  );
  return (
    <div className="grid grid-cols-[1fr_1fr_1.6fr] gap-2.5">
      {part(
        "Day",
        <input
          aria-label="Day of birth"
          className={box}
          inputMode="numeric"
          enterKeyHint="next"
          autoComplete="bday-day"
          autoFocus
          placeholder="DD"
          maxLength={2}
          value={day}
          onChange={(e) => {
            const v = e.target.value.replace(/\D/g, "").slice(0, 2);
            setDay(v);
            if (v.length === 2 || Number(v) > 3) monthRef.current?.focus();
          }}
        />,
      )}
      {part(
        "Month",
        <input
          ref={monthRef}
          aria-label="Month of birth"
          className={box}
          inputMode="numeric"
          enterKeyHint="next"
          autoComplete="bday-month"
          placeholder="MM"
          maxLength={2}
          value={month}
          onChange={(e) => {
            const v = e.target.value.replace(/\D/g, "").slice(0, 2);
            setMonth(v);
            if (v.length === 2 || Number(v) > 1) yearRef.current?.focus();
          }}
        />,
      )}
      {part(
        "Year",
        <input
          ref={yearRef}
          aria-label="Year of birth"
          className={box}
          inputMode="numeric"
          enterKeyHint="next"
          autoComplete="bday-year"
          placeholder="YYYY"
          maxLength={4}
          value={year}
          onChange={(e) => setYear(e.target.value.replace(/\D/g, "").slice(0, 4))}
        />,
      )}
    </div>
  );
}
