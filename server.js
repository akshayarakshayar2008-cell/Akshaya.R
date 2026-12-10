const express = require('express');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const helmet = require('helmet');
const { rateLimit } = require('express-rate-limit');

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';
const DB_FILE = process.env.DATA_FILE || path.join(__dirname, 'data.json');
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

app.disable('x-powered-by');
app.use(helmet({ contentSecurityPolicy: false, referrerPolicy: { policy: 'strict-origin-when-cross-origin' } }));
app.use(express.json({ limit: '32kb' }));
app.use(express.static(path.join(__dirname, 'public')));
app.use('/api/', rateLimit({ windowMs: 60 * 1000, limit: 120, standardHeaders: 'draft-7', legacyHeaders: false }));
app.use('/api/login', rateLimit({ windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: 'draft-7', legacyHeaders: false }));

function emptyDB() { return { users: [], locations: [], alerts: [], sessions: [] }; }
function readDB() {
  if (!fs.existsSync(DB_FILE)) { fs.mkdirSync(path.dirname(DB_FILE), { recursive: true }); fs.writeFileSync(DB_FILE, JSON.stringify(emptyDB(), null, 2)); }
  const db = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
  db.users ||= []; db.locations ||= []; db.alerts ||= []; db.sessions ||= [];
  return db;
}
function writeDB(db) {
  fs.mkdirSync(path.dirname(DB_FILE), { recursive: true });
  const temp = DB_FILE + '.tmp';
  fs.writeFileSync(temp, JSON.stringify(db, null, 2), { mode: 0o600 });
  fs.renameSync(temp, DB_FILE);
}
function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  return { salt, hash: crypto.scryptSync(password, salt, 64).toString('hex') };
}
function passwordMatches(password, user) {
  try { return crypto.timingSafeEqual(crypto.scryptSync(password, user.salt, 64), Buffer.from(user.passwordHash, 'hex')); }
  catch { return false; }
}
function tokenHash(token) { return crypto.createHash('sha256').update(token).digest('hex'); }
function publicUser(user) {
  return { id: user.id, name: user.name, username: user.username, role: user.role,
    studentId: user.studentId || null, className: user.className || null,
    phone: user.phone || null, parentContact: user.parentContact || null,
    linkedStudentId: user.linkedStudentId || null, consent: Boolean(user.consent) };
}
function auth(req, res, next) {
  const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  if (!token) return res.status(401).json({ error: 'Please log in.' });
  const db = readDB(); const hash = tokenHash(token); const session = db.sessions.find(s => s.tokenHash === hash && s.expiresAt > Date.now());
  if (!session) return res.status(401).json({ error: 'Session expired. Please log in again.' });
  const user = db.users.find(u => u.id === session.userId);
  if (!user) return res.status(401).json({ error: 'Account not found.' });
  req.user = user; req.db = db; req.session = session; req.tokenHash = hash; next();
}
function requireRole(...roles) { return (req, res, next) => roles.includes(req.user.role) ? next() : res.status(403).json({ error: 'You do not have permission for this action.' }); }
function clean(value, max = 120) { return String(value || '').trim().slice(0, max); }
function normalizePhone(value) { return String(value || '').replace(/[^\d+]/g, ''); }
function seedAdmin() {
  const db = readDB();
  if (db.users.some(u => u.role === 'admin')) return;
  if (!process.env.ADMIN_USERNAME || !process.env.ADMIN_PASSWORD) {
    console.warn('No admin configured. Set ADMIN_USERNAME and ADMIN_PASSWORD to create the first admin account.'); return;
  }
  const p = hashPassword(process.env.ADMIN_PASSWORD);
  db.users.push({ id: crypto.randomUUID(), name: clean(process.env.ADMIN_NAME || 'School Administrator'), username: clean(process.env.ADMIN_USERNAME, 60), role: 'admin', salt: p.salt, passwordHash: p.hash, createdAt: new Date().toISOString() });
  writeDB(db);
}
seedAdmin();

app.get('/api/health', (_req, res) => res.json({ status: 'ok', app: 'SafeSteps', time: new Date().toISOString() }));

app.post('/api/register', (req, res) => {
  const role = clean(req.body.role, 20);
  const name = clean(req.body.name); const username = clean(req.body.username, 60).toLowerCase();
  const password = String(req.body.password || '');
  if (!name || !/^[a-z0-9._-]{3,60}$/.test(username) || password.length < 10)
    return res.status(400).json({ error: 'Enter a name, a username (3–60 letters/numbers/._-), and a password of at least 10 characters.' });
  if (!['student', 'parent'].includes(role)) return res.status(400).json({ error: 'Choose Student or Parent. Admin accounts are created by the server owner.' });
  const db = readDB();
  if (db.users.some(u => u.username === username)) return res.status(409).json({ error: 'That username is already in use.' });
  let profile = {};
  if (role === 'student') {
    const studentId = clean(req.body.studentId, 40).toUpperCase();
    const className = clean(req.body.className, 40); const phone = normalizePhone(req.body.phone);
    const parentContact = normalizePhone(req.body.parentContact);
    if (!studentId || !className || phone.length < 7 || parentContact.length < 7)
      return res.status(400).json({ error: 'Student ID, class, phone number and parent contact are required.' });
    if (db.users.some(u => u.role === 'student' && u.studentId === studentId)) return res.status(409).json({ error: 'Student ID already exists.' });
    if (req.body.consent !== true) return res.status(400).json({ error: 'Student location sharing must be explicitly consented to before registration.' });
    profile = { studentId, className, phone, parentContact, consent: true, sharingEnabled: false };
  } else {
    const linkedStudentId = clean(req.body.linkedStudentId, 40).toUpperCase();
    const parentPhone = normalizePhone(req.body.phone);
    const student = db.users.find(u => u.role === 'student' && u.studentId === linkedStudentId);
    if (!student || !parentPhone || parentPhone !== student.parentContact)
      return res.status(400).json({ error: 'We could not verify this student ID and parent contact combination. Contact the school administrator.' });
    profile = { phone: parentPhone, linkedStudentId: student.id, guardianVerified: true };
  }
  const p = hashPassword(password);
  db.users.push({ id: crypto.randomUUID(), name, username, role, ...profile, salt: p.salt, passwordHash: p.hash, createdAt: new Date().toISOString() });
  writeDB(db); res.status(201).json({ message: 'Registration successful. You can now log in.' });
});

app.post('/api/login', (req, res) => {
  const username = clean(req.body.username, 60).toLowerCase(); const password = String(req.body.password || '');
  const db = readDB(); const user = db.users.find(u => u.username === username);
  if (!user || !passwordMatches(password, user)) return res.status(401).json({ error: 'Incorrect username or password.' });
  const token = crypto.randomBytes(32).toString('hex');
  db.sessions = db.sessions.filter(s => s.expiresAt > Date.now());
  db.sessions.push({ tokenHash: tokenHash(token), userId: user.id, expiresAt: Date.now() + SESSION_TTL_MS });
  writeDB(db); res.json({ token, user: publicUser(user) });
});
app.get('/api/me', auth, (req, res) => res.json({ user: publicUser(req.user) }));
app.post('/api/logout', auth, (req, res) => { req.db.sessions = req.db.sessions.filter(s => s.tokenHash !== req.tokenHash); writeDB(req.db); res.json({ message: 'Logged out.' }); });

app.post('/api/location/consent', auth, requireRole('student'), (req, res) => {
  if (req.body.consent !== true) return res.status(400).json({ error: 'Consent confirmation is required.' });
  req.user.consent = true; req.user.sharingEnabled = true; req.user.consentAt = new Date().toISOString();
  writeDB(req.db); res.json({ message: 'Location sharing enabled.' });
});
app.post('/api/location/stop', auth, requireRole('student'), (req, res) => {
  req.user.sharingEnabled = false; req.db.locations = req.db.locations.filter(l => l.studentId !== req.user.id);
  writeDB(req.db); res.json({ message: 'Location sharing stopped and the latest location removed.' });
});
app.post('/api/location', auth, requireRole('student'), (req, res) => {
  const { latitude, longitude, accuracy } = req.body;
  if (!req.user.consent || !req.user.sharingEnabled) return res.status(403).json({ error: 'Enable location sharing with consent first.' });
  if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90 || !Number.isFinite(longitude) || longitude < -180 || longitude > 180)
    return res.status(400).json({ error: 'Invalid GPS coordinates.' });
  req.db.locations = req.db.locations.filter(l => l.studentId !== req.user.id);
  req.db.locations.push({ studentId: req.user.id, studentName: req.user.name, studentCode: req.user.studentId, latitude, longitude,
    accuracy: Number.isFinite(accuracy) ? Math.max(0, accuracy) : null, updatedAt: new Date().toISOString() });
  writeDB(req.db); res.json({ message: 'Location updated.' });
});

function linkedStudentIds(user, db) {
  if (user.role === 'student') return [user.id];
  if (user.role === 'parent') return user.linkedStudentId ? [user.linkedStudentId] : [];
  return db.users.filter(u => u.role === 'student').map(u => u.id);
}
app.get('/api/dashboard', auth, (req, res) => {
  const ids = linkedStudentIds(req.user, req.db);
  const locations = req.db.locations.filter(l => ids.includes(l.studentId));
  const alerts = req.db.alerts.filter(a => ids.includes(a.studentId));
  const students = req.db.users.filter(u => ids.includes(u.id)).map(publicUser);
  res.json({ locations, alerts, students });
});
app.get('/api/admin/students', auth, requireRole('admin'), (req, res) => {
  const students = req.db.users.filter(u => u.role === 'student').map(u => ({ ...publicUser(u), createdAt: u.createdAt }));
  res.json({ students });
});
app.patch('/api/admin/students/:id', auth, requireRole('admin'), (req, res) => {
  const student = req.db.users.find(u => u.id === req.params.id && u.role === 'student');
  if (!student) return res.status(404).json({ error: 'Student not found.' });
  if (req.body.name !== undefined) student.name = clean(req.body.name);
  if (req.body.className !== undefined) student.className = clean(req.body.className, 40);
  if (req.body.phone !== undefined) student.phone = normalizePhone(req.body.phone);
  if (req.body.parentContact !== undefined) student.parentContact = normalizePhone(req.body.parentContact);
  writeDB(req.db); res.json({ message: 'Student details updated.' });
});
app.delete('/api/admin/students/:id', auth, requireRole('admin'), (req, res) => {
  const student = req.db.users.find(u => u.id === req.params.id && u.role === 'student');
  if (!student) return res.status(404).json({ error: 'Student not found.' });
  req.db.users = req.db.users.filter(u => u.id !== student.id && u.linkedStudentId !== student.id);
  req.db.locations = req.db.locations.filter(l => l.studentId !== student.id);
  req.db.alerts = req.db.alerts.filter(a => a.studentId !== student.id);
  req.db.sessions = req.db.sessions.filter(s => s.userId !== student.id);
  writeDB(req.db); res.json({ message: 'Student and linked records deleted.' });
});

app.post('/api/sos', auth, requireRole('student'), (req, res) => {
  const { latitude, longitude } = req.body || {};
  const valid = Number.isFinite(latitude) && latitude >= -90 && latitude <= 90 && Number.isFinite(longitude) && longitude >= -180 && longitude <= 180;
  const alert = { id: crypto.randomUUID(), studentId: req.user.id, studentName: req.user.name, studentCode: req.user.studentId,
    type: 'SOS', message: 'Student requested emergency assistance.', latitude: valid ? latitude : null, longitude: valid ? longitude : null,
    createdAt: new Date().toISOString(), status: 'ACTIVE' };
  req.db.alerts.unshift(alert); writeDB(req.db); res.status(201).json({ message: 'SOS alert recorded in SafeSteps.', alert });
});
app.post('/api/alerts/:id/resolve', auth, requireRole('admin', 'parent'), (req, res) => {
  const alert = req.db.alerts.find(a => a.id === req.params.id);
  if (!alert) return res.status(404).json({ error: 'Alert not found.' });
  if (req.user.role === 'parent' && alert.studentId !== req.user.linkedStudentId) return res.status(403).json({ error: 'Not permitted.' });
  alert.status = 'RESOLVED'; alert.resolvedAt = new Date().toISOString(); writeDB(req.db); res.json({ message: 'Alert marked as resolved.' });
});

app.get('*', (req, res, next) => {
  if (req.path.startsWith('/api/')) return next();
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});
app.listen(PORT, HOST, () => console.log(`SafeSteps running on http://${HOST}:${PORT}`));
