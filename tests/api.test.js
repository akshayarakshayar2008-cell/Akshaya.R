const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createApp } = require('../server');
const config = require('../backend/config/config');

async function runTests() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'girlsafe-test-'));
  const testDbPath = path.join(tmpDir, 'test-girlsafe.db');
  const { app, db } = createApp(testDbPath);

  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}`;
  let cookieHeader = '';

  async function api(urlPath, options = {}) {
    const res = await fetch(`${baseUrl}${urlPath}`, {
      method: options.method || 'GET',
      redirect: 'manual',
      headers: {
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
        ...(cookieHeader && !options.noCookie ? { Cookie: cookieHeader } : {}),
        ...(options.headers || {})
      },
      body: options.body ? JSON.stringify(options.body) : undefined
    });

    const setCookie = res.headers.get('set-cookie');
    if (setCookie) {
      cookieHeader = setCookie.split(';')[0];
    }

    let json = null;
    const text = await res.text();
    try {
      json = JSON.parse(text);
    } catch {
      json = { raw: text };
    }
    return { status: res.status, headers: res.headers, json };
  }

  try {
    console.log('1. Checking SQLite required tables...');
    const tables = db
      .prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name")
      .all()
      .map((r) => r.name);
    for (const required of ['Admin', 'Students', 'Parents', 'Locations', 'Alerts', 'SafeZones', 'Activities', 'LoginLogs']) {
      assert(tables.includes(required), `Missing SQLite table: ${required}`);
    }

    console.log('2. Checking unauthenticated security protection...');
    const rootAnon = await api('/', { noCookie: true });
    assert.equal(rootAnon.status, 302);
    assert.equal(rootAnon.headers.get('location'), '/login.html');

    const studentsAnon = await api('/api/students', { noCookie: true });
    assert.equal(studentsAnon.status, 401);

    const staticLogin = await api('/login.html', { noCookie: true });
    assert.equal(staticLogin.status, 200);

    const leafletCss = await api('/vendor/leaflet/leaflet.css', { noCookie: true });
    assert.equal(leafletCss.status, 200);

    for (const imgPath of [
      '/images/girlsafe-logo.svg',
      '/images/hero-safety.jpg',
      '/images/emergency-sos.jpg',
      '/images/emergency-guide.jpg',
      '/images/students/shreya.png',
      '/images/students/madhu_shree.jpg',
      '/js/schoolsData.js'
    ]) {
      const imgRes = await api(imgPath, { noCookie: true });
      assert.equal(imgRes.status, 200, `Missing static asset: ${imgPath}`);
    }

    console.log('3. Checking Admin login & invalid login...');
    const badLogin = await api('/api/auth/login', {
      method: 'POST',
      noCookie: true,
      body: { username: 'admin', password: 'wrongpassword' }
    });
    assert.equal(badLogin.status, 401);

    const okLogin = await api('/api/auth/login', {
      method: 'POST',
      noCookie: true,
      body: { username: 'admin', password: 'Girlsafe@2026' }
    });
    assert.equal(okLogin.status, 200);
    assert.equal(okLogin.json.admin.username, 'admin');

    const meRes = await api('/api/auth/me');
    assert.equal(meRes.status, 200);
    assert(meRes.json.lastLoginAt, 'Expected lastLoginAt in /api/auth/me');
    assert(Array.isArray(meRes.json.recentLogins) && meRes.json.recentLogins.length >= 1, 'Expected LoginLogs history');

    const logsRes = await api('/api/auth/login-logs');
    assert.equal(logsRes.status, 200);
    assert(logsRes.json.logs.length >= 2, 'Expected both failed and success login audit entries');

    const listStu = await api('/api/students');
    assert.equal(listStu.status, 200);
    const names = listStu.json.students.map((s) => s.student_name);
    for (const expectedName of ['Shreya', 'Madhu Shree', 'Pooja', 'Nisarga', 'Hemalatha', 'Samiksha', 'Nayana', 'Thrisha']) {
      assert(names.includes(expectedName), `Missing seeded student: ${expectedName}`);
    }
    const shreya = listStu.json.students.find((s) => s.student_name === 'Shreya');
    const madhu = listStu.json.students.find((s) => s.student_name === 'Madhu Shree');
    assert.equal(shreya.phone_number, '8951746902');
    assert.equal(shreya.father_name, 'Nagaraj');
    assert.equal(shreya.mother_name, 'Lakshmi');
    assert.equal(madhu.phone_number, '7676683887');
    assert.equal(madhu.father_name, 'Ramachandra.C');
    assert.equal(madhu.mother_name, 'Yashodha');
    assert(shreya.photo_data.startsWith('data:image/png;base64,'));
    assert(madhu.photo_data.startsWith('data:image/jpeg;base64,'));

    console.log('4. Checking Dashboard metrics...');
    const dashRes = await api('/api/dashboard/summary');
    assert.equal(dashRes.status, 200);
    assert.equal(dashRes.json.metrics.totalStudents, 10);
    assert.equal(dashRes.json.metrics.activeStudents, 10);
    assert.equal(dashRes.json.hardware.hardwareConnected, false);

    console.log('5. Checking Student CRUD and validation...');
    const invalidStu = await api('/api/students', {
      method: 'POST',
      body: {
        student_name: 'A',
        student_code: '!',
        class_name: '',
        parent_name: 'P',
        phone_number: '123'
      }
    });
    assert.equal(invalidStu.status, 400);

    const samplePng = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

    const badPhotoStu = await api('/api/students', {
      method: 'POST',
      body: {
        student_name: 'Bad Photo',
        student_code: 'GS-BAD-01',
        class_name: 'PUC 1',
        parent_name: 'Parent Name',
        phone_number: '+91 98450 99887',
        photo_data: 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4='
      }
    });
    assert.equal(badPhotoStu.status, 400);

    const addStu = await api('/api/students', {
      method: 'POST',
      body: {
        student_name: 'Pooja Bhat',
        student_code: 'GS-2026-099',
        class_name: 'B.Sc CS - 1st Year',
        gender: 'Girl',
        institution_level: 'College',
        grade: 'A+',
        marks: '575 / 600 (95.8%)',
        badges: 'Safety Star, Robotics Lead',
        extra_info: 'Bus Route #3 • Robotics Lead',
        parent_name: 'Mohan Bhat',
        phone_number: '+91 98450 99887',
        device_id: 'ESP32-TEST-099',
        photo_data: samplePng,
        latitude: 12.9719,
        longitude: 77.5949,
        location_details: 'College Innovation Block',
        status: 'ACTIVE'
      }
    });
    assert.equal(addStu.status, 201);
    assert.equal(addStu.json.student.photo_data, samplePng);
    assert.equal(addStu.json.student.institution_level, 'College');
    assert.equal(addStu.json.student.grade, 'A+');
    assert.equal(addStu.json.student.marks, '575 / 600 (95.8%)');
    assert.equal(addStu.json.student.badges, 'Safety Star, Robotics Lead');
    assert.equal(addStu.json.student.extra_info, 'Bus Route #3 • Robotics Lead');
    const createdId = addStu.json.student.id;

    const getStu = await api(`/api/students/${createdId}`);
    assert.equal(getStu.status, 200);
    assert.equal(getStu.json.student.student_name, 'Pooja Bhat');
    assert.equal(getStu.json.student.grade, 'A+');
    assert.equal(getStu.json.locations[0].location_details, 'College Innovation Block');

    const qrRes = await api(`/api/public/qr/${createdId}`);
    assert.equal(qrRes.status, 200);
    assert(qrRes.json.permanentUrl.includes('/p/'));
    const permToken = qrRes.json.permanentUrl.split('/p/')[1];

    const permRedirect = await api(`/p/${permToken}`, { noCookie: true });
    assert.equal(permRedirect.status, 302);
    assert.equal(permRedirect.headers.get('location'), `/scan.html?token=${permToken}`);

    const publicScan = await api(`/api/public/scan/${permToken}`, { noCookie: true });
    assert.equal(publicScan.status, 200);
    assert.equal(publicScan.json.student.grade, 'A+');
    assert.equal(publicScan.json.student.marks, '575 / 600 (95.8%)');
    assert.equal(publicScan.json.student.badges, 'Safety Star, Robotics Lead');
    assert.equal(publicScan.json.student.extra_info, 'Bus Route #3 • Robotics Lead');

    const docsRes = await api('/api/documents');
    assert.equal(docsRes.status, 200);
    assert(docsRes.json.documents.length >= 10, 'Expected at least 10 seeded certificates');

    const editStu = await api(`/api/students/${createdId}`, {
      method: 'PUT',
      body: {
        student_name: 'Arjun Bhat',
        student_code: 'GS-2026-099',
        class_name: 'Class 10 - A',
        gender: 'Boy',
        institution_level: 'School',
        grade: 'O (9.5 CGPA)',
        marks: '950 / 1000 (95.0%)',
        extra_info: 'NCC Cadet • Updated Note',
        parent_name: 'Mohan Bhat',
        phone_number: '+91 98450 99887',
        device_id: 'ESP32-TEST-099',
        status: 'ACTIVE'
      }
    });
    assert.equal(editStu.status, 200);
    assert.equal(editStu.json.student.student_name, 'Arjun Bhat');
    assert.equal(editStu.json.student.gender, 'Boy');
    assert.equal(editStu.json.student.grade, 'O (9.5 CGPA)');
    assert.equal(editStu.json.student.photo_data, samplePng);

    console.log('5b. Checking manual Add Location with Location Details & Activities...');
    const manualLoc = await api('/api/tracking/location', {
      method: 'POST',
      body: {
        student_id: createdId,
        latitude: 12.9722,
        longitude: 77.5942,
        speed: 3.4,
        location_details: 'Campus Sports Ground'
      }
    });
    assert.equal(manualLoc.status, 201);
    assert.equal(manualLoc.json.location.location_details, 'Campus Sports Ground');

    const listAct = await api('/api/activities');
    assert.equal(listAct.status, 200);
    assert(listAct.json.activities.length >= 10);

    const addAct = await api('/api/activities', {
      method: 'POST',
      body: {
        student_id: createdId,
        title: 'Inter-College Robotics Cup',
        category: 'STEM_TECH',
        venue_name: 'Engineering Auditorium',
        latitude: 12.9718,
        longitude: 77.5947,
        activity_date: '2026-12-08',
        activity_time: '15:00',
        points: 50,
        achievement: 'Finalist',
        status: 'UPCOMING'
      }
    });
    assert.equal(addAct.status, 201);
    const actId = addAct.json.activity.id;

    const patchAct = await api(`/api/activities/${actId}/status`, {
      method: 'PATCH',
      body: { status: 'COMPLETED' }
    });
    assert.equal(patchAct.status, 200);
    assert.equal(patchAct.json.activity.status, 'COMPLETED');

    const delAct = await api(`/api/activities/${actId}`, { method: 'DELETE' });
    assert.equal(delAct.status, 200);

    console.log('6. Checking GPS simulation & Safe Zone warning...');
    const startSim = await api('/api/tracking/simulation/start', { method: 'POST' });
    assert.equal(startSim.status, 200);
    assert.equal(startSim.json.simulation.running, true);

    const stepSim = await api('/api/tracking/simulation/step', { method: 'POST', body: {} });
    assert.equal(stepSim.status, 200);
    assert(stepSim.json.updatedCount >= 6);

    const outsideSim = await api('/api/tracking/simulation/outside', {
      method: 'POST',
      body: { student_id: createdId, outside: true }
    });
    assert.equal(outsideSim.status, 200);
    assert.equal(outsideSim.json.updates[0].inside_safe_zone, 0);

    const stopSim = await api('/api/tracking/simulation/stop', { method: 'POST' });
    assert.equal(stopSim.status, 200);
    assert.equal(stopSim.json.simulation.running, false);

    console.log('7. Checking Location History...');
    const histRes = await api(`/api/tracking/history?studentId=${createdId}&limit=20`);
    assert.equal(histRes.status, 200);
    assert(histRes.json.history.length >= 2);
    assert.equal(histRes.json.history[0].source, 'SIMULATION');
    assert(histRes.json.history[0].date);
    assert(histRes.json.history[0].time);

    console.log('8. Checking SOS Emergency & Resolution...');
    const sosRes = await api('/api/alerts/sos', {
      method: 'POST',
      body: { student_id: createdId }
    });
    assert.equal(sosRes.status, 201);
    assert.equal(sosRes.json.alert.alert_type, 'SOS_EMERGENCY');
    const sosId = sosRes.json.alert.id;

    const ackRes = await api(`/api/alerts/${sosId}/status`, {
      method: 'PATCH',
      body: { status: 'ACKNOWLEDGED' }
    });
    assert.equal(ackRes.status, 200);
    assert.equal(ackRes.json.alert.status, 'ACKNOWLEDGED');

    const resolveRes = await api(`/api/alerts/${sosId}/status`, {
      method: 'PATCH',
      body: { status: 'RESOLVED' }
    });
    assert.equal(resolveRes.status, 200);
    assert.equal(resolveRes.json.alert.status, 'RESOLVED');

    console.log('9. Checking Safe Zone update...');
    const zoneRes = await api('/api/safe-zones');
    assert.equal(zoneRes.status, 200);
    const zoneId = zoneRes.json.activeSafeZone.id;
    const updZone = await api(`/api/safe-zones/${zoneId}`, {
      method: 'PUT',
      body: {
        zone_name: 'Updated Campus Safe Zone',
        latitude: 12.9716,
        longitude: 77.5946,
        radius_meters: 600,
        is_active: true
      }
    });
    assert.equal(updZone.status, 200);
    assert.equal(updZone.json.safeZone.radius_meters, 600);

    console.log('10. Checking Future Hardware Integration endpoints & key protection...');
    const hwNoKey = await api('/api/hardware/gps', {
      method: 'POST',
      noCookie: true,
      body: { device_id: 'ESP32-TEST-099', latitude: 12.972, longitude: 77.595 }
    });
    assert.equal(hwNoKey.status, 401);

    const hwBadKey = await api('/api/hardware/gps', {
      method: 'POST',
      noCookie: true,
      headers: { 'x-api-key': 'wrong-key' },
      body: { device_id: 'ESP32-TEST-099', latitude: 12.972, longitude: 77.595 }
    });
    assert.equal(hwBadKey.status, 403);

    const hwGps = await api('/api/hardware/gps', {
      method: 'POST',
      noCookie: true,
      headers: { 'x-api-key': config.hardwareApiKey },
      body: { device_id: 'ESP32-TEST-099', latitude: 12.972, longitude: 77.595, satellites: 8 }
    });
    assert.equal(hwGps.status, 201);
    assert.equal(hwGps.json.location.source, 'ESP32_NEO6M');

    const hwSos = await api('/api/hardware/sos', {
      method: 'POST',
      noCookie: true,
      headers: { 'x-api-key': config.hardwareApiKey },
      body: { device_id: 'ESP32-TEST-099', latitude: 12.972, longitude: 77.595, gsm_sms_sent: true }
    });
    assert.equal(hwSos.status, 201);
    assert.equal(hwSos.json.alert.source, 'HARDWARE_SOS_BUTTON');

    console.log('11. Checking Photo slot update, Flexible Document upload, Student delete & Username/Password change...');
    const photoPatch = await api(`/api/students/${createdId}/photo`, {
      method: 'PATCH',
      body: { photo_data: samplePng }
    });
    assert.equal(photoPatch.status, 200);
    assert.equal(photoPatch.json.student.photo_data, samplePng);

    const docNotesOnly = await api('/api/documents', {
      method: 'POST',
      body: {
        student_id: createdId,
        title: 'State Science Exhibition Gold Certificate',
        doc_type: 'CERTIFICATE',
        issued_by: 'Karnataka State Education Board',
        issued_date: '2026-12-29',
        notes: 'Awarded 1st Prize with 98% distinction and special safety leadership badge.'
      }
    });
    assert.equal(docNotesOnly.status, 201);
    assert.equal(docNotesOnly.json.document.title, 'State Science Exhibition Gold Certificate');
    const createdDocId = docNotesOnly.json.document.id;

    const delDoc = await api(`/api/documents/${createdDocId}`, { method: 'DELETE' });
    assert.equal(delDoc.status, 200);

    const delStu = await api(`/api/students/${createdId}`, { method: 'DELETE' });
    assert.equal(delStu.status, 200);

    const chCreds = await api('/api/auth/change-credentials', {
      method: 'POST',
      body: {
        current_password: 'Girlsafe@2026',
        new_username: 'principal_admin',
        full_name: 'Principal Safety Admin',
        new_password: 'NewGirlsafe@2026'
      }
    });
    assert.equal(chCreds.status, 200);
    assert.equal(chCreds.json.admin.username, 'principal_admin');

    const relogin = await api('/api/auth/login', {
      method: 'POST',
      noCookie: true,
      body: { username: 'principal_admin', password: 'NewGirlsafe@2026' }
    });
    assert.equal(relogin.status, 200);
    assert.equal(relogin.json.admin.username, 'principal_admin');

    console.log('ALL 11 API & SECURITY TEST SUITES PASSED!');
  } finally {
    await new Promise((resolve) => server.close(resolve));
    db.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

runTests().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
