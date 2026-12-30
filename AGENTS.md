<!-- LOVABLE:BEGIN -->

> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

<!-- LOVABLE:END -->

## Repository shape

- The TanStack Start web app lives at the repository ROOT (`src/`, `public/`, `vite.config.ts`, `package.json`). The former `web/` folder and the React Native / Expo app that used to sit beside it are gone — do not reintroduce React Native, Expo, `app.json`, `eas.json` or `babel.config.js`.
- `ios/` and `android/` are generated Capacitor native projects that wrap the built web app for the App Store and Play Store. Regenerate them with `npm run cap:sync`; never hand-edit generated Capacitor plumbing (edit `capacitor.config.ts` and re-sync instead).
- `dist/` is the Capacitor `webDir` — the static SPA build. It is generated; never commit it.
- Brand imagery must be a real file under `src/assets/` so it is bundled. A remote `/__l5e/assets-v1/...` pointer only resolves on a Lovable preview host and will 404 in the store app.
- `npm run build` stays the SSR/Cloudflare build. `npm run build:app` is the prerendered SPA build the native shell loads. Both must stay green.

## Product honesty

- This is a live banking app: it signs in to real Nella accounts and real money moves through the server (`/api/mobile/v1`). Quotes, fees, limits and execution are server-owned; the app never prices or authorizes a payment itself, and presentation work must never change what a payment does.
- Identity documents are collected in the app ONLY on the tier-upgrade screen (owner decision, 28 Dec 2026; `src/components/upgrade-sheet.tsx`): proof of address (required) and an ID photo (optional), uploaded straight to the server for compliance review and never kept on the phone. Nowhere else may the app collect document photos or scans, and the store privacy answers in `docs/data-safety-v2.md` must keep declaring them. In-app sign-up (app v2, `src/components/signup-flow.tsx`) collects only the numbers WhatsApp onboarding collects (NIN, date of birth, BVN, address, PIN) and the server verifies them; nothing is kept on the device. The PIN is only ever sent to the server's login, sign-up, PIN-change and execute endpoints, never stored.
- Validate device storage on read and surface failed writes; device state is never payment authorization. Tokens and the device id live only in `src/lib/secure-store.ts` (Keychain/Keystore; localStorage only in the browser build).
- Keep approval PIN input in an ephemeral private dialog bound to the current quote; it must not close while a payment is in flight, and a lost answer is settled through `src/lib/payment-reconcile.ts` with the same reference — never by offering a fresh quote.
- App lock uses the OS biometric prompt via `src/lib/app-lock.ts` (@aparajita/capacitor-biometric-auth) and covers whatever the device offers (fingerprint, face, iris, screen lock) — wording always says "biometrics"/"screen lock"/"device unlock", never fingerprint only; it only reopens this device's session and always keeps "sign in with phone number and PIN" as the fallback. There is no WebAuthn unlock.
- Biometric approval (app v2, `src/lib/biometric-approval.ts`) is separate from app lock: after the OS prompt the app signs a single-use server challenge with a per-device secret held in secure storage. The server decides what it may approve (default: payments up to ₦5,000, ₦20,000 a day, card details always; closing a card is PIN-only) and answers `pin_required` otherwise — the sheet then falls back to the PIN for the same quote. The 4-digit PIN is always available.

## Chat, payment and navigation

- Keep chat in a fixed visual-viewport shell that tracks height and offset, locks document scrolling only while mounted, and scrolls only the conversation; this prevents mobile keyboard panning from displacing the composer.
- Compose welcome and chat identity from the shared Nella mascot component, and use design-system buttons for all updated controls.
- Keep new-customer setup inside the public entry page with progressive steps, then navigate directly to chat; this preserves the minimal navigation model.
- Everything the customer types goes to the server's `/converse` (`src/lib/converse.ts`); money intents come back as slots that seed the app's own payment state machine, information comes back as cards drawn by `src/components/cards` (contract: `docs/app-v2-contract.md`, types: `src/lib/cards.ts`). Local parsing is the offline fallback only, with one exception for speed: the fixed menu lines "Send money", "Pay a bill" and "All money services" show their known first question at once (`instantPrompt` in `src/lib/chat-intents.ts`) while the same line is still sent to `/converse` in the background — the server keeps the whole conversation, and when its answer is materially different (`sameAsInstant`) the local question is removed and the server's answer shown instead. Everything still goes to `/converse`; a frozen or not-yet-opened account always waits for the server's answer. The phone's own "payment problem" reply (`isPaymentProblem`) is likewise offline-only: online, a complaint goes to `/converse`, and is never turned into a new payment. One local exception: "that's the wrong number" typed while a payment review is on screen and no payment is pending (`isWrongNumberAtReview`) is read as "Change number", because nothing has been paid yet.
- Collect transfer and bill details through the shared conversational payment state machine and chat composer, never payment-entry sheets (card and savings amounts may use the card's own amount sheet, always followed by a server quote and approval); preserve the existing complete-message parser and keep previews distinct from verified transactions. Non-payment account views remain shared sheets.
- Keep conversational payment drafts scoped to the signed-in account in memory, never persist private approval inputs; the saved transcript holds plain conversation only (no cards, money answers or full account numbers — see `src/lib/chat-store.ts`); use shared sheet history for non-payment views and cancellable reply work to preserve mobile navigation and focus.
- Keep prepared-payment search and draft reuse in the shared workspace; reuse only editable details, never approval or provider execution identifiers. Unsubmitted breakdowns have no download or share actions.
- Extract natural payment details through the shared request parser before prompting, using the active account phone for self-purchases; never infer a network or confuse recipient/plan numbers with money.
- `/` is the branded splash that routes to `/auth` or `/chat`; sign-out and entry links point at `/auth`, never back to the splash.
- Sign-out keeps the saved chat on the phone and remembers the last account (`src/lib/remembered-account.ts`: phone + first name only) so `/auth` can greet them; it still clears the app-lock setting and pending payment work. Phone, PIN, OTP and date-of-birth inputs come from `src/components/auth-fields.tsx` (phone is the 10 digits after +234).
- Snap and photo picks use the phone's own camera app and photo picker in the native app (`src/lib/native-camera.ts`, @capacitor/camera); the in-page `NellaCamera` is the browser fallback only. Hardware back closes the newest layer first (`src/lib/back-stack.ts`, `useBackHandler`); every new sheet, dialog or step must register with it.
- After a transfer or bill succeeds, the receipt card shows the same PNG receipt WhatsApp sends (`GET /api/mobile/v1/receipt/image`, `src/components/chat/receipt-image.tsx`) and shares it through the native share sheet (`src/lib/native-share.ts`).

## Onboarding, KYC, media and theme

- Gate splash, login, app lock and chat on the server session; an expired session returns to /auth from any screen (`nella-unauthorized`). KYC status comes from the server (`me()`), never from the device.
- Store only validated pre-account profile setup drafts and account-scoped KYC step checkpoints; never persist setup confirmation PINs or acknowledgments.
- Photo payments (Snap) and voice are on (`src/lib/features.ts`, app v2). Photos go to `/converse/snap` and audio to `/converse/voice`; the server reads them and keeps neither (`docs/data-safety-v2.md`). A voice transcript or a snapped photo only ever becomes an editable draft or a payment review — never a sent message or payment on its own. The composer (`src/components/composer/`) owns the recording lifecycle: cancel pending microphone requests and active recordings on background/unmount. Turning either feature off again means removing the permissions, store copy and data-safety answers together.
- Attach breakdown edits only to the latest active review and route them through the conversational state machine; reuse prepared details with a fresh review, never approval state.
- Theme (light/dark/phone setting) lives in the shared theme module, applied by a head boot script plus root sync; colors switch only through the .dark tokens so every screen follows it.
- Keep profile expansion gestures on a fixed handle with pointer capture and independent content scrolling; canceled gestures must never activate actions.

## Store release

- `bundle id` / `application id` is `creative.lantid.nella` on both platforms; never change it after the first store submission.
- The release checklist — store accounts, certificates, CI secrets, listing metadata and submission steps — lives in `docs/store-release.md`. Keep it accurate as the native projects change.
- The app must build offline of Lovable: no runtime dependency on `*.lovable.app`, the Lovable preview proxy, or any `/__l5e/...` path.
- `store.config.json` is the single source for the public site URL, support address, copyright line, marketing version and the paths of the policy pages. The Fastfile refuses to release while the URLs are still the `.example` placeholder. The site is `usenella.com` and owns the canonical legal documents; the in-app `/privacy`, `/terms` and `/support` pages describe this build and link out to them rather than restating them.
- Store copy lives in `fastlane/metadata/` and screenshots in `fastlane/screenshots/` (Apple) and `fastlane/metadata/android/*/images/` (Play). Edit the files and re-run `npm run screenshots`; never retype copy in the store consoles, or the two drift apart.
- Screenshots are captured from the running app by `scripts/capture-store-screenshots.mjs` at each store's exact resolution. Never add a composited mock-up, and re-capture whenever the UI changes.
