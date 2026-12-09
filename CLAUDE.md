# BodyGuard

Aplikácia na vyzdvihovanie detí (MŠ / ZŠ / SKD). Zdroj pravdy je [SPEC.md](./SPEC.md), najmä kapitoly 15 (rozhodnutia) a 16 (infraštruktúra).

- Komunikácia s majiteľom: slovensky. Kód a komentáre: angličtina.
- UI texty len cez i18n (SK + EN, ľahko pridať ďalší jazyk).
- Firebase projekt: `bodyguard-5a327`. Vývoj s emulátormi, bez ostrého nasadenia bez súhlasu.
- Žiadne kľúče ani `.env` v repozitári.

## Príkazy
Repozitár: `apps/web` (Next.js PWA + next-intl, vlastný `package-lock.json`, nasadzuje Vercel s Root Directory `apps/web`), `functions` (Cloud Functions, región europe-west1, npm workspace v koreni). `apps/web` zámerne nie je workspace, aby build na Verceli ostal nezávislý.

- `npm install` v koreni (functions + Firebase nástroje) a `npm install --prefix apps/web` (web)
- `npm run dev` – web
- `npm run emulators` – Firebase Emulator Suite (Auth, Firestore, Functions, Storage; UI na :4000; potrebuje Java)
- `npm run build` – functions + web
- `npm run test:rules` – testy Security Rules (vitest + `@firebase/rules-unit-testing`, spustí Firestore emulátor)
- Web proti emulátorom: v `apps/web/.env.local` nastav `NEXT_PUBLIC_USE_EMULATORS=true`, spusti `npm run emulators` a `npm run dev`. Pre ostré Firebase treba `NEXT_PUBLIC_FIREBASE_*` (aj vo Verceli) a zapnuté Email/Password v Firebase Authentication.
- `npm run test:functions` – integračné testy Cloud Functions proti emulátorom (Auth, Firestore, Functions)
- `npm run set-admin -- <email>` – nastaví účtu rolu `admin` (custom claim); s emulátorom nastav `FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099`, inak treba prístup k projektu. Admin vytvára školy na `/admin/schools`.
- Overenie telefónu (SMS) je zatiaľ vynechané, len e-mail.
- Deploy Firebase: zatiaľ žiadny, len so súhlasom majiteľa.

## Nasadenie
- GitHub: https://github.com/TifexLab/bodyguard, Vercel nasadzuje z tohto repozitára (frontend `apps/web`).
