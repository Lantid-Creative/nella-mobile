// The language picker on the signed-out screens (28 Dec 2026): English,
// Pidgin, Hausa, Yoruba or Igbo before there is an account. A real <select>
// under a pill, so the phone shows its own picker (large, fast, accessible)
// and nothing has to be drawn or loaded. Words: src/lib/auth-phrases.ts.
import { useCallback, useState } from "react";
import { ChevronDown, Languages } from "lucide-react";
import { authPhrases, deviceLang, setDeviceLang, type AuthPhrases } from "@/lib/auth-phrases";
import { LANGUAGES, isLang, type Lang } from "@/lib/phrases";
import { cn } from "@/lib/utils";

/** The signed-out screens' language: read once, kept on this phone when changed. */
export function useAuthLang(rememberedPhone?: string | null): {
  lang: Lang;
  setLang: (lang: Lang) => void;
  t: AuthPhrases;
} {
  const [lang, setState] = useState<Lang>(() => deviceLang(rememberedPhone));
  const setLang = useCallback((next: Lang) => {
    setDeviceLang(next);
    setState(next);
  }, []);
  return { lang, setLang, t: authPhrases(lang) };
}

export function LanguagePicker({
  lang,
  onChange,
  label,
  className,
}: {
  lang: Lang;
  onChange: (lang: Lang) => void;
  /** "Language" in the current language (for screen readers). */
  label: string;
  className?: string;
}) {
  const current = LANGUAGES.find((l) => l.code === lang) ?? LANGUAGES[0]!;
  return (
    <label
      className={cn(
        "relative flex h-11 shrink-0 items-center gap-1.5 rounded-full bg-white/10 px-3.5 text-xs font-semibold text-white/90 backdrop-blur focus-within:ring-2 focus-within:ring-white/60",
        className,
      )}
    >
      <Languages className="h-4 w-4 shrink-0" aria-hidden />
      <span aria-hidden className="truncate">
        {current.label}
      </span>
      <ChevronDown className="h-3.5 w-3.5 shrink-0 opacity-70" aria-hidden />
      <select
        aria-label={label}
        className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
        value={lang}
        onChange={(e) => {
          if (isLang(e.target.value)) onChange(e.target.value);
        }}
      >
        {LANGUAGES.map((l) => (
          <option key={l.code} value={l.code}>
            {l.label}
          </option>
        ))}
      </select>
    </label>
  );
}
