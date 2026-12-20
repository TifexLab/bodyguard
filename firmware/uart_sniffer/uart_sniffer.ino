// Raw UART sniffer for an unknown RFID module (e.g. 7941W).
// Wiring (ESP32): module TX -> GPIO19, module GND -> GND, module power per its label.
// Optional: module RX <- GPIO23 (not needed just for reading).
// Open the Serial Monitor at 115200 and touch a tag to the antenna.
//
// FIXED_BAUD != 0 keeps one baud rate. Set it to 0 to cycle through several rates every 6 s.
// Every burst of bytes is printed as HEX; if it looks like the 7941W frame
//   02 LEN TYPE UID... XOR 03   (XOR of LEN..UID), the sketch also checks the sum and prints the UID.

#include <Arduino.h>

constexpr int RX_PIN = 19;
constexpr int TX_PIN = 23;
constexpr long FIXED_BAUD = 9600;
const long BAUDS[] = {9600, 115200, 57600, 38400, 19200, 4800};
constexpr int NB = sizeof(BAUDS) / sizeof(BAUDS[0]);
constexpr unsigned long SLOT_MS = 6000;

int slot = -1;
unsigned long slotStart = 0;
unsigned long lastByte = 0;
uint8_t buf[64];
int n = 0;

void flushLine() {
  if (n == 0) return;
  for (int i = 0; i < n; i++) Serial.printf("%02X ", buf[i]);
  if (buf[0] == 0x02 && n >= 5 && buf[1] == n && buf[n - 1] == 0x03) {
    uint8_t x = 0;
    for (int i = 1; i < n - 2; i++) x ^= buf[i];
    if (x == buf[n - 2]) {
      Serial.printf("\n  frame OK  type=%02X  uid=", buf[2]);
      for (int i = 3; i < n - 2; i++) Serial.printf("%02X", buf[i]);
    } else {
      Serial.printf("\n  frame shape ok but checksum differs (calc %02X)", x);
    }
  }
  Serial.println();
  n = 0;
}

void nextBaud() {
  slot = (slot + 1) % NB;
  long baud = FIXED_BAUD ? FIXED_BAUD : BAUDS[slot];
  Serial2.end();
  Serial2.begin(baud, SERIAL_8N1, RX_PIN, TX_PIN);
  slotStart = millis();
  Serial.printf("\n=== baud %ld (touch a tag now) ===\n", baud);
}

void setup() {
  Serial.begin(115200);
  delay(300);
  Serial.println("UART sniffer ready");
  nextBaud();
}

void loop() {
  while (Serial2.available()) {
    int b = Serial2.read();
    if (millis() - lastByte > 100) flushLine();
    lastByte = millis();
    if (n < (int)sizeof(buf)) buf[n++] = (uint8_t)b;
  }
  if (n > 0 && millis() - lastByte > 100) flushLine();
  if (!FIXED_BAUD && millis() - slotStart > SLOT_MS) nextBaud();
}
