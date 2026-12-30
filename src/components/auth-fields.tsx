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

/**
 * One look for every sign-in and sign-up field (owner, 27 Dec 2026: "i don't
 * like how the fields are looking"): a soft filled box that turns white with a
 * clear blue edge while you type in it, the same height and corners
 * everywhere, a red edge when something is wrong.
 */
export const FIELD_SHELL =
  "rounded-[18px] border-[1.5px] border-transparent bg-muted/70 transition-[background-color,border-color,box-shadow] duration-150 dark:bg-white/[0.07]";
export const FIELD_FOCUS = "bg-card border-primary ring-4 ring-primary/15 dark:bg-white/[0.04]";
export const FIELD_INVALID = "border-destructive/70 bg-destructive/5";
/** A plain text input in the same style. */
export const AUTH_INPUT = cn(
  FIELD_SHELL,
  "h-[58px] w-full min-w-0 px-4 text-[17px] font-semibold text-foreground outline-none placeholder:font-normal placeholder:text-muted-foreground/60 focus:border-primary focus:bg-card focus:ring-4 focus:ring-primary/15 dark:focus:bg-white/[0.04]",
);

export function PhoneField({
  value,
  onChange,
  autoFocus = false,
  invalid = false,
  describedBy,
  label = "Phone number",
}: {
  value: string;
  onChange: (formatted: string) => void;
  autoFocus?: boolean;
  invalid?: boolean;
  describedBy?: string | undefined;
  /** The screen-reader name, in the screen's language (app-auth-11). */
  label?: string;
}) {
  return (
    <div
      className={cn(
        FIELD_SHELL,
        "flex h-[58px] w-full items-center gap-1 pl-2 focus-within:border-primary focus-within:bg-card focus-within:ring-4 focus-within:ring-primary/15 dark:focus-within:bg-white/[0.04]",
        invalid && FIELD_INVALID,
      )}
    >
      <span className="flex h-10 shrink-0 items-center gap-1.5 rounded-xl bg-background/90 px-2.5 text-[15px] font-semibold shadow-[0_1px_2px_rgb(0_0_0/6%)] dark:bg-white/[0.08]">
        <NigeriaFlag />
        +234
      </span>
      <input
        aria-label={label}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        className="h-full min-w-0 flex-1 bg-transparent px-2.5 text-[18px] font-semibold tracking-[0.04em] tabular-nums text-foreground outline-none placeholder:font-normal placeholder:tracking-normal placeholder:text-muted-foreground/55"
        inputMode="tel"
        enterKeyHint="next"
        autoComplete="tel-national"
        autoFocus={autoFocus}
        placeholder="0803 123 4567"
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

/**
 * The code inside copied text: a run of exactly `length` digits first
 * ("403922 is your Nella email code", " 403922\n"), then a code split in two
 * halves ("482 913", "482-913"), then text that is nothing but the code's
 * digits with spaces or dashes ("4 8 2 9 1 3"). "" otherwise: joining every
 * digit of "30 Dec 2026, code …" sent a wrong code and used up a try
 * (app-profile-email-R1). No regex lookbehind, which iOS before 16.4 can't
 * run (app-profile-email-R2). Pure.
 */
export function codeFromText(text: string, length: number): string {
  const s = String(text || "");
  const run = s.match(new RegExp(`(?:^|\\D)(\\d{${length}})(?!\\d)`));
  if (run?.[1]) return run[1];
  if (length % 2 === 0) {
    const half = length / 2;
    const split = s.match(new RegExp(`(?:^|\\D)(\\d{${half}})[ \\-](\\d{${half}})(?!\\d)`));
    if (split?.[1] && split[2]) return split[1] + split[2];
  }
  const digits = s.replace(/\D/g, "");
  return /^[\d\s-]+$/.test(s.trim()) && digits.length === length ? digits : "";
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
  keepFocus = false,
  inputRef,
  onNoCode,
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
  /**
   * While `disabled`, keep the field focused and ignore typing instead of
   * disabling the element: a disabled input drops focus, so the phone's
   * keyboard closed after every wrong PIN or code and had to be tapped back.
   */
  keepFocus?: boolean;
  /** For callers that move focus back here themselves (e.g. after a wrong PIN). */
  inputRef?: RefObject<HTMLInputElement | null>;
  /** A paste held no clean code, so nothing was filled (app-profile-email-R1). */
  onNoCode?: (() => void) | undefined;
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
        disabled={disabled && !keepFocus}
        aria-disabled={(disabled && keepFocus) || undefined}
        // No maxLength: the browser cuts a paste to that many characters BEFORE
        // onChange sees it, so " 403922" or "403922 is your code" lost digits.
        // Digits are picked out and capped here instead.
        value={value}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onPaste={(e) => {
          e.preventDefault();
          if (disabled) return;
          const code = codeFromText(e.clipboardData.getData("text"), length);
          if (code) onChange(code);
          else onNoCode?.();
        }}
        onChange={(e) => {
          if (disabled) return;
          // A keyboard clipboard chip or iOS "From Mail" inserts the whole code
          // as one input event, not a paste: take the code from that text and
          // replace what was typed, never join the two (app-profile-email-4).
          const inserted = (e.nativeEvent as InputEvent | undefined)?.data;
          if (typeof inserted === "string" && inserted.length > 1) {
            const code = codeFromText(inserted, length);
            if (code) {
              onChange(code);
              return;
            }
          }
          onChange(e.target.value.replace(/\D/g, "").slice(0, length));
        }}
      />
      <div className={cn("grid w-full", length === 4 ? "grid-cols-4 gap-3" : "grid-cols-6 gap-2")}>
        {boxes.map((digit, i) => {
          const active = focused && !disabled && i === Math.min(value.length, length - 1);
          return (
            <div
              key={i}
              aria-hidden="true"
              className={cn(
                FIELD_SHELL,
                "flex items-center justify-center text-[26px] font-extrabold tabular-nums",
                length === 4 ? "h-16" : "h-14",
                invalid
                  ? FIELD_INVALID
                  : active
                    ? FIELD_FOCUS
                    : digit
                      ? "border-primary/25 bg-card dark:bg-white/[0.04]"
                      : "",
                disabled && "opacity-60",
              )}
            >
              {digit ? (
                secret ? (
                  <span className="h-3 w-3 rounded-full bg-foreground" />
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
export function DobFields({
  value,
  onChange,
  words,
}: {
  value: string;
  onChange: (iso: string) => void;
  /** The box labels in the screen's language (app-auth-11); English when not given. */
  words?: { day: string; month: string; year: string } | undefined;
}) {
  // English keeps "Day of birth" etc. for screen readers; a translation uses its own word.
  const label = words ?? { day: "Day", month: "Month", year: "Year" };
  const named = (part: "day" | "month" | "year", english: string) =>
    words ? words[part] : english;
  const initial = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  const [day, setDay] = useState(initial?.[3] ?? "");
  const [month, setMonth] = useState(initial?.[2] ?? "");
  const [year, setYear] = useState(initial?.[1] ?? "");
  const monthRef = useRef<HTMLInputElement>(null);
  const yearRef = useRef<HTMLInputElement>(null);

  // The first run is the mount, not an answer: telling the caller then made it
  // clear the refusal it had just shown (the bank refusing the date of birth
  // on the last sign-up step came back to this screen with no reason at all).
  const mounted = useRef(false);
  useEffect(() => {
    if (!mounted.current) {
      mounted.current = true;
      return;
    }
    const d = Number(day);
    const m = Number(month);
    const complete = day.length >= 1 && month.length >= 1 && year.length === 4 && d >= 1 && m >= 1;
    onChange(complete ? `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}` : "");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [day, month, year]);

  /** A whole date typed or pasted into one box ("1/1/1990", "07-03-1994"): fill all three. */
  const whole = (raw: string): boolean => {
    const m = /^\s*(\d{1,2})\D+(\d{1,2})\D+(\d{4})\s*$/.exec(raw);
    if (!m) return false;
    setDay(m[1]!);
    setMonth(m[2]!);
    setYear(m[3]!);
    yearRef.current?.focus();
    return true;
  };
  /** "1/" or "1 ": a separator after a digit means this part is finished. */
  const closed = (raw: string) => /\d\D+$/.test(raw);

  const box = cn(
    AUTH_INPUT,
    "text-center text-[22px] font-extrabold tabular-nums placeholder:text-base",
  );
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
        label.day,
        <input
          aria-label={named("day", "Day of birth")}
          className={box}
          inputMode="numeric"
          enterKeyHint="next"
          autoComplete="bday-day"
          autoFocus
          placeholder="DD"
          value={day}
          onChange={(e) => {
            if (whole(e.target.value)) return;
            const v = e.target.value.replace(/\D/g, "").slice(0, 2);
            setDay(v);
            if (v.length === 2 || Number(v) > 3 || (v && closed(e.target.value)))
              monthRef.current?.focus();
          }}
        />,
      )}
      {part(
        label.month,
        <input
          ref={monthRef}
          aria-label={named("month", "Month of birth")}
          className={box}
          inputMode="numeric"
          enterKeyHint="next"
          autoComplete="bday-month"
          placeholder="MM"
          value={month}
          onChange={(e) => {
            if (whole(e.target.value)) return;
            const v = e.target.value.replace(/\D/g, "").slice(0, 2);
            setMonth(v);
            if (v.length === 2 || Number(v) > 1 || (v && closed(e.target.value)))
              yearRef.current?.focus();
          }}
        />,
      )}
      {part(
        label.year,
        <input
          ref={yearRef}
          aria-label={named("year", "Year of birth")}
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
