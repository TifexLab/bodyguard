// Raw UART sniffer for an unknown RFID module (e.g. 7941W).
// Wiring (ESP32): module TX -> GPIO19, module GND -> GND, module power per its label.
// Optional: module RX <- GPIO23 (not needed just for reading).
// Open the Serial Monitor at 115200. Every 6 s the baud rate changes; touch a tag to the
// antenna the whole time. Lines show HEX and ASCII of whatever bytes arrive.

#include <Arduino.h>

constexpr int RX_PIN = 19;
constexpr int TX_PIN = 23;
const long BAUDS[] = {9600, 115200, 57600, 38400, 19200, 4800};
constexpr int NB = sizeof(BAUDS) / sizeof(BAUDS[0]);
constexpr unsigned long SLOT_MS = 6000;

int slot = -1;
unsigned long slotStart = 0;
unsigned long lastByte = 0;
int col = 0;

void nextBaud() {
  slot = (slot + 1) % NB;
  Serial2.end();
  Serial2.begin(BAUDS[slot], SERIAL_8N1, RX_PIN, TX_PIN);
  slotStart = millis();
  Serial.printf("\n=== baud %ld (touch a tag now) ===\n", BAUDS[slot]);
  col = 0;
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
    if (millis() - lastByte > 200 && col > 0) { Serial.println(); col = 0; }
    lastByte = millis();
    Serial.printf("%02X ", b);
    col++;
    if (b >= 32 && b < 127) Serial.printf("(%c) ", b);
  }
  if (millis() - slotStart > SLOT_MS) nextBaud();
}
