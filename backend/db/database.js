const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');
const config = require('../config/config');
const { hashPassword } = require('../middleware/auth');
const { generateStudentAvatarPngDataUrl } = require('./avatarGenerator');

function formatLocalTimestamp(date = new Date()) {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Kolkata',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false
    }).formatToParts(date);
    const get = (type) => parts.find((p) => p.type === type)?.value || '00';
    const hh = get('hour') === '24' ? '00' : get('hour');
    return `${get('year')}-${get('month')}-${get('day')} ${hh}:${get('minute')}:${get('second')}`;
  } catch {
    const pad = (n) => String(n).padStart(2, '0');
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
  }
}

function loadStaticPhotoDataUrl(relPath, mimeType) {
  try {
    const fullPath = path.join(config.rootDir, 'public', relPath);
    if (fs.existsSync(fullPath)) {
      const b64 = fs.readFileSync(fullPath).toString('base64');
      return `data:${mimeType};base64,${b64}`;
    }
  } catch {
    // Fallback to generated avatar
  }
  return '';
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

    CREATE TABLE IF NOT EXISTS LoginLogs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      admin_id INTEGER,
      username TEXT NOT NULL,
      full_name TEXT NOT NULL DEFAULT '',
      ip_address TEXT NOT NULL DEFAULT '',
      user_agent TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'SUCCESS' CHECK (status IN ('SUCCESS', 'FAILED')),
      login_at TEXT NOT NULL,
      FOREIGN KEY (admin_id) REFERENCES Admin(id) ON DELETE SET NULL
    );

    CREATE INDEX IF NOT EXISTS idx_locations_student_time ON Locations(student_id, id DESC);
    CREATE INDEX IF NOT EXISTS idx_alerts_status_time ON Alerts(status, id DESC);
    CREATE INDEX IF NOT EXISTS idx_activities_student_status ON Activities(student_id, status);
    CREATE INDEX IF NOT EXISTS idx_documents_student ON Documents(student_id, id DESC);
    CREATE INDEX IF NOT EXISTS idx_login_logs_time ON LoginLogs(id DESC);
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

  const shreyaPhoto =
    loadStaticPhotoDataUrl(path.join('images', 'students', 'shreya.png'), 'image/png') ||
    generateStudentAvatarPngDataUrl({ bgHex: '#f3e8ff', shirtHex: '#7c3aed', hairHex: '#2e1065', skinHex: '#f3c6a5', accentHex: '#ec4899', isGirl: true, hasRibbon: true });
  const madhuPhoto =
    loadStaticPhotoDataUrl(path.join('images', 'students', 'madhu_shree.jpg'), 'image/jpeg') ||
    generateStudentAvatarPngDataUrl({ bgHex: '#fce7f3', shirtHex: '#ec4899', hairHex: '#1e1b4b', skinHex: '#e6b18a', accentHex: '#7c3aed', isGirl: true });

  const demoStudents = [
    {
      code: 'GS-2026-001',
      name: 'Shreya',
      className: 'Class 10 - A',
      gender: 'Girl',
      institution: 'School',
      institutionName: 'Government High School, Yarandahalli, Anekal Taluk',
      grade: 'A+',
      marks: '98% (588 / 600)',
      badges: 'Academic Topper 98%, Safety Monitor, Science Club Star',
      extraInfo: 'Yarandahalli, Near Ganesha Temple, Anekal Taluk • School Bus Route #1 • 98% Merit Topper',
      bloodGroup: 'O+',
      homeAddress: 'Yarandahalli, Near Ganesha Temple, Anekal Taluk, Bengaluru Urban, Karnataka',
      fatherName: 'Nagaraj',
      motherName: 'Lakshmi',
      phone: '8951746902',
      motherPhone: '8951746902',
      email: 'nagaraj.shreya@example.com',
      deviceId: 'ESP32-SIM-001',
      photo: shreyaPhoto,
      lat: 12.8095,
      lng: 77.6845,
      details: 'Yarandahalli, Near Ganesha Temple, Anekal Taluk, Bengaluru Urban'
    },
    {
      code: 'GS-2026-002',
      name: 'Madhu Shree',
      className: 'Class 10 - A',
      gender: 'Girl',
      institution: 'School',
      institutionName: 'Government High School, Hennagara, Anekal Taluk',
      grade: 'A+',
      marks: '99% (594 / 600)',
      badges: 'Taluk Topper 99%, Cultural Star, 100% Attendance',
      extraInfo: 'Masthenahalli Dinne, Hennagara, Anekal Taluk • Taluk Rank Holder 99%',
      bloodGroup: 'A+',
      homeAddress: 'Masthenahalli Dinne, Hennagara, Anekal Taluk, Bengaluru Urban, Karnataka',
      fatherName: 'Ramachandra.C',
      motherName: 'Yashodha',
      phone: '7676683887',
      motherPhone: '7676683887',
      email: 'ramachandra.madhu@example.com',
      deviceId: 'ESP32-SIM-002',
      photo: madhuPhoto,
      lat: 12.7825,
      lng: 77.6510,
      details: 'Masthenahalli Dinne, Hennagara, Anekal Taluk, Bengaluru Urban'
    },
    {
      code: 'GS-2026-003',
      name: 'Pooja',
      className: 'Class 9 - A',
      gender: 'Girl',
      institution: 'School',
      institutionName: 'St. Philomena\'s Public School, Jigani, Anekal Taluk',
      grade: 'A+',
      marks: '95% (570 / 600)',
      badges: 'Kho-Kho Captain, First-Aid Certified, Campus Patrol',
      extraInfo: 'Jigani APC Circle, Anekal Taluk • School Kho-Kho Team Captain',
      bloodGroup: 'B+',
      homeAddress: 'Jigani APC Circle, Anekal Taluk, Bengaluru Urban, Karnataka',
      fatherName: 'Manjunath R',
      motherName: 'Savitha M',
      phone: '9845123401',
      motherPhone: '9845123402',
      email: 'manjunath.pooja@example.com',
      deviceId: 'ESP32-SIM-003',
      photo: generateStudentAvatarPngDataUrl({ bgHex: '#e0f2fe', shirtHex: '#0284c7', hairHex: '#1f2937', skinHex: '#ecc09e', accentHex: '#38bdf8', isGirl: true, hasRibbon: true }),
      lat: 12.7848,
      lng: 77.6412,
      details: 'St. Philomena\'s Public School, Jigani, Anekal Taluk, Bengaluru Urban'
    },
    {
      code: 'GS-2026-004',
      name: 'Nisarga',
      className: 'PUC 1st Year - Science',
      gender: 'Girl',
      institution: 'College',
      institutionName: 'Sri Sai PU College, Chandapura, Anekal Taluk',
      grade: 'A+',
      marks: '96% (576 / 600)',
      badges: 'Robotics Club, Debate Winner, Tech Safety Lead',
      extraInfo: 'Chandapura Circle, Anekal Taluk • Science Fair & AI Club Secretary',
      bloodGroup: 'AB+',
      homeAddress: 'Chandapura Circle, Anekal Taluk, Bengaluru Urban, Karnataka',
      fatherName: 'Shivakumar K',
      motherName: 'Suma S',
      phone: '9900234512',
      motherPhone: '9900234513',
      email: 'shivakumar.nisarga@example.com',
      deviceId: 'ESP32-SIM-004',
      photo: generateStudentAvatarPngDataUrl({ bgHex: '#ede9fe', shirtHex: '#db2777', hairHex: '#312e81', skinHex: '#f1c29f', accentHex: '#38bdf8', isGirl: true, hasGlasses: true }),
      lat: 12.8018,
      lng: 77.7052,
      details: 'Sri Sai PU College, Chandapura, Anekal Taluk, Bengaluru Urban'
    },
    {
      code: 'GS-2026-005',
      name: 'Hemalatha',
      className: 'Class 8 - B',
      gender: 'Girl',
      institution: 'School',
      institutionName: 'Vidya Vikas High School, Attibele, Anekal Taluk',
      grade: 'A',
      marks: '91% (546 / 600)',
      badges: 'NSS Volunteer, Eco Club Leader, Discipline Star',
      extraInfo: 'Attibele Main Road, Anekal Taluk • Eco & Green Campus Volunteer',
      bloodGroup: 'O+',
      homeAddress: 'Attibele Main Road, Anekal Taluk, Bengaluru Urban, Karnataka',
      fatherName: 'Venkatesh B',
      motherName: 'Padmavathi V',
      phone: '9740567823',
      motherPhone: '9740567824',
      email: 'venkatesh.hemalatha@example.com',
      deviceId: 'ESP32-SIM-005',
      photo: generateStudentAvatarPngDataUrl({ bgHex: '#bae6fd', shirtHex: '#6d28d9', hairHex: '#111827', skinHex: '#e9b893', accentHex: '#ec4899', isGirl: true, hasRibbon: true }),
      lat: 12.7795,
      lng: 77.7712,
      details: 'Vidya Vikas High School, Attibele, Anekal Taluk, Bengaluru Urban'
    },
    {
      code: 'GS-2026-006',
      name: 'Samiksha',
      className: 'Class 9 - B',
      gender: 'Girl',
      institution: 'School',
      institutionName: 'National Public School, Electronic City, Bengaluru Urban',
      grade: 'A+',
      marks: '94% (564 / 600)',
      badges: 'District Chess Champion, Merit Scholar, Safe Bus Monitor',
      extraInfo: 'Electronic City Phase 2, Bengaluru Urban • Bus Route #7 • Chess Club Lead',
      bloodGroup: 'A-',
      homeAddress: 'Electronic City Phase 2, Bengaluru Urban, Karnataka',
      fatherName: 'Prashanth Shetty',
      motherName: 'Anitha Shetty',
      phone: '9611234934',
      motherPhone: '9611234935',
      email: 'prashanth.samiksha@example.com',
      deviceId: 'ESP32-SIM-006',
      photo: generateStudentAvatarPngDataUrl({ bgHex: '#fef3c7', shirtHex: '#9333ea', hairHex: '#1e1b4b', skinHex: '#f2c7a4', accentHex: '#ec4899', isGirl: true, hasGlasses: true }),
      lat: 12.8452,
      lng: 77.6765,
      details: 'National Public School, Electronic City Phase 2, Bengaluru Urban'
    },
    {
      code: 'GS-2026-007',
      name: 'Nayana',
      className: 'Class 10 - B',
      gender: 'Girl',
      institution: 'School',
      institutionName: 'Kittur Rani Chennamma Residential School, Anekal',
      grade: 'A',
      marks: '92% (552 / 600)',
      badges: 'State Athletics Sprinter, Scholarship Holder, Fitness Star',
      extraInfo: 'Anekal Town, Near Bus Stand • 400m Track Sprinter & Hostel Prefect',
      bloodGroup: 'O-',
      homeAddress: 'Anekal Town, Near Bus Stand, Anekal Taluk, Bengaluru Urban, Karnataka',
      fatherName: 'Basavaraj Gowda',
      motherName: 'Roopa Gowda',
      phone: '9448123645',
      motherPhone: '9448123646',
      email: 'basavaraj.nayana@example.com',
      deviceId: 'ESP32-SIM-007',
      photo: generateStudentAvatarPngDataUrl({ bgHex: '#dcfce7', shirtHex: '#db2777', hairHex: '#27272a', skinHex: '#e2ab83', accentHex: '#0ea5e9', isGirl: true }),
      lat: 12.7105,
      lng: 77.6956,
      details: 'Kittur Rani Chennamma Residential School, Anekal Town, Bengaluru Urban'
    },
    {
      code: 'GS-2026-008',
      name: 'Thrisha',
      className: 'Class 7 - A',
      gender: 'Girl',
      institution: 'School',
      institutionName: 'Delhi Public School, Bengaluru East, Sarjapur Hobli',
      grade: 'A+',
      marks: '97% (582 / 600)',
      badges: 'Classical Dance Gold, Science Olympiad, Kindness Award',
      extraInfo: 'Sarjapur Hobli, Anekal Taluk • Bharatanatyam Performer & Choir Lead',
      bloodGroup: 'B+',
      homeAddress: 'Sarjapur Hobli, Anekal Taluk, Bengaluru Urban, Karnataka',
      fatherName: 'Raghavendra Rao',
      motherName: 'Deepika Rao',
      phone: '9980456756',
      motherPhone: '9980456757',
      email: 'raghavendra.thrisha@example.com',
      deviceId: 'ESP32-SIM-008',
      photo: generateStudentAvatarPngDataUrl({ bgHex: '#fae8ff', shirtHex: '#0ea5e9', hairHex: '#18181b', skinHex: '#dca279', accentHex: '#ec4899', isGirl: true, hasRibbon: true }),
      lat: 12.8576,
      lng: 77.7862,
      details: 'Delhi Public School, Sarjapur Hobli, Anekal Taluk, Bengaluru Urban'
    },
    {
      code: 'GS-2026-009',
      name: 'Ananya',
      className: 'B.Sc CS - 2nd Year',
      gender: 'Girl',
      institution: 'College',
      institutionName: 'Mount Carmel Women\'s College, Bengaluru Urban',
      grade: 'O (9.5 CGPA)',
      marks: '95% (950 / 1000)',
      badges: 'Cyber Safety Fellow, IoT Researcher, Academic Topper',
      extraInfo: 'Vasanth Nagar, Bengaluru Urban • Cybersecurity & IoT Lab Lead',
      bloodGroup: 'AB-',
      homeAddress: 'Vasanth Nagar, Bengaluru Urban, Karnataka',
      fatherName: 'Suresh Kulkarni',
      motherName: 'Meenakshi Kulkarni',
      phone: '9845011223',
      motherPhone: '9845011224',
      email: 'suresh.ananya@example.com',
      deviceId: 'ESP32-SIM-009',
      photo: generateStudentAvatarPngDataUrl({ bgHex: '#e0e7ff', shirtHex: '#5b21b6', hairHex: '#1e1b4b', skinHex: '#f0be9a', accentHex: '#f472b6', isGirl: true, hasGlasses: true }),
      lat: 12.9879,
      lng: 77.5882,
      details: 'Mount Carmel Women\'s College, Palace Road, Bengaluru Urban'
    },
    {
      code: 'GS-2026-010',
      name: 'Kavya',
      className: 'Class 9 - C',
      gender: 'Girl',
      institution: 'School',
      institutionName: 'Morarji Desai Residential School, Devanahalli, Bengaluru Rural',
      grade: 'A+',
      marks: '93% (558 / 600)',
      badges: 'NCC Cadet, Yoga Champion, Community Helper',
      extraInfo: 'Devanahalli Town, Bengaluru Rural • NCC Girls Wing & Yoga Team',
      bloodGroup: 'A+',
      homeAddress: 'Devanahalli Town, Bengaluru Rural, Karnataka',
      fatherName: 'Mahesh Gowda',
      motherName: 'Lakshmi Gowda',
      phone: '9845022334',
      motherPhone: '9845022335',
      email: 'mahesh.kavya@example.com',
      deviceId: 'ESP32-SIM-010',
      photo: generateStudentAvatarPngDataUrl({ bgHex: '#ffe4e6', shirtHex: '#be185d', hairHex: '#1c1917', skinHex: '#f4cbb0', accentHex: '#38bdf8', isGirl: true, hasRibbon: true }),
      lat: 13.2472,
      lng: 77.7124,
      details: 'Morarji Desai Residential School, Devanahalli, Bengaluru Rural'
    }
  ];

  const LEGACY_DEMO_NAMES = new Set([
    'Ananya Rao',
    'Kavya Gowda',
    'Aarav Kulkarni',
    'Divya Shetty',
    'Rohan Sharma',
    'Meera Nair',
    'Sneha Deshmukh',
    'Priya Patil',
    'Nithya Murthy',
    'Zoya Khan'
  ]);

  runInTransaction(db, () => {
    const findByCode = db.prepare('SELECT id, student_name, parent_id, grade, marks, extra_info FROM Students WHERE student_code = ?');
    const insertParent = db.prepare(
      'INSERT INTO Parents (parent_name, father_name, mother_name, phone_number, mother_phone, email, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
    );
    const insertStudent = db.prepare(
      'INSERT INTO Students (student_code, student_name, class_name, gender, institution_level, institution_name, parent_id, device_id, photo_data, blood_group, home_address, grade, marks, badges, extra_info, scan_token, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    );
    const insertLocation = db.prepare(
      'INSERT INTO Locations (student_id, latitude, longitude, speed, location_details, inside_safe_zone, source, recorded_at) VALUES (?, ?, ?, ?, ?, 1, ?, ?)'
    );
    const updateParentFull = db.prepare(
      'UPDATE Parents SET parent_name = ?, father_name = ?, mother_name = ?, phone_number = ?, mother_phone = ?, email = ? WHERE id = ?'
    );
    const updateStudentFull = db.prepare(
      `UPDATE Students
       SET student_name = ?, class_name = ?, gender = ?, institution_level = ?, institution_name = ?,
           photo_data = ?, blood_group = ?, home_address = ?, grade = ?, marks = ?, badges = ?, extra_info = ?,
           scan_token = ?, updated_at = ?
       WHERE id = ?`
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
        if (LEGACY_DEMO_NAMES.has(existing.student_name)) {
          const combinedParent = `${s.fatherName} & ${s.motherName}`;
          updateParentFull.run(
            combinedParent,
            s.fatherName,
            s.motherName,
            s.phone,
            s.motherPhone,
            s.email,
            existing.parent_id
          );
          updateStudentFull.run(
            s.name,
            s.className,
            s.gender,
            s.institution,
            s.institutionName,
            s.photo,
            s.bloodGroup,
            s.homeAddress,
            s.grade,
            s.marks,
            s.badges,
            s.extraInfo,
            permanentToken,
            now,
            existing.id
          );
          insertLocation.run(existing.id, s.lat, s.lng, 1.2, s.details, 'SIMULATION', now);
        } else {
          updateDemoExtras.run(s.grade, s.marks, s.badges, s.extraInfo, permanentToken, s.photo, existing.id);
        }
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
          title: 'Anekal Taluk Science & Robotics Exhibition',
          category: 'STEM_TECH',
          venue: 'GHS Yarandahalli Science Lab, Anekal Taluk',
          lat: 12.8095,
          lng: 77.6845,
          date: today,
          time: '15:30',
          points: 60,
          achievement: '1st Prize — 98% Merit Topper',
          status: 'COMPLETED'
        },
        {
          studentId: pickId(1),
          title: 'Classical & Folk Dance Taluk Festival',
          category: 'CULTURAL',
          venue: 'Hennagara Cultural Auditorium, Anekal Taluk',
          lat: 12.7825,
          lng: 77.6510,
          date: today,
          time: '16:00',
          points: 65,
          achievement: 'Taluk Rank Gold & Lead Performer',
          status: 'ONGOING'
        },
        {
          studentId: pickId(2),
          title: 'Inter-School Kho-Kho & Kabaddi Championship',
          category: 'SPORTS',
          venue: 'Jigani Sports Ground, Anekal Taluk',
          lat: 12.7848,
          lng: 77.6412,
          date: today,
          time: '17:00',
          points: 50,
          achievement: 'Team Captain',
          status: 'ONGOING'
        },
        {
          studentId: pickId(3),
          title: 'Bengaluru Urban AI & IoT Safety Hackathon',
          category: 'STEM_TECH',
          venue: 'Sri Sai PU College Seminar Hall, Chandapura',
          lat: 12.8018,
          lng: 77.7052,
          date: today,
          time: '10:00',
          points: 55,
          achievement: 'Best Girls Safety Prototype',
          status: 'COMPLETED'
        },
        {
          studentId: pickId(4),
          title: 'Green Campus Eco Drive & NSS First-Aid Camp',
          category: 'NCC_NSS',
          venue: 'Attibele Main Campus Ground, Anekal Taluk',
          lat: 12.7795,
          lng: 77.7712,
          date: today,
          time: '08:30',
          points: 40,
          achievement: 'NSS Lead Volunteer',
          status: 'UPCOMING'
        },
        {
          studentId: pickId(5),
          title: 'District Under-16 Chess & Maths Olympiad',
          category: 'ARTS_DEBATE',
          venue: 'National Public School, Electronic City',
          lat: 12.8452,
          lng: 77.6765,
          date: today,
          time: '14:00',
          points: 50,
          achievement: 'District Gold Medalist',
          status: 'COMPLETED'
        },
        {
          studentId: pickId(6),
          title: '400m Athletics Track & Badminton Meet',
          category: 'SPORTS',
          venue: 'Anekal Taluk Stadium, Anekal Town',
          lat: 12.7105,
          lng: 77.6956,
          date: today,
          time: '16:30',
          points: 45,
          achievement: 'Gold Medal Sprinter',
          status: 'COMPLETED'
        },
        {
          studentId: pickId(7),
          title: 'Bharatanatyam & Classical Choir Showcase',
          category: 'CULTURAL',
          venue: 'DPS Bengaluru East Amphitheatre, Sarjapur',
          lat: 12.8576,
          lng: 77.7862,
          date: today,
          time: '15:00',
          points: 55,
          achievement: 'Best Classical Soloist',
          status: 'ONGOING'
        },
        {
          studentId: pickId(8),
          title: 'Women in Cybersecurity & Field Visit',
          category: 'FIELD_TRIP',
          venue: 'Visvesvaraya Industrial & Tech Museum, Bengaluru',
          lat: 12.9752,
          lng: 77.5963,
          date: today,
          time: '11:00',
          points: 50,
          achievement: 'Student Research Lead',
          status: 'UPCOMING'
        },
        {
          studentId: pickId(9),
          title: 'Bengaluru Rural NCC Parade & Yoga Camp',
          category: 'NCC_NSS',
          venue: 'Morarji Desai School Ground, Devanahalli',
          lat: 13.2472,
          lng: 77.7124,
          date: today,
          time: '07:30',
          points: 45,
          achievement: 'Best NCC Cadet',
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
