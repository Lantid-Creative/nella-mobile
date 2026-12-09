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
| The Mac | The two GitHub repos are the source of truth; the VPS holds the database and server env |
| The Android upload key | Play App Signing is enrolled — request an **upload key reset** in Play Console |
| The App Store Connect key | The Account Holder creates a new API key in ASC |
| The VPS | Rebuild it, restore the database from `/root/backups`, clone the repo, restore env files (§3.6) |

What is **not** recoverable: the Play/Apple account itself (only the account
owner can recover it), the domain registration, and the VFD partnership
credentials.

---

## 2. What runs where

| Piece | Where | Source of truth |
| --- | --- | --- |
| **Nella web + WhatsApp backend** | VPS `159.198.79.166`, `/opt/nella`, systemd `nella` (port 3006), `usenella.com` | repo `Lantid-Creative/nella`, branch `main` |
| **Nella dev backend** | same VPS, `/opt/nella-dev`, systemd `nella-dev` (port 3007), `dev.usenella.com` | same repo, branch `dev` |
| **Mobile app (this repo)** | Play Store app `creative.lantid.nella`; build produced from `nella-mobile` | repo `Lantid-Creative/nella-mobile`, branch `main` |
| **Database (prod)** | Docker Postgres on the VPS, `127.0.0.1:5433/nella` | backups in `/root/backups` |
| **Database (dev)** | Docker Postgres on the VPS, port 5434 | `nella-dev` |
| **Harrena marketplace / HarrenaPay / Qantid** | same VPS, separate services | separate repos — not covered here |

Public endpoints the app talks to: `https://usenella.com/api/mobile/v1/*`
(CORS allowlist in `src/lib/mobile-cors.ts` in the backend repo).

---

## 3. Accounts, access and keys

### 3.1 GitHub
- Org **`Lantid-Creative`** — owner access needed. Repos: `nella` (private), `nella-mobile`.
- Personal **`Damilola-Yinusa`** — the `gh` CLI on the Mac is authenticated as this user.
- **Deploy keys** (read-only, per repo):
  - `nella` → public key `nella-ci-20261123`; private half `~/.ssh/nella_ci_deploy`
  - `nella-mobile` → public key `nella-mobile-ci-20261123`; private half `~/.ssh/nella_mobile_ci_deploy`
  - Both private keys are also installed **on the VPS** (`/root/.ssh/nella_deploy`, `/root/.ssh/nella_mobile_deploy`) with host aliases `github-nella` / `github-nella-mobile` in `/root/.ssh/config`.
- **Lovable** is connected to `nella-mobile`'s main branch. Commits it makes land in git; they do **not** ship to the store until a new build is uploaded (§5).

### 3.2 Google Play
- Developer account: **Lantid Creative LTD** (organisation), account id `6116917885317373199`.
- App: `4975959678431871519`, package `creative.lantid.nella`.
- **Play App Signing is enrolled** (first release published 7 Dec 2026). Google holds the app signing key; the file on the Mac is only the **upload key**.
- **Service account for API uploads: does not exist yet.** Create it in Play Console → Setup → API access → create/link a Google Cloud service account, grant **Release manager**, download the JSON. That JSON is the `PLAY_SERVICE_ACCOUNT_JSON` secret below.

### 3.3 Apple
- Team **`B9SBM56TX4`**; app id `6836022324` ("Nella by Harrena"); bundle id `creative.lantid.nella`.
- **App Store Connect API key**: `~/.nella-keys/AuthKey_4STQXVTD84.p8`, key id `4STQXVTD84`, issuer `58a2327d-7a25-4d4d-bbd4-687094d128c1`. Any Account Holder/Admin can create a replacement.
- iOS is **not submitted** yet. Outstanding: a build (needs macOS + Xcode, or Codemagic), and the **App Privacy** label in ASC (console-only, not settable via API).

### 3.4 Android upload key (back this up today)
- `~/.nella-keys/nella-upload.p12` — PKCS12, alias `nella`.
- Passwords: `~/.nella-keys/passwords.txt` (plaintext — move to a password manager).
- **If lost**: Play Console → App integrity → *Request upload key reset*. Recoverable, but only because Play App Signing is on.

### 3.5 VPS
- Host `159.198.79.166` (Namecheap VPS). **SSH is key-only** now.
- Login: `~/.ssh/nella_deploy` (also in `~/.ssh/config` as host `nella-vps`).
- fail2ban is active; too many failed attempts ban the IP for a while.
- Services: `nella` (prod), `nella-dev`, `harrena-web`, `harrena-reverb`, `harrenapay-*` (Docker), `qantid`.
- Backups: `/root/backups` (Nella), `/root/backups-harrenapay`. Cron entries in `/etc/cron.d/nella*`.

### 3.6 Server environment files (the real secrets)
Not in any repo. On the VPS, root-readable:

| File | Holds |
| --- | --- |
| `/opt/nella-backend/.env.ai` | VFD API base (`api-apps.vfdbank.systems`), VFD consumer keys, WhatsApp/Meta tokens, AWS, webhook secrets |
| `/etc/nella-dev.env` | dev equivalents (`api-devapps.vfdbank.systems`) |
| `systemd` unit `nella` | `DATABASE_URL`, `SESSION_SECRET`, `WHATSAPP_*`, `VBAAS_SB_*` |
| `systemd` drop-ins | `deploy/nella-*.conf` copied from the repo |

Copy these into a password manager (password + a note of the file path), and keep
an encrypted backup off the VPS.

### 3.7 Other accounts that matter
- **Domain/DNS** for `usenella.com` (registrar login) — SSL is Let's Encrypt via certbot on the VPS.
- **VFD partner portal** — the licensed partner; if the API keys are lost, only VFD can reissue them.
- **Meta / WhatsApp Business** — app id `1688854645680377`, WABA `3685089424984485`, phone number id `1341822775686204`. Used by the WhatsApp product, not the store app.

---

## 4. GitHub Actions secrets (names only)

`nella-mobile` → Settings → Secrets and variables → Actions:

| Secret | What it is |
| --- | --- |
| `ANDROID_KEYSTORE_BASE` | base64 of `nella-upload.p12` |
| `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS` (`nella`), `ANDROID_KEY_PASSWORD` | upload key |
| `APP_STORE_CONNECT_KEY_ID` (`4STQXVTD84`), `APP_STORE_CONNECT_ISSUER_ID`, `APP_STORE_CONNECT_KEY_CONTENT` | the `.p8` contents |
| `PLAY_SERVICE_ACCOUNT_JSON` | the Play service account (§3.2) |
| var `APPLE_TEAM_ID` | `B9SBM56TX4` |

`nella` → `VPS_HOST`, `VPS_USER`, `VPS_SSH_KEY` (a key authorised on the VPS).

CI is currently **blocked by GitHub billing** on the org; until that is fixed,
builds and deploys are done by hand (§5).

---

## 5. How to ship

### 5.1 Backend to production
1. Merge `dev` → `main` in `nella` (or commit straight to `main`).
2. Push. The `Deploy to VPS` workflow resets `/opt/nella` to `main`, installs, builds, runs `scripts/migrate.sh`, runs `scripts/schema-drift.mjs`, reloads systemd drop-ins, restarts `nella`, then health-checks.
3. **If CI is down**, do the same steps by hand over SSH — the exact commands are in `.github/workflows/deploy.yml` (and the dev equivalent in `dev-check.yml`). Always `git fetch` first; a stale ref silently deploys old code.

### 5.2 Mobile app to Play
Full detail in `docs/store-release.md`. Short form:
1. Changes land on `nella-mobile` `main` (Lovable or you).
2. **Bump `versionCode`** — it must always increase. Live: **3**.
3. Build the AAB: `npm run build:app` → `cap sync android` → `./gradlew bundleRelease`. The VPS has the toolchain (JDK 21, SDK 36) and the keystore; see `docs/store-release.md` → *Building the AAB without CI*.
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

1. **Rotate the VPS root password** — it was shared in plain text in this chat. SSH is key-only, but rotate it anyway and keep the key safe.
2. **Move `~/.nella-keys/passwords.txt`** into a password manager, and store the `.p12` + `.p8` in an encrypted vault/offline copy.
3. **Create the Play service account** (§3.2) and put it in the password manager — without it, automated uploads are impossible.
4. **Fix GitHub Actions billing** (org → Billing & plans) — until then there is no CI gate and no automated release.
5. **Copy the server env files** (§3.6) into the password manager.
6. **Take the App Privacy / iOS decision** — iOS is the only store with nothing submitted.

---

## 8. Where the detail already lives

- `docs/store-release.md` — store submission runbook, App Privacy and Data safety answers, review notes, screenshot inventory, manual AAB build.
- `docs/whatsapp-to-app-coverage.md` — what the app does vs what stays on WhatsApp.
- `nella` repo `AGENTS.md` — backend invariants, money rules, deploy ritual, migration policy (long, but it is the backend's memory).
- `nella` repo `.github/workflows/*.yml` — the authoritative deploy steps.
