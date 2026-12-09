# Špecifikácia: aplikácia na vyzdvihovanie detí (MŠ / ZŠ / SKD)

> **Pracovný názov:** BodyGuard (názov držať na jednom mieste v konfigurácii; po zistení dostupnosti domény sa môže zmeniť)
> **Pre:** Claude Code. Tento dokument je zdroj pravdy. Verzia 2: koncept rolí a toku upravený podľa rozhodnutí majiteľa (kapitola 14 má prednosť pred zvyškom).
> **Vizuálna predloha:** `docs/mockup.html` (klikateľný náhľad, otvoriť v prehliadači).

---

## 1. Cieľ

Zrýchliť a zbezpečniť vyzdvihovanie detí zo škôlky, školy alebo školského klubu (SKD) a odľahčiť vrátnicu.

**Ako to funguje v skratke:**
1. Rodič (alebo schválený člen rodiny) príde ku škole a v aplikácii klikne **„Vyzdvihnúť [meno dieťaťa]“**.
2. Aplikácia vygeneruje **jednorazový QR kód platný 3 minúty**.
3. QR naskenuje **externá čítačka (ESP32)** pri vchode. Žiadosť sa otvorí.
4. Učiteľ(i) triedy dostanú **upozornenie** a po odoslaní dieťaťa kliknú **„Poslané do šatne“**. Žiadosť prejde na záložku „Dieťa opustilo triedu“.
5. Na vrátnici vrátnička vizuálne skontroluje dieťa a rodiča a pri prechode dieťaťa klikne **„Dieťa opustilo školu“**.
6. Každý krok sa zapíše s časom a osobou.

Dôvera v systéme stojí na škole: **účty a deti schvaľuje škola, nie anonymná registrácia.**

---

## 2. Tech stack

| Vrstva | Technológia | Poznámka |
|---|---|---|
| Frontend | Next.js (App Router, TypeScript) ako **PWA** | Hosting na **Vercel**, `apps/web` |
| Auth | Firebase Authentication | E-mail + overenie telefónu (SMS) |
| Databáza | Cloud Firestore | Región **EÚ** (`eur3`) kvôli GDPR |
| Backend logika | Firebase Cloud Functions (TypeScript, `europe-west1`) | QR, routing upozornení, zmeny stavov, reporty |
| Push | Firebase Cloud Messaging (FCM) | Web push, nastavenie **na zariadenie** |
| Súbory | Firebase Storage | Fotky profilov, reporty |
| Excel | `exceljs` v Cloud Function | Neskôr |
| Hardvér | ESP32 + čítačka QR | Neskôr; posiela token na HTTPS endpoint |
| Platby | Stripe | Neskôr (Fáza 3) |
| UI jazyk | Slovenčina + angličtina (`next-intl`) | Ďalší jazyk = nový prekladový súbor |

> **iOS:** web push funguje len ak je PWA pridaná na plochu (iOS 16.4+). Natívna appka (Expo) sa rieši až ak budú problémy.

---

## 3. Roly a oprávnenia

### 3.1 Platformová rola

| Rola | Kód | Popis |
|---|---|---|
| Admin (prevádzkovateľ, vývojár) | `admin` | **Jediný, kto vytvorí školu** a pridá jej riaditeľa. Potom má práva nad všetkými školami, ale nemusí nič robiť. Admin panel: hľadať, meniť roly, mazať používateľov, škôl a tried. Nastavuje sa serverom (custom claim), nie cez UI. |

### 3.2 Roly v škole (jeden používateľ má v škole jednu rolu)

| Rola | Kód | Práva |
|---|---|---|
| Riaditeľ | `director` | Plná správa školy: schvaľuje používateľov a deti, **priraďuje roly**, vytvára triedy, priraďuje učiteľov, blokuje účty, vidí záznamy, nastavenia, čítačky |
| Zástupca | `deputy` | Rovnaké práva ako riaditeľ okrem zrušenia školy a odobratia riaditeľa |
| Asistent | `assistant` | **Rovnaké práva ako zástupca** (správa používateľov, tried, schvaľovanie) |
| Učiteľ | `teacher` | Vidí **všetky triedy**, ale len vo svojich zapína/vypína upozornenia a vybavuje žiadosti. Schvaľuje deti svojej triedy. Môže byť vo viacerých triedach, **len v jednej škole** |
| Vrátnica | `gate` | Obmedzené práva: vidí **zoznam všetkých aktívnych žiadostí** o vyzdvihnutie a potvrdzuje „Dieťa opustilo školu“ |
| Rodič | `parent` | Vidí **iba svoje deti** v danej škole. Nevidí cudzie deti ani iné školy |

Rola Zástupca, Asistent a Riaditeľ sú technicky jedna skupina „vedenie“ (`staffAdmin`) s malými rozdielmi.

### 3.3 Rodina (v rámci školy)

| Rola | Kód | Limit | Práva |
|---|---|---|---|
| Zákonný zástupca | `guardian` | **max. 2** na rodinu | Pridáva/odoberá členov rodiny, generuje QR, vidí celú históriu rodiny |
| Člen rodiny | `member` | bez limitu | Len vidí deti a generuje QR |

- Zákonného zástupcu môže odobrať alebo zablokovať iba vedenie školy. Jeden rodič nemôže odobrať druhého.
- Zákonný zástupca môže odobrať len `member`.

---

## 4. Onboarding a väzby

```
Admin ─ vytvorí ─▶ Školu ─ pridá ─▶ Riaditeľa (pozvánka e-mailom)
Riaditeľ / Zástupca / Asistent ─ schvália + priradia rolu ─▶ ostatných zamestnancov
Riaditeľ / Zástupca / Asistent ─ vytvoria ─▶ Triedy ─ priradia ─▶ Učiteľov
Rodič ─ zadá kód školy ─▶ schválenie účtu ─▶ pridá dieťa (meno + trieda) ─▶ schválenie dieťaťa
```

### 4.1 Registrácia používateľa
- Meno, priezvisko, **overený e-mail**, **overený telefón (SMS)**, súhlas s GDPR. Fotka je voliteľná (viď 14.2).
- Nový používateľ **nemá žiadne možnosti**, kým nie je v škole. Vidí len obrazovku **„Pripojiť sa ku škole“** (zadanie kódu školy) a kontakt: hlavne **škola**, ako **záloha menším písmom e-mail vývojára**. E-mail sa berie z konfigurácie (`NEXT_PUBLIC_SUPPORT_EMAIL`), nie je v kóde.

### 4.2 Pripojenie do školy
- Používateľ zadá **kód školy**, ktorý poskytla škola. Vznikne žiadosť (`pending`).
- Schvaľuje **riaditeľ, zástupca alebo asistent**. Pri zamestnancoch **musia priradiť rolu** (`teacher`, `assistant`, `deputy`, `gate`). Pri rodičoch sa priradí `parent`.
- Po schválení rodič vidí zatiaľ len možnosť **pridať dieťa**.
- Ak žiadosť nikto neschváli, **ostáva v stave `pending`** (nevyprší). Čakajúci používateľ môže škole **poslať e-mailom pripomienku s upozornením na čakajúce žiadosti** (obmedziť počet, napr. 1 pripomienka za 24 hodín).

### 4.3 Dieťa a rodina
- Rodič zadá **meno dieťaťa a triedu** (voľba zo zoznamu tried školy). Počet detí nie je obmedzený. Platí pre jednu školu; v ďalšej škole to rodič zopakuje.
- Dieťa je `pending`, kým ho **neschváli učiteľ danej triedy, vedenie alebo asistent** (potvrdia, že ide o jeho dieťa).
- Po schválení prvého dieťaťa vznikne **rodina** s rodičom ako zákonným zástupcom. Súrodenci patria do jednej rodiny.
- 1. zákonný zástupca pozve 2. zákonného zástupcu a členov rodiny (e-mail/telefón + vzťah). Pozvaný sa musí v škole pripojiť rovnakým postupom (kód školy) alebo cez pozvánku.
- **Ďalších členov rodiny (a 2. zákonného zástupcu) schvaľuje učiteľ** dieťaťa. Právo schváliť majú aj vedenie a asistent, nemusí to byť riaditeľ.

### 4.4 Viac škôl
- Jeden účet môže byť rodičom vo viacerých školách (väzba používateľa na školy, nie 1:1). Zamestnanec je len v jednej škole. UI na prepínanie škôl až vo Fáze 3, dátový model to umožňuje od začiatku.

---

## 5. Triedy

- Triedu vytvára **riaditeľ, zástupca alebo asistent**. Názov je **voľný text, nesmie byť prázdny** (napr. `1A`, `SKD-3B`).
- Učiteľov (a asistentov) do tried priraďuje vedenie. Učiteľ môže byť vo viacerých triedach, v triede môže byť viac učiteľov.
- Učiteľ vidí všetky triedy (len na čítanie), upozornenia mení **len vo svojich**.
- SKD je zatiaľ len pomenovanie triedy. Samostatný prepínač „služba SKD“ a viac SKD skupín až neskôr (Fáza 3).

### 5.1 Upozornenia (per zariadenie)
- Zapnutie/vypnutie upozornení sa nastavuje **na každom zariadení zvlášť** (každé zariadenie má vlastný FCM token a vlastné nastavenie).
- Pri žiadosti o vyzdvihnutie dieťaťa z triedy X dostanú push **učitelia a asistenti triedy X**, ktorí majú aspoň na jednom zariadení upozornenia zapnuté.
- Ak nikto upozornenie nedostal, žiadosť je zvýraznená pre vedenie ako „Nikto neprijal“ (Fáza 2: eskalácia po N minútach).

### 5.2 Nový školský rok
Posun tried 1. septembra, archivácia a vrátenie sú až Fáza 2 (pravidlá ako v predošlej verzii: číslo triedy +1, najvyšší ročník sa archivuje, ručné spustenie aj vrátenie riaditeľom).

---

## 6. Proces vyzdvihnutia

### 6.1 Stavy žiadosti

```mermaid
stateDiagram-v2
    [*] --> created: rodič klikne „Vyzdvihnúť“
    created --> expired: 3 min bez skenu
    created --> cancelled: rodič zruší
    created --> scanned: QR naskenovaný čítačkou
    scanned --> sent_to_locker: učiteľ „Poslané do šatne“
    sent_to_locker --> handed_over: vrátnica „Dieťa opustilo školu“
    scanned --> handed_over: vrátnica „Dieťa opustilo školu“ (učiteľ nepotvrdil)
    expired --> [*]
    cancelled --> [*]
    handed_over --> [*]
```

### 6.2 Generovanie QR (bezpečnosť)
- QR sa generuje **až po kliknutí**, nie je statický.
- QR obsahuje **iba náhodný, podpísaný token** (žiadne meno ani ID v čitateľnej forme).
- Platnosť **3 minúty** (konfigurovateľné v nastaveniach školy), **jednorazový**.
- Token vytvára a overuje **výhradne Cloud Function**. QR sa vygeneruje len pre prihláseného, aktívneho, nezablokovaného používateľa schváleného v škole.
- Rate-limit: max. 10 QR za minútu na používateľa.

### 6.3 Výber detí
- „Vyzdvihnúť všetkých“ = **jeden QR**, ktorý vytvorí žiadosť pre každé dieťa (spoločné `batchId`). Každé dieťa sa routuje podľa svojej triedy.
- Tlačidlo pre každé dieťa zvlášť („Vyzdvihnúť Lukáš“).

### 6.4 Konflikty
- Ak pre dieťa už existuje aktívna žiadosť od iného člena rodiny, ďalší člen uvidí „Lukáša práve vyzdvihuje Mama (od 14:32)“ a nemôže vytvoriť ďalšiu.
- Zablokovanie účtu okamžite zneplatní jeho aktívne QR a žiadosti.

### 6.5 Skenovanie (ESP32 čítačka, neskôr)
- Čítačka s ESP32 pošle naskenovaný reťazec HTTPS POST na endpoint Cloud Function `scanPickupToken` s **API kľúčom zariadenia**.
- Čítačky registruje vedenie školy alebo admin (názov, kľúč uložený ako hash, možnosť zrušiť kľúč).
- Do dodania hardvéru: **testovací endpoint v emulátore**, ktorý sken nasimuluje.

### 6.5a Dieťa odišlo bez potvrdenia učiteľa
- Keď vrátnica pri prechode dieťaťa potvrdí „Dieťa opustilo školu“, žiadosť **zmizne z aktívnej fronty** (aj keď učiteľ „Poslané do šatne“ nepotvrdil).
- V zázname ostane príznak **„opustenie triedy nepotvrdené“** (`teacherUnconfirmed: true`), aby bolo vidno, že učiteľ krok nepotvrdil. V reporte sa také riadky zvýraznia.
- Vrátnica vidí **všetky** aktívne žiadosti (aj tie, pri ktorých učiteľ ešte nepotvrdil, označené „Učiteľ ešte nepotvrdil“) a každú potvrdí rovnakým tlačidlom.

### 6.6 Záznamy
Pri každej žiadosti sa zapisuje: kto vyžiadal (QR) a kedy, čas skenu, **ktorý učiteľ** uvoľnil dieťa z triedy a kedy, **kto na vrátnici** potvrdil prechod a kedy. Ak učiteľ krok nepotvrdil, záznam to uvádza (`teacherUnconfirmed`).

---

## 7. Obrazovky a vzhľad

### 7.1 Vzhľad
- Moderný **čierno-sivý** dizajn: plynulý vertikálny prechod **zospodu hore od čiernej cez odtiene sivej**. **Zelená je len akcent** (tlačidlá, aktívna položka, prepínače). Tokeny sú v `docs/mockup.html`.
- **Ľavé menu** (roletové) podľa roly, dole rozbaľovací profil. Na mobile sa menu zmení na horný pás.
- Všetky texty cez i18n (SK + EN).

### 7.2 Po roliach
- **Neprihlásený:** úvodná stránka s prihlásením a vytvorením konta.
- **Admin:** Školy (vytvoriť školu a pozvať riaditeľa), Používatelia (hľadať, meniť rolu, zmazať), Záznamy. Admin panel platí aj pre školy a triedy.
- **Riaditeľ / zástupca / asistent:** Žiadosti o vyzdvihnutie, Schvaľovanie (zamestnanci s výberom roly, rodičia, deti), Triedy (vytvoriť, priradiť učiteľov), Používatelia, Záznamy, Nastavenia a čítačky.
- **Učiteľ:** **Žiadosti o vyzdvihnutie sú v obrazovke Trieda** (pri svojej triede, záložky **„Čaká na vás“** a **„Dieťa opustilo triedu“**; po „Poslané do šatne“ položka zosivie a zmizne po odovzdaní vrátnicou). Triedy: všetky viditeľné, vlastné zvýraznené s prepínačom upozornení pre toto zariadenie. Profil (zmena mena a telefónu).
- **Vrátnica (tablet):** **zoznam všetkých aktívnych žiadostí** (dieťa, trieda, kto vyzdvihuje, stav: čaká na učiteľa / v šatni) s tlačidlom **„Dieťa opustilo školu“**. Po potvrdení položka zmizne z fronty, v zázname ostane.
- **Rodič:** Moje deti (pridať dieťa), Vyzdvihnúť (QR s odpočtom 3:00, stav v reálnom čase), História. Nový rodič vidí len „Pripojiť sa ku škole“.

---

## 8. Dátový model (Firestore, návrh)

```
users/{uid}
  firstName, lastName, email, emailVerified, phone, phoneVerified,
  photoUrl?, locale, schoolIds[], createdAt
users/{uid}/devices/{deviceId}
  fcmToken, notificationsEnabled, platform, updatedAt

schools/{schoolId}
  name, type?, status: 'active'|'suspended', joinCode,
  settings: { qrTtlSeconds: 180, escalationMinutes: 3, retentionMonths: 12, photoRequiredForQr: false },
  createdBy (admin), createdAt
schools/{schoolId}/members/{uid}
  role: 'director'|'deputy'|'assistant'|'teacher'|'gate'|'parent',
  status: 'pending'|'active'|'blocked', requestedAt, approvedBy?, blockedReason?
schools/{schoolId}/classes/{classId}
  name (non-empty), teacherIds[], archived, createdBy, createdAt
schools/{schoolId}/children/{childId}
  firstName, lastName, classId, familyId?, status: 'pending'|'active', addedBy, approvedBy?
schools/{schoolId}/families/{familyId}
  guardianIds[] (max 2), memberIds[], childIds[]
schools/{schoolId}/families/{familyId}/people/{uid}
  role: 'guardian'|'member', relation?, addedBy, addedAt, status
schools/{schoolId}/invites/{inviteId}
  type: 'staff'|'guardian'|'member', email?, phone?, familyId?, invitedBy, status, expiresAt
schools/{schoolId}/pickupRequests/{requestId}
  childId, classId, familyId, batchId, requestedBy, requestedAt,
  tokenHash, tokenExpiresAt,
  status: 'created'|'expired'|'cancelled'|'scanned'|'sent_to_locker'|'handed_over',
  scannedAt?, readerId?, notifiedUserIds[], teacherUnconfirmed?: bool,
  sentToLockerBy?, sentToLockerAt?, handedOverBy?, handedOverAt?
schools/{schoolId}/readers/{readerId}
  name, apiKeyHash, active, createdBy
schools/{schoolId}/auditLog/{id}
  action, actorId, targetId, details, createdAt
```

> Mená si môže Claude Code upraviť, ale **zachovaj logiku**: max. 2 guardians, tokeny len na serveri a len ako hash, audit, izolácia škôl.

---

## 9. Bezpečnosť

- **Firestore Security Rules** podľa rolí z kapitoly 3. Rodič nikdy nevidí deti, rodiny ani žiadosti iných ľudí. Člen jednej školy nič nevidí v inej škole.
- Citlivé operácie (QR, zmeny stavov, schvaľovanie, blokovanie, vytvorenie školy) **iba cez Cloud Functions**. Rolu `admin` nastavuje server.
- Tokeny v DB len ako **hash**, jednorazové, krátka platnosť. API kľúče čítačiek len ako hash.
- Všetky zmeny rolí, schválenia, blokovania a odobratia sa zapisujú do `auditLog`.
- Testy Security Rules a Functions v **Firebase Emulator Suite**.

---

## 10. Report (Excel), neskôr

Jeden riadok = jedno vyzdvihnutie jedného dieťaťa: dátum, dieťa, trieda, kto vyžiadal, čas skenu, učiteľ a čas, vrátnica a čas, stav. Mesačne automaticky a export za ľubovoľné obdobie. Zvýrazniť riadky bez potvrdenia učiteľa alebo vrátnice.

## 11. GDPR

- Dáta v regióne EÚ. Minimalizácia: o dieťati meno, priezvisko, trieda, voliteľne fotka.
- Súhlas pri registrácii, dostupné zásady ochrany osobných údajov.
- Používateľ môže zmazať účet (záznamy ostávajú anonymizované do konca doby uchovávania). Záznamy sa mažú po `retentionMonths` (default 12).

---

## 12. Fázy vývoja

### Fáza 1 – MVP
- [x] Základ projektu: Next.js PWA + Firebase konfigurácia, Vercel
- [ ] Registrácia (e-mail + SMS), profil
- [ ] Admin vytvorí školu a riaditeľa, kód školy, pripojenie používateľov, schvaľovanie a priraďovanie rolí
- [ ] Triedy a priradenie učiteľov
- [ ] Rodič: pridanie detí, schválenie detí, rodina (2. zákonný zástupca, členovia)
- [ ] QR (3 min, jednorazový), „Vyzdvihnúť všetkých“, testovací sken v emulátore
- [ ] Upozornenia per zariadenie, „Poslané do šatne“, vrátnica „Dieťa opustilo školu“
- [ ] Blokovanie účtov, História, záznamy
- [ ] Security Rules + testy v emulátore, vzhľad podľa náhľadu

### Fáza 2
- [ ] ESP32 čítačka (registrácia zariadení, endpoint)
- [ ] Mesačný Excel report + export
- [ ] Eskalácia nepotvrdených žiadostí
- [ ] Posun školského roka
- [ ] Audit log v administrácii

### Fáza 3
- [ ] Stripe predplatné pre školy
- [ ] SKD skupiny a prepínač služby
- [ ] UI na prepínanie škôl pre rodiča
- [ ] Prípadne natívna appka

---

## 13. Otvorené otázky

1. Fotka používateľa: zatiaľ voliteľná (viď 14.2).
2. Kto platí (škola / zriaďovateľ / rodičia), až pri Stripe.
3. Eskalácia: ak žiadosť nikto nepotvrdí, kedy a komu sa pripomenie (Fáza 2, čas nastaviteľný v škole).

---

## 14. Rozhodnutia majiteľa (majú prednosť)

1. **PWA**, nie natívna appka (Expo až pri problémoch s push na iOS).
2. **Fotka** je zatiaľ voliteľná. Prepínač „fotka povinná pre vygenerovanie QR“ v nastaveniach školy (default vypnuté), meniteľný bez zmeny kódu.
3. **Platby / Stripe** až Fáza 3. Nič z platieb teraz neimplementovať.
4. **Dochádzka (ranný príchod): nie**, len vyzdvihnutie.
5. **Jeden účet pre viac škôl** (rodič): dátový model to umožňuje, UI neskôr. **Učiteľ len v jednej škole.**
6. **Názov:** BodyGuard, zatiaľ Vercel doména zadarmo.
7. **Jazyky:** slovenčina + angličtina od začiatku, `next-intl`, jazyk volí používateľ (default podľa prehliadača).
8. **Admin** je jediný, kto vytvára školy. **Asistent** má práva zástupcu. **Vrátnica** je samostatná obmedzená rola.
9. **QR platí 3 minúty.** Skenuje ho **externá ESP32 čítačka** (neskôr).
10. **Upozornenia sú per zariadenie.**
11. **Pripojenie kódom školy**, schválenie vedením; deti pridáva rodič a **schvaľuje ich učiteľ/vedenie**.
12. **Vzhľad:** čierno-sivý prechod, zelený akcent, ľavé menu (`docs/mockup.html`).
13. Neschválená žiadosť o pripojenie ostáva `pending` a používateľ môže škole poslať e-mailovú pripomienku o čakajúcich žiadostiach.
14. Excel report a mazanie záznamov po 12 mesiacoch: neskôr.
15. Žiadosti o vyzdvihnutie sú v obrazovke Trieda a vrátnica má zoznam všetkých žiadostí. Ak vrátnica potvrdí odchod dieťaťa bez potvrdenia učiteľa, položka zmizne z aktívnej fronty a v zázname ostane „opustenie triedy nepotvrdené“.
16. Ďalších členov rodiny schvaľuje učiteľ (nemusí riaditeľ).
17. Kontakt na obrazovke „Pripojiť sa ku škole“: hlavne škola, e-mail vývojára ako záloha menším písmom (z konfigurácie).

## 15. Infraštruktúra

- **GitHub:** https://github.com/TifexLab/bodyguard (vetva `main`)
- **Vercel:** napojený na repozitár, frontend `apps/web` (Root Directory `apps/web`).
- **Firebase / Google Cloud projekt ID:** `bodyguard-5a327` (región EÚ, Firestore `eur3`).
- Vývoj najprv **lokálne s Firebase Emulator Suite**. Ostré nasadenie až keď to majiteľ povie.
- Prístupy (service account JSON) sú v premennej prostredia `GOOGLE_APPLICATION_CREDENTIALS_JSON`. **Nikdy ich neukladaj do repozitára ani do výstupov.** Do `.gitignore` patria `.env*`, kľúče a `serviceAccount*.json`.
- Štruktúra: `apps/web`, `functions`, `firestore.rules`, `firestore.indexes.json`, `firebase.json`, `docs/`, `CLAUDE.md`, `SPEC.md`.

## 16. Pokyny pre Claude Code

- Komunikácia s majiteľom po slovensky, kód a komentáre v angličtine, UI texty cez i18n (SK + EN).
- Pri nejasnostiach sa pýtaj, nevymýšľaj obchodné pravidlá.
- Každú Cloud Function a Security Rules pokry testami (Emulator Suite).
- Pred každým commitom a pushom ukáž majiteľovi, čo ideš spraviť, a počkaj na potvrdenie.
- Udržuj `CLAUDE.md` s príkazmi a odkazom na tento súbor.
