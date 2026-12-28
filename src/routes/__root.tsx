import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  createRootRouteWithContext,
  useRouter,
  HeadContent,
  Scripts,
  type ErrorComponentProps,
} from "@tanstack/react-router";
import { useEffect, useState, type ReactNode } from "react";

import appCss from "../styles.css?url";
import jakartaLatin from "../assets/fonts/plus-jakarta-sans-latin.woff2?url";
import { themeBootScript, useThemeSync } from "../lib/theme";
import { useNativeShell } from "../hooks/use-native-shell";
import { useAppSession } from "../hooks/use-app-session";
import { AppLock } from "../components/app-lock";
import { reportLovableError } from "../lib/lovable-error-reporting";
import { installChunkErrorRecovery, reloadOnceForChunkError } from "../lib/chunk-reload";
import { AppErrorScreen } from "../components/error-boundary";
import { markStartup } from "../lib/diag";

installChunkErrorRecovery();

function NotFoundComponent() {
  return <AppErrorScreen kind="not_found" />;
}

function ErrorComponent({ error, reset }: ErrorComponentProps) {
  const router = useRouter();
  // A screen whose code failed to download (stale files after an update):
  // reload once to fetch the current ones instead of showing an error.
  const [reloading] = useState(() => reloadOnceForChunkError(error));
  useEffect(() => {
    if (reloading) return;
    console.error(error);
    reportLovableError(error, { boundary: "tanstack_root_error_component" });
  }, [error, reloading]);

  if (reloading) return <main className="splash-surface fixed inset-0" aria-busy="true" />;
  return (
    <AppErrorScreen
      onRetry={() => {
        void router.invalidate();
        reset();
      }}
    />
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1, viewport-fit=cover" },
      { title: "Nella Chat" },
      { name: "description", content: "Chat with Nella, your money assistant." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      // <meta> tags: listed under links they rendered as <link name=…> and did nothing.
      { name: "theme-color", content: "#080D18" },
      { name: "mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-status-bar-style", content: "black-translucent" },
      { name: "apple-mobile-web-app-title", content: "Nella" },
    ],
    // The font ships inside the app (styles.css @font-face): a Google Fonts
    // stylesheet here blocked the first paint on the network at every cold start.
    links: [
      {
        rel: "preload",
        href: jakartaLatin,
        as: "font",
        type: "font/woff2",
        crossOrigin: "anonymous",
      },
      {
        rel: "stylesheet",
        href: appCss,
      },
      { rel: "icon", type: "image/png", href: "/favicon.png" },
      { rel: "apple-touch-icon", href: "/icons/icon-192.webp" },
      { rel: "manifest", href: "/manifest.webmanifest" },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeBootScript }} />
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

/**
 * The native splash goes the moment the first screen is drawn, not after a
 * fixed 1.5 s (capacitor.config.ts keeps a short fallback in case this never
 * runs).
 */
function useHideSplashWhenDrawn() {
  useEffect(() => {
    if (typeof window === "undefined") return;
    const id = requestAnimationFrame(() => {
      markStartup("first_screen");
      void import("@capacitor/core")
        .then(({ Capacitor }) =>
          Capacitor.isNativePlatform()
            ? import("@capacitor/splash-screen").then(({ SplashScreen }) =>
                SplashScreen.hide({ fadeOutDuration: 120 }),
              )
            : undefined,
        )
        .catch(() => undefined);
    });
    return () => cancelAnimationFrame(id);
  }, []);
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  useThemeSync();
  useNativeShell();
  useAppSession();
  useHideSplashWhenDrawn();

  return (
    <QueryClientProvider client={queryClient}>
      {/* Required: nested routes render here. Removing <Outlet /> breaks all child routes. */}
      <Outlet />
      <AppLock />
    </QueryClientProvider>
  );
}
