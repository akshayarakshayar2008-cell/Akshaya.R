const crypto = require('node:crypto');
const express = require('express');
const { requireAuth } = require('../middleware/auth');
const { validateStudentPayload, validatePhotoData, parsePositiveInt } = require('../middleware/validate');
const { formatLocalTimestamp, runInTransaction } = require('../db/database');
const { getActiveSafeZone, recordLocationAndEvaluate } = require('../services/safeZoneService');
const config = require('../config/config');

module.exports = function createStudentRoutes(db) {
  const router = express.Router();
  router.use(requireAuth(db));

  router.get('/', (req, res) => {
    const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
    const statusFilter =
      typeof req.query.status === 'string' ? req.query.status.trim().toUpperCase() : '';

    let rows = db
      .prepare(
        `SELECT s.id, s.student_code, s.student_name, s.class_name, s.gender, s.institution_level,
                s.institution_name, s.blood_group, s.home_address, s.grade, s.marks, s.badges, s.extra_info,
                s.scan_token, s.parent_id, s.device_id,
                s.photo_data, s.status, s.created_at, s.updated_at,
                p.parent_name, p.father_name, p.mother_name, p.phone_number, p.mother_phone, p.email
         FROM Students s
         JOIN Parents p ON s.parent_id = p.id
         ORDER BY s.id DESC`
      )
      .all()
      .map((r) => ({ ...r }));

    if (statusFilter === 'ACTIVE' || statusFilter === 'INACTIVE') {
      rows = rows.filter((r) => r.status === statusFilter);
    }

    if (search) {
      rows = rows.filter(
        (r) =>
          r.student_name.toLowerCase().includes(search) ||
          r.student_code.toLowerCase().includes(search) ||
          r.class_name.toLowerCase().includes(search) ||
          (r.grade || '').toLowerCase().includes(search) ||
          (r.marks || '').toLowerCase().includes(search) ||
          (r.badges || '').toLowerCase().includes(search) ||
          (r.extra_info || '').toLowerCase().includes(search) ||
          (r.institution_name || '').toLowerCase().includes(search) ||
          r.parent_name.toLowerCase().includes(search) ||
          r.phone_number.toLowerCase().includes(search)
      );
    }

    const latestLocStmt = db.prepare(
      `SELECT latitude, longitude, speed, location_details, inside_safe_zone, source, recorded_at
       FROM Locations WHERE student_id = ? ORDER BY id DESC LIMIT 1`
    );
    const activeAlertStmt = db.prepare(
      "SELECT COUNT(*) AS count FROM Alerts WHERE student_id = ? AND status != 'RESOLVED'"
    );

    const enriched = rows.map((student) => {
      const latestLoc = latestLocStmt.get(student.id);
      const activeAlerts = activeAlertStmt.get(student.id).count;
      return {
        ...student,
        latest_location: latestLoc ? { ...latestLoc } : null,
        active_alert_count: activeAlerts
      };
    });

    return res.json({ success: true, students: enriched });
  });

  router.get('/:id', (req, res) => {
    const id = parsePositiveInt(req.params.id);
    if (!id) {
      return res.status(400).json({ success: false, error: 'Invalid student ID.' });
    }

    const student = db
      .prepare(
        `SELECT s.*, p.parent_name, p.father_name, p.mother_name, p.phone_number, p.mother_phone, p.email
         FROM Students s
         JOIN Parents p ON s.parent_id = p.id
         WHERE s.id = ?`
      )
      .get(id);

    if (!student) {
      return res.status(404).json({ success: false, error: 'Student not found.' });
    }

    const locations = db
      .prepare('SELECT * FROM Locations WHERE student_id = ? ORDER BY id DESC LIMIT 10')
      .all(id)
      .map((r) => ({ ...r }));

    const alerts = db
      .prepare('SELECT * FROM Alerts WHERE student_id = ? ORDER BY id DESC LIMIT 10')
      .all(id)
      .map((r) => ({ ...r }));

    const activities = db
      .prepare('SELECT * FROM Activities WHERE student_id = ? ORDER BY id DESC LIMIT 10')
      .all(id)
      .map((r) => ({ ...r }));

    const documents = db
      .prepare('SELECT * FROM Documents WHERE student_id = ? ORDER BY id DESC LIMIT 10')
      .all(id)
      .map((r) => ({ ...r }));

    return res.json({
      success: true,
      student: { ...student },
      locations,
      alerts,
      activities,
      documents
    });
  });

  router.post('/', (req, res) => {
    const parsed = validateStudentPayload(req.body);
    if (!parsed.valid) {
      return res.status(400).json({ success: false, error: parsed.errors.join(' ') });
    }

    const data = parsed.data;
    const duplicate = db
      .prepare('SELECT id FROM Students WHERE student_code = ?')
      .get(data.student_code);
    if (duplicate) {
      return res.status(409).json({
        success: false,
        error: `Student ID '${data.student_code}' already exists.`
      });
    }

    const now = formatLocalTimestamp();
    const zone = getActiveSafeZone(db) || config.defaultSafeZone;
    const initLat =
      data.latitude !== null
        ? data.latitude
        : Number((zone.latitude + (Math.random() - 0.5) * 0.002).toFixed(6));
    const initLng =
      data.longitude !== null
        ? data.longitude
        : Number((zone.longitude + (Math.random() - 0.5) * 0.002).toFixed(6));

    const createdId = runInTransaction(db, () => {
      const parentRes = db
        .prepare(
          'INSERT INTO Parents (parent_name, father_name, mother_name, phone_number, mother_phone, email, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
        )
        .run(
          data.parent_name,
          data.father_name || '',
          data.mother_name || '',
          data.phone_number,
          data.mother_phone || '',
          data.email || '',
          now
        );

      const deviceId = data.device_id || `ESP32-${data.student_code}`;
      const scanToken = crypto.randomBytes(16).toString('hex');
      const studentRes = db
        .prepare(
          `INSERT INTO Students (student_code, student_name, class_name, gender, institution_level, institution_name, blood_group, home_address, grade, marks, badges, extra_info, scan_token, parent_id, device_id, photo_data, status, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          data.student_code,
          data.student_name,
          data.class_name,
          data.gender,
          data.institution_level,
          data.institution_name || '',
          data.blood_group || '',
          data.home_address || '',
          data.grade || '',
          data.marks || '',
          data.badges || '',
          data.extra_info || '',
          scanToken,
          Number(parentRes.lastInsertRowid),
          deviceId,
          data.photo_data || '',
          data.status,
          now,
          now
        );

      const newStudentId = Number(studentRes.lastInsertRowid);
      recordLocationAndEvaluate(db, {
        studentId: newStudentId,
        latitude: initLat,
        longitude: initLng,
        speed: 0,
        source: 'SIMULATION',
        locationDetails: data.location_details
      });

      return newStudentId;
    });

    const created = db
      .prepare(
        `SELECT s.*, p.parent_name, p.phone_number
         FROM Students s JOIN Parents p ON s.parent_id = p.id
         WHERE s.id = ?`
      )
      .get(createdId);

    return res.status(201).json({
      success: true,
      student: { ...created }
    });
  });

  router.put('/:id', (req, res) => {
    const id = parsePositiveInt(req.params.id);
    if (!id) {
      return res.status(400).json({ success: false, error: 'Invalid student ID.' });
    }

    const existing = db.prepare('SELECT id, parent_id, photo_data FROM Students WHERE id = ?').get(id);
    if (!existing) {
      return res.status(404).json({ success: false, error: 'Student not found.' });
    }

    const parsed = validateStudentPayload(req.body);
    if (!parsed.valid) {
      return res.status(400).json({ success: false, error: parsed.errors.join(' ') });
    }

    const data = parsed.data;
    const duplicate = db
      .prepare('SELECT id FROM Students WHERE student_code = ? AND id != ?')
      .get(data.student_code, id);
    if (duplicate) {
      return res.status(409).json({
        success: false,
        error: `Another student already uses Student ID '${data.student_code}'.`
      });
    }

    const nextPhoto = data.photo_provided ? data.photo_data : existing.photo_data || '';
    const now = formatLocalTimestamp();
    runInTransaction(db, () => {
      db.prepare(
        'UPDATE Parents SET parent_name = ?, father_name = ?, mother_name = ?, phone_number = ?, mother_phone = ?, email = ? WHERE id = ?'
      ).run(
        data.parent_name,
        data.father_name || '',
        data.mother_name || '',
        data.phone_number,
        data.mother_phone || '',
        data.email || '',
        existing.parent_id
      );

      db.prepare(
        `UPDATE Students
         SET student_code = ?, student_name = ?, class_name = ?, gender = ?, institution_level = ?, institution_name = ?, blood_group = ?, home_address = ?, grade = ?, marks = ?, badges = ?, extra_info = ?, device_id = ?, photo_data = ?, status = ?, updated_at = ?
         WHERE id = ?`
      ).run(
        data.student_code,
        data.student_name,
        data.class_name,
        data.gender,
        data.institution_level,
        data.institution_name || '',
        data.blood_group || '',
        data.home_address || '',
        data.grade || '',
        data.marks || '',
        data.badges || '',
        data.extra_info || '',
        data.device_id || `ESP32-${data.student_code}`,
        nextPhoto,
        data.status,
        now,
        id
      );

      if (data.latitude !== null && data.longitude !== null) {
        recordLocationAndEvaluate(db, {
          studentId: id,
          latitude: data.latitude,
          longitude: data.longitude,
          speed: 0,
          source: 'SIMULATION',
          locationDetails: data.location_details
        });
      }
    });

    const updated = db
      .prepare(
        `SELECT s.*, p.parent_name, p.phone_number
         FROM Students s JOIN Parents p ON s.parent_id = p.id
         WHERE s.id = ?`
      )
      .get(id);

    return res.json({
      success: true,
      student: { ...updated }
    });
  });

  router.patch('/:id/photo', (req, res) => {
    const id = parsePositiveInt(req.params.id);
    if (!id) {
      return res.status(400).json({ success: false, error: 'Invalid student ID.' });
    }
    const existing = db.prepare('SELECT id, student_name FROM Students WHERE id = ?').get(id);
    if (!existing) {
      return res.status(404).json({ success: false, error: 'Student not found.' });
    }
    const photoCheck = validatePhotoData(req.body?.photo_data);
    if (!photoCheck.valid) {
      return res.status(400).json({ success: false, error: photoCheck.error });
    }
    const now = formatLocalTimestamp();
    db.prepare('UPDATE Students SET photo_data = ?, updated_at = ? WHERE id = ?').run(
      photoCheck.value,
      now,
      id
    );
    return res.json({
      success: true,
      student: { id, student_name: existing.student_name, photo_data: photoCheck.value }
    });
  });

  router.delete('/:id', (req, res) => {
    const id = parsePositiveInt(req.params.id);
    if (!id) {
      return res.status(400).json({ success: false, error: 'Invalid student ID.' });
    }

    const existing = db.prepare('SELECT id, parent_id, student_name FROM Students WHERE id = ?').get(id);
    if (!existing) {
      return res.status(404).json({ success: false, error: 'Student not found.' });
    }

    runInTransaction(db, () => {
      db.prepare('DELETE FROM Students WHERE id = ?').run(id);
      const siblingCount = db
        .prepare('SELECT COUNT(*) AS count FROM Students WHERE parent_id = ?')
        .get(existing.parent_id).count;
      if (siblingCount === 0) {
        db.prepare('DELETE FROM Parents WHERE id = ?').run(existing.parent_id);
      }
    });

    return res.json({
      success: true,
      deletedId: id,
      deletedName: existing.student_name
    });
  });

  return router;
};
