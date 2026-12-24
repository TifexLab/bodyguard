# BodyGuard čítačka QR kódov (ESP32 + GM65)

Zariadenie pri vchode načíta QR kód rodiča, pošle ho na server BodyGuard s kľúčom čítačky a zasvieti zelenú alebo červenú LED.
Server rozhodne, či je kód platný (jednorazový, 3 minúty). Čítačka sama nič nerozhoduje a nemá iný prístup do systému.

**Stav:** firmvér je napísaný, ale v prostredí, kde vznikol, sa nedal preložiť ani vyskúšať na doske. Prvé nahratie a test urobte doma.

## Čo potrebujete
- ESP32 DevKit (38 pinov, USB; doska „ESP32 Dev Module“), skener GM65, 2 LED (zelená, červená), 2 rezistory 220 Ω, aktívny bzučiak 3–5 V
- 5 V napájanie s aspoň 2 A, kondenzátor 470–1000 µF cez 5 V pri skeneri, nepájivé pole a prepojky
- USB kábel s prenosom dát

## Zapojenie

| Z | Na |
|---|---|
| GM65 **VCC** | **5V / VIN** na ESP32 (rovnaký 5 V zdroj) |
| GM65 **GND** | **GND** (spoločná zem) |
| GM65 **TX** | **GPIO16** (RX2) |
| GM65 **RX** | **GPIO17** (TX2) |
| zelená LED + 220 Ω | **GPIO25** → GND |
| červená LED + 220 Ω | **GPIO26** → GND |
| bzučiak (+) | **GPIO27**, (−) na GND |

Bzučiak: pasívny (ten, čo na 5 V len klikne) vyžaduje tón, firmvér ho generuje na GPIO27 (`BUZZER_PASSIVE 1`). Aktívny bzučiak (pípa po pripojení napätia) nastavte cez `BUZZER_PASSIVE 0`.

Hlasnejší zvuk bez ďalších dielov (`BUZZER_BRIDGE 1`): druhý vodič bzučiaka dajte namiesto GND na **GPIO33**. Bzučiak potom hrá medzi dvoma pinmi v protifáze s dvojnásobným rozkmitom napätia. Ak ostane na GND, funguje ako predtým. Ladiť sa dá aj frekvencia (`BUZZER_HZ`, skúste 2000 až 4000). Ešte hlasnejšie: NPN tranzistor (GPIO27 → rezistor 220 Ω až 1 kΩ → báza, emitor na GND, kolektor na mínus bzučiaka, plus bzučiaka na 5V).

### Čítačka čipov 7941W (voliteľná, 125 kHz aj 13,56 MHz)

Predvolený modul vo firmvéri (`CHIP_MODULE_7941W 1`). Číta 125 kHz čipy aj 13,56 MHz (napríklad školské oranžové čipy). Zapojenie je rovnaké ako pri RDM6300:

| Z | Na |
|---|---|
| 7941W **GND** | **GND** |
| 7941W napájanie | podľa popisu na module |
| 7941W **TX** | **GPIO32** (len príjem; zmerané 3,1 V, takže delič netreba) |

- Modul posiela rámec `02 LEN TYPE id… XOR 03` pri 9600 bps. Firmvér skontroluje súčet a číslo čipu vypíše rovnako ako RDM6300: 10-ciferné desatinné číslo z bajtov čipu. Čip 125 kHz s číslom 0012671954 ostane rovnaké číslo, 13,56 MHz čipy majú napríklad `1975338263` alebo `3039317258`.
- Na zistenie čísla čipu bez aplikácie slúži samostatný test `firmware/uart_sniffer/uart_sniffer.ino`.
- Ak používate RDM6300, nastavte v `bodyguard_reader.ino` `CHIP_MODULE_7941W` na `0`.

### Čítačka čipov RDM6300 (voliteľná, 125 kHz)

| Z | Na |
|---|---|
| RDM6300 **5V** | **5V / VIN** |
| RDM6300 **GND** | **GND** (spoločná zem) |
| RDM6300 **TX** | **GPIO32** (len príjem, RX nie je potrebné zapájať) |

- Ak má Váš modul TX na 5 V, dajte na GPIO32 delič (1 kΩ do série a 2 kΩ na GND). Pri väčšine modulov je to len bezpečnejšie.
- Anténa (cievka) musí byť pripojená a mimo kovu. Dosah je približne 3 až 5 cm.
- Bez RDM6300 nastavte v `bodyguard_reader.ino` `CHIP_READER_ENABLED` na `0`.
- Chip sa v monitore vypíše ako 10-ciferné číslo (napr. `0004957158`), rovnaké, aké ukáže USB čítačka. Toto číslo zadáte v aplikácii: škola → Administrácia → **Čipy detí**.
- Čo čip spraví, určuje nastavenie čítačky v aplikácii (**Čítačky QR kódov → Čo robí čip**): *Automaticky* (1. dotyk = dieťa poslané do šatne, 2. dotyk = prešlo vrátnicou), *Trieda* alebo *Vrátnica*.
- Signalizácia: dva krátke pípnutia a zelená = dieťa poslané do šatne, jedno dlhé pípnutie a zelená = prešlo vrátnicou, tri pípnutia a červená = neznámy čip, chýba žiadosť o vyzdvihnutie alebo rodič ešte nie je overený.
- Čip je len pohodlie a evidencia. Rodiča vždy overuje QR kód a vrátnik.

Poznámky:
- Piny na module GM65 si skontrolujte podľa potlače a dátového listu, rozloženie sa môže líšiť. TX skenera ide na RX ESP32 a naopak.
- GM65 nenapájajte z 3,3 V pinu ESP32. Berie až 150–200 mA, preto 5 V a spoločná zem.
- GPIO 6–11 sú vnútorná pamäť a GPIO 0, 2, 12, 15 sú pri štarte citlivé, preto sa nepoužívajú.

## Nastavenie a nahratie (Arduino IDE)
1. **Dosky ESP32 v Arduino IDE:** *Nástroje → Doska → Správca dosiek*, vyhľadajte „esp32“ (od Espressif) a nainštalujte. Ďalšie knižnice netreba, Wi-Fi a HTTP sú súčasťou.
2. V aplikácii: škola → Administrácia → **Čítačky QR kódov** → pridajte čítačku a skopírujte **kľúč** (zobrazí sa len raz).
3. Otvorte súbor `bodyguard_reader.ino` (priečinok `bodyguard_reader` musí obsahovať aj `root_ca.h`). Súbory sa otvoria ako karty.
4. Vytvorte súbor `secrets.h`: skopírujte `secrets.h.example` pod názvom `secrets.h` do toho istého priečinka (v Arduino IDE: *šípka vpravo hore → Nová karta → secrets.h* a vložte obsah šablóny). Doplňte názov a heslo Wi-Fi a kľúč. Tieto údaje píšte len tam, nie do chatu ani do gitu (`secrets.h` je v `.gitignore`).
5. *Nástroje → Doska:* **ESP32 Dev Module**, vyberte správny port a nahrajte (šípka →). Ak nahrávanie zasekne na „Connecting…“, držte na doske tlačidlo **BOOT**, kým sa nezačne zapisovať.
6. Otvorte *Sériový monitor* (115200). Uvidíte „BodyGuard reader ready“. Za minútu sa čítačka v aplikácii zobrazí ako **V prevádzke**.

## Wi-Fi z mobilu (hotspot)
- ESP32 vie len **2,4 GHz**. Na Androide nastavte v hotspote pásmo 2,4 GHz, na iPhone zapnite „Maximalizovať kompatibilitu“.
- Hotspot musí byť zapnutý a telefón odomknutý alebo na nabíjačke. Telefón môže hotspot po čase vypnúť, čítačka sa po jeho zapnutí pripojí sama.
- Spotreba dát je malá (pár stoviek bajtov na sken a minútu na ping).
- Pre nasadenie v škole radšej použite stabilnú sieť školy alebo malý 4G router.

## Nastavenie skenera GM65
- Predvolená rýchlosť je 9600 baudov a skener posiela kód ukončený znakom CR. Firmvér s tým počíta.
- Skener musí skenovať **sám a opakovane** (súvislý režim). Ak po priblížení kódu nepípne, nastavte súvislý režim naskenovaním „Continuous mode“ z návodu k modulu.
- Čítačka ignoruje rovnaký kód počas 4 sekúnd, aby sa jeden kód neposlal dvakrát.

## Signalizácia
- **Zelená LED a dlhé pípnutie:** kód prijatý.
- **Červená LED a tri krátke pípnutia:** zamietnuté (kód už použitý, vypršaný, neznámy) alebo chyba spojenia.
- **Červená bliká pri štarte:** pripája sa k Wi-Fi.
- Keď sa čítačka 10 minút nedostane k serveru, sama sa reštartuje a pripojí znova.

## Overenie bez čítačky
Server môžete vyskúšať aj z počítača (kľúč a kód nahraďte vlastnými):
```
curl -X POST https://europe-west1-bodyguard-5a327.cloudfunctions.net/scanPickupToken \
  -H "Authorization: Bearer bgr1.…" -H "Content-Type: application/json" \
  -d '{"ping":true}'
```
Odpoveď `{"result":"pong"}` znamená, že kľúč platí. Na sken pošlite `{"code":"bg1.…"}`.

## Keď to nejde
- **Vždy červená, v monitore `server: -1`:** chyba spojenia alebo overenia certifikátu. Skontrolujte Wi-Fi a čas (čítačka si ho berie z internetu). Na prvé skúšky môžete v `bodyguard_reader.ino` dočasne nastaviť `ALLOW_INSECURE_TLS 1`, vo vašej škole to nenechávajte zapnuté.
- **`server: 401`:** nesprávny alebo vymenený kľúč. Vygenerujte nový v aplikácii.
- **`server: 429`:** príliš veľa požiadaviek (limit 60 za minútu).
- **Nič sa nedeje po naskenovaní:** skontrolujte TX a RX (sú prehodené?), rýchlosť skenera a súvislý režim.
- **Certifikát:** korenové certifikáty sú v `root_ca.h`. Ak Google zmení reťaz, aktuálny stav ukáže `openssl s_client -showcerts -connect europe-west1-bodyguard-5a327.cloudfunctions.net:443`.

## Bezpečnosť
- Kľúč je uložený v pamäti zariadenia. Ak sa zariadenie stratí, kľúč v aplikácii vymeňte alebo čítačku zrušte, starý kľúč prestane platiť okamžite.
- Čítačka môže iba nahlásiť sken. Kód z inej školy odmietne a nikdy nevypisuje kód ani kľúč do sériového výpisu.
- Používajte samostatnú Wi-Fi sieť pre zariadenia (nie hosťovskú sieť s prihlásením cez portál).

## Vlastná doska (plošný spoj)
Návrh jednostrannej dosky (ESP32 v pätici, lišta pre čítačku čipov 7941W, GM65, dve LED, bzučiak, napájanie) je v `hardware/pcb/`: tlačiteľné PDF `out/bodyguard-reader-pcb.pdf` a skript `make_pcb.py`. Pre túto dosku nastavte v `bodyguard_reader.ino` `BOARD_PCB` na `1`:

| Funkcia | Breadboard (`BOARD_PCB 0`) | Doska (`BOARD_PCB 1`) |
|---|---|---|
| zelená LED | GPIO25 | **GPIO32** |
| červená LED | GPIO26 | **GPIO13** |
| čítačka čipov TX (7941W) | GPIO32 | **GPIO21** |
| bzučiak, druhý vývod | GPIO33 | **GPIO14** |

Ostatné piny sú rovnaké: GM65 TX → GPIO16, GM65 RX → GPIO17, bzučiak GPIO27. Čítačka 7941W má vlastnú anténu a na dosku sa nesadá: prilepí sa k stene krabičky a na dosku idú tri drôty, 3V3, TX a GND (lišta JC, popis je na strane 3 PDF). Modul sa napája z pinu 3V3 ESP32, takže jeho TX neprekročí 3,3 V.

### Nová malá doska s LED pásikmi (`BOARD_PCB 2`)
Tretí návrh dosky (85 × 55 mm, jedna doska na všetko) nesie ESP32 v päticiach, napájanie vľavo (zdierka, kondenzátor, dióda, kontrolka) a **GM65 aj 7941W namontované na stĺpikoch**. GM65 je na štyroch stĺpikoch 5 mm a hlava jeho kamery prechádza výrezom v doske. 7941W je na dvoch vysokých stĺpikoch (asi 20 mm) nad nimi. Vodiče modulov, LED pásikov a bzučiaka idú do padov medzi radmi ESP32. Bzučiak GM65 treba odpájkovať.

Nastavte `BOARD_PCB` na `2` a v Arduino IDE doinštalujte knižnicu **Adafruit NeoPixel** (Správca knižníc).

| Funkcia | Pin ESP32 |
|---|---|
| GM65 RX (ESP32 vysiela) | GPIO19 |
| GM65 TX (ESP32 prijíma) | GPIO18 |
| čítačka čipov TX (7941W) | GPIO21 |
| bzučiak | GPIO27 a GPIO14 |
| LED pásiky k sklu (QR, Wi-Fi: červená) | GPIO4 |
| LED pásiky do vrátnice (čip, Wi-Fi: oranžová) | GPIO2 |

Každý reťazec tvoria dva pásiky po 4 diódy zapojené do série (`LEDS_PER_STRIP`). Do dátového vodiča každého reťazca zapojte rezistor 220 Ω a pásiky napájajte z 5 V.

Svetelné signály:
- **Prečítaný platný QR kód** (pásiky k sklu): zelená „stúpajúca hladina" zdola nahor na oboch pásikoch naraz, potom zhasne.
- **Prečítaný čip** (pásiky do vrátnice): rovnaká zelená. Neznámy alebo neplatný kód alebo čip: červená bliká.
- **Bez Wi-Fi alebo pri pripájaní:** vonku bliká červená, vnútri oranžová. Keď je pripojené, nebliká nič.
- `QR_ALSO_INSIDE` a `CHIP_ALSO_OUTSIDE` zobrazia výsledok aj na druhej strane. `STRIP_B_REVERSED` prepne smer druhého pásika, ak „hladina" nestúpa na oboch stranách rovnako. `LED_BRIGHTNESS` mení jas.
- Spotreba: 16 diód pri 60 z 255 je rádovo desiatky mA. Pri USB napájaní ESP32, GM65, čítačky čipov a pásikov spolu hrozí hranica 500 mA, preto je záložný zdroj 5 V (J1) vhodný.
