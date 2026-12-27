import type { CapacitorConfig } from "@capacitor/cli";

/**
 * Nella — native shell for the App Store and Google Play.
 *
 * The web app lives at the repository root and is built into `dist/` by
 * `npm run build:app` (a prerendered SPA — one index.html per route).
 * `webDir` points at that folder; `npm run cap:sync` copies it into the
 * native projects.
 *
 * The bundle id `creative.lantid.nella` is also the App Store / Play Store
 * identity. It is already registered, so never change it after the first
 * submission.
 */
const config: CapacitorConfig = {
  appId: "creative.lantid.nella",
  appName: "Nella",
  webDir: "dist",

  // Matches the app's dark splash background so there is no white flash
  // between the native splash and the web view.
  backgroundColor: "#080D18",

  // The app draws its own safe-area padding with env(safe-area-inset-*).
  // 'never' keeps the web view edge-to-edge so those values are truthful.
  ios: {
    contentInset: "never",
    backgroundColor: "#080D18",
    scrollEnabled: false,
  },

  android: {
    backgroundColor: "#080D18",
    // No mixed content: the app is entirely local, there is nothing to allow.
    allowMixedContent: false,
    webContentsDebuggingEnabled: false,
  },

  plugins: {
    // Core SystemBars plugin — the Capacitor 8 replacement for the legacy
    // StatusBar plugin. 'native' makes the web view honour the
    // viewport-fit=cover meta tag so env(safe-area-inset-*) is correct on
    // modern Chromium, which is what the app's CSS already relies on.
    SystemBars: {
      insetsHandling: "native",
      initialViewportFitValueHint: "cover",
      style: "DEFAULT",
      hidden: false,
      animation: "FADE",
    },
    SplashScreen: {
      // A fallback only: the app hides it as soon as its first screen is drawn.
      launchShowDuration: 700,
      launchFadeOutDuration: 120,
      backgroundColor: "#080D18",
      androidScaleType: "CENTER_CROP",
      showSpinner: false,
      splashFullScreen: true,
      splashImmersive: false,
    },
    // A push that arrives while Nella is open becomes an in-app toast or
    // banner (src/lib/push.ts fires "nella-push-received"), never a second
    // system banner. "sound" alone lets iOS play the push's own sound (money
    // and security alerts have one; the morning insight has none) without a
    // banner; Android ignores it and src/lib/push.ts gives a haptic instead.
    // Android needs google-services.json first — see docs/push-setup.md.
    PushNotifications: {
      presentationOptions: ["sound"],
    },
    Keyboard: {
      // iPhone only (Android ignores it). "native" shrinks the web view above
      // the keyboard, so the visible viewport is always the room left and the
      // chat composer stays above the keyboard. With "none" the page kept its
      // full height and the composer could sit behind the keyboard whenever
      // the keyboard-height events did not reach the page. The chat still
      // reads those events (use-chat-viewport.ts) and takes the smaller of
      // the two heights, so nothing is counted twice. Never "body": resizing
      // the body fights the chat's fixed viewport shell.
      resize: "native",
    },
  },
};

export default config;
