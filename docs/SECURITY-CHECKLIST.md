# Bezpečnosť a súlad – kontrolný zoznam

Postupujeme bod po bode. Stav: `[x]` hotovo, `[~]` rozpracované, `[ ]` čaká. Právnu časť (B) robíme až po založení firmy.

## A. Technická bezpečnosť (robíme teraz)

Zistenia z kontroly (22. 12. 2026):
- Závislosti: `functions` 0 zraniteľností. `apps/web` malo 4 vysoké (balík `@grpc/grpc-js` cez `firebase`) – opravené aktualizáciou na firebase 13.5.1, teraz 0.
- Web: z hlavičiek je nastavené len HSTS. Chýba CSP, X-Frame-Options, X-Content-Type-Options, Referrer-Policy, Permissions-Policy.
- Firebase App Check nie je zapnutý (v logoch funkcií `app: MISSING`).
- V repozitári nie sú kľúče ani `.env` (len `.env.example`). Kľúče čítačiek sa ukladajú ako SHA-256 hash, porovnanie je v konštantnom čase.
- Obmedzenie pokusov existuje pri zlých kódoch školy (`members.ts`) a pri počtoch (deti, čítačky, kódy rodiny). Chýba pri skenovaní QR a pri čítačkách.

Kroky:
1. [x] Aktualizovať závislosti webu (`npm audit fix`), overiť build a e2e.
2. [ ] Bezpečnostné hlavičky webu (CSP, HSTS už je, X-Frame-Options/frame-ancestors, nosniff, Referrer-Policy, Permissions-Policy s `camera=(self)` kvôli skeneru). Overiť, že appka, kamera a Firebase fungujú.
3. [ ] Firebase App Check (reCAPTCHA Enterprise alebo v3) na funkcie a Firestore; najprv v režime sledovania, potom vynútiť. Čítačky (ESP32) volajú HTTP funkciu s kľúčom, tie sa App Check netýkajú.
4. [ ] Obmedzenie počtu pokusov: skenovanie QR (`scanPickup`), `scanPickupToken` podľa čítačky a IP, pripojenie ku škole, odoslanie žiadostí.
5. [ ] Revízia pravidiel Firestore: prejsť všetky `allow`, doplniť testy pre prístup medzi školami a pre každú rolu (rodič nesmie vidieť cudzie deti, učiteľ cudziu školu).
6. [ ] Mazanie starých záznamov (napr. `pickupRequests` po N mesiacoch, plánovaná funkcia) a export údajov na žiadosť. Dĺžku uchovávania určí škola.
7. [ ] Kľúče a prístupy: vymeniť kľúč čítačky, ktorý bol raz vložený do chatu; po dokončení prác zrušiť kľúč nasadzovacieho účtu `claude-deployer` (alebo mu odobrať práva); skontrolovať, kto má prístup k Firebase, Vercelu a GitHubu.
8. [ ] Povinné overenie e-mailu pred akýmkoľvek prístupom k údajom detí (skontrolovať pravidlá a funkcie).
9. [ ] Zálohy Firestore (plánovaný export) a postup obnovy.
10. [ ] Záznamy a upozornenia: prehľad chýb funkcií (Cloud Logging), upozornenie pri zvýšenom počte zamietnutých skenovaní.
11. [ ] Dvojstupňové overenie (TOTP cez Authenticator) cez Identity Platform; povinné aspoň pre predstihové vyzdvihnutie a pre vedenie školy.
12. [ ] Skúška prieniku podľa OWASP (prejsť zoznam: autorizácia, vstupy, session, nastavenia hlavičiek).

## B. Súlad a právne dokumenty (po založení firmy)

13. [ ] Údaje prevádzkovateľa (meno, adresa, IČO, kontakt) – podmienky a pätička.
14. [ ] Zásady ochrany osobných údajov (SK, EN, UK) a odkaz v pätičke a pri registrácii.
15. [ ] Podmienky používania.
16. [ ] Zmluva o spracúvaní osobných údajov so školou (škola prevádzkovateľ, BodyGuard sprostredkovateľ), zoznam subdodávateľov (Google Firebase, Vercel, Resend).
17. [ ] Posúdenie vplyvu na ochranu údajov (DPIA) pre údaje detí.
18. [ ] Cookies: appka používa len technické úložisko na prihlásenie; ak pribudne analytika, doplniť súhlas.
19. [ ] Prístupnosť (kontrast, popisy, klávesnica) – dobrá prax.
20. [ ] Kontrola dokumentov právnikom.
