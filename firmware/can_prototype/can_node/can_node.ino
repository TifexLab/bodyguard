// KidGate classroom node (prototype): ESP32-C3 + PN532 (UART/HSU) + CAN transceiver (SN65HVD230).
// Reads the UID of a tapped chip/card and broadcasts it on the CAN bus together with this node's number.
// Board: ESP32C3 Dev Module (e.g. ESP32-C3 SuperMini), "USB CDC On Boot: Enabled", Serial Monitor 115200.
#include "driver/twai.h"

// ---- Settings --------------------------------------------------------------------------------------------------------------
// 1 = no PN532 needed: the node pretends a chip was tapped every 8 s (to test the CAN bus alone). Set to 0 for real use.
#define SIMULATE_CHIP 0
#define NODE_ID 1                  // 1..99, unique per node (1 = first classroom). The server maps it to a classroom.
// 0 = loose wires on a breadboard, 1 = the node circuit board in hardware/pcb (make_node_pcb.py). The pins differ, so set this to match what you built.
#define NODE_PCB 1
#if NODE_PCB
static const int PN532_RX_PIN = 3; // ESP32 RX  <- PN532 TX
static const int PN532_TX_PIN = 4; // ESP32 TX  -> PN532 RX
static const int CAN_TX_PIN = 5;   // -> transceiver "CTX / CAN TX"   (not GPIO20/21: the boot ROM prints there and would disturb the bus)
static const int CAN_RX_PIN = 6;   // <- transceiver "CRX / CAN RX"
#else
static const int PN532_RX_PIN = 4; // ESP32 RX  <- PN532 TX
static const int PN532_TX_PIN = 3; // ESP32 TX  -> PN532 RX
static const int CAN_TX_PIN = 6;   // -> transceiver "CTX / CAN TX"   (straight, not crossed)
static const int CAN_RX_PIN = 7;   // <- transceiver "CRX / CAN RX"
#endif
static const int LED_PIN = 8;      // onboard LED of the SuperMini, lit when LOW
static const uint32_t SAME_CHIP_MS = 2000;   // do not repeat the same chip on the bus more often than this (the server also has its own 10 s rule)
static const uint32_t HEARTBEAT_MS = 5000;

// CAN frame layout (125 kbit/s, standard IDs):
//   0x100 + node : chip tapped   data = [uidLength, uid bytes...]  (uidLength 4 or 7, so 5 or 8 bytes)
//   0x200 + node : heartbeat     data = [flags, uptime seconds (4 bytes, big endian)]   flags bit0 = PN532 ok

HardwareSerial &PN = Serial1;
static bool pnOk = false;
static uint8_t lastUid[7];
static uint8_t lastLen = 0;
static uint32_t lastSentAt = 0, lastBeatAt = 0, ledOffAt = 0;

// ---- PN532 over UART (HSU), only the three commands we need ------------------------------------------------------------------
static void pnSendFrame(const uint8_t *data, uint8_t n) {  // data = command bytes without TFI
  uint8_t len = n + 1;
  uint8_t sum = 0xD4;
  PN.write((uint8_t)0x00); PN.write((uint8_t)0x00); PN.write((uint8_t)0xFF);
  PN.write(len); PN.write((uint8_t)(0x100 - len));
  PN.write((uint8_t)0xD4);
  for (uint8_t i = 0; i < n; i++) { PN.write(data[i]); sum += data[i]; }
  PN.write((uint8_t)(0x100 - sum)); PN.write((uint8_t)0x00);
}

static bool pnReadBytes(uint8_t *buf, size_t n, uint32_t timeoutMs) {
  uint32_t t0 = millis();
  size_t got = 0;
  while (got < n && millis() - t0 < timeoutMs) {
    if (PN.available()) buf[got++] = PN.read(); else delay(1);
  }
  return got == n;
}

static bool pnReadAck(uint32_t timeoutMs) {
  static const uint8_t ack[6] = {0x00, 0x00, 0xFF, 0x00, 0xFF, 0x00};
  uint8_t b[6];
  if (!pnReadBytes(b, 6, timeoutMs)) return false;
  return memcmp(b, ack, 6) == 0;
}

// Reads one response frame; returns the length of the payload that follows TFI (starting with the response code) or -1.
static int pnReadResponse(uint8_t *out, uint8_t maxLen, uint32_t timeoutMs) {
  uint32_t t0 = millis();
  uint8_t prev = 0xFF, c;
  while (true) {  // find the start code 00 FF
    if (millis() - t0 > timeoutMs) return -1;
    if (!PN.available()) { delay(1); continue; }
    c = PN.read();
    if (prev == 0x00 && c == 0xFF) break;
    prev = c;
  }
  uint8_t hdr[2];
  if (!pnReadBytes(hdr, 2, 50)) return -1;
  uint8_t len = hdr[0];
  if ((uint8_t)(hdr[0] + hdr[1]) != 0 || len < 2 || len - 1 > maxLen) return -1;
  uint8_t body[len + 2];
  if (!pnReadBytes(body, len + 2, 100)) return -1;
  uint8_t sum = 0;
  for (uint8_t i = 0; i < len; i++) sum += body[i];
  if ((uint8_t)(sum + body[len]) != 0 || body[0] != 0xD5) return -1;
  memcpy(out, body + 1, len - 1);
  return len - 1;
}

static int pnCommand(const uint8_t *cmd, uint8_t n, uint8_t *resp, uint8_t maxLen, uint32_t timeoutMs) {
  while (PN.available()) PN.read();
  pnSendFrame(cmd, n);
  if (!pnReadAck(100)) return -1;
  return pnReadResponse(resp, maxLen, timeoutMs);
}

static bool pnBegin() {
  PN.begin(115200, SERIAL_8N1, PN532_RX_PIN, PN532_TX_PIN);
  delay(100);
  static const uint8_t wake[] = {0x55, 0x55, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00};
  PN.write(wake, sizeof wake);
  delay(50);
  uint8_t r[16];
  const uint8_t sam[] = {0x14, 0x01, 0x00, 0x01};  // SAMConfiguration: normal mode
  if (pnCommand(sam, sizeof sam, r, sizeof r, 500) < 1 || r[0] != 0x15) return false;
  const uint8_t retries[] = {0x32, 0x05, 0xFF, 0x01, 0x01};  // RFConfiguration: look for a card only once, do not wait for ever
  pnCommand(retries, sizeof retries, r, sizeof r, 300);
  return true;
}

// Returns the UID length (0 = no card in the field).
static uint8_t pnReadUid(uint8_t *uid) {
  const uint8_t cmd[] = {0x4A, 0x01, 0x00};  // InListPassiveTarget, 1 target, 106 kbps type A
  uint8_t r[32];
  int n = pnCommand(cmd, sizeof cmd, r, sizeof r, 200);
  if (n < 7 || r[0] != 0x4B || r[1] < 1) return 0;
  uint8_t idLen = r[6];  // r: 4B nb tg sens_res(2) sel_res idLen uid...
  if (idLen != 4 && idLen != 7) return 0;
  if (n < 7 + idLen) return 0;
  memcpy(uid, r + 7, idLen);
  return idLen;
}

// ---- CAN -----------------------------------------------------------------------------------------------------------------------
static bool canBegin() {
  twai_general_config_t g = TWAI_GENERAL_CONFIG_DEFAULT((gpio_num_t)CAN_TX_PIN, (gpio_num_t)CAN_RX_PIN, TWAI_MODE_NORMAL);
  g.tx_queue_len = 8;
  twai_timing_config_t t = TWAI_TIMING_CONFIG_125KBITS();
  twai_filter_config_t f = TWAI_FILTER_CONFIG_ACCEPT_ALL();
  if (twai_driver_install(&g, &t, &f) != ESP_OK) return false;
  return twai_start() == ESP_OK;
}

static void canRecoverIfNeeded() {
  twai_status_info_t s;
  if (twai_get_status_info(&s) != ESP_OK) return;
  if (s.state == TWAI_STATE_BUS_OFF) twai_initiate_recovery();
  else if (s.state == TWAI_STATE_STOPPED) twai_start();
}

static bool canSend(uint32_t id, const uint8_t *data, uint8_t n) {
  twai_message_t m = {};
  m.identifier = id;
  m.data_length_code = n;
  memcpy(m.data, data, n);
  return twai_transmit(&m, pdMS_TO_TICKS(100)) == ESP_OK;
}

static void blink(uint16_t ms) {
  digitalWrite(LED_PIN, LOW);
  ledOffAt = millis() + ms;
}

void setup() {
  Serial.begin(115200);
  pinMode(LED_PIN, OUTPUT);
  digitalWrite(LED_PIN, HIGH);
  delay(1500);
  Serial.printf("KidGate node %d starting\n", NODE_ID);
  Serial.println(canBegin() ? "CAN ready (125 kbit/s)" : "CAN FAILED to start");
#if SIMULATE_CHIP
  Serial.println("SIMULATE_CHIP is on: sending a fake chip every 8 s, the PN532 is not used");
#else
  pnOk = pnBegin();
  Serial.println(pnOk ? "PN532 ready" : "PN532 not answering (check the DIP switches = UART/HSU, wiring TX<->RX, 3.3-5 V)");
#endif
}

void loop() {
  uint32_t now = millis();
  if (ledOffAt && now >= ledOffAt) { digitalWrite(LED_PIN, HIGH); ledOffAt = 0; }
  canRecoverIfNeeded();

#if SIMULATE_CHIP
  static uint32_t fakeAt = 0;
  if (now - fakeAt >= 8000) {
    fakeAt = now;
    uint8_t data[5] = {4, 0xB5, 0x28, 0x4D, 0x0A};
    bool ok = canSend(0x100 + NODE_ID, data, sizeof data);
    Serial.println(ok ? "fake chip B5 28 4D 0A -> sent on CAN" : "fake chip: CAN send FAILED (is the bus connected and terminated?)");
    blink(ok ? 120 : 600);
  }
#else
  if (!pnOk && now - lastBeatAt > 3000) pnOk = pnBegin();  // retry until the reader answers

  if (pnOk) {
    uint8_t uid[7];
    uint8_t len = pnReadUid(uid);
    if (len) {
      bool same = len == lastLen && memcmp(uid, lastUid, len) == 0;
      if (!same || now - lastSentAt >= SAME_CHIP_MS) {
        uint8_t data[8] = {len};
        memcpy(data + 1, uid, len);
        bool ok = canSend(0x100 + NODE_ID, data, 1 + len);
        Serial.printf("chip");
        for (uint8_t i = 0; i < len; i++) Serial.printf(" %02X", uid[i]);
        Serial.println(ok ? "  -> sent on CAN" : "  -> CAN send FAILED (is the bus connected and terminated?)");
        blink(ok ? 120 : 600);
        memcpy(lastUid, uid, len);
        lastLen = len;
        lastSentAt = now;
      }
    }
  }
#endif

  if (now - lastBeatAt >= HEARTBEAT_MS) {
    lastBeatAt = now;
    uint32_t up = now / 1000;
    uint8_t d[5] = {(uint8_t)((pnOk || SIMULATE_CHIP) ? 1 : 0), (uint8_t)(up >> 24), (uint8_t)(up >> 16), (uint8_t)(up >> 8), (uint8_t)up};
    canSend(0x200 + NODE_ID, d, sizeof d);
  }
  delay(60);
}
