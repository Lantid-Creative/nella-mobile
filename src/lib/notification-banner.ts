// The in-app banner for a push that arrives while Nella is open (Dec 2026
// push audit).
//
// The phone shows no system notification while Nella is in the foreground
// (capacitor.config.ts presentationOptions), so the customer would otherwise
// see nothing. The chat shows its own toast and re-polls the inbox; this
// banner is for every other screen (support, a page the chat is not on). A
// tap goes where the notification would have gone; it slides away by itself.
//
// Plain DOM on purpose, like push-prompt.ts: push.ts runs outside React.

const ID = "nella-push-banner";
const SHOW_FOR_MS = 5_000;

let hideTimer: number | null = null;

export function hideNotificationBanner(): void {
  if (typeof document === "undefined") return;
  document.getElementById(ID)?.remove();
  if (hideTimer !== null) window.clearTimeout(hideTimer);
  hideTimer = null;
}

/** Show (or replace) the banner. `onOpen` runs when it is tapped. */
export function showNotificationBanner(title: string, body: string, onOpen: () => void): void {
  if (typeof document === "undefined") return;
  hideNotificationBanner();

  const root = document.createElement("button");
  root.id = ID;
  root.type = "button";
  root.setAttribute("role", "status");
  root.setAttribute("aria-live", "polite");
  root.className =
    "message-enter fixed left-3 right-3 top-[max(0.75rem,env(safe-area-inset-top))] z-[90] mx-auto flex max-w-md items-start gap-3 rounded-2xl border border-border bg-card p-3 text-left text-card-foreground shadow-lg";

  const icon = document.createElement("span");
  icon.className =
    "flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary/15 text-base text-primary";
  icon.textContent = "🔔";
  icon.setAttribute("aria-hidden", "true");

  const text = document.createElement("span");
  text.className = "min-w-0 flex-1";
  const t = document.createElement("span");
  t.className = "block truncate text-sm font-bold text-foreground";
  t.textContent = title || "Nella";
  text.append(t);
  if (body) {
    const b = document.createElement("span");
    b.className = "line-clamp-2 text-xs text-muted-foreground";
    b.textContent = body;
    text.append(b);
  }

  root.append(icon, text);
  root.addEventListener("click", () => {
    hideNotificationBanner();
    onOpen();
  });
  document.body.append(root);
  hideTimer = window.setTimeout(hideNotificationBanner, SHOW_FOR_MS);
}
