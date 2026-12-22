// The friendly pre-prompt shown once before the operating system's
// notification permission dialog (Dec 2026).
//
// Android 13+ and iOS show their dialog only once; if the customer says no
// there, the only way back is the phone's settings. So Nella explains first,
// in her own voice, and only asks the OS when the customer says yes.
//
// Plain DOM on purpose: push.ts runs outside React (from the root, after
// sign-in), and this has to work whichever screen is showing. It uses the
// app's design tokens through Tailwind classes, so it follows the theme.

const TITLE = "Want me to tell you when money moves?";
const BODY =
  "I'll ping you when money lands, when a payment goes through, when a bill is due, " +
  "and if someone signs in to your account. Amounts and names stay off your lock screen " +
  "unless you choose to show them.";

/** Resolves true when the customer wants notifications. */
export function askPushPrePrompt(): Promise<boolean> {
  if (typeof document === "undefined") return Promise.resolve(false);
  return new Promise((resolve) => {
    const previousFocus = document.activeElement as HTMLElement | null;
    const root = document.createElement("div");
    root.className =
      "fixed inset-0 z-[100] flex items-end justify-center bg-black/40 p-4 pb-[max(1rem,env(safe-area-inset-bottom))] backdrop-blur-[2px]";
    root.setAttribute("role", "dialog");
    root.setAttribute("aria-modal", "true");
    root.setAttribute("aria-labelledby", "nella-push-title");
    root.setAttribute("aria-describedby", "nella-push-body");

    const sheet = document.createElement("div");
    sheet.className =
      "step-enter w-full max-w-sm rounded-3xl border border-border bg-card p-6 text-card-foreground shadow-2xl";

    const badge = document.createElement("div");
    badge.className =
      "mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-secondary text-2xl";
    badge.textContent = "🔔";
    badge.setAttribute("aria-hidden", "true");

    const title = document.createElement("h2");
    title.id = "nella-push-title";
    title.className = "text-lg font-extrabold leading-snug";
    title.textContent = TITLE;

    const body = document.createElement("p");
    body.id = "nella-push-body";
    body.className = "mt-2 text-sm leading-relaxed text-muted-foreground";
    body.textContent = BODY;

    const yes = document.createElement("button");
    yes.type = "button";
    yes.className =
      "mt-6 flex h-12 w-full items-center justify-center rounded-xl bg-primary text-base font-bold text-primary-foreground shadow-glow";
    yes.textContent = "Yes, keep me posted";

    const no = document.createElement("button");
    no.type = "button";
    no.className =
      "mt-2 flex h-12 w-full items-center justify-center rounded-xl text-sm font-semibold text-muted-foreground";
    no.textContent = "Not now";

    sheet.append(badge, title, body, yes, no);
    root.append(sheet);

    const finish = (answer: boolean) => {
      document.removeEventListener("keydown", onKey);
      root.remove();
      previousFocus?.focus?.();
      resolve(answer);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") finish(false);
    };
    yes.addEventListener("click", () => finish(true));
    no.addEventListener("click", () => finish(false));
    root.addEventListener("click", (e) => {
      if (e.target === root) finish(false);
    });
    document.addEventListener("keydown", onKey);
    document.body.append(root);
    yes.focus();
  });
}
