#include <WiFi.h>
#include <WebServer.h>
#include <LittleFS.h>
#include <ArduinoJson.h>

WebServer server(80);

// Configurazione
struct Pump {
  int id;
  String name;
  String mode;       // auto_timer, auto_water, manual
  int timerDetect;   // secondi
  int timerOn;       // minuti
  int timerEmpty;    // secondi
  int manualTimer;   // minuti
  int sensors[8];    // ID sensori associati
  int sensorCount;
  bool running;
  unsigned long startTime;
};

struct Sensor {
  int id;
  String name;
  bool wet;
};

Pump pumps[8];
Sensor sensors[8];
bool udpEnabled;
int udpIntervalSec;
String udpTargets[8];
int udpTargetCount;
bool heelEnabled;
int heelPort;
int allOnTimer;

// Logica dei timer
void updatePumps() {
  unsigned long now = millis();
  for (int i = 0; i < 8; i++) {
    Pump &p = pumps[i];
    if (p.mode == "manual") continue;

    bool anyWet = false;
    for (int j = 0; j < p.sensorCount; j++) {
      if (sensors[p.sensors[j] - 1].wet) {
        anyWet = true;
        break;
      }
    }

    if (!p.running) {
      if (anyWet) {
        // Timer Detect
        if (!p.startTime) p.startTime = now;
        if (now - p.startTime >= p.timerDetect * 1000) {
          p.running = true;
          if (p.mode == "auto_timer") {
            p.startTime = now;
          }
        }
      } else {
        p.startTime = 0;
      }
    } else if (p.mode == "auto_water") {
      if (!anyWet) {
        // Timer Empty
        if (!p.startTime) p.startTime = now;
        if (now - p.startTime >= p.timerEmpty * 1000) {
          p.running = false;
          p.startTime = 0;
        }
      } else {
        p.startTime = 0;
      }
    } else if (p.mode == "auto_timer" && p.running) {
      if (now - p.startTime >= p.timerOn * 60000) {
        p.running = false;
        p.startTime = 0;
      }
    }
  }
}

// API
void handleStatus() {
  updatePumps();
  StaticJsonDocument<2048> doc;
  JsonArray pumpsArr = doc.createNestedArray("pumps");
  for (int i = 0; i < 8; i++) {
    JsonObject o = pumpsArr.createNestedObject();
    o["id"] = pumps[i].id;
    o["running"] = pumps[i].running;
    o["remainingSec"] = pumps[i].running ? (pumps[i].timerOn * 60 - (millis() - pumps[i].startTime) / 1000) : 0;
  }
  JsonArray sensorsArr = doc.createNestedArray("sensors");
  for (int i = 0; i < 8; i++) {
    JsonObject o = sensorsArr.createNestedObject();
    o["id"] = sensors[i].id;
    o["wet"] = sensors[i].wet;
  }
  doc["heel"] = 0.0;  // placeholder
  String out;
  serializeJson(doc, out);
  server.send(200, "application/json", out);
}

void handleConfig() {
  if (server.method() == HTTP_POST) {
    String body = server.arg("plain");
    StaticJsonDocument<4096> doc;
    deserializeJson(doc, body);
    // Salva su LittleFS
    File f = LittleFS.open("/config.json", "w");
    f.print(body);
    f.close();
    server.send(200, "application/json", "{\"ok\":true}");
  } else {
    File f = LittleFS.open("/config.json", "r");
    if (f) {
      server.send(200, "application/json", f.readString());
      f.close();
    } else {
      server.send(200, "application/json", "{}");
    }
  }
}

void setup() {
  Serial.begin(115200);

  // Inizializza LittleFS
  if (!LittleFS.begin(true)) {
    Serial.println("Errore LittleFS");
    while (1) delay(100);
  }

  // Carica configurazione
  File f = LittleFS.open("/config.json", "r");
  if (f) {
    StaticJsonDocument<4096> doc;
    deserializeJson(doc, f);
    // Popola pumps e sensors dal JSON
    f.close();
  } else {
    // Configurazione di default
    for (int i = 0; i < 8; i++) {
      pumps[i].id = i + 1;
      pumps[i].name = "Pompa " + String(i + 1);
      pumps[i].mode = "auto_timer";
      pumps[i].timerDetect = 5;
      pumps[i].timerOn = 1;
      pumps[i].timerEmpty = 10;
      pumps[i].manualTimer = 1;
      pumps[i].sensors[0] = i + 1;
      pumps[i].sensorCount = 1;
      pumps[i].running = false;
      pumps[i].startTime = 0;

      sensors[i].id = i + 1;
      sensors[i].name = "Sensore " + String(i + 1);
      sensors[i].wet = false;
    }
    udpEnabled = false;
    udpIntervalSec = 5;
    udpTargetCount = 0;
    heelEnabled = false;
    heelPort = 10111;
    allOnTimer = 5;
  }

  // Wi-Fi
  WiFi.begin("TuaRete", "TuaPassword");
  while (WiFi.status() != WL_CONNECTED) {
    delay(100);
  }
  Serial.print("IP: ");
  Serial.println(WiFi.localIP());

  // Webserver
  server.serveStatic("/", LittleFS, "/").setDefaultFile("index.html");
  server.on("/api/status", HTTP_GET, handleStatus);
  server.on("/api/config", HTTP_GET, handleConfig);
  server.on("/api/config", HTTP_POST, handleConfig);
  server.begin();
}

void loop() {
  server.handleClient();
  updatePumps();
  delay(100);
}