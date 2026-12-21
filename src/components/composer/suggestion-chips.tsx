import { Button } from "@/components/ui/button";

/** What Nella offers when the server sent no chips of its own. */
export const DEFAULT_CHIPS = ["Balance", "Send money", "My card", "Savings", "Spending this month"];

/**
 * Quick replies above the composer: the server's chips for this moment of the
 * conversation, else the everyday defaults. One horizontal, swipeable row;
 * hidden while the customer types or records so it never competes with them.
 */
export function SuggestionChips({
  chips,
  hidden,
  disabled,
  onPick,
}: {
  chips: string[];
  hidden: boolean;
  disabled: boolean;
  onPick: (chip: string) => void;
}) {
  const list = (chips.length ? chips : DEFAULT_CHIPS).slice(0, 8);
  return (
    <div
      aria-hidden={hidden}
      className={`nc-chips ${hidden ? "nc-chips-hidden" : ""}`}
      // Not focusable while hidden.
      {...(hidden ? { inert: true } : {})}
    >
      <div
        role="list"
        aria-label="Suggestions"
        className="nc-chips-row flex gap-2 overflow-x-auto px-1 pb-2 pt-0.5"
      >
        {list.map((chip) => (
          <div role="listitem" key={chip} className="shrink-0">
            <Button
              variant="plain"
              size="none"
              type="button"
              disabled={disabled}
              onPointerDown={(event) => event.preventDefault()}
              onClick={() => onPick(chip)}
              className="h-11 rounded-full border border-border bg-card px-4 text-sm font-semibold text-foreground shadow-sm hover:border-primary/50 hover:bg-accent active:scale-[0.97] disabled:opacity-50 motion-reduce:active:scale-100"
            >
              {chip}
            </Button>
          </div>
        ))}
      </div>
    </div>
  );
}
