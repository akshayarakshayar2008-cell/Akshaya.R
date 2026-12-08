const { formatLocalTimestamp } = require('../db/database');
const { recordLocationAndEvaluate } = require('../services/safeZoneService');

class HardwareIntegrationModule {
  constructor() {
    this.devices = new Map();
    this.smsDispatchLog = [];
    this.connectionTimeoutMs = 60 * 1000;
  }

  isAnyDeviceConnected() {
    const now = Date.now();
    for (const dev of this.devices.values()) {
      if (now - dev.lastSeenMs <= this.connectionTimeoutMs) {
        return true;
      }
    }
    return false;
  }

  touchDevice(deviceId, metadata = {}) {
    const nowMs = Date.now();
    const existing = this.devices.get(deviceId) || {
      deviceId,
      board: 'ESP32',
      gpsModule: 'NEO-6M',
      gsmModule: 'SIM800L',
      sosButtonReady: true
    };
    const updated = {
      ...existing,
      ...metadata,
      deviceId,
      lastSeenMs: nowMs,
      lastSeenAt: formatLocalTimestamp()
    };
    this.devices.set(deviceId, updated);
    return updated;
  }

  findStudentByDevice(db, deviceId) {
    if (!deviceId) {
      return null;
    }
    const row = db
      .prepare(
        `SELECT s.id, s.student_code, s.student_name, s.class_name, s.device_id, s.status,
                p.parent_name, p.phone_number
         FROM Students s
         JOIN Parents p ON s.parent_id = p.id
         WHERE s.device_id = ? OR s.student_code = ?
         LIMIT 1`
      )
      .get(deviceId, deviceId);
    return row ? { ...row } : null;
  }

  processHeartbeat(payload) {
    const { device_id: deviceId, battery_percent: battery, gsm_signal: rssi, satellites } = payload;
    const device = this.touchDevice(deviceId, {
      batteryPercent: battery ?? null,
      gsmSignalRssi: rssi ?? null,
      satellites: satellites ?? null
    });
    return {
      acknowledged: true,
      device,
      serverTime: formatLocalTimestamp()
    };
  }

  processGpsTelemetry(db, payload) {
    const {
      device_id: deviceId,
      latitude,
      longitude,
      speed = 0,
      satellites = 0,
      hdop = null
    } = payload;

    const student = this.findStudentByDevice(db, deviceId);
    if (!student) {
      return { found: false, error: `No student paired with device_id '${deviceId}'.` };
    }

    this.touchDevice(deviceId, {
      satellites,
      hdop,
      lastFixAt: formatLocalTimestamp()
    });

    const recorded = recordLocationAndEvaluate(db, {
      studentId: student.id,
      latitude,
      longitude,
      speed,
      source: 'ESP32_NEO6M'
    });

    return {
      found: true,
      student,
      ...recorded
    };
  }

  processHardwareSos(db, payload) {
    const { device_id: deviceId, latitude = null, longitude = null, gsm_sms_sent = false } = payload;
    const student = this.findStudentByDevice(db, deviceId);
    if (!student) {
      return { found: false, error: `No student paired with device_id '${deviceId}'.` };
    }

    this.touchDevice(deviceId, {
      lastSosAt: formatLocalTimestamp(),
      sosButtonTriggered: true
    });

    const createdAt = formatLocalTimestamp();
    const message = `HARDWARE SOS BUTTON TRIGGERED by ${student.student_name} (${student.student_code}).`;
    const res = db
      .prepare(
        `INSERT INTO Alerts (student_id, alert_type, status, severity, latitude, longitude, source, message, created_at)
         VALUES (?, 'SOS_EMERGENCY', 'ACTIVE', 'CRITICAL', ?, ?, 'HARDWARE_SOS_BUTTON', ?, ?)`
      )
      .run(student.id, latitude, longitude, message, createdAt);

    const smsRecord = this.queueSim800lSmsNotification(student, latitude, longitude, gsm_sms_sent);

    return {
      found: true,
      alert: {
        id: Number(res.lastInsertRowid),
        student_id: student.id,
        student_name: student.student_name,
        student_code: student.student_code,
        alert_type: 'SOS_EMERGENCY',
        status: 'ACTIVE',
        severity: 'CRITICAL',
        latitude,
        longitude,
        source: 'HARDWARE_SOS_BUTTON',
        message,
        created_at: createdAt
      },
      smsNotification: smsRecord
    };
  }

  queueSim800lSmsNotification(student, latitude, longitude, alreadySentByHardware = false) {
    const coordsText =
      latitude !== null && longitude !== null
        ? `https://maps.google.com/?q=${latitude},${longitude}`
        : 'Location pending';
    const entry = {
      id: this.smsDispatchLog.length + 1,
      to: student.phone_number,
      parentName: student.parent_name,
      studentName: student.student_name,
      body: `GIRLSAFE SOS ALERT: ${student.student_name} pressed SOS! Location: ${coordsText}`,
      status: alreadySentByHardware ? 'SENT_BY_SIM800L' : 'READY_FOR_SIM800L',
      timestamp: formatLocalTimestamp()
    };
    this.smsDispatchLog.unshift(entry);
    if (this.smsDispatchLog.length > 25) {
      this.smsDispatchLog.pop();
    }
    return entry;
  }

  processGsmStatus(payload) {
    const { device_id: deviceId, network_registered: registered, rssi, carrier, sms_status: smsStatus } = payload;
    const device = this.touchDevice(deviceId, {
      gsmRegistered: Boolean(registered),
      gsmSignalRssi: rssi ?? null,
      gsmCarrier: carrier || 'Unknown',
      lastSmsStatus: smsStatus || 'IDLE'
    });
    return {
      acknowledged: true,
      device
    };
  }

  getReadinessSummary() {
    const connected = this.isAnyDeviceConnected();
    const activeDevices = Array.from(this.devices.values()).map((d) => ({
      ...d,
      online: Date.now() - d.lastSeenMs <= this.connectionTimeoutMs
    }));

    return {
      hardwareConnected: connected,
      mode: connected ? 'HARDWARE_LIVE' : 'SOFTWARE_SIMULATION',
      bannerMessage: connected
        ? 'Hardware Connected (ESP32 Live Telemetry)'
        : 'DEMO GPS DATA - HARDWARE NOT CONNECTED',
      modules: [
        {
          id: 'esp32',
          name: 'ESP32 Wi-Fi/BLE Microcontroller',
          status: connected ? 'CONNECTED' : 'READY_NOT_CONNECTED',
          endpoint: '/api/hardware/heartbeat'
        },
        {
          id: 'neo6m',
          name: 'NEO-6M GPS Receiver Module',
          status: connected ? 'ACTIVE' : 'READY_NOT_CONNECTED',
          endpoint: '/api/hardware/gps'
        },
        {
          id: 'sim800l',
          name: 'SIM800L GSM/GPRS SMS Module',
          status: connected ? 'ACTIVE' : 'READY_NOT_CONNECTED',
          endpoint: '/api/hardware/gsm/status'
        },
        {
          id: 'sos_button',
          name: 'Hardware SOS Push Button (GPIO)',
          status: connected ? 'ARMED' : 'READY_NOT_CONNECTED',
          endpoint: '/api/hardware/sos'
        }
      ],
      devices: activeDevices,
      recentSmsQueue: this.smsDispatchLog.slice(0, 10)
    };
  }
}

module.exports = new HardwareIntegrationModule();
