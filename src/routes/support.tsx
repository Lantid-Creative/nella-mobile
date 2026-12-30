import { createFileRoute, Link } from "@tanstack/react-router";
import { Mail, MessageCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { LegalPage } from "@/components/legal-page";
import { currentUser } from "@/lib/api";
import { launchPath } from "@/lib/account-side";
import { SUPPORT_EMAIL } from "@/lib/store-links";

export const Route = createFileRoute("/support")({
  head: () => ({
    meta: [
      { title: "Support — Nella" },
      {
        name: "description",
        content:
          "Talk to the Nella team about your account, a payment or anything that looks wrong.",
      },
    ],
  }),
  component: SupportPage,
});

/** The names below are the menu rows as the app shows them (profile-sheet.tsx, settings-sheet.tsx). */
const B = ({ children }: { children: string }) => (
  <strong className="text-foreground">{children}</strong>
);

function SupportPage() {
  const user = currentUser();
  return (
    <LegalPage title="Help" updated="30 December 2026">
      <p>
        Help is inside the app. Once you are logged in, tap your picture at the top of the chat and
        choose <B>Help &amp; support</B> to write to the Nella team; a person replies there and you
        get a notification. For a payment question, add the reference from your receipt and what
        happened. Never send your PIN, a one-time code or a bank password.
      </p>
      <div className="-mt-2 grid gap-2">
        {user && (
          <Button className="h-12 w-full rounded-2xl text-[15px] font-bold" asChild>
            <Link to={launchPath(user)} replace>
              <MessageCircle />
              Back to Nella
            </Link>
          </Button>
        )}
        <Button
          variant="outline"
          className="h-12 w-full rounded-2xl text-[15px] font-semibold text-foreground"
          asChild
        >
          <a href={`mailto:${SUPPORT_EMAIL}`}>
            <Mail />
            {SUPPORT_EMAIL}
          </a>
        </Button>
      </div>
      <p>
        Cannot log in? Email us from the address above with the phone number on your account and
        what you see on the screen.
      </p>

      <section>
        <h2>If a payment looks wrong</h2>
        <p>
          Open your profile, tap <B>Activity &amp; receipts</B> and find the payment. Then tell us
          in <B>Help &amp; support</B> with its reference. We can see the same record, so you do not
          need to describe every number. If money left your account to the wrong person, tell us
          straight away: the sooner the receiving bank is asked, the better the chance of a return.
        </p>
      </section>

      <section>
        <h2>If you forgot your PIN</h2>
        <p>
          Tap <B>Forgot PIN?</B> on the log-in screen. We send a 6-digit code to the WhatsApp on
          your number, check the NIN and BVN on your account, and you choose a new PIN. If you are
          still logged in, open your profile, tap <B>Security, PIN &amp; app lock</B> and choose{" "}
          <B>Forgot PIN?</B>. For your safety, transfers out pause for 24 hours after a reset; your
          balance and purchases still work.
        </p>
      </section>

      <section>
        <h2>If your phone is lost or stolen</h2>
        <p>
          Log in on another phone, open your profile and tap <B>Security, PIN &amp; app lock</B>.
          Under <B>Signed-in devices</B> you can sign the lost phone out, and{" "}
          <B>Freeze my account</B> stops money leaving until you are ready. If you cannot log in,
          email us and we will end the sessions on that phone once we have checked it is you.
        </p>
      </section>

      <section>
        <h2>Opening an account</h2>
        <p>
          Tap <B>Open an account</B> on the log-in screen. It takes a few minutes. Have your NIN and
          BVN ready: the bank requires both before an account can be opened.
        </p>
      </section>

      <section>
        <h2>When we reply</h2>
        <p>
          Every message in <B>Help &amp; support</B> is read by a person. The screen tells you when
          to expect an answer as soon as you send it. Payments themselves run 24 hours a day,
          subject to the banks and networks.
        </p>
      </section>

      <section>
        <h2>Stay alert to impersonation</h2>
        <p>
          Nella support will never ask you to send money to a personal account, and will never ask
          for your PIN or a one-time code. If someone claiming to be Nella does, stop and report it
          to us in <B>Help &amp; support</B> or by email.
        </p>
      </section>
    </LegalPage>
  );
}
