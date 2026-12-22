# Push notifications — what the team must set up

The app side is done (`src/lib/push.ts`, `@capacitor/push-notifications`).
Pushes only start flowing after the steps below; until then the app simply
never registers (no crash, no prompt).

How it fits together: the server writes every proactive message to the inbox
and calls FCM HTTP v1 (`nella/src/lib/notify.ts`) with the device tokens the
app posted to `POST /api/mobile/v1/devices/push`. A tap opens `/chat`, and the
app fires `nella-push-open` so the chat re-polls `GET /inbox`; a push that
arrives while the app is open fires `nella-push-received` (in-app toast).

## Status (22 Dec 2026)

- Firebase project **Nella** (`nella-app-lantid`) exists, with the Android app
  and the iOS app registered as `creative.lantid.nella`. Analytics is off.
- `android/app/google-services.json` and `ios/App/App/GoogleService-Info.plist`
  are **committed**: the repository is private and both files are identifier
  bundles, not secrets (Google: Firebase config keys are safe to ship in apps).
  So step 1 below is done; an Android release build picks push up as is.
- Server: service account `nella-fcm@nella-app-lantid.iam.gserviceaccount.com`
  holds only `roles/firebasecloudmessaging.admin`; its key is in
  `FCM_SERVICE_ACCOUNT_JSON` in `/etc/nella.env` and `/etc/nella-dev.env`, and
  both services mint FCM tokens with it. So step 2 is done; no key file is
  kept anywhere else.
- iOS: the app side is done (entitlement, `IOS_PUSH_READY` on) and the
  server sends iPhone pushes straight to Apple — see section 4. The one
  thing left is the APNs key on the server (no Mac needed).

## 1. Firebase project (once)

1. <https://console.firebase.google.com> → **Add project** → name it `Nella`
   (Google Analytics: **off** — the app ships no analytics, and the store
   privacy answers say so).
2. **Project settings → General → Your apps → Add app → Android**
   - Package name: `creative.lantid.nella` (must match exactly)
   - Nickname: `Nella Android`
   - SHA-1: not needed for FCM.
3. Download **`google-services.json`** and put it at
   `android/app/google-services.json`.
   - `android/app/build.gradle` applies the Google Services plugin only when
     that file exists, and sets the resource `nella_push_configured` from its
     presence. The app asks the native `NellaShell.pushStatus()` before
     registering, so a build without the file never crashes.
   - The file holds no secret (it is an identifier bundle) and is committed
     (the repository is private; see Status above).
4. Rebuild: `npm run cap:sync && cd android && ./gradlew bundleRelease`.

## 2. Server credentials (once)

1. Google Cloud console for the same project → **IAM & Admin → Service
   accounts → Create service account** `nella-fcm`.
2. Grant it the role **Firebase Cloud Messaging API Admin**
   (`roles/firebasecloudmessaging.admin`). Nothing else.
3. **Keys → Add key → JSON** → download.
4. Make sure **Firebase Cloud Messaging API (V1)** is enabled
   (APIs & Services → Library).
5. On the VPS set the whole JSON as one line in the env of both prod and dev:
   `FCM_SERVICE_ACCOUNT_JSON='{"type":"service_account",...}'` in
   `/opt/nella/.env` (and `/opt/nella-dev/.env`), then restart. Without it the
   server logs one WARN event and skips the push (inbox still works).
6. Delete the downloaded key file from your laptop.

## 3. What the server sends

- Android channel: `android.notification.channel_id` =
  `nella_money` (high importance: credits, debits, card spends, payout
  results) or `nella_updates` (default: reminders, insights, support
  replies). The app creates both channels on first run; FCM falls back to
  `nella_updates` (manifest default) if none is given.
- Icon/colour come from the manifest defaults (`@drawable/ic_stat_nella`,
  brand blue) — the server need not send them.
- Payload: `{ notification:{ title, body }, data:{ inboxId, route:'/chat' } }`.
  Body without amounts unless the customer turned on `showAmounts`. Never PAN,
  CVV, PINs or full account numbers of others.
- Drop tokens FCM answers `UNREGISTERED` / `INVALID_ARGUMENT` for.

## 4. iOS — Apple push, no Firebase SDK

iPhones are not sent through FCM. The app registers with Apple and posts
Apple's own device token (platform `ios`); the server sends those straight to
Apple (`nella/src/lib/apns.ts`), Android tokens to FCM. So the iOS app needs no
Firebase SDK, and `GoogleService-Info.plist` is not used by the build.

Done in the repo:

- `ios/App/App/App.entitlements` with `aps-environment` (Xcode's automatic
  signing switches it to production for TestFlight / App Store and turns on
  the Push capability for the App ID).
- `AppDelegate.swift` forwards the device token to Capacitor.
- `IOS_PUSH_READY = true` in `src/lib/push.ts`.

Once, in a browser (no Mac):

1. developer.apple.com → Certificates, IDs & Profiles → **Keys** → **+** →
   name `Nella push`, tick **Apple Push Notifications service (APNs)** →
   Continue → Register → **Download** the `AuthKey_XXXXXXXXXX.p8` (Apple lets
   you download it only once) and note the **Key ID**. One key serves every
   app of the team.
2. On the VPS, in `/etc/nella.env` (and `/etc/nella-dev.env`):
   `APNS_KEY_P8='-----BEGIN PRIVATE KEY-----\n…\n-----END PRIVATE KEY-----'`
   (one line, `\n` between lines), `APNS_KEY_ID=<Key ID>`,
   `APNS_TEAM_ID=B9SBM56TX4`; restart. Unset → iPhone pushes are skipped and
   one WARN event says so; the inbox still has every message.

App Store / TestFlight builds get production tokens; a development build's
token is retried against Apple's sandbox before it is dropped.

## 5. Check it works

1. Install a build with `google-services.json`, sign in → Nella's own
   pre-prompt appears once → "Yes, keep me posted" → Android's dialog.
2. Server DB: a row for the phone in the push-token table.
3. Send yourself ₦100 from another bank → a "Money in" push on the
   `nella_money` channel; tap → app opens on chat and the message is there.
4. Sign out → `POST /devices/push/remove` → no more pushes for that phone.
