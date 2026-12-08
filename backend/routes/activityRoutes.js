const express = require('express');
const { requireAuth } = require('../middleware/auth');
const { validateActivityPayload, parsePositiveInt } = require('../middleware/validate');
const { formatLocalTimestamp } = require('../db/database');

module.exports = function createActivityRoutes(db) {
  const router = express.Router();
  router.use(requireAuth(db));

  router.get('/', (req, res) => {
    const categoryFilter =
      typeof req.query.category === 'string' ? req.query.category.trim().toUpperCase() : '';
    const statusFilter =
      typeof req.query.status === 'string' ? req.query.status.trim().toUpperCase() : '';
    const studentIdFilter = req.query.studentId ? parsePositiveInt(req.query.studentId) : null;

    const conditions = [];
    const params = [];

    if (['SPORTS', 'CULTURAL', 'STEM_TECH', 'NCC_NSS', 'ARTS_DEBATE', 'FIELD_TRIP'].includes(categoryFilter)) {
      conditions.push('a.category = ?');
      params.push(categoryFilter);
    }
    if (['UPCOMING', 'ONGOING', 'COMPLETED'].includes(statusFilter)) {
      conditions.push('a.status = ?');
      params.push(statusFilter);
    }
    if (studentIdFilter) {
      conditions.push('a.student_id = ?');
      params.push(studentIdFilter);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const activities = db
      .prepare(
        `SELECT a.*, s.student_name, s.student_code, s.class_name, s.gender, s.institution_level, s.photo_data
         FROM Activities a
         JOIN Students s ON a.student_id = s.id
         ${whereClause}
         ORDER BY a.activity_date DESC, a.id DESC`
      )
      .all(...params)
      .map((r) => ({ ...r }));

    const allActivities = db.prepare('SELECT status, category, points FROM Activities').all();
    const summary = {
      totalActivities: allActivities.length,
      upcomingCount: allActivities.filter((x) => x.status === 'UPCOMING').length,
      ongoingCount: allActivities.filter((x) => x.status === 'ONGOING').length,
      completedCount: allActivities.filter((x) => x.status === 'COMPLETED').length,
      totalPoints: allActivities.reduce((sum, x) => sum + (Number(x.points) || 0), 0)
    };

    const leaderboard = db
      .prepare(
        `SELECT s.id, s.student_name, s.student_code, s.class_name, s.gender, s.institution_level, s.photo_data,
                COUNT(a.id) AS activity_count,
                COALESCE(SUM(a.points), 0) AS total_points
         FROM Students s
         LEFT JOIN Activities a ON s.id = a.student_id
         GROUP BY s.id
         HAVING activity_count > 0
         ORDER BY total_points DESC, activity_count DESC
         LIMIT 6`
      )
      .all()
      .map((r) => ({ ...r }));

    return res.json({
      success: true,
      activities,
      summary,
      leaderboard
    });
  });

  router.post('/', (req, res) => {
    const parsed = validateActivityPayload(req.body);
    if (!parsed.valid) {
      return res.status(400).json({ success: false, error: parsed.errors.join(' ') });
    }

    const data = parsed.data;
    const student = db.prepare('SELECT id FROM Students WHERE id = ?').get(data.student_id);
    if (!student) {
      return res.status(404).json({ success: false, error: 'Selected student not found.' });
    }

    const now = formatLocalTimestamp();
    const result = db
      .prepare(
        `INSERT INTO Activities (student_id, title, category, venue_name, latitude, longitude, activity_date, activity_time, points, achievement, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        data.student_id,
        data.title,
        data.category,
        data.venue_name,
        data.latitude,
        data.longitude,
        data.activity_date,
        data.activity_time,
        data.points,
        data.achievement,
        data.status,
        now
      );

    const created = db
      .prepare(
        `SELECT a.*, s.student_name, s.student_code, s.class_name, s.gender, s.institution_level, s.photo_data
         FROM Activities a JOIN Students s ON a.student_id = s.id
         WHERE a.id = ?`
      )
      .get(Number(result.lastInsertRowid));

    return res.status(201).json({
      success: true,
      activity: { ...created }
    });
  });

  router.put('/:id', (req, res) => {
    const id = parsePositiveInt(req.params.id);
    if (!id) {
      return res.status(400).json({ success: false, error: 'Invalid activity ID.' });
    }

    const existing = db.prepare('SELECT id FROM Activities WHERE id = ?').get(id);
    if (!existing) {
      return res.status(404).json({ success: false, error: 'Activity not found.' });
    }

    const parsed = validateActivityPayload(req.body);
    if (!parsed.valid) {
      return res.status(400).json({ success: false, error: parsed.errors.join(' ') });
    }

    const data = parsed.data;
    const student = db.prepare('SELECT id FROM Students WHERE id = ?').get(data.student_id);
    if (!student) {
      return res.status(404).json({ success: false, error: 'Selected student not found.' });
    }

    db.prepare(
      `UPDATE Activities
       SET student_id = ?, title = ?, category = ?, venue_name = ?, latitude = ?, longitude = ?,
           activity_date = ?, activity_time = ?, points = ?, achievement = ?, status = ?
       WHERE id = ?`
    ).run(
      data.student_id,
      data.title,
      data.category,
      data.venue_name,
      data.latitude,
      data.longitude,
      data.activity_date,
      data.activity_time,
      data.points,
      data.achievement,
      data.status,
      id
    );

    const updated = db
      .prepare(
        `SELECT a.*, s.student_name, s.student_code, s.class_name, s.gender, s.institution_level, s.photo_data
         FROM Activities a JOIN Students s ON a.student_id = s.id
         WHERE a.id = ?`
      )
      .get(id);

    return res.json({
      success: true,
      activity: { ...updated }
    });
  });

  router.patch('/:id/status', (req, res) => {
    const id = parsePositiveInt(req.params.id);
    if (!id) {
      return res.status(400).json({ success: false, error: 'Invalid activity ID.' });
    }

    const status = typeof req.body?.status === 'string' ? req.body.status.trim().toUpperCase() : '';
    if (!['UPCOMING', 'ONGOING', 'COMPLETED'].includes(status)) {
      return res.status(400).json({ success: false, error: 'Invalid activity status.' });
    }

    const existing = db.prepare('SELECT id FROM Activities WHERE id = ?').get(id);
    if (!existing) {
      return res.status(404).json({ success: false, error: 'Activity not found.' });
    }

    db.prepare('UPDATE Activities SET status = ? WHERE id = ?').run(status, id);
    const updated = db
      .prepare(
        `SELECT a.*, s.student_name, s.student_code, s.class_name, s.gender, s.institution_level, s.photo_data
         FROM Activities a JOIN Students s ON a.student_id = s.id
         WHERE a.id = ?`
      )
      .get(id);

    return res.json({ success: true, activity: { ...updated } });
  });

  router.delete('/:id', (req, res) => {
    const id = parsePositiveInt(req.params.id);
    if (!id) {
      return res.status(400).json({ success: false, error: 'Invalid activity ID.' });
    }

    const existing = db.prepare('SELECT id, title FROM Activities WHERE id = ?').get(id);
    if (!existing) {
      return res.status(404).json({ success: false, error: 'Activity not found.' });
    }

    db.prepare('DELETE FROM Activities WHERE id = ?').run(id);
    return res.json({ success: true, deletedId: id, deletedTitle: existing.title });
  });

  return router;
};
