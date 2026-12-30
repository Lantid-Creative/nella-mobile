import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { currentUser, initSession, me, type PublicUser } from "@/lib/api";
import { rememberSide } from "@/lib/account-side";
import { BusinessGate } from "@/components/business/business-gate";
import { initPush } from "@/lib/push";

/**
 * Nella for Business, inside the Nella app (26 Dec 2026).
 *
 * One app for both sides: the same sign-in, then this screen. A number that
 * owns or works for a business confirms a WhatsApp code once on this phone and
 * then opens it with the app's own PIN; a number without one can apply here,
 * the same application as the WhatsApp chat, reviewed by the same team.
 *
 * Business-only sign-ins (27 Dec 2026, no personal Nella account) live here:
 * the chat sends them back, and the switcher offers to open or link a
 * personal account.
 */
export const Route = createFileRoute("/business")({
  head: () => ({
    meta: [
      { title: "Nella for Business" },
      {
        name: "description",
        content:
          "Your business on Nella: today's sales, orders, point of sale, bookings and the sales agent's chats.",
      },
    ],
  }),
  component: BusinessPage,
});

function BusinessPage() {
  const navigate = useNavigate();
  const [user, setUser] = useState<PublicUser | null>(() => currentUser());
  useEffect(() => {
    let cancelled = false;
    void initSession().then(() => {
      if (cancelled) return;
      const u = currentUser();
      if (!u) {
        void navigate({ to: "/auth", replace: true });
        return;
      }
      setUser(u);
      // Fresh account details (a personal account opened on WhatsApp, say).
      void me()
        .then((fresh) => !cancelled && setUser(fresh))
        .catch(() => undefined);
    });
    return () => {
      cancelled = true;
    };
  }, [navigate]);
  // Push here too (31 Dec 2026): a business-only sign-in never opens the
  // chat, which is where push used to be set up, so its phone never got
  // business pushes. initPush is safe to call again from the chat.
  const signedInPhone = user?.phone;
  useEffect(() => {
    if (!signedInPhone) return;
    void initPush({ navigate: (to) => void navigate({ to }) });
  }, [signedInPhone, navigate]);
  if (!user) return <div className="min-h-dvh bg-background" />;
  return (
    <BusinessGate
      key={user.phone}
      user={user}
      onUserChange={setUser}
      onPersonal={() => {
        rememberSide(currentUser()?.phone, "personal");
        // Each side is a top-level home: back from the chat leaves the app,
        // never returns to the business (audit 2, app-business-7).
        void navigate({ to: "/chat", replace: true });
      }}
      onLoggedOut={() => void navigate({ to: "/auth", replace: true })}
    />
  );
}
