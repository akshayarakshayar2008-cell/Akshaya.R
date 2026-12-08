/*
 * GIRLSAFE - Future Hardware Reference Firmware (ESP32 + NEO-6M GPS + SIM800L GSM + SOS Button)
 * Note: This file is NOT required to run the GIRLSAFE web application.
 *       Use this sketch later when you purchase and wire your hardware components.
 *
 * Wiring Reference:
 * - NEO-6M GPS TX -> ESP32 GPIO 16 (RX2), RX -> GPIO 17 (TX2)
 * - SIM800L TX    -> ESP32 GPIO 26, RX -> GPIO 27 (via voltage divider)
 * - SOS Button    -> ESP32 GPIO 4 (INPUT_PULLUP, active LOW)
 */

#include <WiFi.h>
#include <HTTPClient.h>
#include <TinyGPS++.h>
#include <HardwareSerial.h>

const char* WIFI_SSID = "YOUR_SCHOOL_OR_HOTSPOT_WIFI";
const char* WIFI_PASS = "YOUR_WIFI_PASSWORD";
const char* SERVER_URL = "http://YOUR_PC_IP:3000";
const char* DEVICE_ID = "ESP32-SIM-001";
const char* HARDWARE_API_KEY = "girlsafe-esp32-demo-key-2026";
const char* PARENT_PHONE = "+919845011223";

const int SOS_BUTTON_PIN = 4;

TinyGPSPlus gps;
HardwareSerial gpsSerial(2);     // UART2 for NEO-6M
HardwareSerial sim800l(1);       // UART1 for SIM800L

unsigned long lastGpsPost = 0;

void sendSim800lSms(double lat, double lng) {
  sim800l.println("AT+CMGF=1");
  delay(300);
  sim800l.print("AT+CMGS=\"");
  sim800l.print(PARENT_PHONE);
  sim800l.println("\"");
  delay(300);
  sim800l.print("GIRLSAFE SOS ALERT! Location: https://maps.google.com/?q=");
  sim800l.print(lat, 6);
  sim800l.print(",");
  sim800l.println(lng, 6);
  delay(300);
  sim800l.write(26); // Ctrl+Z
}

void postJson(const char* path, const String& payload) {
  if (WiFi.status() != WL_CONNECTED) return;
  HTTPClient http;
  http.begin(String(SERVER_URL) + path);
  http.addHeader("Content-Type", "application/json");
  http.addHeader("x-api-key", HARDWARE_API_KEY);
  http.POST(payload);
  http.end();
}

void setup() {
  Serial.begin(115200);
  pinMode(SOS_BUTTON_PIN, INPUT_PULLUP);

  gpsSerial.begin(9600, SERIAL_8N1, 16, 17);
  sim800l.begin(9600, SERIAL_8N1, 26, 27);

  WiFi.begin(WIFI_SSID, WIFI_PASS);
  while (WiFi.status() != WL_CONNECTED) {
    delay(500);
  }
}

void loop() {
  while (gpsSerial.available() > 0) {
    gps.encode(gpsSerial.read());
  }

  // SOS Push Button Pressed (Active LOW)
  if (digitalRead(SOS_BUTTON_PIN) == LOW) {
    double lat = gps.location.isValid() ? gps.location.lat() : 0.0;
    double lng = gps.location.isValid() ? gps.location.lng() : 0.0;
    sendSim800lSms(lat, lng);
    String body = String("{\"device_id\":\"") + DEVICE_ID +
                  "\",\"latitude\":" + String(lat, 6) +
                  ",\"longitude\":" + String(lng, 6) +
                  ",\"gsm_sms_sent\":true}";
    postJson("/api/hardware/sos", body);
    delay(3000);
  }

  // Send NEO-6M GPS coordinates every 5 seconds
  if (millis() - lastGpsPost > 5000 && gps.location.isValid()) {
    lastGpsPost = millis();
    String body = String("{\"device_id\":\"") + DEVICE_ID +
                  "\",\"latitude\":" + String(gps.location.lat(), 6) +
                  ",\"longitude\":" + String(gps.location.lng(), 6) +
                  ",\"speed\":" + String(gps.speed.kmph(), 1) +
                  ",\"satellites\":" + String(gps.satellites.value()) + "}";
    postJson("/api/hardware/gps", body);
  }
}
