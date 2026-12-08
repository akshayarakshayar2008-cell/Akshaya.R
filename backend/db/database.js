const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const config = require('../config/config');
const { hashPassword } = require('../middleware/auth');
const { generateStudentAvatarPngDataUrl } = require('./avatarGenerator');

function formatLocalTimestamp(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  const yyyy = date.getFullYear();
  const mm = pad(date.getMonth() + 1);
  const dd = pad(date.getDate());
  const hh = pad(date.getHours());
  const mi = pad(date.getMinutes());
  const ss = pad(date.getSeconds());
  return `${yyyy}-${mm}-${dd} ${hh}:${mi}:${ss}`;
}

function runInTransaction(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // Ignore rollback errors if connection already closed
    }
    throw err;
  }
}

function initDatabase(dbPath = config.dbPath) {
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const db = new DatabaseSync(dbPath);

  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS Admin (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      full_name TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS Parents (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      parent_name TEXT NOT NULL,
      phone_number TEXT NOT NULL,
      email TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS Students (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      student_code TEXT NOT NULL UNIQUE,
      student_name TEXT NOT NULL,
      class_name TEXT NOT NULL,
      gender TEXT NOT NULL DEFAULT 'Girl',
      institution_level TEXT NOT NULL DEFAULT 'School',
      institution_name TEXT NOT NULL DEFAULT '',
      parent_id INTEGER NOT NULL,
      device_id TEXT NOT NULL DEFAULT '',
      photo_data TEXT NOT NULL DEFAULT '',
      blood_group TEXT NOT NULL DEFAULT '',
      home_address TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'INACTIVE')),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (parent_id) REFERENCES Parents(id) ON DELETE RESTRICT
    );

    CREATE TABLE IF NOT EXISTS Locations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      student_id INTEGER NOT NULL,
      latitude REAL NOT NULL,
      longitude REAL NOT NULL,
      speed REAL NOT NULL DEFAULT 0,
      location_details TEXT NOT NULL DEFAULT 'Main Campus Area',
      inside_safe_zone INTEGER NOT NULL DEFAULT 1,
      source TEXT NOT NULL DEFAULT 'SIMULATION',
      recorded_at TEXT NOT NULL,
      FOREIGN KEY (student_id) REFERENCES Students(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS Alerts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      student_id INTEGER NOT NULL,
      alert_type TEXT NOT NULL CHECK (alert_type IN ('SOS_EMERGENCY', 'SAFE_ZONE_BREACH')),
      status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'ACKNOWLEDGED', 'RESOLVED')),
      severity TEXT NOT NULL DEFAULT 'HIGH' CHECK (severity IN ('CRITICAL', 'HIGH', 'WARNING')),
      latitude REAL,
      longitude REAL,
      source TEXT NOT NULL DEFAULT 'SIMULATION',
      message TEXT NOT NULL,
      created_at TEXT NOT NULL,
      resolved_at TEXT,
      FOREIGN KEY (student_id) REFERENCES Students(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS SafeZones (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      zone_name TEXT NOT NULL,
      latitude REAL NOT NULL,
      longitude REAL NOT NULL,
      radius_meters REAL NOT NULL DEFAULT 500,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS Activities (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      student_id INTEGER NOT NULL,
      title TEXT NOT NULL,
      category TEXT NOT NULL CHECK (category IN ('SPORTS', 'CULTURAL', 'STEM_TECH', 'NCC_NSS', 'ARTS_DEBATE', 'FIELD_TRIP')),
      venue_name TEXT NOT NULL,
      latitude REAL,
      longitude REAL,
      activity_date TEXT NOT NULL,
      activity_time TEXT NOT NULL DEFAULT '',
      points INTEGER NOT NULL DEFAULT 10,
      achievement TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'UPCOMING' CHECK (status IN ('UPCOMING', 'ONGOING', 'COMPLETED')),
      created_at TEXT NOT NULL,
      FOREIGN KEY (student_id) REFERENCES Students(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_locations_student_time ON Locations(student_id, id DESC);
    CREATE INDEX IF NOT EXISTS idx_alerts_status_time ON Alerts(status, id DESC);
    CREATE INDEX IF NOT EXISTS idx_activities_student_status ON Activities(student_id, status);
  `);

  const studentCols = db.prepare('PRAGMA table_info(Students)').all().map((c) => c.name);
  if (!studentCols.includes('photo_data')) {
    db.exec("ALTER TABLE Students ADD COLUMN photo_data TEXT NOT NULL DEFAULT ''");
  }
  if (!studentCols.includes('gender')) {
    db.exec("ALTER TABLE Students ADD COLUMN gender TEXT NOT NULL DEFAULT 'Girl'");
  }
  if (!studentCols.includes('institution_level')) {
    db.exec("ALTER TABLE Students ADD COLUMN institution_level TEXT NOT NULL DEFAULT 'School'");
  }
  if (!studentCols.includes('blood_group')) {
    db.exec("ALTER TABLE Students ADD COLUMN blood_group TEXT NOT NULL DEFAULT ''");
  }
  if (!studentCols.includes('home_address')) {
    db.exec("ALTER TABLE Students ADD COLUMN home_address TEXT NOT NULL DEFAULT ''");
  }
  if (!studentCols.includes('institution_name')) {
    db.exec("ALTER TABLE Students ADD COLUMN institution_name TEXT NOT NULL DEFAULT ''");
  }

  const locationCols = db.prepare('PRAGMA table_info(Locations)').all().map((c) => c.name);
  if (!locationCols.includes('location_details')) {
    db.exec("ALTER TABLE Locations ADD COLUMN location_details TEXT NOT NULL DEFAULT 'Main Campus Area'");
  }

  seedInitialData(db);
  return db;
}

function seedInitialData(db) {
  const now = formatLocalTimestamp();

  const adminCount = db.prepare('SELECT COUNT(*) AS count FROM Admin').get().count;
  if (adminCount === 0) {
    db.prepare(
      'INSERT INTO Admin (username, password_hash, full_name, created_at, updated_at) VALUES (?, ?, ?, ?, ?)'
    ).run(
      'admin',
      hashPassword('Girlsafe@2026'),
      'School Safety Administrator',
      now,
      now
    );
  }

  const safeZoneCount = db.prepare('SELECT COUNT(*) AS count FROM SafeZones').get().count;
  if (safeZoneCount === 0) {
    const z = config.defaultSafeZone;
    db.prepare(
      'INSERT INTO SafeZones (zone_name, latitude, longitude, radius_meters, is_active, created_at, updated_at) VALUES (?, ?, ?, ?, 1, ?, ?)'
    ).run(z.zoneName, z.latitude, z.longitude, z.radiusMeters, now, now);
  }

  const studentCount = db.prepare('SELECT COUNT(*) AS count FROM Students').get().count;
  if (studentCount === 0) {
    const demoStudents = [
      {
        code: 'GS-2026-001',
        name: 'Ananya Rao',
        className: 'Class 9 - A',
        gender: 'Girl',
        institution: 'School',
        institutionName: 'Bengaluru National High School',
        bloodGroup: 'O+',
        homeAddress: '14th Cross, Malleshwaram, Bengaluru, Karnataka',
        parentName: 'Suresh Rao',
        phone: '+91 98450 11223',
        deviceId: 'ESP32-SIM-001',
        photo: generateStudentAvatarPngDataUrl({ bgHex: '#f3e8ff', shirtHex: '#7c3aed', hairHex: '#2e1065', skinHex: '#f3c6a5', isGirl: true }),
        lat: 12.9718,
        lng: 77.5948,
        details: 'MG Road Campus Gate, Bengaluru, Karnataka'
      },
      {
        code: 'GS-2026-002',
        name: 'Kavya Gowda',
        className: 'PUC 2nd Year - Science',
        gender: 'Girl',
        institution: 'College',
        institutionName: 'Karnataka Pre-University College, Bengaluru',
        bloodGroup: 'A+',
        homeAddress: '4th Block, Jayanagar, Bengaluru, Karnataka',
        parentName: 'Lakshmi Gowda',
        phone: '+91 98450 22334',
        deviceId: 'ESP32-SIM-002',
        photo: generateStudentAvatarPngDataUrl({ bgHex: '#fce7f3', shirtHex: '#ec4899', hairHex: '#1e1b4b', skinHex: '#e6b18a', isGirl: true }),
        lat: 12.9726,
        lng: 77.5955,
        details: 'Cubbon Park Road, Bengaluru, Karnataka'
      },
      {
        code: 'GS-2026-003',
        name: 'Aarav Kulkarni',
        className: 'Class 10 - A',
        gender: 'Boy',
        institution: 'School',
        institutionName: 'Vidya Mandir Public School, Bengaluru',
        bloodGroup: 'B+',
        homeAddress: 'Vidyanagar, Hubballi, Karnataka',
        parentName: 'Prakash Kulkarni',
        phone: '+91 98450 33445',
        deviceId: 'ESP32-SIM-003',
        photo: generateStudentAvatarPngDataUrl({ bgHex: '#e0f2fe', shirtHex: '#0284c7', hairHex: '#1f2937', skinHex: '#ecc09e', isGirl: false }),
        lat: 12.9708,
        lng: 77.5939,
        details: 'Kasturba Road Sports Ground, Bengaluru, Karnataka'
      },
      {
        code: 'GS-2026-004',
        name: 'Divya Shetty',
        className: 'B.Sc CS - 2nd Year',
        gender: 'Girl',
        institution: 'College',
        institutionName: 'St. Aloysius Degree College, Karnataka',
        bloodGroup: 'AB+',
        homeAddress: 'Hampankatta, Mangaluru, Karnataka',
        parentName: 'Rekha Shetty',
        phone: '+91 98450 44556',
        deviceId: 'ESP32-SIM-004',
        photo: generateStudentAvatarPngDataUrl({ bgHex: '#ede9fe', shirtHex: '#db2777', hairHex: '#312e81', skinHex: '#f1c29f', isGirl: true }),
        lat: 12.9721,
        lng: 77.5932,
        details: 'Vidhana Soudha Rd Lab, Bengaluru, Karnataka'
      },
      {
        code: 'GS-2026-005',
        name: 'Rohan Sharma',
        className: 'B.E ECE - 3rd Year',
        gender: 'Boy',
        institution: 'College',
        institutionName: 'Visvesvaraya Engineering College, Karnataka',
        bloodGroup: 'O+',
        homeAddress: 'Gokulam 3rd Stage, Mysuru, Karnataka',
        parentName: 'Ramesh Sharma',
        phone: '+91 98450 55667',
        deviceId: 'ESP32-SIM-005',
        photo: generateStudentAvatarPngDataUrl({ bgHex: '#bae6fd', shirtHex: '#6d28d9', hairHex: '#111827', skinHex: '#e9b893', isGirl: false }),
        lat: 12.9711,
        lng: 77.5961,
        details: 'St. Marks Road Gate, Bengaluru, Karnataka'
      }
    ];

    runInTransaction(db, () => {
      const insertParent = db.prepare(
        'INSERT INTO Parents (parent_name, phone_number, email, created_at) VALUES (?, ?, ?, ?)'
      );
      const insertStudent = db.prepare(
        'INSERT INTO Students (student_code, student_name, class_name, gender, institution_level, institution_name, parent_id, device_id, photo_data, blood_group, home_address, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
      );
      const insertLocation = db.prepare(
        'INSERT INTO Locations (student_id, latitude, longitude, speed, location_details, inside_safe_zone, source, recorded_at) VALUES (?, ?, ?, ?, ?, 1, ?, ?)'
      );

      for (const s of demoStudents) {
        const pRes = insertParent.run(s.parentName, s.phone, '', now);
        const sRes = insertStudent.run(
          s.code,
          s.name,
          s.className,
          s.gender,
          s.institution,
          s.institutionName,
          Number(pRes.lastInsertRowid),
          s.deviceId,
          s.photo,
          s.bloodGroup,
          s.homeAddress,
          'ACTIVE',
          now,
          now
        );
        insertLocation.run(
          Number(sRes.lastInsertRowid),
          s.lat,
          s.lng,
          1.2,
          s.details,
          'SIMULATION',
          now
        );
      }
    });
  }

  const activityCount = db.prepare('SELECT COUNT(*) AS count FROM Activities').get().count;
  if (activityCount === 0) {
    const students = db.prepare('SELECT id, student_code FROM Students ORDER BY id ASC').all();
    if (students.length > 0) {
      const today = now.split(' ')[0];
      const pickId = (idx) => students[idx % students.length].id;
      const demoActivities = [
        {
          studentId: pickId(0),
          title: 'Robotics & IoT Innovation Club',
          category: 'STEM_TECH',
          venue: 'Computer & Robotics Lab',
          lat: 12.9721,
          lng: 77.5934,
          date: today,
          time: '15:30',
          points: 45,
          achievement: 'Best Prototype Award',
          status: 'COMPLETED'
        },
        {
          studentId: pickId(1),
          title: 'Classical & Folk Dance Festival',
          category: 'CULTURAL',
          venue: 'Main Cultural Auditorium',
          lat: 12.9715,
          lng: 77.5952,
          date: today,
          time: '16:00',
          points: 40,
          achievement: 'Lead Performer',
          status: 'ONGOING'
        },
        {
          studentId: pickId(2),
          title: 'Inter-School & College Basketball',
          category: 'SPORTS',
          venue: 'Campus Basketball Court',
          lat: 12.9709,
          lng: 77.5941,
          date: today,
          time: '17:00',
          points: 50,
          achievement: 'Team Captain',
          status: 'ONGOING'
        },
        {
          studentId: pickId(3),
          title: 'National Coding & AI Hackathon',
          category: 'STEM_TECH',
          venue: 'Innovation Seminar Hall',
          lat: 12.9724,
          lng: 77.5949,
          date: today,
          time: '10:00',
          points: 60,
          achievement: '1st Runner Up',
          status: 'COMPLETED'
        },
        {
          studentId: pickId(4),
          title: 'NCC Parade & First-Aid Camp',
          category: 'NCC_NSS',
          venue: 'Main Parade Ground',
          lat: 12.9712,
          lng: 77.5958,
          date: today,
          time: '08:00',
          points: 35,
          achievement: 'Discipline Cadet',
          status: 'UPCOMING'
        }
      ];

      const insertActivity = db.prepare(
        `INSERT INTO Activities (student_id, title, category, venue_name, latitude, longitude, activity_date, activity_time, points, achievement, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const act of demoActivities) {
        insertActivity.run(
          act.studentId,
          act.title,
          act.category,
          act.venue,
          act.lat,
          act.lng,
          act.date,
          act.time,
          act.points,
          act.achievement,
          act.status,
          now
        );
      }
    }
  }
}

module.exports = {
  initDatabase,
  formatLocalTimestamp,
  runInTransaction
};
