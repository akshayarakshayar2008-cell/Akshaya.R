const express = require('express');
const { requireAuth, requireHardwareKey } = require('../middleware/auth');
const { cleanString, validateCoordinates } = require('../middleware/validate');
const hardwareIntegration = require('../hardware/hardwareIntegration');
const config = require('../config/config');

module.exports = function createHardwareRoutes(db) {
  const router = express.Router();

  // Admin UI checks readiness status without needing physical hardware
  router.get('/status', requireAuth(db), (req, res) => {
    const summary = hardwareIntegration.getReadinessSummary();
    return res.json({
      success: true,
      ...summary,
      sampleEndpointConfig: {
        headerName: 'x-api-key',
        demoApiKey: config.hardwareApiKey
      }
    });
  });

  // Future ESP32 device heartbeat endpoint
  router.post('/heartbeat', requireHardwareKey, (req, res) => {
    const deviceId = cleanString(req.body?.device_id);
    if (!deviceId || deviceId.length > 40) {
      return res.status(400).json({ success: false, error: 'Valid device_id is required.' });
    }
    const result = hardwareIntegration.processHeartbeat({
      ...req.body,
      device_id: deviceId
    });
    return res.json({ success: true, ...result });
  });

  // Future NEO-6M GPS telemetry endpoint via ESP32
  router.post('/gps', requireHardwareKey, (req, res) => {
    const deviceId = cleanString(req.body?.device_id);
    if (!deviceId || deviceId.length > 40) {
      return res.status(400).json({ success: false, error: 'Valid device_id is required.' });
    }
    const coords = validateCoordinates(req.body?.latitude, req.body?.longitude);
    if (!coords.valid) {
      return res.status(400).json({ success: false, error: coords.error });
    }

    const result = hardwareIntegration.processGpsTelemetry(db, {
      device_id: deviceId,
      latitude: coords.latitude,
      longitude: coords.longitude,
      speed: Number(req.body?.speed) || 0,
      satellites: Number(req.body?.satellites) || 0,
      hdop: req.body?.hdop !== undefined ? Number(req.body.hdop) : null
    });

    if (!result.found) {
      return res.status(404).json({ success: false, error: result.error });
    }
    return res.status(201).json({ success: true, ...result });
  });

  // Future physical SOS push button trigger endpoint via ESP32
  router.post('/sos', requireHardwareKey, (req, res) => {
    const deviceId = cleanString(req.body?.device_id);
    if (!deviceId || deviceId.length > 40) {
      return res.status(400).json({ success: false, error: 'Valid device_id is required.' });
    }

    let lat = null;
    let lng = null;
    if (req.body?.latitude !== undefined && req.body?.longitude !== undefined) {
      const coords = validateCoordinates(req.body.latitude, req.body.longitude);
      if (!coords.valid) {
        return res.status(400).json({ success: false, error: coords.error });
      }
      lat = coords.latitude;
      lng = coords.longitude;
    }

    const result = hardwareIntegration.processHardwareSos(db, {
      device_id: deviceId,
      latitude: lat,
      longitude: lng,
      gsm_sms_sent: Boolean(req.body?.gsm_sms_sent)
    });

    if (!result.found) {
      return res.status(404).json({ success: false, error: result.error });
    }
    return res.status(201).json({ success: true, ...result });
  });

  // Future SIM800L GSM status webhook
  router.post('/gsm/status', requireHardwareKey, (req, res) => {
    const deviceId = cleanString(req.body?.device_id);
    if (!deviceId || deviceId.length > 40) {
      return res.status(400).json({ success: false, error: 'Valid device_id is required.' });
    }
    const result = hardwareIntegration.processGsmStatus({
      ...req.body,
      device_id: deviceId
    });
    return res.json({ success: true, ...result });
  });

  return router;
};
