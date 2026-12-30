const express = require('express');
const { requireAuth } = require('../middleware/auth');
const { formatLocalTimestamp } = require('../db/database');
const simulationService = require('../services/simulationService');
const { getActiveSafeZone } = require('../services/safeZoneService');
const hardwareIntegration = require('../hardware/hardwareIntegration');

module.exports = function createDashboardRoutes(db) {
  const router = express.Router();

  router.get('/summary', requireAuth(db), (req, res) => {
    const totalStudents = db.prepare('SELECT COUNT(*) AS count FROM Students').get().count;
    const activeStudents = db
      .prepare("SELECT COUNT(*) AS count FROM Students WHERE status = 'ACTIVE'")
      .get().count;

    const emergencyAlerts = db
      .prepare("SELECT COUNT(*) AS count FROM Alerts WHERE status != 'RESOLVED'")
      .get().count;

    const sosActiveCount = db
      .prepare(
        "SELECT COUNT(*) AS count FROM Alerts WHERE alert_type = 'SOS_EMERGENCY' AND status != 'RESOLVED'"
      )
      .get().count;

    const activeStudentRows = db
      .prepare("SELECT id FROM Students WHERE status = 'ACTIVE'")
      .all()
      .map((r) => ({ ...r }));

    const latestLocStmt = db.prepare(
      'SELECT inside_safe_zone FROM Locations WHERE student_id = ? ORDER BY id DESC LIMIT 1'
    );
    const activeSosStmt = db.prepare(
      "SELECT COUNT(*) AS count FROM Alerts WHERE student_id = ? AND alert_type = 'SOS_EMERGENCY' AND status != 'RESOLVED'"
    );

    let safeStudents = 0;
    let outsideCount = 0;
    for (const s of activeStudentRows) {
      const latestLoc = latestLocStmt.get(s.id);
      const hasSos = activeSosStmt.get(s.id).count > 0;
      const isInside = latestLoc ? latestLoc.inside_safe_zone === 1 : true;
      if (!isInside) {
        outsideCount += 1;
      }
      if (isInside && !hasSos) {
        safeStudents += 1;
      }
    }

    const recentAlerts = db
      .prepare(
        `SELECT a.*, s.student_name, s.student_code, s.class_name, p.parent_name, p.phone_number
         FROM Alerts a
         JOIN Students s ON a.student_id = s.id
         JOIN Parents p ON s.parent_id = p.id
         ORDER BY a.id DESC
         LIMIT 15`
      )
      .all()
      .map((r) => ({ ...r }));

    const recentLogins = db
      .prepare(
        `SELECT id, username, full_name, ip_address, status, login_at
         FROM LoginLogs
         ORDER BY id DESC
         LIMIT 8`
      )
      .all()
      .map((r) => ({ ...r }));

    return res.json({
      success: true,
      serverTimeIst: formatLocalTimestamp(),
      recentLogins,
      metrics: {
        totalStudents,
        activeStudents,
        emergencyAlerts,
        sosActiveCount,
        safeStudents,
        outsideSafeZoneCount: outsideCount
      },
      simulation: simulationService.getStatus(db),
      safeZone: getActiveSafeZone(db),
      hardware: hardwareIntegration.getReadinessSummary(),
      recentAlerts
    });
  });

  return router;
};
