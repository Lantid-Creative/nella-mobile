// The page the web server sends when rendering itself failed (server.ts,
// start.ts). The native app has no server, so this only ever shows on the
// web build; it still looks like the app's own error screen
// (components/error-boundary.tsx): splash header with Nella, a bottom sheet,
// full-width rounded buttons, safe-area padding and the app's light/dark
// colours (following the saved theme, else the phone's setting).
import { themeBootScript } from "./theme";

export function renderErrorPage(): string {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>Nella · Something went wrong</title>
    <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
    <meta name="theme-color" content="#080D18" />
    <script>${themeBootScript}</script>
    <style>
      :root {
        --background: oklch(0.985 0.003 250);
        --foreground: oklch(0.24 0.025 260);
        --muted-foreground: oklch(0.5 0.025 258);
        --primary: oklch(0.56 0.22 262);
        --primary-foreground: oklch(0.99 0 0);
        --border: oklch(0.9 0.01 255);
        --splash: radial-gradient(130% 90% at 50% 26%, oklch(0.3 0.09 264) 0%, oklch(0.19 0.07 266) 52%, oklch(0.11 0.05 268) 100%);
        color-scheme: light;
      }
      .dark {
        --background: oklch(0.16 0.025 264);
        --foreground: oklch(0.95 0.01 250);
        --muted-foreground: oklch(0.72 0.03 255);
        --primary: oklch(0.66 0.19 260);
        --border: oklch(0.3 0.03 264);
        color-scheme: dark;
      }
      * { box-sizing: border-box; -webkit-tap-highlight-color: transparent; }
      html, body { margin: 0; min-height: 100%; }
      body {
        font: 15px/1.5 "Plus Jakarta Sans", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
        background: var(--background); color: var(--foreground);
        min-height: 100dvh; display: flex; flex-direction: column;
        -webkit-user-select: none; user-select: none;
      }
      header {
        background: var(--splash); color: #fff;
        padding: max(1rem, env(safe-area-inset-top)) 1.5rem 4rem;
        display: flex; align-items: flex-end; gap: 0.75rem;
      }
      header img { width: 6rem; height: 6rem; border-radius: 1.5rem; margin-top: 2.5rem; flex-shrink: 0; }
      .bubble {
        margin-bottom: 1rem; padding: 0.75rem 1rem; border-radius: 1rem 1rem 1rem 0.375rem;
        background: rgb(255 255 255 / 0.12); font-size: 0.875rem; font-weight: 500;
      }
      main {
        flex: 1; margin-top: -2.25rem; background: var(--background);
        border-radius: 2rem 2rem 0 0; padding: 1.75rem 1.5rem max(1.25rem, env(safe-area-inset-bottom));
        display: flex; flex-direction: column; box-shadow: 0 -12px 40px -24px rgb(0 0 0 / 0.45);
      }
      .inner { width: 100%; max-width: 24rem; margin: 0 auto; flex: 1; display: flex; flex-direction: column; }
      h1 { font-size: 1.625rem; line-height: 1.2; font-weight: 800; letter-spacing: -0.01em; margin: 0; }
      p.body { color: var(--muted-foreground); font-size: 0.875rem; margin: 0.375rem 0 0; }
      .actions { margin-top: auto; padding-top: 2rem; display: grid; gap: 0.75rem; }
      button {
        appearance: none; height: 3.5rem; width: 100%; border-radius: 1rem; font: inherit; font-size: 1rem;
        font-weight: 700; cursor: pointer; border: 1px solid transparent; transition: transform 120ms ease;
      }
      button:active { transform: scale(0.98); }
      .primary { background: var(--primary); color: var(--primary-foreground); }
      .secondary { background: var(--background); color: var(--foreground); border-color: var(--border); }
    </style>
  </head>
  <body>
    <header>
      <img src="/icons/icon-192.webp" alt="" width="96" height="96" />
      <div class="bubble">Sorry — this screen didn’t load properly.</div>
    </header>
    <main role="alert">
      <div class="inner">
        <h1>Something went wrong</h1>
        <p class="body">Try again, or go back and carry on. If you were in the middle of a payment, check your activity before trying it again.</p>
        <div class="actions">
          <button class="primary" type="button" onclick="location.reload()">Try again</button>
          <button class="secondary" type="button" onclick="location.replace('/chat')">Back to Nella</button>
        </div>
      </div>
    </main>
  </body>
</html>`;
}
