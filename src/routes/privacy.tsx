import { createFileRoute } from "@tanstack/react-router";
import { externalClick } from "@/lib/open-external";
import { LegalPage } from "@/components/legal-page";
import { PRIVACY_URL, SUPPORT_EMAIL } from "@/lib/store-links";

export const Route = createFileRoute("/privacy")({
  head: () => ({
    meta: [
      { title: "Privacy — Nella" },
      {
        name: "description",
        content:
          "What Nella collects, why we collect it, who we share it with and the choices you have.",
      },
    ],
  }),
  component: PrivacyPage,
});

function PrivacyPage() {
  return (
    <LegalPage
      title="Privacy in the app"
      updated="31 December 2026"
      intro={
        <>
          This page explains what the Nella app collects and why. Nella’s full privacy policy lives
          at{" "}
          <a href={PRIVACY_URL} onClick={externalClick} className="font-semibold text-primary">
            {new URL(PRIVACY_URL).hostname}
            {new URL(PRIVACY_URL).pathname}
          </a>{" "}
          and is the document that applies to the service.
        </>
      }
    >
      <section>
        <h2>Who we are</h2>
        <p>
          Nella is a product of Lantid Creative LTD and Harrena Africa Synergy LTD. Banking services
          — the account your money sits in and the transfers and bill payments you make — are
          provided by VFD Microfinance Bank. Lantid Creative LTD and Harrena Africa Synergy LTD are
          joint data controllers for the information described here: together they decide why and
          how it is used, and either of them will act on a request you make.
        </p>
      </section>

      <section>
        <h2>What we collect</h2>
        <ul>
          <li>
            <strong className="text-foreground">Your identity.</strong> Your name, phone number,
            date of birth and address, plus your BVN or NIN and any identity document you provide
            when your account is opened or verified. This is required by law before a Nigerian
            account can be opened, and it is checked with the relevant registries. If you ask to
            raise your limit, the proof of address and any ID photo you upload are sent for review
            and are not kept on the phone. If you add an email address, we keep it to send what you
            asked for by email.
          </li>
          <li>
            <strong className="text-foreground">Your account.</strong> Your Nella account number,
            balance, and the phone number and PIN that protect it. Your PIN is stored as a one-way
            hash — nobody at Nella can read it.
          </li>
          <li>
            <strong className="text-foreground">Your payments.</strong> Transfers, airtime, data and
            bill purchases, payment requests, the recipients and providers involved, amounts, fees,
            statuses and references. Receipts are built from these records.
          </li>
          <li>
            <strong className="text-foreground">Your conversations.</strong> What you and Nella say
            to each other in the app, and on WhatsApp if you contact us there.
          </li>
          <li>
            <strong className="text-foreground">Technical information.</strong> Your device type,
            app version, IP address, a random per-install device id that your sign-in is bound to,
            and the times you sign in, so we can keep the service secure and diagnose faults. If you
            allow notifications, we also keep the push token for this phone to send you account
            alerts. The app does not use advertising identifiers.
          </li>
          <li>
            <strong className="text-foreground">Voice and photos.</strong> When you hold the
            microphone to talk, the recording is sent to Nella’s AI provider, acting for Nella, only
            to turn it into text for your request — it is not stored by Nella or used for anything
            else. When you snap a bill or receipt, the photo is read once to fill in the request and
            is not kept. You can always type instead.
          </li>
          <li>
            <strong className="text-foreground">Your card and savings.</strong> A virtual card you
            open, its balance and transactions, and the savings pots, goals and plans you set. Full
            card details are held encrypted by our card partner and are only shown to you after a
            fresh approval.
          </li>
          <li>
            <strong className="text-foreground">Biometrics.</strong> If you use your fingerprint or
            face to unlock the app or approve a small payment, the check is done by your phone’s
            operating system. Your biometric data never leaves the device; we only receive a
            cryptographic proof that the check passed.
          </li>
          <li>
            <strong className="text-foreground">On this phone.</strong> Your sign-in is kept in the
            phone’s secure storage (Keychain or Keystore). The chat keeps only the plain
            conversation on the phone — balances, receipts and full account numbers are not saved.
            Logging out keeps that conversation on this phone so it is there when you log in again;{" "}
            <strong className="text-foreground">Clear chat</strong> in your profile removes it.
          </li>
        </ul>
      </section>

      <section>
        <h2>Why we use it</h2>
        <ul>
          <li>To open, verify and protect your account.</li>
          <li>To quote, execute and settle the payments you approve.</li>
          <li>To check a recipient’s name with the bank before you send.</li>
          <li>To detect fraud, money laundering and other unlawful use.</li>
          <li>To answer your support requests and keep records the law requires.</li>
        </ul>
        <p>
          We do not sell your information. We do tell you about Nella’s own news and offers, by
          notification, in the app, by email, SMS and WhatsApp. These are on until you switch them
          off: open your profile, tap{" "}
          <strong className="text-foreground">Alerts &amp; notifications</strong> and use the
          switches under <strong className="text-foreground">News and offers</strong>. Account and
          security alerts are separate. We do not use your data to train third-party AI models.
        </p>
      </section>

      <section>
        <h2>Who we share it with</h2>
        <p>
          Only what each service needs, and only for the purpose it was collected: our partner bank
          and the Nigerian payment switch for account opening, balances and transfers; the biller or
          network you are paying; identity-verification and fraud-prevention providers; and our
          hosting, messaging and support providers. We may also disclose information where the law
          or a regulator requires it.
        </p>
        <p>
          Some of your information is processed outside Nigeria, for example by our email delivery
          and cloud services. When it is, we use safeguards that the Nigeria Data Protection Act
          2023 allows, such as contracts that require the provider to protect it to the standard the
          Act sets.
        </p>
      </section>

      <section>
        <h2>How long we keep it</h2>
        <p>
          Transaction and identity records are kept for as long as your account is open and for the
          period Nigerian financial regulation requires afterwards. Chat history stays available in
          the app while your account is open, and you can delete it from the app at any time.
        </p>
      </section>

      <section>
        <h2>Your choices</h2>
        <p>
          You can ask for a copy of your information, ask us to correct it, withdraw a consent that
          is not required by law, or close your account. Nigerian data protection law (NDPA 2023)
          gives you these rights; we may need to verify your identity before acting. To close your
          account, open your profile, tap{" "}
          <strong className="text-foreground">Security, PIN &amp; app lock</strong> and choose{" "}
          <strong className="text-foreground">Delete my account</strong>. For anything else, write
          to us in <strong className="text-foreground">Help &amp; support</strong> in the app or
          email <span className="text-foreground">{SUPPORT_EMAIL}</span>.
        </p>
      </section>

      <section>
        <h2>Security</h2>
        <p>
          Traffic between the app and Nella is encrypted in transit. Your PIN is hashed, payment
          approval needs a fresh PIN entry in a private sheet, and sessions are bound to your device
          and can be revoked. If you lose your phone, contact support and we will end its sessions.
        </p>
      </section>

      <section>
        <h2>Children</h2>
        <p>Nella is for people aged 18 and over. We do not knowingly open accounts for children.</p>
      </section>

      <section>
        <h2>Contact</h2>
        <p>
          Questions or requests about privacy:{" "}
          <span className="text-foreground">{SUPPORT_EMAIL}</span>.
        </p>
        <p>
          You may also complain to the Nigeria Data Protection Commission if you are unhappy with
          our response.
        </p>
      </section>
    </LegalPage>
  );
}
