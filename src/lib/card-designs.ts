/**
 * The Nella virtual card designs: the SAME list the server and the WhatsApp
 * card page use (nella/src/lib/card-designs.ts). Keep the two in step: a look
 * added there needs its line here and its colours in src/styles/nella-card.css.
 *
 * The server names a design "style:variant" (e.g. "curve:classic-blue").
 * Purely presentational: a design never changes the card's money or limits.
 */

export type CardStyleId = "curve" | "minimal";
export type CardEdition = "christmas" | "newyear";

export interface CardVariant {
  id: string;
  name: string;
  /** Colour family, matched by [data-nc-tone] in nella-card.css. */
  tone: string;
  edition?: CardEdition;
}

export interface CardStyle {
  id: CardStyleId;
  name: string;
  variants: readonly CardVariant[];
}

export const CARD_STYLES: readonly CardStyle[] = [
  {
    id: "curve",
    name: "Premium Curve",
    variants: [
      { id: "classic-blue", name: "Classic Blue", tone: "blue" },
      { id: "emerald-green", name: "Emerald Green", tone: "emerald" },
      { id: "royal-purple", name: "Royal Purple", tone: "purple" },
      { id: "sunset-orange", name: "Sunset Orange", tone: "orange" },
      { id: "christmas", name: "Christmas Edition", tone: "red", edition: "christmas" },
      { id: "new-year", name: "New Year Edition", tone: "midnight", edition: "newyear" },
    ],
  },
  {
    id: "minimal",
    name: "Minimal Signature",
    variants: [
      { id: "classic-blue", name: "Classic Blue", tone: "blue" },
      { id: "charcoal-black", name: "Charcoal Black", tone: "charcoal" },
      { id: "ocean-teal", name: "Ocean Teal", tone: "teal" },
      { id: "burgundy-red", name: "Burgundy Red", tone: "burgundy" },
      { id: "christmas", name: "Christmas Edition", tone: "pine", edition: "christmas" },
      { id: "new-year", name: "New Year Edition", tone: "midnight", edition: "newyear" },
    ],
  },
];

export interface ResolvedDesign {
  style: CardStyleId;
  variant: CardVariant;
}

const DEFAULT: ResolvedDesign = { style: "curve", variant: CARD_STYLES[0]!.variants[0]! };

/**
 * "curve:sunset-orange" → its style and look. Anything unknown (an older
 * build's names such as "nella" or "ocean", or nothing) is the default Classic
 * Blue curve — the same default the server and the WhatsApp page use.
 */
export function resolveDesign(key: string | null | undefined): ResolvedDesign {
  const [s, v] = String(key ?? "")
    .toLowerCase()
    .split(":");
  const style = CARD_STYLES.find((x) => x.id === s);
  if (!style) return DEFAULT;
  const variant = style.variants.find((x) => x.id === v) ?? style.variants[0]!;
  return { style: style.id, variant };
}
