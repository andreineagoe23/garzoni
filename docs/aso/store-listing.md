# Store listing copy — canonical (App Store + Google Play)

Single source of truth for store text from 2026-09-27. Supersedes `docs/archive/prod/aso-1.1.5.md`,
`docs/archive/seo/phase-2-aso-copy.md` and `docs/aso/play-listing-assets-2026-07.md` (copy sections).

## Rules

- **Truthful numbers only.** Prod has ~175 lessons across 35 courses; copy says **150+** so it
  stays true as content moves. No exercise counts, no "∞", no "offline-first".
- Free tier = the Basic Finance path only (25 of 175 lessons), 5 hearts refilling every 30 min,
  5 AI tutor questions a day. Plus adds Personal Finance, Financial Mindset and Everyday Money
  Skills; Pro adds Real Estate, Crypto and Forex (`Path.access_tier`). There is no daily lesson
  limit: the "3 learning activities a day" in earlier copy was never built (corrected 2026-12-22).
  Plus £6.99/mo or £59.99/yr, Pro £7.99/mo or £69.99/yr
  (`docs/prod/subscription-matrix.md`).
- UK spelling in English. Romanian with diacritics (keyword field without — users type without).
- Every release carries "What's new" in en + ro.

## Where it lives

- **iOS**: `eas metadata:pull` writes `mobile/store.config.json` (gitignored — it holds the App
  Review phone and demo login). Edit, then `eas metadata:push` **only while a version is editable
  in App Store Connect** (i.e. after uploading 1.2.1, before submitting for review). Title,
  subtitle, description, keywords, what's new and screenshots are locked on a live version; only
  promo text changes anytime.
- **Play**: Play Console → Grow → Store presence, or the Play API (the update replaces the whole
  listing — always send title, short description, full description and video together).
- **Screenshots / feature graphic**: `store-assets/` pipeline.

---

## App Store — English (UK)

| Field | Value | Limit |
|---|---|---|
| Title | `Garzoni: Financial Literacy` | 27/30 |
| Subtitle | `Learn Finance: Money Lessons` | 28/30 |
| Keywords | `personal,course,quiz,beginner,budgeting,investing,education,stocks,saving,credit,debt,pension,isa` | 97/100 bytes |
| Promo text | Five minutes a day, 150+ bite-sized lessons and an AI money tutor. Build a budget, start investing and keep your streak alive with smarter reminders. | 149/170 |

Keywords never repeat title/subtitle words (Apple indexes those already). Changed 2026-09-27:
added `personal` (for "personal finance"), `budgeting`, `investing`; dropped `course`, `etf`,
`tax`, `education`, `isa`.
Changed 2026-10-02 (`docs/audit/growth-audit-2026-10.md` S2): head terms like "budgeting" and
"personal finance" are owned by apps with 26k–79k ratings, and every rank we hold is an education
long-tail ("finance learning" #25, "money lessons" #51). `budgeting`/`investing` moved into the
subtitle next to `Lessons` (indexes "budgeting lessons", "learn investing"); `course`, `quiz`, `isa`
back in keywords.

**Ships with 1.2.4 (live until then: `Garzoni: Learn Money & Finance` / `Investing & Budgeting
Lessons`).** On 2026-12-28 GB `financial literacy` was #112 while 7 of the top 10 carried that exact
phrase in the title with 0-1 ratings each; ours was only in the keyword field. GB only: en-US keeps
the old title as the comparison. Baseline that day: `financial literacy` #112, `finance learning`
#34, `learn finance` #40, `money lessons` #5, `learn money` #8, `investing lessons` #67. Revert if
`money lessons` leaves the top 10 without `financial literacy` reaching the top 40 after two weeks.

Description (3672/4000):

```
Garzoni is a financial literacy app that teaches personal finance in 5 minutes a day. From your first budget to your first stock, Garzoni turns budgeting, saving, investing, real estate, crypto and forex into 150+ bite-sized lessons you'll actually finish.

No jargon. No overwhelm. Just clear steps that build real financial confidence, whether you're a complete beginner or levelling up your money skills.

WHY GARZONI
• 150+ short lessons in guided learning paths, from budgeting basics to investing
• The Climb: a personalised, step-by-step finance journey built around your goals
• Learn by doing: practice exercises, quizzes and budget simulations
• AI money tutor: ask anything and get a plain-English answer
• Stay motivated: XP, coins, missions, streaks and a global leaderboard
• Learn in English or Romanian

WHAT YOU'LL LEARN
• Budgeting: build your first budget, track spending and stop living payday to payday
• Saving money: emergency funds, savings goals and the power of compound interest
• Investing for beginners: how stocks, index funds and ETFs work
• Stock market basics: shares, dividends and building long-term wealth
• Crypto basics: what Bitcoin and blockchain actually are, minus the hype
• Real estate: how property investing works
• Forex: how currency markets move and what drives exchange rates
• Credit and debt: credit scores, paying off debt and borrowing smart
• Money psychology: the habits and biases that shape how you spend and save

REAL TOOLS, NOT JUST THEORY
• Budget Planner: see spending by category with budget envelopes
• Savings Goal Calculator: find out how long a goal takes at your saving rate
• Portfolio Analyzer: see how your investments really perform
• Market Explorer: understand stocks, funds and crypto at a glance
• Statement Import: upload a bank statement and see where the month went
• Receipt Scan (Pro): upload a photo of a receipt and let Garzoni categorise it

THE CLIMB: YOUR PERSONAL FINANCE JOURNEY
Answer a few quick questions and get a learning path built around your goals: saving your first £1,000, understanding investing, buying a home or getting out of debt. Every step unlocks the next, so you always know what to learn today.

BUILD THE HABIT
Learning personal finance works like learning a language: a little every day beats a lot once a month. Daily reminders and streak alerts keep your 5-minute money lesson on track, and missions and XP make it feel like a game, not a chore. Refer a friend and you both get rewarded.

FAQ
Is Garzoni free? Yes. The Basic Finance path (25 lessons) is free, with 5 AI tutor questions a day. Garzoni Plus adds Personal Finance, Financial Mindset and Everyday Money Skills, a personalised learning path and 50 AI tutor questions a day. Garzoni Pro unlocks every path, including Real Estate, Crypto and Forex, plus the voice tutor and receipt scanning.
Do I need any finance knowledge? None at all. Lessons start from zero and grow with you.
How long is a lesson? About 5 minutes, built for commutes, coffee breaks and queues.
Is this financial advice? No. Garzoni is a financial education app. We teach the skills; the decisions stay yours.

Whether you want to learn how to budget, start investing, understand the stock market or finally feel in control of your money, Garzoni is the personal finance course that fits in your pocket.

Start free today. Master your money, one lesson at a time.

SUBSCRIPTIONS
Garzoni Plus: £6.99/month or £59.99/year
Garzoni Pro: £7.99/month or £69.99/year
Prices in GBP and may vary by region. Payment is charged to your Apple ID at confirmation. Subscriptions renew automatically unless cancelled at least 24 hours before the end of the current period. Manage or cancel anytime in your App Store account settings.
Privacy Policy: https://garzoni.app/privacy-policy
Terms of Use (EULA): https://garzoni.app/terms-of-service
```

## App Store — Romanian (live since 1.2.2, 2026-11-17)

| Field | Value | Limit |
|---|---|---|
| Title | `Garzoni: Educație Financiară` | 28/30 |
| Subtitle | `Buget, investiții și economii` | 29/30 |
| Keywords | `bani,finante,buget,economii,investitii,actiuni,bursa,crypto,credit,datorii,pensie,curs,lectii` | 93/100 bytes |
| Promo text | Cinci minute pe zi, peste 150 de lecții scurte și un tutor AI pentru bani. Fă-ți primul buget, începe să investești și păstrează-ți seria zilnică. | 146/170 |

Description (3456/4000):

```
Garzoni este aplicația ta de educație financiară: înveți finanțe personale în 5 minute pe zi. De la primul tău buget până la prima acțiune la bursă, Garzoni transformă bugetul, economiile, investițiile, imobiliarele și crypto în peste 150 de lecții scurte pe care chiar le vei termina.

Fără jargon. Fără stres. Doar pași clari care îți construiesc încredere financiară reală, fie că ești începător complet, fie că vrei să-ți duci abilitățile la nivelul următor.

DE CE GARZONI
• Peste 150 de lecții scurte, organizate pe trasee de învățare, de la bazele bugetului la investiții
• The Climb: un traseu financiar personalizat, pas cu pas, construit în jurul obiectivelor tale
• Înveți exersând: exerciții interactive, quiz-uri și simulări de buget
• Tutor AI pentru bani: întreabă orice și primești un răspuns pe înțelesul tău
• Rămâi motivat: XP, monede, misiuni, serii zilnice și clasament global
• Înveți în română sau în engleză

CE VEI ÎNVĂȚA
• Buget: construiește primul tău buget și nu mai trăi de la un salariu la altul
• Economisire: fond de urgență, obiective de economisire și puterea dobânzii compuse
• Investiții pentru începători: cum funcționează acțiunile, fondurile indexate și ETF-urile
• Bazele bursei: acțiuni, dividende și construirea averii pe termen lung
• Bazele crypto: ce sunt cu adevărat Bitcoin și blockchain, fără hype
• Imobiliare: cum funcționează investițiile în proprietăți
• Credit și datorii: scor de credit, plata datoriilor și împrumuturi inteligente
• Psihologia banilor: obiceiurile care îți modelează felul în care cheltuiești și economisești

INSTRUMENTE REALE, NU DOAR TEORIE
• Planificator de buget: cheltuieli pe categorii, cu plicuri de buget
• Calculator de economii: află cât durează să atingi un obiectiv
• Analizor de portofoliu: vezi cum performează cu adevărat investițiile tale
• Explorator de piață: înțelege acțiuni, fonduri și crypto dintr-o privire
• Import extras de cont: încarcă un extras și vezi unde s-au dus banii luna asta
• Scanare bon (Pro): alege o poză cu bonul și Garzoni îl încadrează pe categorii

CONSTRUIEȘTE OBICEIUL
Educația financiară funcționează ca învățarea unei limbi străine: puțin în fiecare zi bate mult o dată pe lună. Memento-urile zilnice și alertele de serie îți păstrează lecția de 5 minute pe drumul cel bun. Recomandă un prieten și amândoi primiți recompense.

ÎNTREBĂRI FRECVENTE
Este Garzoni gratuit? Da. Traseul Finanțe de bază (25 de lecții) este gratuit, cu 5 întrebări pe zi pentru tutorul AI. Garzoni Plus adaugă Finanțe personale, Mentalitate financiară și Abilități financiare de zi cu zi, un traseu de învățare personalizat și 50 de întrebări pe zi pentru tutorul AI. Garzoni Pro deblochează toate traseele, inclusiv Imobiliare, Crypto și Forex, plus tutorul vocal și scanarea bonurilor.
Am nevoie de cunoștințe financiare? Deloc. Lecțiile pornesc de la zero și cresc odată cu tine.
Cât durează o lecție? Aproximativ 5 minute, perfecte pentru navetă sau pauza de cafea.
Este consultanță financiară? Nu. Garzoni este o aplicație de educație financiară. Noi te învățăm abilitățile; deciziile îți aparțin.

Începe gratuit azi. Stăpânește-ți banii, lecție cu lecție.

ABONAMENTE
Garzoni Plus și Garzoni Pro sunt disponibile lunar sau anual. Prețul exact apare în aplicație înainte de plată și poate varia în funcție de țară. Plata se face prin contul tău Apple ID la confirmare. Abonamentele se reînnoiesc automat dacă nu le anulezi cu cel puțin 24 de ore înainte de sfârșitul perioadei curente. Le poți gestiona sau anula oricând din setările contului App Store.
Politica de confidențialitate: https://garzoni.app/privacy-policy
Termeni de utilizare (EULA): https://garzoni.app/terms-of-service
```

---

## Google Play — English (UK), default language

| Field | Value | Limit |
|---|---|---|
| Title | `Garzoni: Learn Money & Finance` | 30/30 |
| Short description | `Learn personal finance in 5-min lessons: budgeting, investing & money skills.` | 77/80 |
| Video | https://youtu.be/IQ3LXX4RoH0 | |

Full description — replaces the live one, which still says "500+ lessons" (3208/4000):

```
Garzoni is a financial literacy app that teaches personal finance in 5 minutes a day. From your first budget to your first stock, Garzoni turns budgeting, saving, investing, real estate, crypto and forex into 150+ bite-sized lessons you'll actually finish.

No jargon. No overwhelm. Just clear steps that build real financial confidence, whether you're a complete beginner or levelling up your money skills.

WHY GARZONI
• 150+ short lessons in guided learning paths, from budgeting basics to investing
• The Climb: a personalised, step-by-step finance journey built around your goals
• Learn by doing: practice exercises, quizzes and budget simulations
• AI money tutor: ask anything and get a plain-English answer
• Stay motivated: XP, coins, missions, streaks and a global leaderboard
• Learn in English or Romanian

WHAT YOU'LL LEARN
• Budgeting: build your first budget, track spending and stop living payday to payday
• Saving money: emergency funds, savings goals and the power of compound interest
• Investing for beginners: how stocks, index funds and ETFs work
• Stock market basics: shares, dividends and building long-term wealth
• Crypto basics: what Bitcoin and blockchain actually are, minus the hype
• Real estate: how property investing works
• Forex: how currency markets move and what drives exchange rates
• Credit and debt: credit scores, paying off debt and borrowing smart
• Money psychology: the habits and biases that shape how you spend and save

REAL TOOLS, NOT JUST THEORY
• Budget Planner: see spending by category with budget envelopes
• Savings Goal Calculator: find out how long a goal takes at your saving rate
• Portfolio Analyzer: see how your investments really perform
• Market Explorer: understand stocks, funds and crypto at a glance
• Statement Import: upload a bank statement and see where the month went
• Receipt Scan (Pro): upload a photo of a receipt and let Garzoni categorise it

THE CLIMB: YOUR PERSONAL FINANCE JOURNEY
Answer a few quick questions and get a learning path built around your goals: saving your first £1,000, understanding investing, buying a home or getting out of debt. Every step unlocks the next, so you always know what to learn today.

BUILD THE HABIT
Learning personal finance works like learning a language: a little every day beats a lot once a month. Daily reminders and streak alerts keep your 5-minute money lesson on track, and missions and XP make it feel like a game, not a chore. Refer a friend and you both get rewarded.

FAQ
Is Garzoni free? Yes. The Basic Finance path (25 lessons) is free, with 5 AI tutor questions a day. Garzoni Plus adds Personal Finance, Financial Mindset and Everyday Money Skills, a personalised learning path and 50 AI tutor questions a day. Garzoni Pro unlocks every path, including Real Estate, Crypto and Forex, plus the voice tutor and receipt scanning.
Do I need any finance knowledge? None at all. Lessons start from zero and grow with you.
How long is a lesson? About 5 minutes, built for commutes, coffee breaks and queues.
Is this financial advice? No. Garzoni is a financial education app. We teach the skills; the decisions stay yours.

Whether you want to learn how to budget, start investing, understand the stock market or finally feel in control of your money, Garzoni is the personal finance course that fits in your pocket.

Start free today. Master your money, one lesson at a time.
```

## Google Play — Romanian (live since 2026-09-26; upgrade to this)

| Field | Value | Limit |
|---|---|---|
| Title | `Garzoni: Educație Financiară` | 28/30 |
| Short description | `Învață finanțe personale în lecții de 5 minute: buget, investiții, bani.` | 72/80 |

Full description (2927/4000):

```
Garzoni este aplicația ta de educație financiară: înveți finanțe personale în 5 minute pe zi. De la primul tău buget până la prima acțiune la bursă, Garzoni transformă bugetul, economiile, investițiile, imobiliarele și crypto în peste 150 de lecții scurte pe care chiar le vei termina.

Fără jargon. Fără stres. Doar pași clari care îți construiesc încredere financiară reală, fie că ești începător complet, fie că vrei să-ți duci abilitățile la nivelul următor.

DE CE GARZONI
• Peste 150 de lecții scurte, organizate pe trasee de învățare, de la bazele bugetului la investiții
• The Climb: un traseu financiar personalizat, pas cu pas, construit în jurul obiectivelor tale
• Înveți exersând: exerciții interactive, quiz-uri și simulări de buget
• Tutor AI pentru bani: întreabă orice și primești un răspuns pe înțelesul tău
• Rămâi motivat: XP, monede, misiuni, serii zilnice și clasament global
• Înveți în română sau în engleză

CE VEI ÎNVĂȚA
• Buget: construiește primul tău buget și nu mai trăi de la un salariu la altul
• Economisire: fond de urgență, obiective de economisire și puterea dobânzii compuse
• Investiții pentru începători: cum funcționează acțiunile, fondurile indexate și ETF-urile
• Bazele bursei: acțiuni, dividende și construirea averii pe termen lung
• Bazele crypto: ce sunt cu adevărat Bitcoin și blockchain, fără hype
• Imobiliare: cum funcționează investițiile în proprietăți
• Credit și datorii: scor de credit, plata datoriilor și împrumuturi inteligente
• Psihologia banilor: obiceiurile care îți modelează felul în care cheltuiești și economisești

INSTRUMENTE REALE, NU DOAR TEORIE
• Planificator de buget: cheltuieli pe categorii, cu plicuri de buget
• Calculator de economii: află cât durează să atingi un obiectiv
• Analizor de portofoliu: vezi cum performează cu adevărat investițiile tale
• Explorator de piață: înțelege acțiuni, fonduri și crypto dintr-o privire
• Import extras de cont: încarcă un extras și vezi unde s-au dus banii luna asta
• Scanare bon (Pro): alege o poză cu bonul și Garzoni îl încadrează pe categorii

CONSTRUIEȘTE OBICEIUL
Educația financiară funcționează ca învățarea unei limbi străine: puțin în fiecare zi bate mult o dată pe lună. Memento-urile zilnice și alertele de serie îți păstrează lecția de 5 minute pe drumul cel bun. Recomandă un prieten și amândoi primiți recompense.

ÎNTREBĂRI FRECVENTE
Este Garzoni gratuit? Da. Traseul Finanțe de bază (25 de lecții) este gratuit, cu 5 întrebări pe zi pentru tutorul AI. Garzoni Plus adaugă Finanțe personale, Mentalitate financiară și Abilități financiare de zi cu zi, un traseu de învățare personalizat și 50 de întrebări pe zi pentru tutorul AI. Garzoni Pro deblochează toate traseele, inclusiv Imobiliare, Crypto și Forex, plus tutorul vocal și scanarea bonurilor.
Am nevoie de cunoștințe financiare? Deloc. Lecțiile pornesc de la zero și cresc odată cu tine.
Cât durează o lecție? Aproximativ 5 minute, perfecte pentru navetă sau pauza de cafea.
Este consultanță financiară? Nu. Garzoni este o aplicație de educație financiară. Noi te învățăm abilitățile; deciziile îți aparțin.

Începe gratuit azi. Stăpânește-ți banii, lecție cu lecție.
```

---

## App Store and Google Play — English (US) (Play live 2026-12-23; iOS ships with 1.2.3)

Growth plan 2.2: most users are outside the UK, and the US storefront falls back to the en-GB
listing (pounds, UK spelling). Title `Garzoni: Learn Money & Finance`, subtitle `Investing &
Budgeting Lessons`; promo text matches en-GB. Kept as the control for the 1.2.4 en-GB title test.

| Field | Value | Limit |
|---|---|---|
| Keywords (iOS) | `personal,financial,literacy,course,quiz,beginner,stocks,crypto,saving,credit,debt,retirement,401k` | 97/100 bytes |

Description = the en-GB text with US spelling (personalized, categorize, leveling, canceled),
`$1,000` for `£1,000`, "paycheck to paycheck", "lines" for "queues", and the iOS price block
replaced by "Garzoni Plus and Garzoni Pro are available as monthly or yearly subscriptions. Prices
are shown in your local currency before you subscribe." (US price points are set per storefront;
quote them only after checking App Store Connect.) The iOS copy lives in `mobile/store.config.json`
under `en-US` and ships with the next `eas metadata:push`. Play en-US was created 2026-12-23 from the
live en-GB text with the same changes (no price block on Play). Before relying on the extra keyword field, check
Apple's current table of which locales each storefront indexes.

## What's new — 1.2.4

en (en-GB and en-US):

```
What's new in 1.2.4
• Your first course is quicker: five lessons, six short screens each
• Explanations stay on screen until you're ready to move on
• Turn on a daily reminder from inside your first lesson
• Updated facts and figures across the lessons
• Bug fixes and polish
```

ro:

```
Noutăți în 1.2.4
• Primul curs e mai rapid: cinci lecții, câte șase ecrane scurte
• Explicațiile rămân pe ecran până ești gata să continui
• Poți activa memento-ul zilnic chiar din prima lecție
• Date și cifre actualizate în lecții
• Remedieri și îmbunătățiri
```

Sent 2026-12-28: Play production vc24 (notes under en-US only) and iOS build 10 uploaded, awaiting
"Submit for review" in App Store Connect.

## What's new — 1.2.3

en:

```
What's new in 1.2.3
• Turn on reminders right at the end of your first lesson
• Your evening reminder is set the moment you finish a lesson
• Reminders follow your own time zone
• Bug fixes and polish
```

ro:

```
Noutăți în 1.2.3
• Poți activa memento-urile chiar la finalul primei lecții
• Memento-ul de seară se setează imediat ce termini o lecție
• Memento-urile respectă fusul tău orar
• Remedieri și îmbunătățiri
```

Shipped: Play production vc23 and iOS build 9 submitted, 2026-12-23. The Play MCP files release
notes under en-US only; en-GB and ro go in through Play Console.

## What's new — 1.2.1

en:

```
Cleaner rating prompt. Voice tutor rebuilt on a newer audio engine. Money now shows in pounds across the tools. Fewer permissions: Garzoni no longer asks for camera access on Android.
```

ro:

```
Solicitare de evaluare simplificată. Tutorul vocal folosește un motor audio nou. Sumele apar acum în lire sterline în toate instrumentele. Mai puține permisiuni: pe Android, Garzoni nu mai cere acces la cameră.
```
