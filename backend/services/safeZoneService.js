const { formatLocalTimestamp } = require('../db/database');

const EARTH_RADIUS_METERS = 6371000;

function toRadians(deg) {
  return (deg * Math.PI) / 180;
}

function calculateDistanceMeters(lat1, lon1, lat2, lon2) {
  const dLat = toRadians(lat2 - lat1);
  const dLon = toRadians(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRadians(lat1)) *
      Math.cos(toRadians(lat2)) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(EARTH_RADIUS_METERS * c);
}

function getActiveSafeZone(db) {
  const row = db
    .prepare('SELECT * FROM SafeZones WHERE is_active = 1 ORDER BY id ASC LIMIT 1')
    .get();
  if (row) {
    return { ...row };
  }
  const fallback = db.prepare('SELECT * FROM SafeZones ORDER BY id ASC LIMIT 1').get();
  return fallback ? { ...fallback } : null;
}

function evaluateSafeZone(db, latitude, longitude) {
  const safeZone = getActiveSafeZone(db);
  if (!safeZone || !safeZone.is_active) {
    return {
      inside: true,
      distanceMeters: 0,
      safeZone: safeZone || null
    };
  }
  const distanceMeters = calculateDistanceMeters(
    safeZone.latitude,
    safeZone.longitude,
    latitude,
    longitude
  );
  return {
    inside: distanceMeters <= safeZone.radius_meters,
    distanceMeters,
    safeZone
  };
}

const CAMPUS_DEMO_LANDMARKS = [
  'Bengaluru National High School — MG Road Gate, Bengaluru, Karnataka',
  'Karnataka Pre-University College — Cubbon Park Rd, Bengaluru, Karnataka',
  'Vidya Mandir Public School — Kasturba Road, Bengaluru, Karnataka',
  'St. Aloysius Degree College — Vidhana Soudha Rd, Bengaluru, Karnataka',
  'Visvesvaraya Engineering College — St. Marks Rd Gate, Bengaluru, Karnataka',
  'National Public School — Chinnaswamy North Gate, Bengaluru, Karnataka',
  'Mount Carmel Women\'s College — Lavelle Road, Bengaluru, Karnataka',
  'Kittur Rani Chennamma Girls High School — Queen\'s Road, Bengaluru, Karnataka',
  'BMS College of Engineering — Cubbon Park Library Rd, Bengaluru, Karnataka',
  'Bishop Cotton Girls\' School — St. Marks Cathedral Block, Bengaluru, Karnataka'
];

function recordLocationAndEvaluate(
  db,
  { studentId, latitude, longitude, speed = 0, source = 'SIMULATION', locationDetails = '' }
) {
  const recordedAt = formatLocalTimestamp();
  const safeZoneCheck = evaluateSafeZone(db, latitude, longitude);
  const insideFlag = safeZoneCheck.inside ? 1 : 0;

  let resolvedDetails = typeof locationDetails === 'string' ? locationDetails.trim() : '';
  if (!resolvedDetails) {
    if (!safeZoneCheck.inside) {
      resolvedDetails = `Outside Safe Zone (${safeZoneCheck.distanceMeters}m from center)`;
    } else if (source === 'SIMULATION') {
      resolvedDetails = CAMPUS_DEMO_LANDMARKS[studentId % CAMPUS_DEMO_LANDMARKS.length];
    } else {
      resolvedDetails = 'Live Hardware GPS Fix';
    }
  }

  const insertLoc = db
    .prepare(
      'INSERT INTO Locations (student_id, latitude, longitude, speed, location_details, inside_safe_zone, source, recorded_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
    )
    .run(
      studentId,
      latitude,
      longitude,
      Number(speed) || 0,
      resolvedDetails,
      insideFlag,
      source,
      recordedAt
    );

  const location = {
    id: Number(insertLoc.lastInsertRowid),
    student_id: studentId,
    latitude,
    longitude,
    speed: Number(speed) || 0,
    location_details: resolvedDetails,
    inside_safe_zone: insideFlag,
    source,
    recorded_at: recordedAt
  };

  let newAlert = null;
  if (!safeZoneCheck.inside) {
    // Avoid creating duplicate breach warnings for the same student if an unresolved warning was created within 60s
    const recentBreach = db
      .prepare(
        `SELECT id, created_at FROM Alerts
         WHERE student_id = ? AND alert_type = 'SAFE_ZONE_BREACH' AND status != 'RESOLVED'
         ORDER BY id DESC LIMIT 1`
      )
      .get(studentId);

    const shouldCreateAlert =
      !recentBreach ||
      Date.now() - new Date(recentBreach.created_at.replace(' ', 'T')).getTime() > 60000;

    if (shouldCreateAlert) {
      const student = db
        .prepare('SELECT student_name, student_code FROM Students WHERE id = ?')
        .get(studentId);
      const isSim = source === 'SIMULATION';
      const prefix = isSim ? 'DEMO WARNING: ' : 'WARNING: ';
      const zoneName = safeZoneCheck.safeZone ? safeZoneCheck.safeZone.zone_name : 'Safe Zone';
      const message = `${prefix}${student ? student.student_name : 'Student'} is outside ${zoneName} (${safeZoneCheck.distanceMeters}m from center).`;

      const alertRes = db
        .prepare(
          `INSERT INTO Alerts (student_id, alert_type, status, severity, latitude, longitude, source, message, created_at)
           VALUES (?, 'SAFE_ZONE_BREACH', 'ACTIVE', 'WARNING', ?, ?, ?, ?, ?)`
        )
        .run(studentId, latitude, longitude, source, message, recordedAt);

      newAlert = {
        id: Number(alertRes.lastInsertRowid),
        student_id: studentId,
        student_name: student ? student.student_name : '',
        student_code: student ? student.student_code : '',
        alert_type: 'SAFE_ZONE_BREACH',
        status: 'ACTIVE',
        severity: 'WARNING',
        latitude,
        longitude,
        source,
        message,
        created_at: recordedAt
      };
    }
  }

  return { location, safeZoneCheck, newAlert };
}

module.exports = {
  calculateDistanceMeters,
  getActiveSafeZone,
  evaluateSafeZone,
  recordLocationAndEvaluate
};
