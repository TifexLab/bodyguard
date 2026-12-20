// BodyGuard reader (Arduino IDE sketch): ESP32 + GM65 QR scanner + optional chip reader (7941W 125 kHz / 13.56 MHz, or RDM6300 125 kHz).
// Sends every scanned QR code or tapped chip number to the BodyGuard server and signals the result with two LEDs and a buzzer.
// The server only ever receives the code or chip number and the reader key; the device holds no other data.
//
// Wiring (38-pin ESP32 DevKit):
//   GM65 VCC -> 5V (VIN)     GM65 GND -> GND     GM65 TX -> GPIO16 (RX2)     GM65 RX -> GPIO17 (TX2)
//   chip reader (7941W or RDM6300): power per its label, GND -> GND, TX -> GPIO32 (receive only; if its TX is 5 V use a 1k + 2k divider)
//   green LED + 220 ohm -> GPIO25, red LED + 220 ohm -> GPIO26, active buzzer -> GPIO27 (all to GND)
#include <Arduino.h>
#include <HTTPClient.h>
#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <time.h>

#include "root_ca.h"
#include "secrets.h"

static const char ENDPOINT[] = "https://europe-west1-bodyguard-5a327.cloudfunctions.net/scanPickupToken";

static const int SCANNER_RX = 16;  // ESP32 receives from the scanner's TX
static const int SCANNER_TX = 17;
static const int BUZZER = 27;
// 0 = breadboard wiring (LEDs on GPIO25/26, RDM6300 TX on GPIO32, buzzer partner pin GPIO33),
// 1 = the BodyGuard circuit board in hardware/pcb (LEDs on GPIO32/13, RDM6300 TX on GPIO21, buzzer partner pin GPIO14).
#define BOARD_PCB 0
#if BOARD_PCB
static const int LED_GREEN = 32;
static const int LED_RED = 13;
static const int CHIP_RX = 21;     // RDM6300 TX; the reader never receives anything from us, so no TX pin
#else
static const int LED_GREEN = 25;
static const int LED_RED = 26;
static const int CHIP_RX = 32;
#endif

static const uint32_t SCANNER_BAUD = 9600;       // GM65 factory setting
static const uint32_t HEARTBEAT_MS = 60UL * 1000;
static const uint32_t SAME_CODE_MS = 4000;       // ignore the scanner repeating the same code
static const uint32_t OFFLINE_RESTART_MS = 10UL * 60 * 1000;
static const size_t MAX_CODE = 400;
static const uint32_t SAME_CHIP_MS = 3000;       // a chip held at the antenna is read many times per second

// 1 = passive buzzer (needs a tone, the usual small 12 mm one), 0 = active buzzer (beeps on its own when it gets power).
#define BUZZER_PASSIVE 1
// 1 = drive the passive buzzer between two pins in opposite phase (GPIO27 and GPIO33): twice the voltage swing, clearly louder.
// Connect the buzzer's second wire to GPIO33 instead of GND. Wired to GND it still works as before.
#define BUZZER_BRIDGE 1
static const int BUZZER_HZ = 2700;               // near the resonance of most passive buzzers; try 2000-4000 Hz to find the loudest
#if BOARD_PCB
static const int BUZZER_B = 14;                  // the second buzzer pin in bridge mode
#else
static const int BUZZER_B = 33;
#endif

// Set to 0 when no chip reader is connected.
#define CHIP_READER_ENABLED 1
// Which chip reader is connected: 1 = 7941W (UART 9600, reads 125 kHz and 13.56 MHz), 0 = RDM6300 (125 kHz only).
#define CHIP_MODULE_7941W 1

// Set to 1 only for a first test at home if the certificate check fails. Never leave it on at school.
#define ALLOW_INSECURE_TLS 0

static String line;
static uint32_t lastByteAt = 0, lastHeartbeat = 0, lastOnline = 0, lastCodeAt = 0;
static String lastCode;
static String lastChip;
static uint32_t lastChipAt = 0;

// Buzzer: a passive buzzer gets a square wave made by hand (beeps are blocking anyway), an active one just gets power.
#if BUZZER_PASSIVE
static void buzzerBegin() { pinMode(BUZZER_B, OUTPUT); digitalWrite(BUZZER_B, LOW); }
static void beep(int ms) {
  const uint32_t halfUs = 500000UL / BUZZER_HZ;
  for (uint32_t start = millis(); millis() - start < (uint32_t)ms;) {
    digitalWrite(BUZZER, HIGH);
    if (BUZZER_BRIDGE) digitalWrite(BUZZER_B, LOW);
    delayMicroseconds(halfUs);
    digitalWrite(BUZZER, LOW);
    if (BUZZER_BRIDGE) digitalWrite(BUZZER_B, HIGH);
    delayMicroseconds(halfUs);
  }
  digitalWrite(BUZZER, LOW);
  digitalWrite(BUZZER_B, LOW);
}
#else
static void buzzerBegin() {}
static void beep(int ms) { digitalWrite(BUZZER, HIGH); delay(ms); digitalWrite(BUZZER, LOW); }
#endif

static void indicate(bool ok) {
  digitalWrite(ok ? LED_GREEN : LED_RED, HIGH);
  if (ok) {
    beep(400);
  } else {
    for (int i = 0; i < 3; i++) { beep(120); delay(100); }
  }
  delay(ok ? 600 : 900);
  digitalWrite(LED_GREEN, LOW);
  digitalWrite(LED_RED, LOW);
}

// Chip taps: one short beep = child sent to the locker room, one long beep = child passed the gate.
static void indicateChip(const String &response) {
  if (response.indexOf("\"result\":\"sent_to_locker\"") >= 0) {
    digitalWrite(LED_GREEN, HIGH); beep(120); delay(100); beep(120); delay(500);
  } else if (response.indexOf("\"result\":\"handed_over\"") >= 0) {
    digitalWrite(LED_GREEN, HIGH); beep(600); delay(400);
  } else if (response.indexOf("\"result\":\"checked_in\"") >= 0) {
    // The child arrived in the class (presence tracking): one short friendly beep.
    digitalWrite(LED_GREEN, HIGH); beep(150); delay(350);
  } else if (response.indexOf("\"result\":\"duplicate\"") >= 0) {
    // The same chip read again within 10 s: a quiet short red blink instead of the alarming error signal.
    digitalWrite(LED_RED, HIGH); beep(40); delay(250); digitalWrite(LED_RED, LOW);
    return;
  } else {
    indicate(false);
    return;
  }
  digitalWrite(LED_GREEN, LOW);
}

static bool connectWifi() {
  if (WiFi.status() == WL_CONNECTED) return true;
  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  for (int i = 0; i < 40 && WiFi.status() != WL_CONNECTED; i++) {
    digitalWrite(LED_RED, !digitalRead(LED_RED));  // blinking red while connecting
    delay(250);
  }
  digitalWrite(LED_RED, LOW);
  return WiFi.status() == WL_CONNECTED;
}

// The TLS check needs the correct date, so wait for NTP once after connecting.
static void syncClock() {
  configTime(0, 0, "pool.ntp.org", "time.google.com");
  for (int i = 0; i < 40 && time(nullptr) < 1700000000; i++) delay(250);
}

// Posts a JSON body to the server. Returns the HTTP status (or <= 0 on a network error) and fills `response`.
static int post(const String &body, String &response) {
  WiFiClientSecure client;
#if ALLOW_INSECURE_TLS
  client.setInsecure();
#else
  client.setCACert(ROOT_CA);
#endif
  HTTPClient http;
  http.setTimeout(8000);
  if (!http.begin(client, ENDPOINT)) return -1;
  http.addHeader("Content-Type", "application/json");
  http.addHeader("Authorization", String("Bearer ") + READER_KEY);
  int status = http.POST(body);
  response = status > 0 ? http.getString() : String();
  if (status <= 0) {
    // Diagnostics for a failed request (no secrets): reason, Wi-Fi state, signal and free memory.
    Serial.printf("post failed: %s, wifi=%d rssi=%d heap=%u\n", HTTPClient::errorToString(status).c_str(), (int)WiFi.status(), WiFi.RSSI(), (unsigned)ESP.getFreeHeap());
    http.end();
    WiFi.disconnect(true);  // drop a half-dead connection, the next request reconnects from scratch
    return status;
  }
  http.end();
  return status;
}

// A BodyGuard code only contains letters, digits, '.', '-' and '_': anything else is not ours and is not sent.
static bool plausible(const String &code) {
  if (code.length() < 10 || code.length() > MAX_CODE || !code.startsWith("bg1.")) return false;
  for (size_t i = 0; i < code.length(); i++) {
    char c = code[i];
    if (!(isalnum(c) || c == '.' || c == '-' || c == '_')) return false;
  }
  return true;
}

static void handleCode(String code) {
  code.trim();
  if (code.length() == 0) return;
  uint32_t now = millis();
  if (code == lastCode && now - lastCodeAt < SAME_CODE_MS) return;
  lastCode = code;
  lastCodeAt = now;
  Serial.printf("scan (%u chars)\n", (unsigned)code.length());  // never print the code or the key
  if (!plausible(code)) { indicate(false); return; }
  if (!connectWifi()) { indicate(false); return; }
  String response;
  int status = post(String("{\"code\":\"") + code + "\"}", response);
  bool ok = status == 200 && response.indexOf("\"result\":\"ok\"") >= 0;
  Serial.printf("server: %d %s\n", status, ok ? "ok" : response.c_str());
  if (status > 0) lastOnline = millis();
  indicate(ok);
}

#if CHIP_READER_ENABLED
static int hexVal(char c) { return c <= '9' ? c - '0' : (c | 0x20) - 'a' + 10; }

static void handleChip(const String &chip) {
  uint32_t now = millis();
  if (chip == lastChip && now - lastChipAt < SAME_CHIP_MS) { lastChipAt = now; return; }
  lastChip = chip;
  lastChipAt = now;
  Serial.printf("chip %s\n", chip.c_str());  // a chip number is not secret
  if (!connectWifi()) { indicate(false); return; }
  String response;
  int status = post(String("{\"chip\":\"") + chip + "\"}", response);
  Serial.printf("server: %d %s\n", status, response.c_str());
  if (status > 0) lastOnline = millis();
  if (status == 200) indicateChip(response); else indicate(false);
}

#if CHIP_MODULE_7941W
// 7941W frame: 0x02, LEN (whole frame, 9 for a 4 byte id), TYPE (1 = 13.56 MHz, 2 = 125 kHz), id bytes, XOR of LEN..id, 0x03.
// The id bytes as one decimal number are the chip number (same number as the RDM6300 gave for 125 kHz cards).
static void readChip() {
  static uint8_t buf[24];
  static int n = 0;
  static uint32_t lastByteAt = 0;
  while (Serial1.available()) {
    int c = Serial1.read();
    uint32_t now = millis();
    if (n > 0 && now - lastByteAt > 100) n = 0;  // a gap inside a frame: start over
    lastByteAt = now;
    if (n == 0) {
      if (c == 0x02) buf[n++] = (uint8_t)c;
      continue;
    }
    buf[n++] = (uint8_t)c;
    if (n == 2 && (buf[1] < 8 || buf[1] > sizeof(buf))) { n = 0; continue; }  // implausible length
    if (n >= 2 && n == buf[1]) {
      uint8_t x = 0;
      for (int i = 1; i < n - 2; i++) x ^= buf[i];
      if (buf[n - 1] == 0x03 && x == buf[n - 2] && n - 5 <= 4) {
        uint32_t id = 0;
        for (int i = 3; i < n - 2; i++) id = (id << 8) | buf[i];
        char out[16];
        snprintf(out, sizeof(out), "%010lu", (unsigned long)id);
        handleChip(String(out));
      }
      n = 0;
    }
  }
}
#else
// RDM6300 frame: 0x02, 10 hex characters (1 version byte + 4 id bytes), 2 hex checksum characters (XOR of the 5 bytes), 0x03.
// The id bytes as one decimal number are what is printed on most 125 kHz cards.
static void readChip() {
  static char buf[16];
  static int n = 0;
  while (Serial1.available()) {
    int c = Serial1.read();
    if (c == 0x02) { n = 0; continue; }
    if (c == 0x03) {
      if (n == 12) {
        uint8_t b[6];
        for (int i = 0; i < 6; i++) b[i] = hexVal(buf[2 * i]) * 16 + hexVal(buf[2 * i + 1]);
        if ((b[0] ^ b[1] ^ b[2] ^ b[3] ^ b[4]) == b[5]) {
          uint32_t id = ((uint32_t)b[1] << 24) | ((uint32_t)b[2] << 16) | ((uint32_t)b[3] << 8) | b[4];
          char out[16];
          snprintf(out, sizeof(out), "%010lu", (unsigned long)id);
          handleChip(String(out));
        }
      }
      n = 0;
      continue;
    }
    if (n < 12) buf[n++] = (char)c; else n = 0;
  }
}
#endif
#endif

void setup() {
  Serial.begin(115200);
  pinMode(LED_GREEN, OUTPUT);
  pinMode(LED_RED, OUTPUT);
  pinMode(BUZZER, OUTPUT);
  buzzerBegin();
  Serial2.setRxBufferSize(1024);  // must be set before begin()
  Serial2.begin(SCANNER_BAUD, SERIAL_8N1, SCANNER_RX, SCANNER_TX);
#if CHIP_READER_ENABLED
  Serial1.begin(9600, SERIAL_8N1, CHIP_RX, -1);  // both chip modules talk at 9600 baud
#endif
  if (connectWifi()) syncClock();
  lastOnline = millis();
  digitalWrite(LED_GREEN, HIGH);  // short start-up signal
  beep(80);
  digitalWrite(LED_GREEN, LOW);
  Serial.println("BodyGuard reader ready");
}

void loop() {
  // Collect scanner bytes into one line: it ends with CR/LF or after a short pause.
  while (Serial2.available()) {
    char c = (char)Serial2.read();
    lastByteAt = millis();
    if (c == '\r' || c == '\n') {
      handleCode(line);
      line = "";
    } else if (line.length() < MAX_CODE + 10) {
      line += c;
    }
  }
  if (line.length() > 0 && millis() - lastByteAt > 120) {
    handleCode(line);
    line = "";
  }

#if CHIP_READER_ENABLED
  readChip();
#endif

  // Heartbeat: lets the app show the reader as online, and tells us whether the server is reachable.
  if (millis() - lastHeartbeat > HEARTBEAT_MS) {
    lastHeartbeat = millis();
    if (connectWifi()) {
      if (time(nullptr) < 1700000000) syncClock();
      String response;
      if (post("{\"ping\":true}", response) == 200) lastOnline = millis();
    }
  }
  // Wi-Fi or server gone for a long time: restart and reconnect.
  if (millis() - lastOnline > OFFLINE_RESTART_MS) ESP.restart();
  delay(5);
}
