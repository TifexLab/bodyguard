# Hardvér: plán (stav 25. 12. 2026)

Zápis rozhodnutí a nápadov. Čo sa už stavalo, je v `firmware/` a `hardware/`. Zatiaľ sa nič nové nestavia, kým nedorazia súčiastky.

## Súčasný stav
- **Čítačka pri vrátnici** (ESP32 + GM65 + čítačka čipov 7941W + LED pásiky + bzučiak): firmvér `firmware/bodyguard_reader` (`BOARD_PCB 2`), doska `hardware/pcb`. QR kód a čip sa posielajú cez Wi-Fi (hotspot z tabletu) na server. Funguje na prepojovacej doske, doska je navrhnutá a čaká na výrobu.
- **Čítačky čipov v triedach** (nové): školy nemusia mať Wi-Fi, preto zbernica CAN do jedného hlavného ESP32 pri vrátnici.

## Zbernica CAN pre čítačky v triedach
- **Princíp:** jeden kábel po strope chodby od vrátnice (CAN H, CAN L, +12 V, GND, ostatné vodiče rezerva). V každej triede uzol, ktorý po prečítaní čipu pošle správu s číslom uzla. Hlavné ESP32 pri vrátnici ich prijme a pošle na server. Server podľa tabuľky „uzol → trieda" vie, kde sa dieťa nachádza.
- **Rýchlosť** 125 kbit/s, dĺžka zbernice do 500 m. Odbočky do 3 až 5 m, najlepšie kábel pretiahnuť cez uzol (vstup a výstup na svorkách). Rezistor 120 Ω len na dvoch koncoch.
- **Napájanie:** 12 V po kábli, v každom uzle menič MP1584 na 5 V. Poistka pri vrátnici.
- **Uzol pod stropom** pri dverách triedy (ESP32-C3, CAN modul SN65HVD230, menič, svorky v krabičke). **Čítačka PN532 (UART)** v malej krabičke pri dverách vo výške rúk, štvorvodičový kábel (5 V, GND, TX, RX) do 2 až 3 m. RC522 sa na dlhší kábel nehodí (SPI), použiť len v jednej krabičke s uzlom.
- **Hlavné ESP32:** vlastný CAN modul, TX GPIO16, RX GPIO17. Formát čísla čipu rovnaký ako doteraz (4-bajtový UID ako 10-ciferné desiatkové číslo).
- **Objednané:** 2× ESP32-C3, 4× CAN Waveshare SN65HVD230 (3,3 V), PN532, MP1584. Čakajú na dodanie.
- **Prototyp firmvéru:** `firmware/can_prototype` (uzol a hlavné ESP32, skúšobný režim bez čítačky). Preložené, na hardvéri neskúšané.

## Na rozhodnutie / doplnenie
- Tabuľka „uzol → trieda" v aplikácii (správa čítačiek) a posielanie čísla uzla na server. Zatiaľ nie je.
- Prvé priloženie čipu v triede/SKD zaznamená prítomnosť, ďalšie ide do šatne, potom na vrátnicu (pravidlá už sú v serveri, uzol by len dodal polohu).
- Overiť, či RC522/PN532 prečíta školské čipy z dostatočnej vzdialenosti.
- 120 Ω rezistor na moduloch: na módulech v strede zbernice odpájkovať.

## Doska v4: všetko na jednej doske (118 × 55 mm)
GM65 s kamerou a 7941W sú ako v pôvodnom návrhu uprostred, ESP32 vľavo a **modulový priestor je vpravo od 7941W**. Zapájkované priamo do dosky: **CAN modul SN65HVD230** (26,92 × 10,24 mm, piny 3.3V, GND, CAN RX, CAN TX), **MP1584** (22 × 17 mm, 4 pady IN+ IN− OUT+ OUT−, polohu padov overiť na module, parametre `MP_INSET_X/Y`), **tri svorky 5,08 mm** (VSTUP 12 V, ZBERNICA 12 V, ZBERNICA CAN), D1, C1 a LED kontrolka. CAN RX a TX idú cestami z pinov ESP32 P17 a P16 pod GM65 a 7941W; GND ide cestou, **3V3 jedným drôtom** z padu 3V3 pri 7941W do padu 3.3V modulu. Hlavička CANL/CANH na module sa spojí dvoma drôtmi so svorkou ZBERNICA CAN. Poradie vývodov je pri svorkách 12 V opačné (VSTUP: +12 V, GND; ZBERNICA: GND, +12 V), čo je popísané na doske. Cesty sú nakreslené a skontrolované (`make_pcb.py`). Firmvér hlavného ESP32: CAN TX GPIO16, CAN RX GPIO17.

DC zásuvka (panelová, 13 × 9 × 10 mm, ploché očká 2 mm s dierkou): sedí pri južnej hrane dosky pod CAN modulom (115 × 55 mm), otvorom dole ako USB. Zadné očko (stredný kolík, +12 V) a bočné očko (plášť, GND) sa ohnú o 90° a spájkujú do dvoch padov, stredné očko sa odreže. +12 V z predného očka vedie jeden drôt do padu IN+ meniča MP1584. MP1584 sa spájka súčiastkami dole (pohľad ako zospodu), preto je v osadení IN vľavo a OUT vpravo.

Napájanie: adaptér 12 V cez poistku 2 A do svorky VSTUP 12 V, MP1584 (nastaviť na 5,2 V multimetrom pred zapojením), D1 do 5 V rozvodu.

## Nápad: GM65 mimo dosky
GM65 má UART (4 vodiče: 5 V, GND, TX, RX) a samostatný kábel ku kamere. Mohol by byť pripojený ku hlavnej doske káblom (2 až 3 m) a namontovaný nezávisle pri skle. Doska sa tým zmenší (odpadá výrez, stĺpiky a plocha pre GM65). To isté platí pre čítačku 7941W a LED pásiky. Doska ostane len s ESP32, svorkami/padmi, napájaním a CAN modulom. Zatiaľ len nápad, doska v1 ostáva.
