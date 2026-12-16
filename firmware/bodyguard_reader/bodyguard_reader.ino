// BodyGuard QR reader (Arduino IDE sketch): ESP32 + GM65 scanner. Sends every scanned code to the BodyGuard server and signals the result
// with two LEDs and a buzzer. The server only ever receives the code and the reader key; the device holds no other data.
//
// Wiring (38-pin ESP32 DevKit):
//   GM65 VCC -> 5V (VIN)     GM65 GND -> GND     GM65 TX -> GPIO16 (RX2)     GM65 RX -> GPIO17 (TX2)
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
static const int LED_GREEN = 25;
static const int LED_RED = 26;
static const int BUZZER = 27;

static const uint32_t SCANNER_BAUD = 9600;       // GM65 factory setting
static const uint32_t HEARTBEAT_MS = 60UL * 1000;
static const uint32_t SAME_CODE_MS = 4000;       // ignore the scanner repeating the same code
static const uint32_t OFFLINE_RESTART_MS = 10UL * 60 * 1000;
static const size_t MAX_CODE = 400;

// Set to 1 only for a first test at home if the certificate check fails. Never leave it on at school.
#define ALLOW_INSECURE_TLS 0

static String line;
static uint32_t lastByteAt = 0, lastHeartbeat = 0, lastOnline = 0, lastCodeAt = 0;
static String lastCode;

static void beep(int ms) { digitalWrite(BUZZER, HIGH); delay(ms); digitalWrite(BUZZER, LOW); }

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

void setup() {
  Serial.begin(115200);
  pinMode(LED_GREEN, OUTPUT);
  pinMode(LED_RED, OUTPUT);
  pinMode(BUZZER, OUTPUT);
  Serial2.setRxBufferSize(1024);  // must be set before begin()
  Serial2.begin(SCANNER_BAUD, SERIAL_8N1, SCANNER_RX, SCANNER_TX);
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
