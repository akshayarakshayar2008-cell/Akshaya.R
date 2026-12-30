const express = require('express');
const {
  verifyPassword,
  hashPassword,
  signToken,
  setSessionCookie,
  clearSessionCookie,
  requireAuth,
  checkLoginRateLimit,
  recordLoginFailure,
  clearLoginFailures
} = require('../middleware/auth');
const {
  validateLoginPayload,
  validatePasswordChange,
  validateCredentialsChange
} = require('../middleware/validate');
const { formatLocalTimestamp } = require('../db/database');

module.exports = function createAuthRoutes(db) {
  const router = express.Router();

  router.post('/login', (req, res) => {
    const rate = checkLoginRateLimit(req);
    if (!rate.allowed) {
      return res.status(429).json({
        success: false,
        error: `Too many login attempts. Please try again in ${rate.retryAfterSec} seconds.`
      });
    }

    const parsed = validateLoginPayload(req.body);
    if (!parsed.valid) {
      return res.status(400).json({ success: false, error: parsed.error });
    }

    const admin = db
      .prepare('SELECT id, username, password_hash, full_name FROM Admin WHERE username = ?')
      .get(parsed.username);

    const loginAt = formatLocalTimestamp();
    const clientIp = String(req.headers['x-forwarded-for'] || req.ip || req.socket?.remoteAddress || 'unknown').split(',')[0].trim().slice(0, 64);
    const userAgent = String(req.headers['user-agent'] || '').slice(0, 180);

    if (!admin || !verifyPassword(parsed.password, admin.password_hash)) {
      recordLoginFailure(req);
      try {
        db.prepare(
          `INSERT INTO LoginLogs (admin_id, username, full_name, ip_address, user_agent, status, login_at)
           VALUES (?, ?, '', ?, ?, 'FAILED', ?)`
        ).run(admin ? admin.id : null, parsed.username, clientIp, userAgent, loginAt);
      } catch {
        // Ignore audit insert errors
      }
      return res.status(401).json({
        success: false,
        error: 'Invalid username or password.'
      });
    }

    clearLoginFailures(req);
    try {
      db.prepare(
        `INSERT INTO LoginLogs (admin_id, username, full_name, ip_address, user_agent, status, login_at)
         VALUES (?, ?, ?, ?, ?, 'SUCCESS', ?)`
      ).run(admin.id, admin.username, admin.full_name, clientIp, userAgent, loginAt);
    } catch {
      // Ignore audit insert errors
    }

    const token = signToken({
      adminId: admin.id,
      username: admin.username,
      fullName: admin.full_name,
      loginAt
    });
    setSessionCookie(res, token);

    return res.json({
      success: true,
      loginAt,
      admin: {
        id: admin.id,
        username: admin.username,
        full_name: admin.full_name,
        last_login_at: loginAt
      }
    });
  });

  router.post('/logout', (req, res) => {
    clearSessionCookie(res);
    return res.json({ success: true });
  });

  router.get('/me', requireAuth(db), (req, res) => {
    const recentLogins = db
      .prepare(
        `SELECT id, username, full_name, ip_address, status, login_at
         FROM LoginLogs
         ORDER BY id DESC
         LIMIT 10`
      )
      .all()
      .map((r) => ({ ...r }));
    const latestSuccess = recentLogins.find((l) => l.status === 'SUCCESS');

    return res.json({
      success: true,
      serverTimeIst: formatLocalTimestamp(),
      lastLoginAt: latestSuccess ? latestSuccess.login_at : formatLocalTimestamp(),
      recentLogins,
      admin: req.admin
    });
  });

  router.get('/login-logs', requireAuth(db), (req, res) => {
    const logs = db
      .prepare(
        `SELECT id, username, full_name, ip_address, user_agent, status, login_at
         FROM LoginLogs
         ORDER BY id DESC
         LIMIT 25`
      )
      .all()
      .map((r) => ({ ...r }));
    return res.json({
      success: true,
      serverTimeIst: formatLocalTimestamp(),
      logs
    });
  });

  router.post('/change-password', requireAuth(db), (req, res) => {
    const parsed = validatePasswordChange(req.body);
    if (!parsed.valid) {
      return res.status(400).json({ success: false, error: parsed.error });
    }

    const admin = db
      .prepare('SELECT id, password_hash FROM Admin WHERE id = ?')
      .get(req.admin.id);

    if (!admin || !verifyPassword(parsed.currentPassword, admin.password_hash)) {
      return res.status(400).json({
        success: false,
        error: 'Current password is incorrect.'
      });
    }

    const updatedHash = hashPassword(parsed.newPassword);
    db.prepare('UPDATE Admin SET password_hash = ?, updated_at = ? WHERE id = ?').run(
      updatedHash,
      formatLocalTimestamp(),
      req.admin.id
    );

    return res.json({
      success: true,
      message: 'Administrator password updated successfully.'
    });
  });

  router.post('/change-credentials', requireAuth(db), (req, res) => {
    const parsed = validateCredentialsChange(req.body);
    if (!parsed.valid) {
      return res.status(400).json({ success: false, error: parsed.error });
    }

    const admin = db
      .prepare('SELECT id, username, password_hash, full_name FROM Admin WHERE id = ?')
      .get(req.admin.id);

    if (!admin || !verifyPassword(parsed.currentPassword, admin.password_hash)) {
      return res.status(400).json({
        success: false,
        error: 'Current password is incorrect.'
      });
    }

    const nextUsername = parsed.newUsername || admin.username;
    if (nextUsername !== admin.username) {
      const taken = db
        .prepare('SELECT id FROM Admin WHERE username = ? AND id != ?')
        .get(nextUsername, admin.id);
      if (taken) {
        return res.status(409).json({
          success: false,
          error: `Username '${nextUsername}' is already taken.`
        });
      }
    }

    const nextFullName = parsed.fullName || admin.full_name;
    const nextHash = parsed.newPassword ? hashPassword(parsed.newPassword) : admin.password_hash;

    db.prepare('UPDATE Admin SET username = ?, full_name = ?, password_hash = ?, updated_at = ? WHERE id = ?').run(
      nextUsername,
      nextFullName,
      nextHash,
      formatLocalTimestamp(),
      admin.id
    );

    const refreshedToken = signToken({
      adminId: admin.id,
      username: nextUsername,
      fullName: nextFullName
    });
    setSessionCookie(res, refreshedToken);

    return res.json({
      success: true,
      admin: {
        id: admin.id,
        username: nextUsername,
        full_name: nextFullName
      },
      message: 'Administrator username & password updated successfully.'
    });
  });

  return router;
};
