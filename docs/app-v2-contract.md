# Nella app v2 — server ↔ app contract (Dec 2026)

Source of truth for the conversational app build (strategy doc: "Nella app:
conversational banking strategy"). Server and app are built against this file.
The TypeScript card types live in `nella-mobile/src/lib/cards.ts` and are
mirrored (copied, not imported) in `nella/src/lib/app-cards.ts`.

## Common rules

- Base: `/api/mobile/v1`. Auth: `Authorization: Bearer <access>` +
  `x-nella-device` (see `src/lib/mobile-http.ts` `requireSession`).
- Errors: HTTP 4xx/5xx with `{ error:{ code, message } }` (`fail()` in mobile-http.ts; the app's `ApiError` reads it); business
  outcomes that are not transport errors: HTTP 200 `{ ok:false, code?, message }`.
- Money never moves without an **approval** against a server **quote**
  (`reference`, 3-minute TTL). The AI only proposes.
- Mobile pending state never lives in the WhatsApp onboarding slots. New state
  goes in `pending_actions` (one row per phone + channel + kind) — see
  migration 125.
- Never put full PAN/CVV, full account numbers of others, or PINs in logs,
  events or push payloads.

## Approval (replaces bare `pin` everywhere money moves or secrets show)

Body field `approval`:

```ts
type Approval =
  | { pin: string }                                   // 4 digits
  | { biometric: { keyId: string; challenge: string; proof: string } };
```

Legacy top-level `pin` is still accepted by existing endpoints.

Biometric = whatever the phone offers (fingerprint, face, iris) through the OS
prompt (`@aparajita/capacitor-biometric-auth`); the app falls back to PIN.

- `POST /security/biometric/enroll` `{ pin }` → `{ ok, keyId, secret }`
  (secret = 32 random bytes base64url; server stores only sha256(secret);
  max 3 active keys per phone; one per device id).
- App stores `secret` in secure storage, released only after a successful
  OS biometric prompt.
- `POST /security/biometric/challenge` → `{ challenge, expiresAt }`
  (single use, 90 s).
- proof = base64url(HMAC-SHA256(secret, `${challenge}|${purpose}|${reference}`))
  where purpose ∈ `transfer|bill|card_issue|card_fund|card_withdraw|card_reveal|card_terminate|savings|request_pay`.
- `POST /security/biometric/revoke` `{ keyId? }` (none = all for this device).
- Limits: biometric may approve a money movement when total (amount + fee)
  ≤ `BIOMETRIC_TX_LIMIT` (default ₦5,000, setting `biometric_tx_limit_kobo`)
  and the day's biometric total ≤ ₦20,000 (`biometric_daily_limit_kobo`);
  above → `{ ok:false, code:'pin_required' }`. Card reveal: biometric always OK.
  `card_terminate`: PIN only.
- All keys for a phone are revoked on PIN change/reset, account move, freeze.
- Server helper: `src/lib/approval.ts`
  `verifyApproval(phone, deviceId, approval, { purpose, reference, amountKobo }) → { ok:true, method:'pin'|'biometric' } | { ok:false, code, message }`
  (PIN path reuses the shared lockout counter: 5 wrong → 30 min).

## Security

- `POST /security/pin/change` `{ oldPin, newPin }` (weak-PIN rules from onboarding-v2).
- `POST /security/pin/reset` `{ nin, bvn, newPin }` (recovery.ts rules; 24 h transfer pause applies).
- `GET /security/sessions` → `{ sessions:[{ id, device, createdAt, lastSeenAt, current }] }`
- `POST /security/sessions/revoke` `{ id }`

## Notifications

- `POST /devices/push` `{ token, platform:'android'|'ios' }`; `POST /devices/push/remove` `{ token }`
- `GET /notifications/prefs` / `PUT /notifications/prefs`
  `{ credits, payouts, card, reminders, insights: boolean; showAmounts: boolean }`
  (defaults all true except showAmounts=false).
- `GET /inbox?since=<iso>` → `{ items:[{ id, at, text, cards?: Card[], chips?: string[] }] }`
  Every proactive message (credit alert, payout result, card spend, scheduled
  outcome, staff support reply, reminders, insights) is written to the inbox
  AND pushed (FCM) when the customer has a token; WhatsApp behaviour is
  unchanged. Push payload: `{ title, body, data:{ inboxId, route:'/chat' } }`,
  body without amounts unless `showAmounts`.
- Server: `src/lib/notify.ts` `notifyCustomer(phone, { kind, text, cards?, chips?, push:{title, body, bodyWithAmounts} })`.
  FCM HTTP v1 using env `FCM_SERVICE_ACCOUNT_JSON` (no-op + one WARN event if unset).

## Conversation

- `POST /converse` `{ text, lang?: 'en'|'pcm', context?: { lastIntent?: string } }` →
  ```ts
  { reply: string; cards: Card[]; chips: string[];
    intent?: { name: 'transfer'|'nella_transfer'|'airtime'|'data'|'bill'|'schedule'|'request_money'|'split'|'card_issue'|'card_fund'|'card_withdraw'|'card_reveal'|'savings_deposit'|'savings_withdraw'|'savings_lock'|'support'|'none';
               slots: Record<string, string|number|null>; missing: string[]; confidence: number } }
  ```
  Money intents come back as `intent` (+ maybe a short reply); the app runs its
  own slot-filling + quote/approve flow. Information intents come back as
  `cards`. Order inside `understand()`: commands + pure parsers first, then
  novaParse, then the assistant (app-aware prompt, never "Nella has no app").
- `POST /converse/voice` raw audio body (`content-type: audio/*`, ≤ 3.5 MB) → `{ transcript }`
- `POST /converse/snap` raw image body (`image/jpeg|png|webp`, ≤ 3.5 MB) + `?caption=` → `{ text, found:{amount?, accountNumber?, bank?} }`
- `PUT /profile/language` `{ lang:'en'|'pcm' }`

## Payees, transfers, schedules

- `GET /beneficiaries` (exists) · `POST /beneficiaries` `{ name, accountNumber, bankCode }` · `POST /beneficiaries/rename` `{ id, name }` · `POST /beneficiaries/delete` `{ id }`
- `POST /transfer/quote` also accepts `{ phone }` (Nella-to-Nella, free) and
  `scheduleAt` (ISO, ≤ 90 days) and `repeat: 'weekly'|'monthly'` (recurring).
  `transfer/execute` accepts `approval`.
- `GET /scheduled` → `{ items:[ScheduledItem] }` · `POST /scheduled/cancel` `{ id }`

## Money information

- `GET /history?q=<natural language>&cursor=` (q uses receipt-list `readReceiptQuery`)
- `GET /statement?from=YYYY-MM-DD&to=YYYY-MM-DD` → StatementCard data; `GET /statement.pdf?from&to`
- `GET /spending?period=week|month|last_month` → SpendingCard data
- `POST /spending/categorise` `{ reference, category }`
- `GET /budgets` · `POST /budgets` `{ category, limitNaira }` · `POST /budgets/delete` `{ category }`
- `GET /insights/today` → InsightCard | null
- `GET /limits` → LimitsCard data
- `GET /referrals` → ReferralCard data · `POST /referrals/withdraw`
- `GET /profile/email` · `PUT /profile/email` `{ email|null }`

## Support

- `GET /support/thread` → `{ thread: SupportThread|null }`
- `POST /support/messages` `{ text, reference?, category? }` → `{ thread }`
  (opens or continues the thread; staff replies go to inbox + push and, as
  today, WhatsApp).

## Virtual card

- `GET /card` → VirtualCardCard data (card or null + price + eligibility)
- `POST /card/issue/quote` → `{ reference, summary, totalKobo }` · `POST /card/issue/execute` `{ reference, approval }`
- `POST /card/reveal` `{ approval }` → `{ pan, cvv, expiry, pin?, holder, hideAfterSec:60 }`
  (rate limit shared with `card_reveals`: 3/card/hour; audit row each time)
- `POST /card/fund/quote` `{ amountNaira }` / `POST /card/withdraw/quote` → `{ reference, summary }`;
  `POST /card/fund/execute` / `/card/withdraw/execute` `{ reference, approval }`
- `POST /card/freeze` `{ frozen:boolean, reason? }`
- `GET /card/designs` · `POST /card/design` `{ style }`
- `GET /card/transactions?q=` → `{ items:[CardTxn] }`
- `POST /card/terminate` `{ confirm:true, approval:{pin} }`

## Savings

- `GET /savings` → SavingsCard data · `GET /savings/products`
- `POST /savings/quote` `{ action:'deposit'|'withdraw'|'lock', amountNaira, product?, days? }` → `{ reference, summary, interestKobo?, maturesAt? }`
- `POST /savings/execute` `{ reference, approval }`
- `POST /savings/goals` `{ name, targetNaira }` · `POST /savings/goals/delete` `{ id }`
- `POST /savings/autosave` `{ amountNaira, frequency:'daily'|'weekly'|'monthly', active }`

## Bills, crypto

- `GET /bills/billers` gains categories `betting`, `internet`, `education` when the provider lists them.
- `GET /crypto/pairs` · `POST /crypto/deposit` `{ pair }` → `{ address, network, token, memo?, minimum, rate }`

## Growth

- Sign-up in the app: `POST /signup/start` `{ phone }` → OTP sent on WhatsApp
  (template) · `POST /signup/verify` `{ phone, code }` → `{ signupToken }` ·
  `POST /signup/complete` `{ signupToken, nin, dob, bvn, address, pin, referral? }`
  → same shape as `/auth/login` (session issued).
- Payment requests / pay links / splits:
  `POST /requests` `{ amountNaira, note, payers?: string[] /* phones, split */ }` →
  `{ requests:[PaymentRequest] }` · `GET /requests` · `POST /requests/cancel` `{ id }` ·
  `POST /requests/pay` `{ code, approval }` (Nella-to-Nella, free) ·
  public page `/r/$code` (amount, note, requester name, bank details with
  narration code, "pay in the Nella app / WhatsApp"). A credit whose narration
  contains the code, or a Nella transfer made through `/requests/pay`, marks it paid
  and notifies the requester.
- Bill reminders: cable/data bought ~monthly → reminder 3 days before the
  likely renewal (notify kind `reminders`), max 1 per biller per cycle.
- Morning insight: daily 08:00 WAT job → `GET /insights/today` card pushed when
  there is something worth saying (credits since yesterday, upcoming
  scheduled/recurring/renewals, budget at ≥ 80 %). Max 1/day, respects prefs.

## Implementation notes (as built, 21 Dec 2026)

- Biometric secret: the server keeps it encrypted with `NELLA_ID_KEY` (an HMAC
  can't be checked from a hash). The HMAC key is the secret's 32 decoded bytes.
  Enrolling a 4th key retires the oldest. Without `NELLA_ID_KEY` enrolment
  answers `biometric_unavailable` and the app stays on the PIN.
- Approval references: `card_reveal` / `card_terminate` use the card id;
  `request_pay` uses the request code; `transfer` / `bill` / `savings` /
  card money moves use the quote reference.
- Beneficiary ids are base64url(account + bank) (no id column).
- `/converse` answers information with `intent.name: 'none'` plus cards. Money
  intents use slots `amountNaira`, `accountNumber`, `bank`, `recipient`
  (saved-payee name), `phone`, `narration`, `scheduleAt`, `repeat`.
- `/history` pages with `page`, not `cursor`.
- `POST /requests` with `payers` is a split that includes the requester unless
  `includeMe:false`; GET also returns `incoming`.
- Sign-up OTP uses `WA_TEMPLATE_SIGNUP_CODE` (falls back to
  `WA_TEMPLATE_SIGNIN_CODE`); `signup/complete` needs the device id.
- Push: `FCM_SERVICE_ACCOUNT_JSON` on the server and `google-services.json` in
  the Android app (see nella-mobile/docs/push-setup.md). Without them the inbox
  still works; push is skipped.
