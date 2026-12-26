import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { currentUser, initSession } from "@/lib/api";
import { BusinessGate } from "@/components/business/business-gate";

/**
 * Nella for Business, inside the Nella app (26 Dec 2026).
 *
 * One app for both sides: the same sign-in, then this screen. A number that
 * owns or works for a business confirms a WhatsApp code once on this phone and
 * then opens it with the app's own PIN; a number without one can apply here,
 * the same application as the WhatsApp chat, reviewed by the same team.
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
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let cancelled = false;
    void initSession().then(() => {
      if (cancelled) return;
      if (!currentUser()) {
        void navigate({ to: "/auth", replace: true });
        return;
      }
      setReady(true);
    });
    return () => {
      cancelled = true;
    };
  }, [navigate]);
  if (!ready) return <div className="min-h-dvh bg-background" />;
  return <BusinessGate onPersonal={() => void navigate({ to: "/chat" })} />;
}
