const express = require('express');
const { requireAuth } = require('../middleware/auth');
const { validateSafeZonePayload, parsePositiveInt } = require('../middleware/validate');
const { formatLocalTimestamp } = require('../db/database');
const { calculateDistanceMeters } = require('../services/safeZoneService');

module.exports = function createSafeZoneRoutes(db) {
  const router = express.Router();
  router.use(requireAuth(db));

  router.get('/', (req, res) => {
    const zones = db
      .prepare('SELECT * FROM SafeZones ORDER BY id ASC')
      .all()
      .map((r) => ({ ...r }));

    const activeZone = zones.find((z) => z.is_active === 1) || zones[0] || null;
    const students = db
      .prepare("SELECT id, student_code, student_name, class_name FROM Students WHERE status = 'ACTIVE'")
      .all()
      .map((r) => ({ ...r }));

    const latestLocStmt = db.prepare(
      'SELECT latitude, longitude, source, recorded_at FROM Locations WHERE student_id = ? ORDER BY id DESC LIMIT 1'
    );

    const studentStatuses = students.map((s) => {
      const loc = latestLocStmt.get(s.id);
      if (!loc || !activeZone) {
        return {
          ...s,
          inside_safe_zone: true,
          distance_meters: 0,
          latitude: activeZone ? activeZone.latitude : null,
          longitude: activeZone ? activeZone.longitude : null,
          source: 'SIMULATION'
        };
      }
      const distanceMeters = calculateDistanceMeters(
        activeZone.latitude,
        activeZone.longitude,
        loc.latitude,
        loc.longitude
      );
      const inside = activeZone.is_active ? distanceMeters <= activeZone.radius_meters : true;
      return {
        ...s,
        inside_safe_zone: inside,
        distance_meters: distanceMeters,
        latitude: loc.latitude,
        longitude: loc.longitude,
        source: loc.source,
        recorded_at: loc.recorded_at
      };
    });

    return res.json({
      success: true,
      safeZones: zones,
      activeSafeZone: activeZone,
      studentStatuses
    });
  });

  router.put('/:id', (req, res) => {
    const id = parsePositiveInt(req.params.id);
    if (!id) {
      return res.status(400).json({ success: false, error: 'Invalid Safe Zone ID.' });
    }

    const existing = db.prepare('SELECT id FROM SafeZones WHERE id = ?').get(id);
    if (!existing) {
      return res.status(404).json({ success: false, error: 'Safe Zone not found.' });
    }

    const parsed = validateSafeZonePayload(req.body);
    if (!parsed.valid) {
      return res.status(400).json({ success: false, error: parsed.errors.join(' ') });
    }

    const data = parsed.data;
    const now = formatLocalTimestamp();
    db.prepare(
      `UPDATE SafeZones
       SET zone_name = ?, latitude = ?, longitude = ?, radius_meters = ?, is_active = ?, updated_at = ?
       WHERE id = ?`
    ).run(
      data.zone_name,
      data.latitude,
      data.longitude,
      data.radius_meters,
      data.is_active,
      now,
      id
    );

    const updated = db.prepare('SELECT * FROM SafeZones WHERE id = ?').get(id);
    return res.json({
      success: true,
      safeZone: { ...updated }
    });
  });

  return router;
};
