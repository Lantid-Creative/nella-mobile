import { useEffect, useRef } from "react";
import { Camera, ImagePlus, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useBackHandler } from "@/hooks/use-back-handler";

export type Shortcut = { label: string; prompt: string; icon: LucideIcon; hint?: string };

/**
 * The "+" sheet: snap a bill or account details, pick a photo, or jump
 * straight into a common money task. Opens above the composer; closes on an
 * outside tap, Escape or the Android back gesture's popstate.
 */
export function AttachSheet({
  id,
  photos,
  shortcuts,
  onCamera,
  onLibrary,
  onShortcut,
  onClose,
}: {
  id: string;
  photos: boolean;
  shortcuts: Shortcut[];
  onCamera: () => void;
  onLibrary: () => void;
  onShortcut: (prompt: string) => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  // Android back closes the menu first.
  useBackHandler(true, onClose);
  useEffect(() => {
    const outside = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (target && ref.current?.contains(target)) return;
      if ((target as HTMLElement | null)?.closest?.("[data-attach-toggle]")) return;
      onClose();
    };
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", key);
    window.addEventListener("popstate", onClose);
    // Focus for keyboards and screen readers, without a focus ring after a tap.
    ref.current
      ?.querySelector<HTMLElement>("button")
      ?.focus({ preventScroll: true, focusVisible: false } as FocusOptions);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", key);
      window.removeEventListener("popstate", onClose);
    };
  }, [onClose]);

  return (
    <div
      ref={ref}
      id={id}
      role="menu"
      aria-label="Add to your message"
      className="nc-attach glass absolute bottom-[calc(100%+0.5rem)] left-0 right-0 z-20 mx-auto max-w-md rounded-3xl border border-border p-3 shadow-glow"
    >
      {photos && (
        <div className="mb-2 grid grid-cols-2 gap-2">
          <AttachTile
            icon={Camera}
            label="Snap"
            sub="Bill or account details"
            onClick={() => {
              onClose();
              onCamera();
            }}
          />
          <AttachTile
            icon={ImagePlus}
            label="Photos"
            sub="Pick a screenshot"
            onClick={() => {
              onClose();
              onLibrary();
            }}
          />
        </div>
      )}
      <p className="px-2 pb-1 pt-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
        Shortcuts
      </p>
      <div className="grid grid-cols-2 gap-1">
        {shortcuts.map(({ label, prompt, icon: Icon }) => (
          <Button
            key={label}
            role="menuitem"
            variant="plain"
            size="none"
            type="button"
            onClick={() => {
              onClose();
              onShortcut(prompt);
            }}
            className="flex min-h-11 items-center justify-start gap-2.5 whitespace-normal rounded-2xl px-2.5 py-2 text-left text-sm font-medium text-foreground hover:bg-accent active:bg-accent"
          >
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-primary/12 text-primary">
              <Icon className="h-4 w-4" />
            </span>
            <span className="min-w-0 break-words leading-tight">{label}</span>
          </Button>
        ))}
      </div>
    </div>
  );
}

function AttachTile({
  icon: Icon,
  label,
  sub,
  onClick,
}: {
  icon: LucideIcon;
  label: string;
  sub: string;
  onClick: () => void;
}) {
  return (
    <Button
      role="menuitem"
      variant="plain"
      size="none"
      type="button"
      onClick={onClick}
      className="flex min-h-20 flex-col items-start justify-center gap-1 whitespace-normal rounded-2xl border border-border bg-card px-3 py-3 text-left hover:border-primary/40 hover:bg-accent active:scale-[0.98] motion-reduce:active:scale-100"
    >
      <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary text-primary-foreground">
        <Icon className="h-5 w-5" />
      </span>
      <span className="text-sm font-bold text-foreground">{label}</span>
      <span className="text-[11px] leading-tight text-muted-foreground">{sub}</span>
    </Button>
  );
}
