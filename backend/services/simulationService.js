const config = require('../config/config');
const { getActiveSafeZone, recordLocationAndEvaluate } = require('./safeZoneService');

class SimulationService {
  constructor() {
    this.timer = null;
    this.running = false;
    this.intervalMs = config.simulationIntervalMs;
    this.lastTickAt = null;
    this.studentStates = new Map();
    this.forcedOutsideIds = new Set();
  }

  getOrInitState(studentId, index, baseLat, baseLng) {
    let state = this.studentStates.get(studentId);
    if (!state) {
      state = {
        angle: (index * 1.15) % (Math.PI * 2),
        anchorLat: baseLat,
        anchorLng: baseLng,
        roamMeters: 85 + (index % 4) * 35
      };
      this.studentStates.set(studentId, state);
    }
    return state;
  }

  offsetCoordinates(centerLat, centerLng, distanceMeters, angleRad) {
    const metersPerDegLat = 111320;
    const metersPerDegLng = 111320 * Math.cos((centerLat * Math.PI) / 180);
    const dLat = (distanceMeters * Math.sin(angleRad)) / metersPerDegLat;
    const dLng = (distanceMeters * Math.cos(angleRad)) / (metersPerDegLng || 111320);
    return {
      latitude: Number((centerLat + dLat).toFixed(6)),
      longitude: Number((centerLng + dLng).toFixed(6))
    };
  }

  getStatus(db) {
    const activeCount = db
      ? db.prepare("SELECT COUNT(*) AS count FROM Students WHERE status = 'ACTIVE'").get().count
      : 0;
    return {
      running: this.running,
      intervalMs: this.intervalMs,
      lastTickAt: this.lastTickAt,
      mode: 'SIMULATION',
      bannerCode: 'DEMO_GPS_NO_HARDWARE',
      activeSimulatedCount: activeCount,
      forcedOutsideStudentIds: Array.from(this.forcedOutsideIds)
    };
  }

  start(db) {
    if (this.running) {
      return this.getStatus(db);
    }
    this.running = true;
    // Trigger an immediate step so user sees instant feedback
    this.stepOnce(db);
    this.timer = setInterval(() => {
      try {
        this.stepOnce(db);
      } catch (err) {
        console.error('[SimulationService] Tick error:', err.message);
      }
    }, this.intervalMs);
    return this.getStatus(db);
  }

  stop(db) {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.running = false;
    return this.getStatus(db);
  }

  setStudentOutsideZone(db, studentId, outside) {
    if (outside) {
      this.forcedOutsideIds.add(studentId);
    } else {
      this.forcedOutsideIds.delete(studentId);
    }
    return this.stepOnce(db, { targetStudentId: studentId });
  }

  stepOnce(db, options = {}) {
    const safeZone = getActiveSafeZone(db) || {
      latitude: config.defaultSafeZone.latitude,
      longitude: config.defaultSafeZone.longitude,
      radius_meters: config.defaultSafeZone.radiusMeters
    };

    let query = "SELECT id, student_code, student_name FROM Students WHERE status = 'ACTIVE' ORDER BY id ASC";
    let students;
    if (options.targetStudentId) {
      students = db
        .prepare("SELECT id, student_code, student_name FROM Students WHERE id = ? AND status = 'ACTIVE'")
        .all(options.targetStudentId)
        .map((r) => ({ ...r }));
    } else {
      students = db
        .prepare(query)
        .all()
        .map((r) => ({ ...r }));
    }

    const updates = [];
    const alerts = [];

    const latestLocStmt = db.prepare(
      'SELECT latitude, longitude, location_details FROM Locations WHERE student_id = ? ORDER BY id DESC LIMIT 1'
    );

    students.forEach((student, idx) => {
      const prevLoc = latestLocStmt.get(student.id);
      const fallbackLat = safeZone.latitude;
      const fallbackLng = safeZone.longitude;
      const baseLat = prevLoc && Number.isFinite(prevLoc.latitude) ? prevLoc.latitude : fallbackLat;
      const baseLng = prevLoc && Number.isFinite(prevLoc.longitude) ? prevLoc.longitude : fallbackLng;
      const state = this.getOrInitState(student.id, idx, baseLat, baseLng);
      state.angle = (state.angle + 0.35 + (idx % 3) * 0.08) % (Math.PI * 2);

      const isForcedOutside = this.forcedOutsideIds.has(student.id);
      const radiusMeters = safeZone.radius_meters || 500;
      const coords = isForcedOutside
        ? this.offsetCoordinates(
            safeZone.latitude,
            safeZone.longitude,
            Math.round(radiusMeters * 1.38),
            state.angle
          )
        : this.offsetCoordinates(
            state.anchorLat,
            state.anchorLng,
            state.roamMeters,
            state.angle
          );

      const speed = Number((1.1 + (idx % 4) * 0.45).toFixed(1));
      const res = recordLocationAndEvaluate(db, {
        studentId: student.id,
        latitude: coords.latitude,
        longitude: coords.longitude,
        speed,
        source: 'SIMULATION',
        locationDetails: !isForcedOutside && prevLoc && prevLoc.location_details ? prevLoc.location_details : ''
      });

      updates.push({
        student_id: student.id,
        student_name: student.student_name,
        student_code: student.student_code,
        ...res.location,
        distance_meters: res.safeZoneCheck.distanceMeters
      });
      if (res.newAlert) {
        alerts.push(res.newAlert);
      }
    });

    this.lastTickAt = new Date().toISOString();
    return {
      status: this.getStatus(db),
      updatedCount: updates.length,
      updates,
      alerts
    };
  }
}

module.exports = new SimulationService();
