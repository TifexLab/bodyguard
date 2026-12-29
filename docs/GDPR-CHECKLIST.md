# GDPR a bezpečnosť: kontrolný zoznam (stav 29. 12. 2026)

Hotové sú odškrtnuté. Zoznam vznikol z kontroly nastavení jednotlivých služieb. Nie je to právne poradenstvo; pred pilotom ho prejde zodpovedná osoba školy alebo právnik.

## Google Cloud / Firebase (projekt bodyguard-5a327)
- [x] Poloha databázy `eur3` (EÚ), funkcie `europe-west1`
- [x] Storage nie je zapnutý
- [x] Firebase Service Data Setting vypnuté
- [x] Google Analytics odpojená od projektu (v kóde sa nepoužívala)
- [x] Záznamy (Logging): `_Default` 30 dní, `_Required` 400 dní (pevne); funkcie logujú len chybové kódy a id škôl
- [x] Prístupy (IAM) prejdené: dva účty Owner, predvolené servisné účty, `claude-deployer`
- [x] DPA: Firebase Data Processing and Security Terms sú súčasťou zmluvy (firebase.google.com/terms/data-processing-terms)
- [ ] Zrušiť kľúč servisného účtu `claude-deployer` pred pilotom (IAM, Service Accounts, Keys)
- [ ] Zapnúť denné zálohy Firestore s uchovávaním 7 dní pred pilotom a doplniť vetu do zásad (dnes nie sú, PITR vypnuté)
- [ ] Obmedziť roly Editor (Legacy) predvolených servisných účtov na presné práva (po otestovaní)
- [ ] Dvojfaktorové overenie na obidvoch účtoch s rolou Owner

## Resend (e-maily)
- [x] Región Írsko (EÚ), doména `kidgate.org` overená
- [x] Sledovanie otvorení a kliknutí vypnuté
- [x] API kľúč `kidgate-functions`: len odosielanie, len doména `kidgate.org`
- [x] Dvojfaktorové overenie zapnuté
- [x] DPA (Settings, Documents) uložená; platí od registrácie účtu (24. 12. 2026)
- [ ] Záznam `_dmarc` v DNS (nepovinné)

## Vercel (web)
- [x] Function Region Frankfurt (fra1), nové nasadenie
- [x] Analytics a Speed Insights vypnuté
- [x] Dvojfaktorové overenie zapnuté
- [ ] Prejsť na plán Pro pred pilotom (Hobby je len nekomerčný a DPA sa naň nevzťahuje)
- [ ] Stiahnuť DPA (vercel.com/legal/dpa) po prechode na Pro
- [ ] Skontrolovať ukážkové nasadenia (Preview) a Deployment Protection

## GitHub
- [ ] Repozitár `TifexLab/bodyguard` je súkromný, dvojfaktorové overenie na organizácii

## Dokumenty a procesy
- [ ] Zmluva so školou o spracúvaní osobných údajov (čl. 28 GDPR)
- [ ] Záznam o spracovateľských činnostiach (čl. 30)
- [ ] Krátke posúdenie vplyvu na ochranu údajov (DPIA), údaje detí
- [ ] Postup pri úniku údajov (oznámenie škole bez zbytočného odkladu, škola úradu do 72 hodín)
- [ ] Postup pri žiadostiach dotknutých osôb (prístup, oprava, vymazanie)
- [ ] Text pre školu na informovanie rodičov
- [ ] Zodpovedná osoba školy skontroluje zásady a podmienky
- [ ] IČO doplniť do `apps/web/lib/legal.ts` po registrácii firmy

## Aplikácia
- [x] Zásady ochrany údajov a podmienky používania (SK, EN, UK), odkazy v pätičke, súhlas pri registrácii
- [x] Zmazanie dieťaťa a účtu priamo v aplikácii (podržať na potvrdenie)
- [ ] Automatické mazanie starých záznamov o vyzdvihovaní podľa dohody so školou
- [ ] Export údajov na požiadanie (prenosnosť)
