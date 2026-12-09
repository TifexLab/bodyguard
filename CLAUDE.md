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
- Testy Security Rules (vitest + `@firebase/rules-unit-testing` v emulátore): zatiaľ nie sú, pridajú sa spolu s prvými pravidlami.
- Deploy Firebase: zatiaľ žiadny, len so súhlasom majiteľa.

## Nasadenie
- GitHub: https://github.com/TifexLab/bodyguard, Vercel nasadzuje z tohto repozitára (frontend `apps/web`).
