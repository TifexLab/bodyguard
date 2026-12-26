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
- **Hlavné ESP32:** vlastný CAN modul, TX GPIO17, RX GPIO16. Formát čísla čipu rovnaký ako doteraz (4-bajtový UID ako 10-ciferné desiatkové číslo).
- **Objednané:** 2× ESP32-C3, 4× CAN Waveshare SN65HVD230 (3,3 V), PN532, MP1584. Čakajú na dodanie.
- **Prototyp firmvéru:** `firmware/can_prototype` (uzol a hlavné ESP32, skúšobný režim bez čítačky). Preložené, na hardvéri neskúšané.

## Na rozhodnutie / doplnenie
- Tabuľka „uzol → trieda" v aplikácii (správa čítačiek) a posielanie čísla uzla na server. Zatiaľ nie je.
- Prvé priloženie čipu v triede/SKD zaznamená prítomnosť, ďalšie ide do šatne, potom na vrátnicu (pravidlá už sú v serveri, uzol by len dodal polohu).
- Overiť, či RC522/PN532 prečíta školské čipy z dostatočnej vzdialenosti.
- 120 Ω rezistor na moduloch: na módulech v strede zbernice odpájkovať.

## Doska v4: pady pre modul CAN
Doska v4 má dva pady navyše pre CAN modul hlavného ESP32: **CAN TX (GPIO17)** a **CAN RX (GPIO16)**. 3V3 a GND si modul berie z padov čítačky 7941W (druhý vodič do toho istého padu). Zbernica sa pripája priamo na skrutkovaciu svorku CAN modulu. Firmvér čítačky tieto piny zatiaľ nepoužíva.

## Napájanie (jeden zdroj 12 V)
Adaptér 12 V / 2 A cez poistku 2 A napája všetko. Z neho ide 12 V do meniča **MP1584 mimo dosky** (nastaviť na 5,2 V multimetrom pred pripojením), jeho výstup ide do padov J1 (OUT − a +) a cez diódu D1 do 5 V rozvodu dosky. Ten istý 12 V ide cez svorku do kábla zbernice (+12 V) k uzlom v triedach. Spoločná zem (adaptér, MP1584, doska, kábel zbernice) sa spája na jednom mieste. USB ostáva len na servis (D1 chráni USB). Na doske sú tri rady padov 12 V (adaptér, vstup MP1584, zbernica); svorky sú pri severnej hrane vedľa výrezu kamery (hore adaptér, pod ním kábel zbernice, +12 V vľavo, GND vpravo), pod nimi pady vstupu MP1584; svorky 2-pólové 5,08 mm (diery 1,3 mm), cesty +12 V a GND sú nakreslené. CAN modul SN65HVD230 (26,92 × 10,24 mm, pätica 4 piny 2,54 mm zhora: 3.3V, GND, CAN RX, CAN TX, plus 2-pinová hlavička CANL/CANH) leží v krabici vedľa dosky na štyroch drôtoch, kábel zbernice: CAN H/L zo svorky modulu, +12 V/GND zo svorky dosky. 12 V sa nedotýka 5 V medi dosky. Čítačky v triedach napájajú uzly (každý má vlastný MP1584), nie zbernica priamo.

Strana 4 PDF (`hardware/pcb/out/bodyguard-reader-pcb.pdf`) obsahuje schému zapojenia: adaptér, poistka, MP1584, CAN modul, svorky a farby drôtov.

## Nápad: GM65 mimo dosky
GM65 má UART (4 vodiče: 5 V, GND, TX, RX) a samostatný kábel ku kamere. Mohol by byť pripojený ku hlavnej doske káblom (2 až 3 m) a namontovaný nezávisle pri skle. Doska sa tým zmenší (odpadá výrez, stĺpiky a plocha pre GM65). To isté platí pre čítačku 7941W a LED pásiky. Doska ostane len s ESP32, svorkami/padmi, napájaním a CAN modulom. Zatiaľ len nápad, doska v1 ostáva.
