# Prototyp zbernice CAN: uzly v triedach + hlavné ESP32

Dva programy (Arduino IDE, žiadne cudzie knižnice):

- `can_node/can_node.ino`: **uzol v triede**, ESP32-C3 + PN532 (UART) + CAN modul SN65HVD230. Prečíta čip a pošle ho po zbernici s číslom uzla.
- `can_master/can_master.ino`: **hlavné ESP32** pri vrátnici + CAN modul. Počúva zbernicu a vypisuje čipy a stav uzlov do monitora. (Odosielanie na server pribudne až po úspešnom teste.)

Oba sa dajú preložiť (overené prekladačom pre ESP32-C3 aj ESP32, jadro esp32 3.3.x), ale **na skutočnom hardvéri zatiaľ neboli vyskúšané**.

## Arduino IDE
- Uzol: Tools → Board → **ESP32C3 Dev Module**, **USB CDC On Boot: Enabled** (inak monitor nič neukáže), monitor 115200.
- Hlavné: Board → **ESP32 Dev Module**, monitor 115200.
- V `can_node.ino` nastavte `NODE_ID` (1 = prvá trieda, 2 = druhá…).

## Zapojenie na stole
**Uzol (ESP32-C3 SuperMini)**

V `can_node.ino` je prepínač `NODE_PCB`: **1** = plošný spoj uzla z `hardware/pcb/make_node_pcb.py` (predvolené), **0** = voľné drôty na breadboarde. Piny sa líšia:

| | NODE_PCB 1 (doska) | NODE_PCB 0 (breadboard) |
|---|---|---|
| CAN TX (do modulu) | GPIO10 | GPIO6 |
| CAN RX (z modulu) | GPIO7 | GPIO7 |
| ESP RX (z TX čítačky) | GPIO3 | GPIO4 |
| ESP TX (do RX čítačky) | GPIO4 | GPIO3 |

Modul CAN: 3.3V na 3V3 a GND na GND. TX ide na TX a RX na RX (nie prekrížene). PN532 (UART/HSU, DIP prepínače do polohy UART): jeho napájanie na 3V3, GND na GND, **TX čítačky** na ESP RX a **RX čítačky** na ESP TX podľa tabuľky. Na doske sú to svorky „TX čít.“ a „RX čít.“. Popisy pinov sa pri moduloch líšia (SDA/SCL/TXD/RXD), preto ich pri zapájaní skontrolujte v návode k modulu, alebo mi pošlite fotku.

**Hlavné ESP32 (38-pinové)**

| CAN modul | ESP32 |
|---|---|
| 3.3V | 3V3 |
| GND | GND |
| CAN TX | GPIO16 |
| CAN RX | GPIO17 |

**Zbernica:** CAN H na CAN H, CAN L na CAN L, GND na GND (spoločná zem). Na **oboch koncoch** zbernice musí byť rezistor 120 Ω medzi CAN H a CAN L (väčšina modulov ho má už na doske alebo na jumperi, skontrolujte). Pri troch a viac uzloch ho majú mať len dva krajné.

## Test krok za krokom
1. **Bez čítačky:** v `can_node.ino` nastavte `SIMULATE_CHIP 1`, nahrajte uzol aj hlavné ESP32. Hlavné ESP32 by malo vypísať `node 1 online (...)` a každých 8 s `node 1 chip 3039317258`.
2. Ak sa nič nevypíše, skontrolujte najprv zem, CAN H/L (nezamenené) a rezistory 120 Ω. Uzol pri neúspešnom odoslaní vypíše `CAN send FAILED`.
3. **S čítačkou:** `SIMULATE_CHIP 0`. Po priložení čipu uzol vypíše `chip B5 28 4D 0A -> sent on CAN` a hlavné ESP32 `node 1 chip 3039317258` (rovnaký formát čísla čipu ako pri čítačke na vrátnici).
4. Vytiahnite napájanie uzla: hlavné ESP32 po 15 s vypíše `node 1 OFFLINE`.

## Správy na zbernici (125 kbit/s)
- `0x100 + číslo uzla`: čip, dáta `[dĺžka UID, UID…]`
- `0x200 + číslo uzla`: pulz každých 5 s, dáta `[príznaky, čas behu v sekundách (4 bajty)]`, príznak bit0 = čítačka odpovedá

## Ďalšie kroky
Hlavné ESP32 má správy zatiaľ len vypisovať. Po úspešnom teste ich zapojíme do firmvéru čítačky na vrátnici (odoslanie na server s číslom uzla) a do aplikácie pribudne tabuľka „uzol → trieda".
