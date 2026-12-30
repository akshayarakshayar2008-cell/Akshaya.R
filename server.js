const path = require('node:path');
const express = require('express');
const helmet = require('helmet');
const config = require('./backend/config/config');
const { initDatabase } = require('./backend/db/database');
const { getAuthenticatedAdmin } = require('./backend/middleware/auth');
const simulationService = require('./backend/services/simulationService');

const createAuthRoutes = require('./backend/routes/authRoutes');
const createDashboardRoutes = require('./backend/routes/dashboardRoutes');
const createStudentRoutes = require('./backend/routes/studentRoutes');
const createTrackingRoutes = require('./backend/routes/trackingRoutes');
const createAlertRoutes = require('./backend/routes/alertRoutes');
const createSafeZoneRoutes = require('./backend/routes/safeZoneRoutes');
const createHardwareRoutes = require('./backend/routes/hardwareRoutes');
const createActivityRoutes = require('./backend/routes/activityRoutes');
const createDocumentRoutes = require('./backend/routes/documentRoutes');
const createPublicScanRoutes = require('./backend/routes/publicScanRoutes');

function createApp(customDbPath) {
  const db = initDatabase(customDbPath || config.dbPath);
  const app = express();

  // Respect Render / reverse-proxy headers so req.protocol resolves to https
  app.set('trust proxy', 1);

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: [
            "'self'",
            'data:',
            'blob:',
            'https://tile.openstreetmap.org',
            'https://*.tile.openstreetmap.org',
            'https://*.google.com',
            'https://mt0.google.com',
            'https://mt1.google.com',
            'https://mt2.google.com',
            'https://mt3.google.com',
            'https://*.googleapis.com',
            'https://*.gstatic.com'
          ],
          connectSrc: [
            "'self'",
            'https://tile.openstreetmap.org',
            'https://*.tile.openstreetmap.org',
            'https://*.google.com',
            'https://mt0.google.com',
            'https://mt1.google.com',
            'https://mt2.google.com',
            'https://mt3.google.com',
            'https://*.googleapis.com'
          ],
          fontSrc: ["'self'", 'data:'],
          objectSrc: ["'none'"],
          upgradeInsecureRequests: null
        }
      },
      crossOriginEmbedderPolicy: false
    })
  );

  app.use(express.json({ limit: '25mb' }));

  // Serve Leaflet library locally from node_modules so UI works reliably without external JS CDN risk
  const leafletDistPath = path.join(config.rootDir, 'node_modules', 'leaflet', 'dist');
  app.use('/vendor/leaflet', express.static(leafletDistPath));

  // Protect main HTML dashboard route unless authenticated
  const publicDir = path.join(config.rootDir, 'public');
  app.get(['/', '/index.html'], (req, res) => {
    const admin = getAuthenticatedAdmin(req, db);
    if (!admin) {
      return res.redirect('/login.html');
    }
    return res.sendFile(path.join(publicDir, 'index.html'));
  });

  app.get('/login.html', (req, res) => {
    const admin = getAuthenticatedAdmin(req, db);
    if (admin) {
      return res.redirect('/');
    }
    return res.sendFile(path.join(publicDir, 'login.html'));
  });

  // Short permanent link redirect for Parent QR / Emergency Card
  app.get('/p/:token', (req, res) => {
    const token = typeof req.params.token === 'string' ? req.params.token.trim() : '';
    return res.redirect(`/scan.html?token=${encodeURIComponent(token)}`);
  });

  app.use(express.static(publicDir));

  // Health endpoint
  app.get('/api/health', (req, res) => {
    return res.json({
      success: true,
      app: 'GIRLSAFE',
      status: 'OK',
      hardwareRequired: false
    });
  });

  // API Routes
  app.use('/api/auth', createAuthRoutes(db));
  app.use('/api/dashboard', createDashboardRoutes(db));
  app.use('/api/students', createStudentRoutes(db));
  app.use('/api/tracking', createTrackingRoutes(db));
  app.use('/api/alerts', createAlertRoutes(db));
  app.use('/api/safe-zones', createSafeZoneRoutes(db));
  app.use('/api/hardware', createHardwareRoutes(db));
  app.use('/api/activities', createActivityRoutes(db));
  app.use('/api/documents', createDocumentRoutes(db));
  app.use('/api/public', createPublicScanRoutes(db));

  // 404 handler for unknown API endpoints
  app.use('/api', (req, res) => {
    res.status(404).json({ success: false, error: 'API endpoint not found.' });
  });

  // Global error handler (do not expose stack traces)
  app.use((err, req, res, next) => {
    console.error('[GIRLSAFE Error]', err);
    if (err.type === 'entity.parse.failed') {
      return res.status(400).json({ success: false, error: 'Invalid JSON request body.' });
    }
    return res.status(500).json({ success: false, error: 'Internal server error.' });
  });

  return { app, db };
}

if (require.main === module) {
  const { app, db } = createApp();
  const server = app.listen(config.port, () => {
    console.log('======================================================');
    console.log('  GIRLSAFE - School & College Safety Monitoring System');
    console.log(`  Server running at: http://localhost:${config.port}`);
    console.log('  Mode: Real-Time GPS Live Simulation Active');
    console.log('======================================================');
    simulationService.start(db);
  });

  server.on('error', (err) => {
    if (err.code === 'EADDRINUSE') {
      console.log(`GIRLSAFE is already running at http://localhost:${config.port}`);
      db.close();
      process.exit(0);
    }
    throw err;
  });

  const shutdown = () => {
    simulationService.stop(db);
    server.close(() => {
      db.close();
      process.exit(0);
    });
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

module.exports = { createApp };
