# Store privacy answers that change with app 1.1 (versionCode 5)

App 1.1 turns photo payments ("Snap to pay") and voice back on, adds push
notifications, sign-up in the app and the home-screen widget. The Play **Data
safety** form, Play **App content** permission declarations and the App Store
**App Privacy** label must be updated **in the same release** — the stores
compare them against the build (`AndroidManifest.xml`, `Info.plist`,
`PrivacyInfo.xcprivacy`), and the privacy policy at
`https://usenella.com/privacy-policy` must say the same.

Only the rows that change are listed; everything else in
`docs/store-release.md` §2b stays as it is.

## What the build does (the facts behind the answers)

| Feature                             | Data                                                                      | Where it goes                                                                                                                                                  | Kept?                                                                                                                               |
| ----------------------------------- | ------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Talk to Nella (voice)               | Microphone recording, only while the customer holds the mic               | `POST /api/mobile/v1/converse/voice` → transcribed by Nella's AI provider acting for Nella (AWS Bedrock or OpenAI, `nella/src/lib/nova.ts`) → `{ transcript }` | **Processed, not stored.** The audio is not written to disk or the database; the transcript becomes an ordinary chat message.       |
| Snap to pay (camera / photo picker) | One photo of a bill, receipt or account details                           | `POST /api/mobile/v1/converse/snap` → read by the same AI provider → `{ text, found }`                                                                         | **Processed, not stored.** The image is not kept; the customer reviews the filled-in payment before any quote.                      |
| Push notifications                  | FCM registration token                                                    | `POST /devices/push` → stored against the account                                                                                                              | Until sign-out (`/devices/push/remove`) or FCM reports it dead                                                                      |
| Sign-up in the app                  | Phone, NIN, BVN, date of birth, home address, PIN, optional referral code | `POST /signup/*` → VFD Microfinance Bank and identity-verification providers                                                                                   | Yes — the same KYC records the WhatsApp sign-up already keeps. PIN stored only as a hash server-side; nothing is kept on the phone. |
| Tier upgrade (28 Dec 2026)          | Proof-of-address photo (required), ID photo (optional), home address      | `POST /api/mobile/v1/upgrade/*` → stored with the customer's KYC records for compliance review (`kyc-docs`)                                                   | **Yes — stored**, as KYC records the law requires Nella to keep. Nothing is kept on the phone.                                      |
| Widget                              | Nothing                                                                   | —                                                                                                                                                              | Shows no balance or account data                                                                                                    |
| Biometric approval                  | Nothing leaves the phone except an HMAC proof                             | `/security/biometric/*`                                                                                                                                        | Fingerprint/face data never leaves the OS                                                                                           |

The server engineer must confirm before release that `/converse/voice` and
`/converse/snap` do not log or persist the raw bytes (no S3 upload, no request
body logging, no event payload with the image/audio). If that ever changes,
these answers change too.

## Google Play — Data safety form (changes)

| Data type (Play's names)                       | Collected                                 | Shared                                                                                                        | Processed ephemerally | Required / optional                    | Purposes                                         |
| ---------------------------------------------- | ----------------------------------------- | ------------------------------------------------------------------------------------------------------------- | --------------------- | -------------------------------------- | ------------------------------------------------ |
| **Audio → Voice or sound recordings**          | **Yes** (new)                             | No — the AI provider is a service provider processing on Nella's behalf, which Play does not count as sharing | **Yes**               | Optional (customer can type)           | App functionality                                |
| **Photos and videos → Photos**                 | **Yes** (new)                             | No (service provider, as above)                                                                               | **Yes**               | Optional (customer can type)           | App functionality                                |
| **Photos and videos → Photos** (tier upgrade)  | **Yes** (new — 28 Dec 2026)               | Yes (bank / KYC, if the bank asks for them)                                                                   | No — stored           | Optional (only to raise the limit)     | Account management, fraud prevention, compliance |
| **Personal info → Address**                    | **Yes** (new — sign-up)                   | Yes (bank / KYC)                                                                                              | No                    | Required to open an account in the app | Account management, fraud prevention, compliance |
| **Personal info → Other info** (date of birth) | **Yes** (new — sign-up)                   | Yes (bank / KYC)                                                                                              | No                    | Required                               | Account management, fraud prevention, compliance |
| Device or other IDs                            | Yes (unchanged) — now also the push token | No                                                                                                            | No                    | Optional (push)                        | App functionality (alerts)                       |

Unchanged and still true: encrypted in transit; no data sold; no advertising
or analytics; account deletion at `https://usenella.com/account-deletion`.

### Play App content → permissions

| Declaration                 | Old answer                      | New answer                                                                                                                                                                                                                                                      |
| --------------------------- | ------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Photo and video permissions | Not requested                   | Camera is requested **only when the customer taps Snap to pay**, to photograph a bill or receipt to pay. The in-app camera uses the WebView camera (getUserMedia); no `READ_MEDIA_*` permission is requested — a gallery photo comes through the system picker. |
| Microphone permissions      | Not requested                   | `RECORD_AUDIO` is requested **only when the customer holds the mic** to talk to Nella.                                                                                                                                                                          |
| Notifications               | —                               | `POST_NOTIFICATIONS` (Android 13+), asked once after an in-app explanation.                                                                                                                                                                                     |
| Financial features          | Money transfer + digital wallet | Add **virtual card** and **savings** if the form lists them, still operated with VFD Microfinance Bank.                                                                                                                                                         |

## Apple — App Privacy label (changes)

Apple counts data as "collected" only if it is stored longer than needed to
answer the request in real time. Voice and Snap-to-pay photos are processed in
real time and not stored, so **Audio Data is _not_ added** to the label. The
tier-upgrade documents ARE stored (28 Dec 2026), so **Photos or Videos** is
added. Add:

| Data type                      | Collected | Linked | Tracking | Purpose           |
| ------------------------------ | --------- | ------ | -------- | ----------------- |
| **Physical Address** (sign-up) | Yes       | Yes    | No       | App Functionality |
| **Photos or Videos** (tier-upgrade documents) | Yes | Yes | No | App Functionality |

Already declared and still covering the rest: Name, Phone Number, User ID,
Financial Info, Sensitive Info (BVN/NIN — date of birth goes with it), Device
ID. `PrivacyInfo.xcprivacy` was updated to match.

### iOS permission strings (Info.plist)

- `NSFaceIDUsageDescription` — "Approve payments and unlock Nella with Face ID"
- `NSCameraUsageDescription` — snap a bill/receipt/account details (read, not stored), or photograph a document to raise your limit (kept for compliance)
- `NSPhotoLibraryUsageDescription` — the same two uses from the photo library
- `NSMicrophoneUsageDescription` — hold the mic to talk to Nella; turned into text, not stored

## Privacy policy

The policy at usenella.com must, in the same release, mention: voice and photo
requests are processed to understand the request and not stored; push tokens
are kept to send account alerts; the address and date of birth collected when
opening an account in the app; documents uploaded to raise an account limit
are kept with the customer's KYC records.
