const express = require('express');
const { requireAuth } = require('../middleware/auth');
const { parsePositiveInt } = require('../middleware/validate');
const { formatLocalTimestamp } = require('../db/database');
const { getActiveSafeZone } = require('../services/safeZoneService');
const hardwareIntegration = require('../hardware/hardwareIntegration');
const config = require('../config/config');

function splitDateTime(timestamp) {
  if (!timestamp || typeof timestamp !== 'string') {
    return { date: '', time: '' };
  }
  const [datePart, timePart] = timestamp.split(' ');
  return {
    date: datePart || timestamp,
    time: timePart || ''
  };
}

module.exports = function createAlertRoutes(db) {
  const router = express.Router();
  router.use(requireAuth(db));

  router.get('/', (req, res) => {
    const statusFilter =
      typeof req.query.status === 'string' ? req.query.status.trim().toUpperCase() : '';
    const limitRaw = Number(req.query.limit) || 100;
    const limit = Math.min(Math.max(limitRaw, 1), 300);

    const conditions = [];
    const params = [];
    if (['ACTIVE', 'ACKNOWLEDGED', 'RESOLVED'].includes(statusFilter)) {
      conditions.push('a.status = ?');
      params.push(statusFilter);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    params.push(limit);

    const alerts = db
      .prepare(
        `SELECT a.*, s.student_name, s.student_code, s.class_name,
                p.parent_name, p.phone_number
         FROM Alerts a
         JOIN Students s ON a.student_id = s.id
         JOIN Parents p ON s.parent_id = p.id
         ${whereClause}
         ORDER BY a.id DESC
         LIMIT ?`
      )
      .all(...params)
      .map((r) => {
        const dt = splitDateTime(r.created_at);
        return {
          ...r,
          date: dt.date,
          time: dt.time
        };
      });

    return res.json({ success: true, alerts });
  });

  router.post('/sos', (req, res) => {
    const requestedId = req.body?.student_id ? parsePositiveInt(req.body.student_id) : null;
    let student;
    if (requestedId) {
      student = db
        .prepare(
          `SELECT s.*, p.parent_name, p.phone_number
           FROM Students s JOIN Parents p ON s.parent_id = p.id
           WHERE s.id = ?`
        )
        .get(requestedId);
    } else {
      student = db
        .prepare(
          `SELECT s.*, p.parent_name, p.phone_number
           FROM Students s JOIN Parents p ON s.parent_id = p.id
           WHERE s.status = 'ACTIVE' ORDER BY s.id ASC LIMIT 1`
        )
        .get();
    }

    if (!student) {
      return res.status(404).json({
        success: false,
        error: 'No matching student found to trigger SOS alert.'
      });
    }

    const latestLoc = db
      .prepare('SELECT latitude, longitude FROM Locations WHERE student_id = ? ORDER BY id DESC LIMIT 1')
      .get(student.id);
    const zone = getActiveSafeZone(db);
    const lat = latestLoc ? latestLoc.latitude : zone ? zone.latitude : config.defaultSafeZone.latitude;
    const lng = latestLoc ? latestLoc.longitude : zone ? zone.longitude : config.defaultSafeZone.longitude;

    const createdAt = formatLocalTimestamp();
    const message = `DEMO SOS EMERGENCY: ${student.student_name} (${student.student_code}) triggered SOS emergency alert!`;

    const result = db
      .prepare(
        `INSERT INTO Alerts (student_id, alert_type, status, severity, latitude, longitude, source, message, created_at)
         VALUES (?, 'SOS_EMERGENCY', 'ACTIVE', 'CRITICAL', ?, ?, 'SIMULATION', ?, ?)`
      )
      .run(student.id, lat, lng, message, createdAt);

    const smsPreview = hardwareIntegration.queueSim800lSmsNotification(student, lat, lng, false);
    const dt = splitDateTime(createdAt);

    return res.status(201).json({
      success: true,
      alert: {
        id: Number(result.lastInsertRowid),
        student_id: student.id,
        student_name: student.student_name,
        student_code: student.student_code,
        class_name: student.class_name,
        parent_name: student.parent_name,
        phone_number: student.phone_number,
        alert_type: 'SOS_EMERGENCY',
        status: 'ACTIVE',
        severity: 'CRITICAL',
        latitude: lat,
        longitude: lng,
        source: 'SIMULATION',
        message,
        created_at: createdAt,
        date: dt.date,
        time: dt.time
      },
      smsPreview
    });
  });

  router.patch('/:id/status', (req, res) => {
    const id = parsePositiveInt(req.params.id);
    if (!id) {
      return res.status(400).json({ success: false, error: 'Invalid alert ID.' });
    }

    const status = typeof req.body?.status === 'string' ? req.body.status.trim().toUpperCase() : '';
    if (!['ACTIVE', 'ACKNOWLEDGED', 'RESOLVED'].includes(status)) {
      return res.status(400).json({
        success: false,
        error: 'Status must be ACTIVE, ACKNOWLEDGED, or RESOLVED.'
      });
    }

    const existing = db.prepare('SELECT id FROM Alerts WHERE id = ?').get(id);
    if (!existing) {
      return res.status(404).json({ success: false, error: 'Alert not found.' });
    }

    const resolvedAt = status === 'RESOLVED' ? formatLocalTimestamp() : null;
    db.prepare('UPDATE Alerts SET status = ?, resolved_at = ? WHERE id = ?').run(
      status,
      resolvedAt,
      id
    );

    const updated = db
      .prepare(
        `SELECT a.*, s.student_name, s.student_code, s.class_name, p.parent_name, p.phone_number
         FROM Alerts a
         JOIN Students s ON a.student_id = s.id
         JOIN Parents p ON s.parent_id = p.id
         WHERE a.id = ?`
      )
      .get(id);

    return res.json({
      success: true,
      alert: { ...updated }
    });
  });

  return router;
};
