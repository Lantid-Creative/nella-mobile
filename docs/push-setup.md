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

## 3. What the server sends (push audit, 22 Dec 2026)

Server: `nella/src/lib/notify.ts` (text + lock-screen rule), `push-style.ts`
(channel/sound/interruption per category), `push.ts` (FCM), `apns.ts` (Apple).

| Category | Kinds | Android channel (importance) | FCM priority | iOS sound / interruption-level / thread-id |
| --- | --- | --- | --- | --- |
| money | credits, payouts, card | `nella_money` (4, high) | HIGH | default / active / nella-money |
| security | new sign-in, PIN changed | `nella_security` (4, high) | HIGH | default / active* / nella-security |
| updates | payment requests, reminders, support | `nella_updates` (3, default) | NORMAL | default / active / nella-updates |
| insights | morning insight | `nella_insights` (2, low, silent) | NORMAL | none / passive / nella-insights |

\* `time-sensitive` once the app ships the Time Sensitive Notifications
capability (flip `IOS_TIME_SENSITIVE` in push-style.ts after that build).

- The app creates the four channels before it registers (`src/lib/notification-route.ts`).
  Channel ids are permanent: Android never lets an app change a channel's
  sound or importance after it was created. The manifest default
  (`nella_updates`) catches a push that names a channel not yet created.
- Every Android message also sets: `icon` `ic_stat_nella` (white-on-transparent),
  `color` #2168F2, `sound: default` (not insights), `notification_priority`,
  `visibility` (PUBLIC when redacted, PRIVATE when it carries amounts or
  names), `tag` (per transaction/request reference, so "with the bank" →
  "sent" replaces instead of stacking) and a `ttl`. No `click_action`: the
  Capacitor plugin opens the app and hands `data` to the tap listener.
- iPhone: `apns-collapse-id` = the same tag, `apns-priority` 10 (5 for
  insights), `apns-expiration`. No badge (Nella does not badge the icon) and
  no mutable-content (there is no notification service extension), so the
  server redacts before sending.
- Data: `{ inboxId, route:'/chat', kind, open:'chat'|'security' }`. A tap
  opens the chat (the inbox poll brings that push's receipt/request/card in as
  the newest message); `open:'security'` opens Settings → Security, after
  the app lock if it is on.
- **Lock screen:** with "Show amounts and names in alerts" off (the default)
  the title and body carry no amount, balance, account number or person's or
  merchant's name — notify.ts swaps any text that still holds a figure for a
  generic line, per kind. With it on, other people's account numbers are
  still masked (••••1234). Never PAN, CVV or PINs.
- Only devices with a live session get pushes; sign-out (one device or
  everywhere) deletes that device's tokens on the server as well. Tokens FCM
  answers `UNREGISTERED` (or Apple 410 / BadDeviceToken on both hosts) for are
  deleted. `INVALID_ARGUMENT` is NOT treated as a dead token (it also means
  a bad message).

## On the phone

- Permission: never cold at launch. Nella's own pre-prompt waits for a calm
  moment in the chat (no sheet/lock open, nobody typing, 6 s in), and "Not
  now" is offered once more a week later. Settings → Alerts shows whether the
  phone allows notifications, with "Turn on notifications" (system dialog) or
  "Open phone settings" once the system said no.
- In the foreground: no system banner (iOS plays the push's sound only), a
  haptic, and the chat's toast — or a banner on any other screen.
- Opening Nella clears its notifications from the tray / Notification Centre.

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
   pre-prompt appears a few seconds into the chat → "Yes, keep me posted" →
   Android's dialog.
2. Server DB: a row for the phone in the push-token table.
3. Send yourself ₦100 from another bank → a "Money received" push on the
   `nella_money` channel (sound, heads-up, white Nella icon tinted blue, no
   amount or sender on the lock screen); tap → app opens on chat and the
   receipt is the newest message.
4. Sign in on a second phone → the first phone gets "New sign-in to Nella" on
   the Security alerts channel; tap → (unlock) → Settings → Security.
5. Sign out → `POST /devices/push/remove` (and the server drops the
   device's tokens with the session) → no more pushes for that phone.

## 6. Nella's alert sound and the money-in channel (31 Dec 2026)

- Money in plays Nella's own chime: `nella_alert.wav` (three soft notes,
  1.2 s), made by `node scripts/make-alert-sound.mjs`, which writes it to
  `android/app/src/main/res/raw/` and `ios/App/App/` (in the App target's
  Copy Bundle Resources). Re-run the script to change it; keep the file name.
- Android: the app creates the `nella_money_in` channel ("Money in",
  importance high, that sound). The server sends money-in pushes there with
  `android.notification.sound = "nella_alert"`. A channel's sound is fixed
  when it is first created, so a new sound needs a new channel id.
- iPhone: the server sends `aps.sound = "nella_alert.wav"`. A build without
  the file plays the default sound.
- Server switches: `PUSH_NELLA_SOUND=off` (old channel and default sound),
  `PUSH_CREDIT_DETAILS=off` (money in without amount and sender unless the
  customer switched "show amounts" on).
- Why a phone has no token: the app reports its push set-up steps to
  `app_perf_events` (kind `push`, action `registered`, `denied`,
  `no_calm_moment`, `prompt_not_now`, `prompt_used_up`, `registration_error`,
  `post_failed`, `unavailable`, `init_failed`).
