# Translations review: English, Pidgin, Hausa, Yorùbá, Igbo

Added 28 Dec 2026. The app now speaks the same five languages as WhatsApp. The
Hausa, Yorùbá and Igbo lines below are a **first draft and need a native speaker
to check them** before they are treated as final. Please mark each row in the
last column, and write the corrected wording next to any line that sounds wrong.

What to check for:

- It sounds like everyday Nigerian speech, not a stiff word-for-word translation.
- Money words people normally say in English stay in English on purpose:
  account, account number, transfer, airtime, data, card, PIN, BVN, budget,
  statement, receipt, wallet, fee, limits, referral, code, PDF. Change one only
  if a native speaker would really say the local word.
- Button names ("Fund", "Move to wallet", "Show details", "Get my card", "Add
  money", "Withdraw", "Lock") and words to type ("set food budget 30k", "my
  email is …") must stay in English, because the button or command is in English.
- `{label}` (a period such as "this month" or "November 2026", always in English)
  and `{email}` are filled in by the app. Keep them in the sentence.

Choices that need a decision:

- **Hausa** uses the respectful plural *ku* everywhere, which works for men and
  women. The older WhatsApp lines (section 2) use the masculine singular *ka*
  ("Me kake so ka yi yau?"). Pick one and we will make them match.
- **Hausa** is written without the hooked letters ɗ, ƙ and ƴ (for example
  "dinku", "kudi"), the way most people type. Say if you want the hooked letters.
- **Yorùbá** uses the respectful *ẹ* and full tone marks, matching the older
  WhatsApp lines.
- **Igbo** uses the singular *gị*, matching the older WhatsApp lines.

Lines the drafter was least sure of (please look at these first):

- Hausa: rateLimited, requestMoney, supportOpened, nellaTransfer; "kudin caji" for *fee* in the card_fund hint.
- Yorùbá: greeting ("Ẹ n lẹ́" here vs "Ẹ káàbọ̀" in section 2), savingsLock ("tì í pa"), emailSavedCode ("fìdí rẹ̀ múlẹ̀"), rateLimited, crypto; "farapamọ́" in the card_reveal hint.
- Igbo: scheduled, scheduledNone, spendingNone, supportOpened, nellaTransfer; "ga-ezo ọzọ" in the card_reveal hint; placeholder "Dee ozi nye Nella…".

Where each line lives (for whoever applies the corrections):

- Section 1: server `src/lib/app-data/phrases.ts` (tables `HA`, `YO`, `IG`).
- Section 2: server `src/lib/languages.ts` (`PHRASES`). These were already there
  before this change; the app uses greeting/thanks/bye/cancelled/languageSet.
- Section 3: app `src/lib/phrases.ts`.

## 1. Chat replies the server sends to the app

| Key | English | Pidgin | Hausa | Yorùbá | Igbo | Native speaker OK? |
|---|---|---|---|---|---|---|
| greeting | Hello! What would you like to do today? | How far! Wetin you wan do today? | Sannu! Me kuke so ku yi yau? | Ẹ n lẹ́! Kí ni ẹ fẹ́ ṣe lónìí? | Ndewo! Gịnị ka ị chọrọ ime taa? | |
| balance | Here is your balance. | See your balance. | Ga balance dinku. | Balance yín nìyí. | Lee balance gị. | |
| accountDetails | Here are your account details. Send money to this account number from any bank to fund it. | See your account details. Send money enter this account number from any bank to fund am. | Ga bayanan account dinku. Ku tura kudi zuwa wannan account number daga kowane banki don saka kudi a ciki. | Àlàyé account yín nìyí. Ẹ fi owó ránṣẹ́ sí account number yìí láti bank èyíkéyìí láti fi owó sínú rẹ̀. | Lee nkọwa account gị. Zipu ego na account number a site na bank ọ bụla iji tinye ego n'ime ya. | |
| receipts | Here are your transactions. | See your transactions. | Ga transactions dinku. | Àwọn transaction yín nìyí. | Lee transactions gị. | |
| receiptsFound | Here is what I found. | See wetin I find. | Ga abin da na samo. | Ohun tí mo rí nìyí. | Lee ihe m hụrụ. | |
| receiptsNone | I could not find a transaction like that. Try a name, an amount or a date. | I no see any transaction like that. Try name, amount or date. | Ban sami transaction irin wannan ba. Ku gwada suna, adadin kudi ko kwanan wata. | Mi ò rí transaction tó jọ bẹ́ẹ̀. Ẹ gbìyànjú orúkọ, iye owó tàbí ọjọ́. | Ahụghị m transaction dị otú ahụ. Nwaa aha, ego ole ma ọ bụ ụbọchị. | |
| statement | Your statement for {label}. You can download it as a PDF. | See your statement for {label}. You fit download am as PDF. | Ga statement dinku na {label}. Kuna iya sauke shi a matsayin PDF. | Statement yín fún {label} nìyí. Ẹ lè download rẹ̀ bí PDF. | Lee statement gị maka {label}. Ị nwere ike ibudata ya dị ka PDF. | |
| spending | Here is where your money went {label}. | See where your money go {label}. | Ga inda kudinku suka tafi {label}. | Ibi tí owó yín lọ {label} nìyí. | Lee ebe ego gị gara {label}. | |
| spendingNone | No spending {label} yet. | You never spend anything {label}. | Babu kashe kudi {label} tukuna. | Kò sí ìnáwó kankan {label} síbẹ̀. | Ọ dịbeghị ego ị mefuru {label}. | |
| budgets | Here are your budgets this month. | See your budgets for this month. | Ga budgets dinku na wannan watan. | Àwọn budget yín fún oṣù yìí nìyí. | Lee budgets gị n'ọnwa a. | |
| budgetsNone | You have no budgets yet. Try "set food budget 30k". | You never set any budget. Try "set food budget 30k". | Ba ku da budget tukuna. Ku gwada "set food budget 30k". | Ẹ kò tíì ní budget kankan. Ẹ gbìyànjú "set food budget 30k". | Ị nweghị budget ọ bụla ugbu a. Nwaa "set food budget 30k". | |
| card | Here is your virtual card. | See your virtual card. | Ga virtual card dinku. | Virtual card yín nìyí. | Lee virtual card gị. | |
| cardTxns | Here are your card transactions. | See your card transactions. | Ga transactions na card dinku. | Àwọn transaction card yín nìyí. | Lee transactions card gị. | |
| savings | Here are your savings. | See your savings. | Ga ajiyar kudinku. | Owó tí ẹ fi pamọ́ nìyí. | Lee ego ị chekwara. | |
| crypto | You can fund your Nella account with USDT or USDC. | You fit fund your Nella account with USDT or USDC. | Kuna iya saka kudi a account dinku na Nella da USDT ko USDC. | Ẹ lè fi USDT tàbí USDC fi owó sínú account Nella yín. | Ị nwere ike iji USDT ma ọ bụ USDC tinye ego n'account Nella gị. | |
| referral | Share your code. You earn when a friend joins and makes their first payment. | Share your code. You go earn when your person join and make im first payment. | Ku raba code dinku. Za ku samu kudi idan abokinku ya shiga kuma ya yi biyan kudi na farko. | Ẹ pín code yín. Ẹ ó jèrè nígbà tí ọ̀rẹ́ yín bá darapọ̀ tí ó sì ṣe ìsanwó àkọ́kọ́ rẹ̀. | Kesaa code gị. Ị ga-enweta ego mgbe enyi gị sonyere ma kwụọ ụgwọ mbụ ya. | |
| limits | Here are your limits. | See your limits. | Ga limits dinku. | Àwọn limit yín nìyí. | Lee limits gị. | |
| scheduled | Here are your scheduled payments. | See the payments wey you don schedule. | Ga biyan kudin da kuka tsara. | Àwọn ìsanwó tí ẹ ti ṣètò nìyí. | Lee ụgwọ ndị ị haziri ịkwụ. | |
| scheduledNone | You have no scheduled payments. | You never schedule any payment. | Ba ku da wani biyan kudi da aka tsara. | Ẹ kò ní ìsanwó kankan tí ẹ ti ṣètò. | Ị nweghị ụgwọ ọ bụla ị haziri ịkwụ. | |
| payees | Here are your saved recipients. Tap one to send, rename or delete. | See the people wey you save. Tap anybody to send, rename or delete. | Ga mutanen da kuka adana. Ku taba daya don tura kudi, canza suna ko goge shi. | Àwọn ènìyàn tí ẹ ti fi pamọ́ nìyí. Ẹ tẹ ẹnìkan láti fi owó ránṣẹ́, yí orúkọ padà tàbí pa á rẹ́. | Lee ndị ị chekwara. Pịa otu onye iji zipu ego, gbanwee aha ma ọ bụ hichapụ ya. | |
| payeesNone | You have no saved recipients yet. They are saved after you send money. | You never save anybody. We go save dem after you send money. | Ba ku adana kowa ba tukuna. Ana adana su bayan kun tura kudi. | Ẹ kò tíì fi ẹnikẹ́ni pamọ́. A máa fi wọ́n pamọ́ lẹ́yìn tí ẹ bá fi owó ránṣẹ́. | Ị chekwabeghị onye ọ bụla. A na-echekwa ha mgbe ị zipụchara ego. | |
| insightNone | Nothing new to report today. | Nothing new today. | Babu wani sabon abu yau. | Kò sí ohun tuntun lónìí. | Ọ nweghị ihe ọhụrụ taa. | |
| supportOpened | I have passed this to our support team. A person will reply here. | I don pass am give our support team. Person go reply you here. | Na mika wannan ga ma'aikatan taimakonmu. Mutum zai ba ku amsa a nan. | Mo ti fi èyí lé ẹgbẹ́ support wa lọ́wọ́. Ènìyàn kan máa dá yín lóhùn níbí. | Enyefela m nke a ndị support anyị. Mmadụ ga-aza gị ebe a. | |
| supportMode | A member of our team is looking after your chat. They will reply here soon. | Person for our team dey handle your chat. Dem go reply you here soon. | Wani daga cikin ma'aikatanmu yana kula da hirarku. Za su ba ku amsa a nan ba da jimawa ba. | Ọ̀kan nínú ẹgbẹ́ wa ló ń bójú tó chat yín. Wọ́n máa dá yín lóhùn níbí láìpẹ́. | Otu onye n'ime ndị otu anyị na-elekọta chat gị. Ha ga-aza gị ebe a n'oge na-adịghị anya. | |
| supportThread | Here is your conversation with our team. | See your conversation with our team. | Ga hirarku da ma'aikatanmu. | Ìjíròrò yín pẹ̀lú ẹgbẹ́ wa nìyí. | Lee mkparịta ụka gị na ndị otu anyị. | |
| notUnderstood | I did not quite catch that. You can ask for your balance, send money, buy airtime, or talk to a person. | I no understand that one well. You fit ask for your balance, send money, buy airtime, or talk to person. | Ban gane sosai ba. Kuna iya tambayar balance dinku, tura kudi, sayen airtime, ko magana da mutum. | Mi ò gbọ́ bẹ́ẹ̀ dáadáa. Ẹ lè béèrè balance yín, fi owó ránṣẹ́, ra airtime, tàbí bá ènìyàn sọ̀rọ̀. | Aghọtaghị m nke ọma. Ị nwere ike ịjụ maka balance gị, zipu ego, zụta airtime, ma ọ bụ gwa mmadụ okwu. | |
| needAccount | Your Nella account is not open yet. | Your Nella account never open. | Ba a bude account dinku na Nella ba tukuna. | Account Nella yín kò tíì ṣí. | Emepebeghị account Nella gị. | |
| rateLimited | You are going a little fast. Give me a few seconds and try again. | You dey go too fast. Wait small, then try again. | Kuna yi da sauri kadan. Ku dakata 'yan dakiku sannan ku sake gwadawa. | Ẹ ń yára díẹ̀. Ẹ dúró fún ìṣẹ́jú díẹ̀ kí ẹ tó tún gbìyànjú. | Ị na-aga ọsọ ntakịrị. Chere sekọnd ole na ole, wee nwaa ọzọ. | |
| help | Here is what I can do. Type or say what you want, or snap a receipt. | See wetin I fit do. Type or talk wetin you want, or snap receipt. | Ga abin da zan iya yi. Ku rubuta ko ku fadi abin da kuke so, ko ku dauki hoton receipt. | Ohun tí mo lè ṣe nìyí. Ẹ kọ tàbí sọ ohun tí ẹ fẹ́, tàbí ya fọ́tò receipt. | Lee ihe m nwere ike ime. Dee ma ọ bụ kwuo ihe ị chọrọ, ma ọ bụ see foto receipt. | |
| transfer | Okay, let us set up the transfer. | Oya, make we arrange the transfer. | To, mu shirya transfer din. | Ó dáa, ẹ jẹ́ ká ṣètò transfer náà. | Ọ dị mma, ka anyị hazie transfer ahụ. | |
| nellaTransfer | Okay, sending to a Nella user is free. | Oya, to send give Nella person na free. | To, tura kudi zuwa ga mai amfani da Nella kyauta ne. | Ó dáa, fífi owó ránṣẹ́ sí ẹni tó ń lo Nella jẹ́ ọ̀fẹ́. | Ọ dị mma, iziga onye na-eji Nella ego bụ n'efu. | |
| airtime | Okay, let us buy the airtime. | Oya, make we buy the airtime. | To, mu sayi airtime din. | Ó dáa, ẹ jẹ́ ká ra airtime náà. | Ọ dị mma, ka anyị zụta airtime ahụ. | |
| data | Okay, let us pick a data plan. | Oya, make we pick data plan. | To, mu zabi data plan. | Ó dáa, ẹ jẹ́ ká yan data plan. | Ọ dị mma, ka anyị họrọ data plan. | |
| bill | Okay, let us pay the bill. | Oya, make we pay the bill. | To, mu biya bill din. | Ó dáa, ẹ jẹ́ ká san bill náà. | Ọ dị mma, ka anyị kwụọ bill ahụ. | |
| schedule | Okay, let us schedule it. | Oya, make we schedule am. | To, mu tsara shi. | Ó dáa, ẹ jẹ́ ká ṣètò rẹ̀. | Ọ dị mma, ka anyị hazie ya. | |
| requestMoney | Okay, let us create the request. | Oya, make we create the request. | To, mu shirya request din. | Ó dáa, ẹ jẹ́ ká ṣe request náà. | Ọ dị mma, ka anyị mepụta request ahụ. | |
| split | Okay, let us split it. | Oya, make we share am. | To, mu raba shi. | Ó dáa, ẹ jẹ́ ká pín in. | Ọ dị mma, ka anyị kee ya. | |
| cardIssue | Okay, let us get you a virtual card. | Oya, make we get you virtual card. | To, mu samar muku da virtual card. | Ó dáa, ẹ jẹ́ ká gba virtual card fún yín. | Ọ dị mma, ka anyị nyere gị virtual card. | |
| cardFund | Okay, let us fund your card. | Oya, make we fund your card. | To, mu saka kudi a card dinku. | Ó dáa, ẹ jẹ́ ká fi owó sínú card yín. | Ọ dị mma, ka anyị tinye ego na card gị. | |
| cardWithdraw | Okay, let us move money off your card. | Oya, make we comot money from your card. | To, mu fitar da kudi daga card dinku. | Ó dáa, ẹ jẹ́ ká yọ owó kúrò nínú card yín. | Ọ dị mma, ka anyị wepụ ego na card gị. | |
| cardReveal | Approve to see your card details. | Approve am make you see your card details. | Ku amince don ganin bayanan card dinku. | Ẹ fọwọ́ sí i láti rí àlàyé card yín. | Kwado ya ka ị hụ nkọwa card gị. | |
| savingsDeposit | Okay, let us save it. | Oya, make we save am. | To, mu ajiye shi. | Ó dáa, ẹ jẹ́ ká fi pamọ́. | Ọ dị mma, ka anyị chekwaa ya. | |
| savingsWithdraw | Okay, let us withdraw from your savings. | Oya, make we comot from your savings. | To, mu cire kudi daga ajiyarku. | Ó dáa, ẹ jẹ́ ká yọ owó nínú owó tí ẹ fi pamọ́. | Ọ dị mma, ka anyị wepụ ego n'ego ị chekwara. | |
| savingsLock | Okay, let us lock it. | Oya, make we lock am. | To, mu kulle shi. | Ó dáa, ẹ jẹ́ ká tì í pa. | Ọ dị mma, ka anyị kpọchie ya. | |
| emailShow | Your email on file is {email}. | Your email na {email}. | Email dinku da muke da shi shine {email}. | Email yín tí a ní ni {email}. | Email gị anyị nwere bụ {email}. | |
| emailNone | You have no email on file. Type "my email is tolu@gmail.com" to add one. | You never add email. Type "my email is tolu@gmail.com" to add am. | Ba ku da email a wurinmu. Ku rubuta "my email is tolu@gmail.com" don saka shi. | Ẹ kò ní email lọ́dọ̀ wa. Ẹ kọ "my email is tolu@gmail.com" láti fi kún un. | Ị nweghị email n'aka anyị. Dee "my email is tolu@gmail.com" iji tinye ya. | |
| emailSaved | Saved: {email}. | E don save: {email}. | An adana: {email}. | A ti fi pamọ́: {email}. | Echekwala m ya: {email}. | |
| emailSavedCode | Saved: {email}. We emailed you a 6-digit code — enter it in Settings → Email to confirm it. | E don save: {email}. We don send 6-digit code go your email — put am for Settings → Email to confirm am. | An adana: {email}. Mun tura muku code mai lamba 6 ta email — ku saka shi a Settings → Email don tabbatarwa. | A ti fi pamọ́: {email}. A ti fi code oní-nọ́mbà 6 ránṣẹ́ sí email yín — ẹ tẹ̀ ẹ́ sí Settings → Email láti fìdí rẹ̀ múlẹ̀. | Echekwala m ya: {email}. Anyị ezitela gị code nwere ọnụọgụ 6 na email — tinye ya na Settings → Email iji kwado ya. | |
| emailSuggest | Did you mean {email}? Type "my email is {email}" to save it. | Na {email} you mean? Type "my email is {email}" to save am. | Kuna nufin {email}? Ku rubuta "my email is {email}" don adana shi. | Ṣé {email} lẹ ń sọ? Ẹ kọ "my email is {email}" láti fi pamọ́. | Ọ bụ {email} ka ị na-ekwu? Dee "my email is {email}" iji chekwaa ya. | |
| emailInvalid | That does not look like an email address. Type it like: my email is tolu@gmail.com | That one no be email address. Type am like: my email is tolu@gmail.com | Wannan bai yi kama da adireshin email ba. Ku rubuta shi kamar haka: my email is tolu@gmail.com | Ìyẹn kò jọ email address. Ẹ kọ ọ́ báyìí: my email is tolu@gmail.com | Nke ahụ adịghị ka email address. Dee ya otú a: my email is tolu@gmail.com | |
| languageOther | The app speaks English, Pidgin, Hausa, Yoruba and Igbo. | For now, the app dey talk English, Pidgin, Hausa, Yoruba and Igbo. | A yanzu app din yana magana da English, Pidgin, Hausa, Yoruba da Igbo. | Fún báyìí, app náà ń sọ English, Pidgin, Hausa, Yorùbá àti Igbo. | Ugbu a, app a na-asụ English, Pidgin, Hausa, Yoruba na Igbo. | |
| referralWithdrawn | Done. Your referral balance is now in your wallet. | E don land. Your referral money don enter your wallet. | An gama. Kudin referral dinku yanzu yana cikin wallet dinku. | Ó ti parí. Owó referral yín ti wọ wallet yín. | Emechaala. Ego referral gị abanyela na wallet gị. | |
| unavailable | That is not available right now. Please try again shortly. | That one no dey work now. Abeg try again small time. | Wannan baya samuwa a yanzu. Ku sake gwadawa nan ba da jimawa ba. | Ìyẹn kò ṣiṣẹ́ báyìí. Ẹ jọ̀wọ́ ẹ tún gbìyànjú láìpẹ́. | Nke ahụ anaghị arụ ọrụ ugbu a. Biko nwaa ọzọ n'oge na-adịghị anya. | |

## 2. Shared lines (WhatsApp and app), already live before this change

| Key | English | Pidgin | Hausa | Yorùbá | Igbo | Native speaker OK? |
|---|---|---|---|---|---|---|
| greeting | Hello {name}! What would you like to do? | How far {name}! Wetin you wan do today? | Sannu {name}! Me kake so ka yi yau? | Ẹ káàbọ̀ {name}! Kí ni ẹ fẹ́ ṣe lónìí? | Nnọọ {name}! Gịnị ka ị chọrọ ime taa? | |
| thanks | You're welcome. | No wahala. | Ba komai. | Kò tọ́pẹ́. | Ọ dịghị nsogbu. | |
| bye | Take care. I am here whenever you need me. | Take care o. I dey here anytime you need me. | Sai anjima. Ina nan duk lokacin da kake bukata. | Ẹ kú àbọ̀. Mo wà níbí nígbàkúgbà tí ẹ bá nílò mi. | Ka ọ dị. Anọ m ebe a mgbe ọ bụla ị chọrọ m. | |
| saved | Saved. | E don save. | An adana. | A ti fi pamọ́. | Echekwara ya. | |
| wrongPin | Wrong PIN. Try again, or reply "forgot pin". | PIN no correct. Try again, or reply "forgot pin". | PIN bai dace ba. Sake gwadawa, ko ka rubuta "forgot pin". | PIN kò tọ́. Gbìyànjú lẹ́ẹ̀kan sí, tàbí kọ "forgot pin". | PIN ezighi ezi. Nwaa ọzọ, ma ọ bụ dee "forgot pin". | |
| cancelled | Cancelled. Nothing was sent. | E don cancel. Nothing send. | An soke. Ba a aika komai ba. | A ti fagilé. Kò sí ohun tí a fi ránṣẹ́. | Akagburu ya. Ọ dịghị ihe ezigara. | |
| notUnderstood | I didn't quite catch that. | I no understand that one well. | Ban gane sosai ba. | Mi ò gbọ́ bẹ́ẹ̀ dáadáa. | Aghọtaghị m nke ọma. | |
| languageSet | Done - I will answer in English from now on. | Sharp - I go answer you for Pidgin from now. | To - zan amsa a Hausa daga yanzu. | Ó dára - màá dáhùn ní Yorùbá láti ìsinsìnyí. | Ọ dị mma - m ga-aza gị n’Igbo site ugbu a. | |
| languageAsk | Which language should I use? English, Pidgin, Hausa, Yoruba or Igbo. | Which language you want make I use? English, Pidgin, Hausa, Yoruba or Igbo. | Wane harshe zan yi amfani da shi? English, Pidgin, Hausa, Yoruba ko Igbo. | Èdè wo ni kí n lò? English, Pidgin, Hausa, Yoruba tàbí Igbo. | Kedu asụsụ m ga-eji? English, Pidgin, Hausa, Yoruba ma ọ bụ Igbo. | |

## 3. Lines the app writes itself

| Key | English | Pidgin | Hausa | Yorùbá | Igbo | Native speaker OK? |
|---|---|---|---|---|---|---|
| picker label | English | Pidgin | Hausa | Yorùbá | Igbo | |
| picker line | Plain, simple English. | Nella go yarn you for Pidgin. | Nella za ta yi magana da ku cikin Hausa. | Nella á máa bá yín sọ̀rọ̀ ní Yorùbá. | Nella ga-agwa gị okwu n'Igbo. | |
| language changed | Done — I’ll reply in English from now. What would you like to do? | Oya! I go dey yarn you for Pidgin from now. Wetin you wan do? | To! Zan rika amsa muku da Hausa daga yanzu. Me kuke so ku yi? | Ó dáa! Màá máa dá yín lóhùn ní Yorùbá láti ìsinsìnyí. Kí ni ẹ fẹ́ ṣe? | Ọ dị mma! M ga na-aza gị n'Igbo site ugbu a. Gịnị ka ị chọrọ ime? | |
| chat box placeholder | Message Nella… | Yarn Nella… | Rubuta wa Nella… | Kọ̀wé sí Nella… | Dee ozi nye Nella… | |
| card_fund (amount ₦5,000) | Tap Fund on your card below and enter ₦5,000. You’ll see the fee and approve before any money moves. | Tap Fund for your card below, put ₦5,000, then approve am. | Ku taba Fund a kan card dinku a kasa, ku saka ₦5,000. Za ku ga kudin caji, kuma ku ne za ku amince kafin kowane kudi ya motsa. | Ẹ tẹ Fund lórí card yín nísàlẹ̀, kí ẹ sì tẹ ₦5,000. Ẹ ó rí fee náà, ẹ ó sì fọwọ́ sí i kí owó kankan tó kúrò. | Pịa Fund na card gị dị n'okpuru, tinye ₦5,000. Ị ga-ahụ fee ahụ ma kwado ya tupu ego ọ bụla apụọ. | |
| card_fund (no amount) | Tap Fund on your card below. You’ll see the fee and approve before any money moves. | Tap Fund for your card below, then approve am. | Ku taba Fund a kan card dinku a kasa. Za ku ga kudin caji, kuma ku ne za ku amince kafin kowane kudi ya motsa. | Ẹ tẹ Fund lórí card yín nísàlẹ̀. Ẹ ó rí fee náà, ẹ ó sì fọwọ́ sí i kí owó kankan tó kúrò. | Pịa Fund na card gị dị n'okpuru. Ị ga-ahụ fee ahụ ma kwado ya tupu ego ọ bụla apụọ. | |
| card_withdraw (amount ₦5,000) | Tap Move to wallet on your card below and enter ₦5,000. You approve before any money moves. | Tap Move to wallet for your card below, then approve am. | Ku taba Move to wallet a kan card dinku a kasa, ku saka ₦5,000. Ku ne za ku amince kafin kowane kudi ya motsa. | Ẹ tẹ Move to wallet lórí card yín nísàlẹ̀, kí ẹ sì tẹ ₦5,000. Ẹ ó fọwọ́ sí i kí owó kankan tó kúrò. | Pịa Move to wallet na card gị dị n'okpuru, tinye ₦5,000. Ị ga-akwado ya tupu ego ọ bụla apụọ. | |
| card_withdraw (no amount) | Tap Move to wallet on your card below. You approve before any money moves. | Tap Move to wallet for your card below, then approve am. | Ku taba Move to wallet a kan card dinku a kasa. Ku ne za ku amince kafin kowane kudi ya motsa. | Ẹ tẹ Move to wallet lórí card yín nísàlẹ̀. Ẹ ó fọwọ́ sí i kí owó kankan tó kúrò. | Pịa Move to wallet na card gị dị n'okpuru. Ị ga-akwado ya tupu ego ọ bụla apụọ. | |
| card_reveal (amount ₦5,000) | Tap Show details on your card below and approve. The details hide again after a minute. | Tap Show details for your card below, then approve am. | Ku taba Show details a kan card dinku a kasa, sannan ku amince. Bayanan za su sake boyewa bayan minti daya. | Ẹ tẹ Show details lórí card yín nísàlẹ̀, kí ẹ sì fọwọ́ sí i. Àlàyé náà á tún farapamọ́ lẹ́yìn ìṣẹ́jú kan. | Pịa Show details na card gị dị n'okpuru ma kwado ya. Nkọwa ahụ ga-ezo ọzọ mgbe otu nkeji gachara. | |
| card_reveal (no amount) | Tap Show details on your card below and approve. The details hide again after a minute. | Tap Show details for your card below, then approve am. | Ku taba Show details a kan card dinku a kasa, sannan ku amince. Bayanan za su sake boyewa bayan minti daya. | Ẹ tẹ Show details lórí card yín nísàlẹ̀, kí ẹ sì fọwọ́ sí i. Àlàyé náà á tún farapamọ́ lẹ́yìn ìṣẹ́jú kan. | Pịa Show details na card gị dị n'okpuru ma kwado ya. Nkọwa ahụ ga-ezo ọzọ mgbe otu nkeji gachara. | |
| card_issue (amount ₦5,000) | Tap Get my card below to see the price. Nothing is charged until you approve. | Tap Get my card below to see the price, then approve am. | Ku taba Get my card a kasa don ganin farashi. Ba za a caje ku komai ba sai kun amince. | Ẹ tẹ Get my card nísàlẹ̀ láti rí iye rẹ̀. A kò ní gba owó kankan títí ẹ ó fi fọwọ́ sí i. | Pịa Get my card dị n'okpuru ka ị hụ ọnụahịa ya. A gaghị ana gị ego ọ bụla ruo mgbe ị kwadoro. | |
| card_issue (no amount) | Tap Get my card below to see the price. Nothing is charged until you approve. | Tap Get my card below to see the price, then approve am. | Ku taba Get my card a kasa don ganin farashi. Ba za a caje ku komai ba sai kun amince. | Ẹ tẹ Get my card nísàlẹ̀ láti rí iye rẹ̀. A kò ní gba owó kankan títí ẹ ó fi fọwọ́ sí i. | Pịa Get my card dị n'okpuru ka ị hụ ọnụahịa ya. A gaghị ana gị ego ọ bụla ruo mgbe ị kwadoro. | |
| savings_deposit (amount ₦5,000) | Tap Add money below and enter ₦5,000. You approve before any money moves. | Tap Add money below, put ₦5,000, then approve am. | Ku taba Add money a kasa, ku saka ₦5,000. Ku ne za ku amince kafin kowane kudi ya motsa. | Ẹ tẹ Add money nísàlẹ̀, kí ẹ sì tẹ ₦5,000. Ẹ ó fọwọ́ sí i kí owó kankan tó kúrò. | Pịa Add money dị n'okpuru, tinye ₦5,000. Ị ga-akwado ya tupu ego ọ bụla apụọ. | |
| savings_deposit (no amount) | Tap Add money below. You approve before any money moves. | Tap Add money below, then approve am. | Ku taba Add money a kasa. Ku ne za ku amince kafin kowane kudi ya motsa. | Ẹ tẹ Add money nísàlẹ̀. Ẹ ó fọwọ́ sí i kí owó kankan tó kúrò. | Pịa Add money dị n'okpuru. Ị ga-akwado ya tupu ego ọ bụla apụọ. | |
| savings_withdraw (amount ₦5,000) | Tap Withdraw below and enter ₦5,000. You approve before any money moves. | Tap Withdraw below, then approve am. | Ku taba Withdraw a kasa, ku saka ₦5,000. Ku ne za ku amince kafin kowane kudi ya motsa. | Ẹ tẹ Withdraw nísàlẹ̀, kí ẹ sì tẹ ₦5,000. Ẹ ó fọwọ́ sí i kí owó kankan tó kúrò. | Pịa Withdraw dị n'okpuru, tinye ₦5,000. Ị ga-akwado ya tupu ego ọ bụla apụọ. | |
| savings_withdraw (no amount) | Tap Withdraw below. You approve before any money moves. | Tap Withdraw below, then approve am. | Ku taba Withdraw a kasa. Ku ne za ku amince kafin kowane kudi ya motsa. | Ẹ tẹ Withdraw nísàlẹ̀. Ẹ ó fọwọ́ sí i kí owó kankan tó kúrò. | Pịa Withdraw dị n'okpuru. Ị ga-akwado ya tupu ego ọ bụla apụọ. | |
| savings_lock (amount ₦5,000) | Tap Lock below, enter ₦5,000 and choose how long. You approve before any money moves. | Tap Lock below, choose how long, then approve am. | Ku taba Lock a kasa, ku saka ₦5,000, sannan ku zabi tsawon lokaci. Ku ne za ku amince kafin kowane kudi ya motsa. | Ẹ tẹ Lock nísàlẹ̀, ẹ tẹ ₦5,000, kí ẹ sì yan bí yóò ṣe pẹ́ tó. Ẹ ó fọwọ́ sí i kí owó kankan tó kúrò. | Pịa Lock dị n'okpuru, tinye ₦5,000, wee họrọ ogologo oge ole. Ị ga-akwado ya tupu ego ọ bụla apụọ. | |
| savings_lock (no amount) | Tap Lock below and choose how long. You approve before any money moves. | Tap Lock below, choose how long, then approve am. | Ku taba Lock a kasa, sannan ku zabi tsawon lokaci. Ku ne za ku amince kafin kowane kudi ya motsa. | Ẹ tẹ Lock nísàlẹ̀, kí ẹ sì yan bí yóò ṣe pẹ́ tó. Ẹ ó fọwọ́ sí i kí owó kankan tó kúrò. | Pịa Lock dị n'okpuru, wee họrọ ogologo oge ole. Ị ga-akwado ya tupu ego ọ bụla apụọ. | |

## Not covered yet

The app's screens (buttons, sheets, settings, sign-up, error messages, cards,
receipts, push notifications) were English-only before this change, Pidgin
included, and they are still English in every language. Only the lines above
change with the customer's language. Free-form answers from the AI assistant
are written in the chosen language by the model and are not in this sheet.
