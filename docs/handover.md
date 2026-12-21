# Nella handover — what you need to keep shipping

Written 9 December 2026, after the Android app went live. Everything here is a
pointer to where a thing lives, not the secret itself. Keep the secrets in a
password manager, not in a repo and not in a chat.

If this conversation ever disappears, start at **§1**, then work down.

---

## 1. The five-minute version

| If you lose… | You still recover because… |
| --- | --- |
| This chat | This document + `docs/store-release.md` + `README` in each repo |
| The Mac | The two GitHub repos are the source of truth; the server holds the database and server env |
| The Android upload key | Play App Signing is enrolled — request an **upload key reset** in Play Console |
| The App Store Connect key | The Account Holder creates a new API key in ASC |
| The server | Rebuild it from the private ops vault: database backups, repo, env files (§3.5) |

What is **not** recoverable: the Play/Apple account itself (only the account
owner can recover it), the domain registration, and the VFD partnership
credentials.

---

## 2. What runs where

| Piece | Where | Source of truth |
| --- | --- | --- |
| **Nella web + WhatsApp backend** | production server behind `usenella.com` | repo `Lantid-Creative/nella`, branch `main` |
| **Nella dev backend** | dev server behind `dev.usenella.com` | same repo, branch `dev` |
| **Mobile app (this repo)** | Play Store app `creative.lantid.nella`; build produced from `nella-mobile` | repo `Lantid-Creative/nella-mobile`, branch `main` |
| **Databases, backups, server services** | see the private ops vault | — |

Public endpoints the app talks to: `https://usenella.com/api/mobile/v1/*`
(CORS allowlist in `src/lib/mobile-cors.ts` in the backend repo).

Hosts, IP addresses, ports, file paths, SSH keys and where each secret is kept
are deliberately **not** in this repository: they live in the **private ops
vault** (the password manager the owner keeps). This repo is public.

---

## 3. Accounts, access and keys

### 3.1 GitHub
- Org **`Lantid-Creative`** — owner access needed. Repos: `nella` (private), `nella-mobile`.
- Read-only **deploy keys** exist per repo for the build server; which key is
  where is recorded in the private ops vault.
- **Lovable** is connected to `nella-mobile`'s main branch. Commits it makes land in git; they do **not** ship to the store until a new build is uploaded (§5).

### 3.2 Google Play
- Developer account: **Lantid Creative LTD** (organisation).
- Package `creative.lantid.nella`.
- **Play App Signing is enrolled** (first release published 7 Dec 2026). Google holds the app signing key; the file the owner keeps is only the **upload key**.
- **Service account for API uploads: does not exist yet.** Create it in Play Console → Setup → API access → create/link a Google Cloud service account, grant **Release manager**, download the JSON. That JSON is the `PLAY_SERVICE_ACCOUNT_JSON` secret below.

### 3.3 Apple
- Team **`B9SBM56TX4`**; App Store Connect app id `6836022324`; bundle id `creative.lantid.nella`.
- **App Store Connect API key** id `4STQXVTD84` (App Manager). The `.p8` and its issuer id are in the private ops vault and in GitHub secrets. Any Account Holder/Admin can create a replacement.
- iOS is **not submitted** yet. Outstanding: a build (needs macOS + Xcode, or Codemagic), and the **App Privacy** label in ASC (console-only, not settable via API).

### 3.4 Android upload key (back this up)
- A PKCS12 keystore, alias `nella`. The file and its passwords: see the private ops vault.
- **If lost**: Play Console → App integrity → *Request upload key reset*. Recoverable, but only because Play App Signing is on.

### 3.5 Servers and their environment files
Server access, services, backups and every environment file holding the real
secrets (VFD, WhatsApp/Meta, database, session secret) are documented in the
private ops vault, with an encrypted copy kept off the server.

### 3.6 Other accounts that matter
- **Domain/DNS** for `usenella.com` (registrar login).
- **VFD partner portal** — the licensed partner; if the API keys are lost, only VFD can reissue them.
- **Meta / WhatsApp Business** — used by the WhatsApp product, not the store app.

---

## 4. GitHub Actions secrets (names only)

`nella-mobile` → Settings → Secrets and variables → Actions:

| Secret | What it is |
| --- | --- |
| `ANDROID_KEYSTORE_BASE64` | base64 of the upload keystore (`.p12`) |
| `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS` (`nella`), `ANDROID_KEY_PASSWORD` | upload key |
| `APP_STORE_CONNECT_KEY_ID` (`4STQXVTD84`), `APP_STORE_CONNECT_ISSUER_ID`, `APP_STORE_CONNECT_KEY_CONTENT` | the `.p8` contents |
| `PLAY_SERVICE_ACCOUNT_JSON` | the Play service account (§3.2) |
| var `APPLE_TEAM_ID` | `B9SBM56TX4` |

`nella` → the deploy secrets for the server (names in that repo's workflows).

CI is currently **blocked by GitHub billing** on the org; until that is fixed,
builds and deploys are done by hand (§5).

---

## 5. How to ship

### 5.1 Backend to production
1. Merge `dev` → `main` in `nella` (or commit straight to `main`).
2. Push. The deploy workflow resets the server checkout to `main`, installs, builds, runs `scripts/migrate.sh`, runs `scripts/schema-drift.mjs`, reloads systemd drop-ins, restarts `nella`, then health-checks.
3. **If CI is down**, do the same steps by hand over SSH — the exact commands are in `.github/workflows/deploy.yml` (and the dev equivalent in `dev-check.yml`). Always `git fetch` first; a stale ref silently deploys old code.

### 5.2 Mobile app to Play
Full detail in `docs/store-release.md`. Short form:
1. Changes land on `nella-mobile` `main` (Lovable or you).
2. **Bump `versionCode`** in `android/version.properties` — it must always increase (Live: **3**; the build refuses anything ≤ 3). Add the release notes to `fastlane/metadata/android/en-US/changelogs/`.
3. Build the AAB: `npm run build:app` → `cap sync android` → `./gradlew bundleRelease`. A build server with JDK 21 + SDK 36 and the keystore is described in the private ops vault; the steps are in `docs/store-release.md` → *Building the AAB without CI*.
4. Play Console → Production → Create new release → upload the `.aab`, release notes, roll out.
5. Review (hours to a few days for updates), then users update.

### 5.3 iOS
`fastlane ios release` needs macOS + Xcode; the Mac currently has Command Line
Tools only. Either install Xcode (≈10 GB) or use Codemagic with the ASC key.
Then, in App Store Connect: set **App Privacy**, confirm the review details, and
submit.

### 5.4 Store copy and screenshots
Both live in `nella-mobile`:
- `fastlane/metadata/ios/en-US/*` and `fastlane/screenshots/en-US/*`
- `fastlane/metadata/android/en-US/*` and `fastlane/metadata/android/en-US/images/*`
- `store.config.json` — site URL, support email, copyright, app version
- Regenerate screenshots with `npm run screenshots`; never retype copy in the consoles.

---

## 6. Rules that must not be broken

- **Bundle id `creative.lantid.nella`** — immutable on both stores.
- **`versionCode` only goes up.** Never reuse one, even after a rejection.
- **An applied migration is immutable.** New columns go in a new numbered file; the deploy runs `scripts/schema-drift.mjs` and refuses to restart on drift.
- **Never hand-edit generated Capacitor projects** (`ios/`, `android/` plumbing) — edit `capacitor.config.ts` and `cap sync`.
- **Never commit `dist/`, `node_modules/`, `.env*`, or the keystore.**
- Money paths are server-owned: the app quotes and displays, the backend prices and executes.

---

## 7. Things to do now (security and continuity)

1. **Rotate any credential that was ever pasted into a chat** (server passwords included), and keep server access key-only.
2. **Keep every key, password and env file in the private ops vault**, with an encrypted offline copy of the upload keystore and the `.p8`.
3. **Create the Play service account** (§3.2) and store it in the vault — without it, automated uploads are impossible.
4. **Fix GitHub Actions billing** (org → Billing & plans) — until then there is no CI gate and no automated release.
5. **Take the App Privacy / iOS decision** — iOS is the only store with nothing submitted.

---

## 8. Where the detail already lives

- `docs/store-release.md` — store submission runbook, App Privacy and Data safety answers, review notes, screenshot inventory, manual AAB build.
- `docs/whatsapp-to-app-coverage.md` — what the app does vs what stays on WhatsApp.
- `nella` repo `AGENTS.md` — backend invariants, money rules, deploy ritual, migration policy (long, but it is the backend's memory).
- `nella` repo `.github/workflows/*.yml` — the authoritative deploy steps.
