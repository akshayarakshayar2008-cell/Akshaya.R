const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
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
      father_name TEXT NOT NULL DEFAULT '',
      mother_name TEXT NOT NULL DEFAULT '',
      phone_number TEXT NOT NULL,
      mother_phone TEXT NOT NULL DEFAULT '',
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
      grade TEXT NOT NULL DEFAULT '',
      marks TEXT NOT NULL DEFAULT '',
      badges TEXT NOT NULL DEFAULT '',
      extra_info TEXT NOT NULL DEFAULT '',
      scan_token TEXT NOT NULL DEFAULT '',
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

    CREATE TABLE IF NOT EXISTS Documents (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      student_id INTEGER NOT NULL,
      title TEXT NOT NULL,
      doc_type TEXT NOT NULL CHECK (doc_type IN ('CERTIFICATE', 'ID_CARD', 'MEDICAL', 'PERMISSION_SLIP', 'PARENT_ID', 'OTHER')),
      file_name TEXT NOT NULL,
      stored_file_path TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      file_size INTEGER NOT NULL DEFAULT 0,
      issued_by TEXT NOT NULL DEFAULT '',
      issued_date TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      FOREIGN KEY (student_id) REFERENCES Students(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_locations_student_time ON Locations(student_id, id DESC);
    CREATE INDEX IF NOT EXISTS idx_alerts_status_time ON Alerts(status, id DESC);
    CREATE INDEX IF NOT EXISTS idx_activities_student_status ON Activities(student_id, status);
    CREATE INDEX IF NOT EXISTS idx_documents_student ON Documents(student_id, id DESC);
  `);

  const parentCols = db.prepare('PRAGMA table_info(Parents)').all().map((c) => c.name);
  if (!parentCols.includes('father_name')) {
    db.exec("ALTER TABLE Parents ADD COLUMN father_name TEXT NOT NULL DEFAULT ''");
  }
  if (!parentCols.includes('mother_name')) {
    db.exec("ALTER TABLE Parents ADD COLUMN mother_name TEXT NOT NULL DEFAULT ''");
  }
  if (!parentCols.includes('mother_phone')) {
    db.exec("ALTER TABLE Parents ADD COLUMN mother_phone TEXT NOT NULL DEFAULT ''");
  }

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
  if (!studentCols.includes('grade')) {
    db.exec("ALTER TABLE Students ADD COLUMN grade TEXT NOT NULL DEFAULT ''");
  }
  if (!studentCols.includes('marks')) {
    db.exec("ALTER TABLE Students ADD COLUMN marks TEXT NOT NULL DEFAULT ''");
  }
  if (!studentCols.includes('badges')) {
    db.exec("ALTER TABLE Students ADD COLUMN badges TEXT NOT NULL DEFAULT ''");
  }
  if (!studentCols.includes('extra_info')) {
    db.exec("ALTER TABLE Students ADD COLUMN extra_info TEXT NOT NULL DEFAULT ''");
  }
  if (!studentCols.includes('institution_name')) {
    db.exec("ALTER TABLE Students ADD COLUMN institution_name TEXT NOT NULL DEFAULT ''");
  }
  if (!studentCols.includes('scan_token')) {
    db.exec("ALTER TABLE Students ADD COLUMN scan_token TEXT NOT NULL DEFAULT ''");
  }

  // Ensure every student has a unique QR scan token
  const missingTokens = db
    .prepare("SELECT id FROM Students WHERE scan_token = '' OR scan_token IS NULL")
    .all();
  if (missingTokens.length > 0) {
    const updToken = db.prepare('UPDATE Students SET scan_token = ? WHERE id = ?');
    for (const row of missingTokens) {
      updToken.run(crypto.randomBytes(16).toString('hex'), row.id);
    }
  }

  const locationCols = db.prepare('PRAGMA table_info(Locations)').all().map((c) => c.name);
  if (!locationCols.includes('location_details')) {
    db.exec("ALTER TABLE Locations ADD COLUMN location_details TEXT NOT NULL DEFAULT 'Main Campus Area'");
  }

  const docCols = db.prepare('PRAGMA table_info(Documents)').all().map((c) => c.name);
  if (!docCols.includes('notes')) {
    db.exec("ALTER TABLE Documents ADD COLUMN notes TEXT NOT NULL DEFAULT ''");
  }

  seedInitialData(db);
  return db;
}

function generatePermanentToken(studentCode) {
  return crypto
    .createHash('sha256')
    .update(`girlsafe-permanent-link:${studentCode}`)
    .digest('hex')
    .slice(0, 32);
}

function seedInitialData(db) {
  const now = formatLocalTimestamp();

  const adminCount = db.prepare('SELECT COUNT(*) AS count FROM Admin').get().count;
  if (adminCount === 0) {
    const initialUser = (process.env.ADMIN_USERNAME || 'admin').trim() || 'admin';
    const initialPass = process.env.ADMIN_PASSWORD || 'Girlsafe@2026';
    db.prepare(
      'INSERT INTO Admin (username, password_hash, full_name, created_at, updated_at) VALUES (?, ?, ?, ?, ?)'
    ).run(
      initialUser,
      hashPassword(initialPass),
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

  const demoStudents = [
    {
      code: 'GS-2026-001',
      name: 'Ananya Rao',
      className: 'Class 9 - A',
      gender: 'Girl',
      institution: 'School',
      institutionName: 'Bengaluru National High School',
      grade: 'A+',
      marks: '578 / 600 (96.3%)',
      badges: 'Safety Star, Science Olympiad Gold, 100% Attendance',
      extraInfo: 'School Bus Route #4 • Science Olympiad Captain • Mild dust allergy (inhaler in bag)',
      bloodGroup: 'O+',
      homeAddress: '14th Cross, Malleshwaram, Bengaluru, Karnataka',
      fatherName: 'Suresh Rao',
      motherName: 'Padma Rao',
      phone: '+91 98450 11223',
      motherPhone: '+91 98450 11224',
      email: 'rao.family@example.com',
      deviceId: 'ESP32-SIM-001',
      photo: generateStudentAvatarPngDataUrl({ bgHex: '#f3e8ff', shirtHex: '#7c3aed', hairHex: '#2e1065', skinHex: '#f3c6a5', accentHex: '#ec4899', isGirl: true, hasRibbon: true }),
      lat: 12.9489,
      lng: 77.5735,
      details: 'Bengaluru National High School, Basavanagudi, Bengaluru, Karnataka'
    },
    {
      code: 'GS-2026-002',
      name: 'Kavya Gowda',
      className: 'PUC 2nd Year - Science',
      gender: 'Girl',
      institution: 'College',
      institutionName: 'Karnataka Pre-University College, Bengaluru',
      grade: 'A+',
      marks: '564 / 600 (94.0%)',
      badges: 'Cultural Excellence, Hostel Honor Badge, Safety Mentor',
      extraInfo: 'Hostel Block B - Room 204 • Classical Dance Lead • Authorized guardian: Uncle Ramesh',
      bloodGroup: 'A+',
      homeAddress: '4th Block, Jayanagar, Bengaluru, Karnataka',
      fatherName: 'Mahesh Gowda',
      motherName: 'Lakshmi Gowda',
      phone: '+91 98450 22334',
      motherPhone: '+91 98450 22335',
      email: 'gowda.family@example.com',
      deviceId: 'ESP32-SIM-002',
      photo: generateStudentAvatarPngDataUrl({ bgHex: '#fce7f3', shirtHex: '#ec4899', hairHex: '#1e1b4b', skinHex: '#e6b18a', accentHex: '#7c3aed', isGirl: true, hasGlasses: true }),
      lat: 12.9299,
      lng: 77.5824,
      details: 'Karnataka Pre-University College, Jayanagar 4th Block, Bengaluru, Karnataka'
    },
    {
      code: 'GS-2026-003',
      name: 'Aarav Kulkarni',
      className: 'Class 10 - A',
      gender: 'Boy',
      institution: 'School',
      institutionName: 'Vidya Mandir Public School, Bengaluru',
      grade: 'A',
      marks: '528 / 600 (88.0%)',
      badges: 'Sports Captain, First-Aid Certified, Campus Patrol',
      extraInfo: 'Basketball Team Captain • Cycle Commuter (Gate 2) • Student First-Aid Volunteer',
      bloodGroup: 'B+',
      homeAddress: 'Vidyanagar, Hubballi, Karnataka',
      fatherName: 'Prakash Kulkarni',
      motherName: 'Sneha Kulkarni',
      phone: '+91 98450 33445',
      motherPhone: '+91 98450 33446',
      email: 'kulkarni.family@example.com',
      deviceId: 'ESP32-SIM-003',
      photo: generateStudentAvatarPngDataUrl({ bgHex: '#e0f2fe', shirtHex: '#0284c7', hairHex: '#1f2937', skinHex: '#ecc09e', accentHex: '#38bdf8', isGirl: false }),
      lat: 13.0031,
      lng: 77.5643,
      details: 'Vidya Mandir Public School, Malleshwaram 11th Cross, Bengaluru, Karnataka'
    },
    {
      code: 'GS-2026-004',
      name: 'Divya Shetty',
      className: 'B.Sc CS - 2nd Year',
      gender: 'Girl',
      institution: 'College',
      institutionName: 'St. Aloysius Degree College, Karnataka',
      grade: 'O (9.4 CGPA)',
      marks: '940 / 1000 (94.0%)',
      badges: 'AI Hackathon Runner-Up, Top Coder, Tech Safety Lead',
      extraInfo: 'AI & Coding Club Secretary • Evening Lab Pass till 6:30 PM • Wears prescription glasses',
      bloodGroup: 'AB+',
      homeAddress: 'Hampankatta, Mangaluru, Karnataka',
      fatherName: 'Harish Shetty',
      motherName: 'Rekha Shetty',
      phone: '+91 98450 44556',
      motherPhone: '+91 98450 44557',
      email: 'shetty.family@example.com',
      deviceId: 'ESP32-SIM-004',
      photo: generateStudentAvatarPngDataUrl({ bgHex: '#ede9fe', shirtHex: '#db2777', hairHex: '#312e81', skinHex: '#f1c29f', accentHex: '#38bdf8', isGirl: true, hasGlasses: true, hasRibbon: true }),
      lat: 12.9629,
      lng: 77.5968,
      details: 'St. Aloysius Degree College, Langford Road, Bengaluru, Karnataka'
    },
    {
      code: 'GS-2026-005',
      name: 'Rohan Sharma',
      className: 'B.E ECE - 3rd Year',
      gender: 'Boy',
      institution: 'College',
      institutionName: 'Visvesvaraya Engineering College, Karnataka',
      grade: 'A',
      marks: '845 / 1000 (84.5%)',
      badges: 'NCC Senior Cadet, Robotics Mentor, Discipline Star',
      extraInfo: 'NCC Senior Cadet • Robotics Hardware Mentor • Commutes via Metro (MG Road)',
      bloodGroup: 'O+',
      homeAddress: 'Gokulam 3rd Stage, Mysuru, Karnataka',
      fatherName: 'Ramesh Sharma',
      motherName: 'Sunita Sharma',
      phone: '+91 98450 55667',
      motherPhone: '+91 98450 55668',
      email: 'sharma.family@example.com',
      deviceId: 'ESP32-SIM-005',
      photo: generateStudentAvatarPngDataUrl({ bgHex: '#bae6fd', shirtHex: '#6d28d9', hairHex: '#111827', skinHex: '#e9b893', accentHex: '#ec4899', isGirl: false, hasGlasses: true }),
      lat: 12.9756,
      lng: 77.5866,
      details: 'Visvesvaraya Engineering College, KR Circle, Bengaluru, Karnataka'
    },
    {
      code: 'GS-2026-006',
      name: 'Meera Nair',
      className: 'Class 8 - B',
      gender: 'Girl',
      institution: 'School',
      institutionName: 'National Public School, Indiranagar',
      grade: 'A+',
      marks: '570 / 600 (95.0%)',
      badges: 'District Chess Champion, Merit Scholar, Safe Bus Monitor',
      extraInfo: 'School Bus Route #7 • District Chess Champion • Lactose intolerant',
      bloodGroup: 'A-',
      homeAddress: '100ft Road, Indiranagar, Bengaluru, Karnataka',
      fatherName: 'Rajesh Nair',
      motherName: 'Deepa Nair',
      phone: '+91 98450 66778',
      motherPhone: '+91 98450 66779',
      email: 'nair.family@example.com',
      deviceId: 'ESP32-SIM-006',
      photo: generateStudentAvatarPngDataUrl({ bgHex: '#fef3c7', shirtHex: '#9333ea', hairHex: '#1e1b4b', skinHex: '#f2c7a4', accentHex: '#ec4899', isGirl: true, hasRibbon: true }),
      lat: 12.9784,
      lng: 77.6408,
      details: 'National Public School, 12th Main Indiranagar, Bengaluru, Karnataka'
    },
    {
      code: 'GS-2026-007',
      name: 'Sneha Deshmukh',
      className: 'B.Com Honours - 1st Year',
      gender: 'Girl',
      institution: 'College',
      institutionName: 'Mount Carmel Women\'s College, Bengaluru',
      grade: 'A+',
      marks: '892 / 1000 (89.2%)',
      badges: 'NSS Volunteer Lead, Best Debater, Community Helper',
      extraInfo: 'NSS Volunteer Lead • Debate Society • Hostel Gate Pass #118',
      bloodGroup: 'B+',
      homeAddress: 'Vasanth Nagar, Bengaluru, Karnataka',
      fatherName: 'Anil Deshmukh',
      motherName: 'Kavita Deshmukh',
      phone: '+91 98450 77889',
      motherPhone: '+91 98450 77890',
      email: 'deshmukh.family@example.com',
      deviceId: 'ESP32-SIM-007',
      photo: generateStudentAvatarPngDataUrl({ bgHex: '#dcfce7', shirtHex: '#db2777', hairHex: '#27272a', skinHex: '#e2ab83', accentHex: '#0ea5e9', isGirl: true }),
      lat: 12.9879,
      lng: 77.5882,
      details: 'Mount Carmel Women\'s College, Palace Road Vasanth Nagar, Bengaluru, Karnataka'
    },
    {
      code: 'GS-2026-008',
      name: 'Priya Patil',
      className: 'Class 10 - B',
      gender: 'Girl',
      institution: 'School',
      institutionName: 'Kittur Rani Chennamma Girls High School',
      grade: 'A',
      marks: '534 / 600 (89.0%)',
      badges: 'State Kho-Kho Sprinter, Scholarship Holder, Fitness Star',
      extraInfo: 'Kho-Kho & Athletics Sprinter • Scholarship Merit Holder • Asthma inhaler carried',
      bloodGroup: 'O-',
      homeAddress: 'Tilakwadi, Belagavi, Karnataka',
      fatherName: 'Basavaraj Patil',
      motherName: 'Shobha Patil',
      phone: '+91 98450 88990',
      motherPhone: '+91 98450 88991',
      email: 'patil.family@example.com',
      deviceId: 'ESP32-SIM-008',
      photo: generateStudentAvatarPngDataUrl({ bgHex: '#fae8ff', shirtHex: '#0ea5e9', hairHex: '#18181b', skinHex: '#dca279', accentHex: '#ec4899', isGirl: true, hasRibbon: true }),
      lat: 12.9815,
      lng: 77.5991,
      details: 'Kittur Rani Chennamma Girls High School, Queen\'s Road, Bengaluru, Karnataka'
    },
    {
      code: 'GS-2026-009',
      name: 'Nithya Murthy',
      className: 'B.E CSE - 2nd Year',
      gender: 'Girl',
      institution: 'College',
      institutionName: 'BMS College of Engineering, Bengaluru',
      grade: 'O (9.6 CGPA)',
      marks: '960 / 1000 (96.0%)',
      badges: 'Cyber Safety Fellow, IoT Researcher, Academic Topper',
      extraInfo: 'Cybersecurity & IoT Research Lab • Evening Shuttle #2 • Emergency Contact: Aunt Kamala',
      bloodGroup: 'AB-',
      homeAddress: 'Basavanagudi Bull Temple Rd, Bengaluru, Karnataka',
      fatherName: 'Srinivas Murthy',
      motherName: 'Gayathri Murthy',
      phone: '+91 98450 99001',
      motherPhone: '+91 98450 99002',
      email: 'murthy.family@example.com',
      deviceId: 'ESP32-SIM-009',
      photo: generateStudentAvatarPngDataUrl({ bgHex: '#e0e7ff', shirtHex: '#5b21b6', hairHex: '#1e1b4b', skinHex: '#f0be9a', accentHex: '#f472b6', isGirl: true, hasGlasses: true }),
      lat: 12.9410,
      lng: 77.5655,
      details: 'BMS College of Engineering, Bull Temple Road, Bengaluru, Karnataka'
    },
    {
      code: 'GS-2026-010',
      name: 'Zoya Khan',
      className: 'Class 7 - A',
      gender: 'Girl',
      institution: 'School',
      institutionName: 'Bishop Cotton Girls\' School, Bengaluru',
      grade: 'A+',
      marks: '558 / 600 (93.0%)',
      badges: 'Eco Club Leader, Choir Gold Badge, Kindness Award',
      extraInfo: 'School Choir & Eco Club • Van Route #2 (St. Marks Rd) • Parent pickup code: ZOYA-7A',
      bloodGroup: 'A+',
      homeAddress: 'Residency Road, Bengaluru, Karnataka',
      fatherName: 'Imran Khan',
      motherName: 'Farhana Khan',
      phone: '+91 98450 10203',
      motherPhone: '+91 98450 10204',
      email: 'khan.family@example.com',
      deviceId: 'ESP32-SIM-010',
      photo: generateStudentAvatarPngDataUrl({ bgHex: '#ffe4e6', shirtHex: '#be185d', hairHex: '#1c1917', skinHex: '#f4cbb0', accentHex: '#38bdf8', isGirl: true, hasRibbon: true }),
      lat: 12.9721,
      lng: 77.5995,
      details: 'Bishop Cotton Girls\' School, St. Marks Road, Bengaluru, Karnataka'
    }
  ];

  runInTransaction(db, () => {
    const findByCode = db.prepare('SELECT id, grade, marks, extra_info FROM Students WHERE student_code = ?');
    const insertParent = db.prepare(
      'INSERT INTO Parents (parent_name, father_name, mother_name, phone_number, mother_phone, email, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
    );
    const insertStudent = db.prepare(
      'INSERT INTO Students (student_code, student_name, class_name, gender, institution_level, institution_name, parent_id, device_id, photo_data, blood_group, home_address, grade, marks, badges, extra_info, scan_token, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    );
    const insertLocation = db.prepare(
      'INSERT INTO Locations (student_id, latitude, longitude, speed, location_details, inside_safe_zone, source, recorded_at) VALUES (?, ?, ?, ?, ?, 1, ?, ?)'
    );
    const updateDemoExtras = db.prepare(
      `UPDATE Students
       SET grade = CASE WHEN grade = '' THEN ? ELSE grade END,
           marks = CASE WHEN marks = '' THEN ? ELSE marks END,
           badges = CASE WHEN badges = '' THEN ? ELSE badges END,
           extra_info = CASE WHEN extra_info = '' THEN ? ELSE extra_info END,
           scan_token = ?,
           photo_data = CASE WHEN photo_data = '' THEN ? ELSE photo_data END
       WHERE id = ?`
    );

    const existingCount = db.prepare('SELECT COUNT(*) AS count FROM Students').get().count;

    for (const s of demoStudents) {
      const existing = findByCode.get(s.code);
      const permanentToken = generatePermanentToken(s.code);
      if (existing) {
        updateDemoExtras.run(s.grade, s.marks, s.badges, s.extraInfo, permanentToken, s.photo, existing.id);
        continue;
      }
      // Only seed additional demo records automatically when DB is brand new or still using the initial demo set
      if (existingCount === 0 || existingCount < 10) {
        const combinedParent = `${s.fatherName} & ${s.motherName}`;
        const pRes = insertParent.run(
          combinedParent,
          s.fatherName,
          s.motherName,
          s.phone,
          s.motherPhone,
          s.email,
          now
        );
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
          s.grade,
          s.marks,
          s.badges,
          s.extraInfo,
          permanentToken,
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
    }
  });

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
        },
        {
          studentId: pickId(0),
          title: 'Kho-Kho, Badminton & Chess School Games',
          category: 'SPORTS',
          venue: 'School Indoor & Outdoor Games Arena',
          lat: 12.9714,
          lng: 77.5944,
          date: today,
          time: '16:30',
          points: 45,
          achievement: 'Gold Medal Winner',
          status: 'COMPLETED'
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

  // Ensure every demo student has a certificate file on disk & in Documents table
  {
    const students = db
      .prepare('SELECT id, student_code, student_name, institution_name, grade, marks, badges FROM Students ORDER BY id ASC')
      .all();
    if (students.length > 0) {
      const docsDir = path.join(config.rootDir, 'storage', 'student_documents');
      fs.mkdirSync(docsDir, { recursive: true });
      const today = now.split(' ')[0];

      const certTemplates = [
        { title: 'Robotics & Science Fair Merit Certificate', fileName: 'robotics_merit_certificate.txt', docType: 'CERTIFICATE' },
        { title: 'State Level Cultural & Games Participation Certificate', fileName: 'cultural_games_certificate.txt', docType: 'CERTIFICATE' },
        { title: 'Inter-School Basketball & First-Aid Certificate', fileName: 'sports_firstaid_certificate.txt', docType: 'CERTIFICATE' },
        { title: 'National Coding & AI Hackathon Merit Certificate', fileName: 'ai_hackathon_certificate.txt', docType: 'CERTIFICATE' },
        { title: 'NCC Parade & Safety Leadership Certificate', fileName: 'ncc_leadership_certificate.txt', docType: 'CERTIFICATE' },
        { title: 'District Chess Championship Winner Certificate', fileName: 'chess_winner_certificate.txt', docType: 'CERTIFICATE' },
        { title: 'NSS Community Service & Debate Honor Certificate', fileName: 'nss_debate_certificate.txt', docType: 'CERTIFICATE' },
        { title: 'State Athletics & Merit Scholarship Certificate', fileName: 'athletics_merit_certificate.txt', docType: 'CERTIFICATE' },
        { title: 'Cybersecurity & IoT Innovation Research Certificate', fileName: 'iot_research_certificate.txt', docType: 'CERTIFICATE' },
        { title: 'Eco Club & School Choir Excellence Certificate', fileName: 'eco_choir_certificate.txt', docType: 'CERTIFICATE' }
      ];

      const findDoc = db.prepare('SELECT id FROM Documents WHERE student_id = ? AND stored_file_path = ?');
      const insertDoc = db.prepare(
        `INSERT INTO Documents (student_id, title, doc_type, file_name, stored_file_path, mime_type, file_size, issued_by, issued_date, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );

      students.slice(0, 10).forEach((stu, idx) => {
        const tpl = certTemplates[idx % certTemplates.length];
        const diskName = `${stu.student_code}_seed_${tpl.fileName}`;
        const fullPath = path.join(docsDir, diskName);
        const content =
          `GIRLSAFE VERIFIED CERTIFICATE\n` +
          `====================================\n` +
          `Title: ${tpl.title}\n` +
          `Student: ${stu.student_name} (${stu.student_code})\n` +
          `School / College: ${stu.institution_name || 'GIRLSAFE Partner Campus'}\n` +
          `Grade: ${stu.grade || 'A+'} | Marks: ${stu.marks || 'N/A'}\n` +
          `Badges: ${stu.badges || 'Safety Star'}\n` +
          `Issued Date: ${today}\n`;
        const buf = Buffer.from(content, 'utf8');
        if (!fs.existsSync(fullPath)) {
          fs.writeFileSync(fullPath, buf);
        }
        if (!findDoc.get(stu.id, diskName)) {
          insertDoc.run(
            stu.id,
            tpl.title,
            tpl.docType,
            tpl.fileName,
            diskName,
            'text/plain',
            buf.length,
            stu.institution_name || 'Bengaluru School & College Board',
            today,
            now
          );
        }
      });
    }
  }
}

module.exports = {
  initDatabase,
  formatLocalTimestamp,
  runInTransaction
};
