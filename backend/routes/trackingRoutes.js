const express = require('express');
const { requireAuth } = require('../middleware/auth');
const { parsePositiveInt, validateCoordinates, cleanString } = require('../middleware/validate');
const simulationService = require('../services/simulationService');
const {
  getActiveSafeZone,
  calculateDistanceMeters,
  recordLocationAndEvaluate
} = require('../services/safeZoneService');
const hardwareIntegration = require('../hardware/hardwareIntegration');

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

module.exports = function createTrackingRoutes(db) {
  const router = express.Router();
  router.use(requireAuth(db));

  router.get('/live', (req, res) => {
    const safeZone = getActiveSafeZone(db);
    const students = db
      .prepare(
        `SELECT s.id, s.student_code, s.student_name, s.class_name, s.gender, s.institution_level,
                s.device_id, s.photo_data, s.status, p.parent_name, p.phone_number
         FROM Students s
         JOIN Parents p ON s.parent_id = p.id
         WHERE s.status = 'ACTIVE'
         ORDER BY s.id ASC`
      )
      .all()
      .map((r) => ({ ...r }));

    const latestLocStmt = db.prepare(
      'SELECT * FROM Locations WHERE student_id = ? ORDER BY id DESC LIMIT 1'
    );
    const recentTrailStmt = db.prepare(
      'SELECT latitude, longitude, recorded_at FROM Locations WHERE student_id = ? ORDER BY id DESC LIMIT 12'
    );
    const activeSosStmt = db.prepare(
      "SELECT id, alert_type, status, created_at FROM Alerts WHERE student_id = ? AND status != 'RESOLVED' ORDER BY id DESC LIMIT 1"
    );

    const tracked = students.map((s) => {
      const loc = latestLocStmt.get(s.id);
      const trail = recentTrailStmt
        .all(s.id)
        .map((t) => ({ ...t }))
        .reverse();
      const activeAlert = activeSosStmt.get(s.id);

      let distanceMeters = null;
      let insideSafeZone = true;
      if (loc && safeZone) {
        distanceMeters = calculateDistanceMeters(
          safeZone.latitude,
          safeZone.longitude,
          loc.latitude,
          loc.longitude
        );
        insideSafeZone = safeZone.is_active ? distanceMeters <= safeZone.radius_meters : true;
      }

      const dt = loc ? splitDateTime(loc.recorded_at) : { date: '', time: '' };
      return {
        ...s,
        location: loc
          ? {
              ...loc,
              date: dt.date,
              time: dt.time,
              distance_meters: distanceMeters,
              inside_safe_zone: insideSafeZone ? 1 : 0
            }
          : null,
        trail,
        activeAlert: activeAlert ? { ...activeAlert } : null
      };
    });

    return res.json({
      success: true,
      hardwareConnected: hardwareIntegration.isAnyDeviceConnected(),
      simulation: simulationService.getStatus(db),
      safeZone,
      students: tracked
    });
  });

  router.get('/history', (req, res) => {
    const studentId = req.query.studentId ? parsePositiveInt(req.query.studentId) : null;
    const dateFilter = typeof req.query.date === 'string' ? req.query.date.trim() : '';
    const limitRaw = Number(req.query.limit) || 100;
    const limit = Math.min(Math.max(limitRaw, 1), 500);

    const conditions = [];
    const params = [];

    if (studentId) {
      conditions.push('l.student_id = ?');
      params.push(studentId);
    }
    if (dateFilter && /^\d{4}-\d{2}-\d{2}$/.test(dateFilter)) {
      conditions.push('l.recorded_at LIKE ?');
      params.push(`${dateFilter}%`);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    params.push(limit);

    const rows = db
      .prepare(
        `SELECT l.id, l.student_id, l.latitude, l.longitude, l.speed, l.location_details,
                l.inside_safe_zone, l.source, l.recorded_at,
                s.student_name, s.student_code, s.class_name, s.gender, s.institution_level
         FROM Locations l
         JOIN Students s ON l.student_id = s.id
         ${whereClause}
         ORDER BY l.id DESC
         LIMIT ?`
      )
      .all(...params)
      .map((r) => {
        const dt = splitDateTime(r.recorded_at);
        return {
          ...r,
          date: dt.date,
          time: dt.time
        };
      });

    return res.json({
      success: true,
      history: rows
    });
  });

  router.post('/location', (req, res) => {
    const studentId = parsePositiveInt(req.body?.student_id);
    if (!studentId) {
      return res.status(400).json({ success: false, error: 'Valid student_id is required.' });
    }
    const student = db
      .prepare('SELECT id, student_name, student_code FROM Students WHERE id = ?')
      .get(studentId);
    if (!student) {
      return res.status(404).json({ success: false, error: 'Student not found.' });
    }

    const coords = validateCoordinates(req.body?.latitude, req.body?.longitude);
    if (!coords.valid) {
      return res.status(400).json({ success: false, error: coords.error });
    }

    const speed = Number.isFinite(Number(req.body?.speed)) ? Math.max(0, Number(req.body.speed)) : 0;
    const locationDetails = cleanString(req.body?.location_details).slice(0, 120);
    const recorded = recordLocationAndEvaluate(db, {
      studentId,
      latitude: coords.latitude,
      longitude: coords.longitude,
      speed,
      source: 'SIMULATION',
      locationDetails
    });

    const dt = splitDateTime(recorded.location.recorded_at);
    return res.status(201).json({
      success: true,
      student: { ...student },
      location: {
        ...recorded.location,
        date: dt.date,
        time: dt.time
      },
      safeZoneCheck: recorded.safeZoneCheck,
      newAlert: recorded.newAlert
    });
  });

  router.post('/simulation/start', (req, res) => {
    const status = simulationService.start(db);
    return res.json({
      success: true,
      simulation: status
    });
  });

  router.post('/simulation/stop', (req, res) => {
    const status = simulationService.stop(db);
    return res.json({
      success: true,
      simulation: status
    });
  });

  router.post('/simulation/step', (req, res) => {
    const targetStudentId = req.body?.student_id ? parsePositiveInt(req.body.student_id) : null;
    const result = simulationService.stepOnce(db, { targetStudentId });
    return res.json({
      success: true,
      ...result
    });
  });

  router.post('/simulation/outside', (req, res) => {
    const studentId = parsePositiveInt(req.body?.student_id);
    if (!studentId) {
      return res.status(400).json({ success: false, error: 'Valid student_id is required.' });
    }
    const student = db.prepare('SELECT id FROM Students WHERE id = ?').get(studentId);
    if (!student) {
      return res.status(404).json({ success: false, error: 'Student not found.' });
    }

    const outside = req.body?.outside !== false;
    const result = simulationService.setStudentOutsideZone(db, studentId, outside);
    return res.json({
      success: true,
      outside,
      ...result
    });
  });

  return router;
};
