import type { ReactNode } from "react";
import { Link, useRouter } from "@tanstack/react-router";
import { ArrowLeft, ChevronRight, ExternalLink } from "lucide-react";
import { Button } from "@/components/ui/button";
import { externalClick } from "@/lib/open-external";
import { PRIVACY_URL, SECURITY_URL, SITE_URL, SUPPORT_URL, TERMS_URL } from "@/lib/store-links";
import { currentUser } from "@/lib/api";
import { launchPath } from "@/lib/account-side";

/**
 * Shared shell for the in-app legal pages.
 *
 * These pages describe what *this build* does on the phone. The legally binding
 * documents live on the marketing site, and every page here links out to them
 * rather than restating them — two copies of a policy drift apart, and a
 * reviewer who reads both should never find them disagreeing.
 *
 * It is laid out as an app screen, not a web document: a fixed top bar with a
 * back button below the status bar, the text scrolling under it, and links as
 * full-width rows. Back returns to wherever the page was opened from (log in,
 * sign-up, the profile); opened directly, to the chat when signed in, else to log in.
 */
export function LegalPage({
  title,
  updated,
  intro,
  children,
}: {
  title: string;
  updated: string;
  intro?: ReactNode;
  children: ReactNode;
}) {
  const router = useRouter();
  const back = () => {
    if (router.history.canGoBack()) router.history.back();
    // Opened directly: a signed-in customer goes back to their chat, not to log in.
    else
      void router.navigate({
        to: currentUser() ? launchPath(currentUser()) : "/auth",
        replace: true,
      });
  };
  return (
    <div className="flex min-h-dvh flex-col bg-background text-foreground">
      <header className="sticky top-0 z-10 border-b border-border bg-background/95 pt-[env(safe-area-inset-top)] backdrop-blur">
        <div className="mx-auto grid h-14 w-full max-w-2xl grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-1 px-2">
          <Button
            variant="ghost"
            size="icon"
            className="h-11 w-11 rounded-full"
            aria-label="Back"
            onClick={back}
          >
            <ArrowLeft className="size-5!" />
          </Button>
          <p className="truncate text-center text-base font-bold">{title}</p>
          <span className="w-11" aria-hidden />
        </div>
      </header>

      <main className="page-push selectable mx-auto w-full max-w-2xl flex-1 px-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-6">
        <h1 className="text-[28px] font-extrabold leading-tight tracking-tight">{title}</h1>
        <p className="mt-1.5 text-sm text-muted-foreground">Last updated {updated}</p>
        {intro ? (
          <div className="mt-4 text-[15px] leading-relaxed text-muted-foreground">{intro}</div>
        ) : null}

        <div className="mt-8 flex flex-col gap-6 text-[15px] leading-relaxed text-muted-foreground [&_h2]:text-lg [&_h2]:font-bold [&_h2]:text-foreground [&_li]:mt-2 [&_ul]:list-disc [&_ul]:pl-5">
          {children}
        </div>

        <section className="mt-10">
          <h2 className="px-1 text-xs font-bold uppercase tracking-wide text-muted-foreground">
            The full documents
          </h2>
          <p className="mt-1.5 px-1 text-sm text-muted-foreground">
            Nella is a product of Lantid Creative LTD and Harrena Africa Synergy LTD. Banking
            services are provided by VFD Microfinance Bank. The policies that govern the service
            live on {new URL(SITE_URL).hostname}.
          </p>
          <ul className="mt-3 divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card">
            {(
              [
                ["Privacy policy", PRIVACY_URL],
                ["Terms of service", TERMS_URL],
                ["Security", SECURITY_URL],
                ["Contact and support", SUPPORT_URL],
              ] as const
            ).map(([label, href]) => (
              <li key={label}>
                <a
                  href={href}
                  onClick={externalClick}
                  className="flex min-h-12 items-center justify-between gap-3 px-4 text-[15px] font-semibold text-foreground"
                >
                  {label}
                  <ExternalLink className="h-4 w-4 shrink-0 text-muted-foreground" />
                </a>
              </li>
            ))}
          </ul>
        </section>

        <section className="mt-6">
          <h2 className="px-1 text-xs font-bold uppercase tracking-wide text-muted-foreground">
            In the app
          </h2>
          <ul className="mt-2 divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card">
            {(
              [
                ["Privacy in the app", "/privacy"],
                ["App terms", "/terms"],
                ["Help", "/support"],
              ] as const
            ).map(([label, to]) => (
              <li key={to}>
                <Link
                  to={to}
                  replace
                  className="flex min-h-12 items-center justify-between gap-3 px-4 text-[15px] font-semibold text-foreground"
                >
                  {label}
                  <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
                </Link>
              </li>
            ))}
          </ul>
        </section>

        <p className="mt-6 text-center text-xs text-muted-foreground">
          Nella · a product of Lantid Creative LTD and Harrena Africa Synergy LTD
        </p>
      </main>
    </div>
  );
}
