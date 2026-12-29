const fs = require('node:fs');
const path = require('node:path');
const express = require('express');
const { requireAuth } = require('../middleware/auth');
const { cleanString, parsePositiveInt } = require('../middleware/validate');
const { formatLocalTimestamp } = require('../db/database');
const config = require('../config/config');

const DOCS_DIR = path.join(config.rootDir, 'storage', 'student_documents');
const ALLOWED_DOC_TYPES = ['CERTIFICATE', 'ID_CARD', 'MEDICAL', 'PERMISSION_SLIP', 'PARENT_ID', 'OTHER'];
const MIME_EXT_MAP = {
  'application/pdf': '.pdf',
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'image/svg+xml': '.svg',
  'text/plain': '.txt',
  'text/csv': '.csv',
  'application/msword': '.doc',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': '.docx',
  'application/vnd.ms-excel': '.xls',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': '.xlsx',
  'application/vnd.ms-powerpoint': '.ppt',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': '.pptx',
  'application/octet-stream': '.bin'
};

function ensureDocsDir() {
  fs.mkdirSync(DOCS_DIR, { recursive: true });
}

function sanitizeFileName(name) {
  const base = path.basename(String(name || 'document')).replace(/[^A-Za-z0-9._-]/g, '_');
  return base.slice(0, 80) || 'document';
}

module.exports = function createDocumentRoutes(db) {
  const router = express.Router();
  router.use(requireAuth(db));
  ensureDocsDir();

  router.get('/', (req, res) => {
    const studentId = req.query.studentId ? parsePositiveInt(req.query.studentId) : null;
    const docType = typeof req.query.docType === 'string' ? req.query.docType.trim().toUpperCase() : '';

    const conditions = [];
    const params = [];
    if (studentId) {
      conditions.push('d.student_id = ?');
      params.push(studentId);
    }
    if (ALLOWED_DOC_TYPES.includes(docType)) {
      conditions.push('d.doc_type = ?');
      params.push(docType);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const documents = db
      .prepare(
        `SELECT d.*, s.student_name, s.student_code, s.class_name, s.institution_name
         FROM Documents d
         JOIN Students s ON d.student_id = s.id
         ${whereClause}
         ORDER BY d.id DESC`
      )
      .all(...params)
      .map((r) => ({ ...r }));

    return res.json({
      success: true,
      storageFolder: 'storage/student_documents',
      documents
    });
  });

  router.post('/', (req, res) => {
    const studentId = parsePositiveInt(req.body?.student_id);
    if (!studentId) {
      return res.status(400).json({ success: false, error: 'Valid student_id is required.' });
    }

    const student = db
      .prepare('SELECT id, student_code, student_name FROM Students WHERE id = ?')
      .get(studentId);
    if (!student) {
      return res.status(404).json({ success: false, error: 'Student not found.' });
    }

    const title = cleanString(req.body?.title);
    const docType = cleanString(req.body?.doc_type || 'CERTIFICATE').toUpperCase();
    const issuedBy = cleanString(req.body?.issued_by);
    const issuedDate = cleanString(req.body?.issued_date);
    const notes = cleanString(req.body?.notes).slice(0, 2000);
    const rawFileName = cleanString(req.body?.file_name) || 'certificate';
    const fileDataUrl = typeof req.body?.file_data === 'string' ? req.body.file_data.trim() : '';

    if (title.length < 2 || title.length > 250) {
      return res.status(400).json({ success: false, error: 'Document title must be 2 to 250 characters.' });
    }
    if (!ALLOWED_DOC_TYPES.includes(docType)) {
      return res.status(400).json({ success: false, error: 'Invalid document type.' });
    }
    if (issuedDate && !/^\d{4}-\d{2}-\d{2}$/.test(issuedDate)) {
      return res.status(400).json({ success: false, error: 'Issued date must be YYYY-MM-DD.' });
    }

    let mimeType = 'text/plain';
    let ext = '.txt';
    let buffer = null;

    if (fileDataUrl) {
      const match = /^data:([^;]+);base64,([A-Za-z0-9+/=]+)$/.exec(fileDataUrl);
      if (!match) {
        return res.status(400).json({
          success: false,
          error: 'Invalid uploaded file encoding.'
        });
      }
      mimeType = match[1].toLowerCase();
      const rawExt = path.extname(rawFileName).toLowerCase();
      ext = MIME_EXT_MAP[mimeType] || (/^\.[a-z0-9]{1,8}$/i.test(rawExt) ? rawExt : '.bin');
      buffer = Buffer.from(match[2], 'base64');
      if (buffer.length === 0 || buffer.length > 10 * 1024 * 1024) {
        return res.status(400).json({
          success: false,
          error: 'File size must be between 1 byte and 10 MB.'
        });
      }
    } else {
      const recordText =
        `GIRLSAFE STUDENT DOCUMENT RECORD\n` +
        `================================\n` +
        `Title: ${title}\n` +
        `Type: ${docType}\n` +
        `Student: ${student.student_name} (${student.student_code})\n` +
        `Issued By: ${issuedBy || 'School / College'}\n` +
        `Issued Date: ${issuedDate || formatLocalTimestamp().split(' ')[0]}\n` +
        (notes ? `Details / Notes:\n${notes}\n` : '');
      buffer = Buffer.from(recordText, 'utf8');
    }

    ensureDocsDir();
    const safeName = sanitizeFileName(rawFileName).replace(/\.[^.]+$/, '') + ext;
    const diskFileName = `${student.student_code}_${Date.now()}_${safeName}`;
    const fullPath = path.join(DOCS_DIR, diskFileName);
    fs.writeFileSync(fullPath, buffer);

    const now = formatLocalTimestamp();
    const result = db
      .prepare(
        `INSERT INTO Documents (student_id, title, doc_type, file_name, stored_file_path, mime_type, file_size, issued_by, issued_date, notes, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        studentId,
        title,
        docType,
        safeName,
        diskFileName,
        mimeType,
        buffer.length,
        issuedBy,
        issuedDate || now.split(' ')[0],
        notes,
        now
      );

    const created = db
      .prepare(
        `SELECT d.*, s.student_name, s.student_code, s.class_name, s.institution_name
         FROM Documents d JOIN Students s ON d.student_id = s.id
         WHERE d.id = ?`
      )
      .get(Number(result.lastInsertRowid));

    return res.status(201).json({
      success: true,
      document: { ...created }
    });
  });

  router.get('/:id/download', (req, res) => {
    const id = parsePositiveInt(req.params.id);
    if (!id) {
      return res.status(400).json({ success: false, error: 'Invalid document ID.' });
    }

    const doc = db.prepare('SELECT * FROM Documents WHERE id = ?').get(id);
    if (!doc) {
      return res.status(404).json({ success: false, error: 'Document not found.' });
    }

    const resolvedPath = path.resolve(DOCS_DIR, path.basename(doc.stored_file_path));
    if (!resolvedPath.startsWith(path.resolve(DOCS_DIR)) || !fs.existsSync(resolvedPath)) {
      return res.status(404).json({ success: false, error: 'Stored file not found on disk.' });
    }

    res.setHeader('Content-Type', doc.mime_type || 'application/octet-stream');
    res.setHeader(
      'Content-Disposition',
      `inline; filename="${sanitizeFileName(doc.file_name)}"`
    );
    return res.sendFile(resolvedPath);
  });

  router.delete('/:id', (req, res) => {
    const id = parsePositiveInt(req.params.id);
    if (!id) {
      return res.status(400).json({ success: false, error: 'Invalid document ID.' });
    }

    const doc = db.prepare('SELECT * FROM Documents WHERE id = ?').get(id);
    if (!doc) {
      return res.status(404).json({ success: false, error: 'Document not found.' });
    }

    const resolvedPath = path.resolve(DOCS_DIR, path.basename(doc.stored_file_path));
    if (resolvedPath.startsWith(path.resolve(DOCS_DIR)) && fs.existsSync(resolvedPath)) {
      fs.unlinkSync(resolvedPath);
    }

    db.prepare('DELETE FROM Documents WHERE id = ?').run(id);
    return res.json({ success: true, deletedId: id, deletedTitle: doc.title });
  });

  return router;
};
