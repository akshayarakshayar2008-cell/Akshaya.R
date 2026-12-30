const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const ROOT_DIR = path.resolve(__dirname, '..', '..');
const DB_DIR = path.join(ROOT_DIR, 'backend', 'db');
const DB_PATH = process.env.DATABASE_PATH
  ? path.resolve(process.env.DATABASE_PATH)
  : path.join(DB_DIR, 'girlsafe.db');
const SECRET_FILE = path.join(DB_DIR, '.session-secret');

function loadOrCreateSessionSecret() {
  if (process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 32) {
    return process.env.SESSION_SECRET;
  }

  fs.mkdirSync(DB_DIR, { recursive: true });
  if (fs.existsSync(SECRET_FILE)) {
    const existing = fs.readFileSync(SECRET_FILE, 'utf8').trim();
    if (existing.length >= 32) {
      return existing;
    }
  }

  const generated = crypto.randomBytes(32).toString('hex');
  fs.writeFileSync(SECRET_FILE, generated, { encoding: 'utf8', mode: 0o600 });
  return generated;
}

module.exports = {
  port: Number(process.env.PORT) || 3000,
  rootDir: ROOT_DIR,
  dbPath: DB_PATH,
  sessionCookieName: 'girlsafe_session',
  sessionSecret: loadOrCreateSessionSecret(),
  sessionTtlMs: 24 * 60 * 60 * 1000, // 24 hours
  hardwareApiKey: process.env.HARDWARE_API_KEY || 'girlsafe-esp32-demo-key-2026',
  simulationIntervalMs: 3000,
  defaultSafeZone: {
    zoneName: 'Anekal, Bengaluru Urban & Rural Safe Zone',
    latitude: 12.8800,
    longitude: 77.6400,
    radiusMeters: 48000
  }
};
