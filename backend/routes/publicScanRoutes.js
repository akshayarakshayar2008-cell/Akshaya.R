const express = require('express');
const QRCode = require('qrcode');
const { requireAuth } = require('../middleware/auth');
const { parsePositiveInt } = require('../middleware/validate');
const { getActiveSafeZone, calculateDistanceMeters } = require('../services/safeZoneService');
const hardwareIntegration = require('../hardware/hardwareIntegration');

module.exports = function createPublicScanRoutes(db) {
  const router = express.Router();

  // Admin generates/retrieves QR code image for a student
  router.get('/qr/:studentId', requireAuth(db), async (req, res) => {
    const studentId = parsePositiveInt(req.params.studentId);
    if (!studentId) {
      return res.status(400).json({ success: false, error: 'Invalid student ID.' });
    }

    const student = db
      .prepare('SELECT id, student_code, student_name, scan_token FROM Students WHERE id = ?')
      .get(studentId);
    if (!student || !student.scan_token) {
      return res.status(404).json({ success: false, error: 'Student QR token not found.' });
    }

    const baseUrl = `${req.protocol}://${req.get('host')}`;
    const permanentUrl = `${baseUrl}/p/${encodeURIComponent(student.scan_token)}`;
    const scanUrl = `${baseUrl}/scan.html?token=${encodeURIComponent(student.scan_token)}`;
    const qrDataUrl = await QRCode.toDataURL(permanentUrl, {
      width: 240,
      margin: 2,
      color: {
        dark: '#4c1d95',
        light: '#ffffff'
      }
    });

    return res.json({
      success: true,
      permanentUrl,
      scanUrl,
      qrDataUrl
    });
  });

  // Public Parent QR Scan Lookup (authorized strictly by unique per-student scan_token)
  router.get('/scan/:token', (req, res) => {
    const token = typeof req.params.token === 'string' ? req.params.token.trim() : '';
    if (!/^[a-f0-9]{16,64}$/i.test(token)) {
      return res.status(400).json({ success: false, error: 'Invalid QR scan token.' });
    }

    const student = db
      .prepare(
        `SELECT s.id, s.student_code, s.student_name, s.class_name, s.gender,
                s.institution_level, s.institution_name, s.blood_group, s.grade, s.marks, s.badges, s.extra_info,
                s.photo_data, s.status, s.scan_token,
                p.parent_name, p.father_name, p.mother_name, p.phone_number, p.mother_phone
         FROM Students s
         JOIN Parents p ON s.parent_id = p.id
         WHERE s.scan_token = ?`
      )
      .get(token);

    if (!student) {
      return res.status(404).json({ success: false, error: 'Student QR code not found.' });
    }

    const latestLocation = db
      .prepare('SELECT * FROM Locations WHERE student_id = ? ORDER BY id DESC LIMIT 1')
      .get(student.id);

    const safeZone = getActiveSafeZone(db);
    let distanceMeters = null;
    let insideSafeZone = true;
    if (latestLocation && safeZone) {
      distanceMeters = calculateDistanceMeters(
        safeZone.latitude,
        safeZone.longitude,
        latestLocation.latitude,
        latestLocation.longitude
      );
      insideSafeZone = safeZone.is_active ? distanceMeters <= safeZone.radius_meters : true;
    }

    const activeAlerts = db
      .prepare(
        "SELECT id, alert_type, status, created_at FROM Alerts WHERE student_id = ? AND status != 'RESOLVED' ORDER BY id DESC LIMIT 5"
      )
      .all(student.id)
      .map((r) => ({ ...r }));

    const activities = db
      .prepare(
        'SELECT title, category, venue_name, activity_date, activity_time, status, achievement FROM Activities WHERE student_id = ? ORDER BY id DESC LIMIT 5'
      )
      .all(student.id)
      .map((r) => ({ ...r }));

    const certificates = db
      .prepare(
        "SELECT title, doc_type, issued_by, issued_date FROM Documents WHERE student_id = ? ORDER BY id DESC LIMIT 5"
      )
      .all(student.id)
      .map((r) => ({ ...r }));

    return res.json({
      success: true,
      hardwareConnected: hardwareIntegration.isAnyDeviceConnected(),
      student: { ...student },
      safeZone,
      latestLocation: latestLocation
        ? {
            ...latestLocation,
            distance_meters: distanceMeters,
            inside_safe_zone: insideSafeZone ? 1 : 0
          }
        : null,
      activeAlerts,
      activities,
      certificates
    });
  });

  return router;
};
