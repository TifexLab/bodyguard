// KidGate gate-house master (prototype): ESP32 + CAN transceiver (SN65HVD230).
// Listens on the CAN bus and prints what the classroom nodes report. (Forwarding to the server comes later.)
// Board: ESP32 Dev Module, Serial Monitor 115200.
#include "driver/twai.h"

static const int CAN_TX_PIN = 22;  // -> transceiver "CTX / CAN TX"   (straight, not crossed)
static const int CAN_RX_PIN = 23;  // <- transceiver "CRX / CAN RX"
static const uint32_t NODE_TIMEOUT_MS = 15000;

static uint32_t lastBeat[100];  // millis of the last heartbeat per node, 0 = never seen
static bool lost[100];

static bool canBegin() {
  twai_general_config_t g = TWAI_GENERAL_CONFIG_DEFAULT((gpio_num_t)CAN_TX_PIN, (gpio_num_t)CAN_RX_PIN, TWAI_MODE_NORMAL);
  g.rx_queue_len = 32;
  twai_timing_config_t t = TWAI_TIMING_CONFIG_125KBITS();
  twai_filter_config_t f = TWAI_FILTER_CONFIG_ACCEPT_ALL();
  if (twai_driver_install(&g, &t, &f) != ESP_OK) return false;
  return twai_start() == ESP_OK;
}

// Same chip number format as the reader firmware and the server: a 4-byte UID as a 10-digit decimal number.
static void printChip(const uint8_t *uid, uint8_t len) {
  if (len == 4) {
    uint32_t v = ((uint32_t)uid[0] << 24) | ((uint32_t)uid[1] << 16) | ((uint32_t)uid[2] << 8) | uid[3];
    Serial.printf("%010lu", (unsigned long)v);
  } else {
    for (uint8_t i = 0; i < len; i++) Serial.printf("%02X", uid[i]);
  }
}

void setup() {
  Serial.begin(115200);
  delay(500);
  Serial.println("KidGate master starting");
  Serial.println(canBegin() ? "CAN ready (125 kbit/s), waiting for nodes..." : "CAN FAILED to start");
}

void loop() {
  twai_status_info_t s;
  if (twai_get_status_info(&s) == ESP_OK) {
    if (s.state == TWAI_STATE_BUS_OFF) twai_initiate_recovery();
    else if (s.state == TWAI_STATE_STOPPED) twai_start();
  }

  twai_message_t m;
  while (twai_receive(&m, pdMS_TO_TICKS(50)) == ESP_OK) {
    uint32_t type = m.identifier & 0x700, node = m.identifier & 0xFF;
    if (node >= 100 || m.rtr) continue;
    if (type == 0x100 && m.data_length_code >= 5 && m.data[0] <= 7 && m.data_length_code >= 1 + m.data[0]) {
      Serial.printf("node %lu chip ", (unsigned long)node);
      printChip(m.data + 1, m.data[0]);
      Serial.println();
    } else if (type == 0x200 && m.data_length_code == 5) {
      uint32_t up = ((uint32_t)m.data[1] << 24) | ((uint32_t)m.data[2] << 16) | ((uint32_t)m.data[3] << 8) | m.data[4];
      if (lastBeat[node] == 0 || lost[node]) Serial.printf("node %lu online (reader %s, uptime %lus)\n", (unsigned long)node, m.data[0] & 1 ? "ok" : "NOT answering", (unsigned long)up);
      lastBeat[node] = millis() ? millis() : 1;
      lost[node] = false;
    }
  }

  for (int n = 1; n < 100; n++) {
    if (lastBeat[n] && !lost[n] && millis() - lastBeat[n] > NODE_TIMEOUT_MS) {
      lost[n] = true;
      Serial.printf("node %d OFFLINE (no heartbeat for %lus)\n", n, (unsigned long)(NODE_TIMEOUT_MS / 1000));
    }
  }
}
