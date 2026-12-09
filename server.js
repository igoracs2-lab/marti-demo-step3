'use strict';

/*
 * Минимальный сервер без внешних зависимостей.
 *  - раздаёт статику сайта;
 *  - принимает заявки на POST /api/lead;
 *  - валидирует данные;
 *  - сохраняет заявку в локальный журнал (var/leads/*.jsonl), чтобы не потерять её;
 *  - передаёт заявку в отдельный модуль интеграции integrations/yandex-forms.js.
 * Секреты (токены) здесь не хранятся и во фронтенд не отдаются.
 */

const http = require('http');
const fs = require('fs');
const path = require('path');
const { URL } = require('url');

const yandexForms = require('./integrations/yandex-forms');
const phoneValidator = require('./shared/phone');
const leadStore = require('./shared/lead-store');

const ROOT = __dirname;
const PORT = Number(process.env.PORT) || 3000;
const MAX_BODY_BYTES = 32 * 1024;
const LEADS_DIR = process.env.MARTI_LEADS_DIR
  ? path.resolve(process.env.MARTI_LEADS_DIR)
  : path.join(ROOT, 'var', 'leads');
const RETENTION_INTERVAL_MS = 24 * 60 * 60 * 1000;
const SUPPORTED_CONSENT_VERSIONS = new Set(['2026-12-09']);
const CONSENT_AT_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.eot': 'application/vnd.ms-fontobject',
  '.map': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8'
};

const DENY_PREFIXES = ['.git', 'var', 'integrations', 'node_modules'];
const DENY_FILES = new Set([
  'server.js',
  'package.json',
  'package-lock.json',
  'readme.md',
  '.gitignore',
  '.env',
  '.env.local'
]);

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store'
  });
  res.end(body);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new Error('PAYLOAD_TOO_LARGE'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'));
      } catch (err) {
        reject(new Error('INVALID_JSON'));
      }
    });
    req.on('error', reject);
  });
}

function validateLead(input) {
  if (!input || typeof input !== 'object') {
    return { ok: false, errors: ['body'] };
  }

  const errors = [];

  const form = String(input.form || '');
  if (form !== 'calculator' && form !== 'lead') errors.push('form');

  const name = String(input.name || '').trim();
  if (name.length < 1 || name.length > 100) errors.push('name');

  const phoneResult = phoneValidator.checkRuPhone(input.phone);
  if (!phoneResult.valid) errors.push('phone');

  const consentGiven = input.consentGiven === true;
  if (!consentGiven) errors.push('consentGiven');

  const consentVersion = String(input.consentVersion || '').trim();
  if (!SUPPORTED_CONSENT_VERSIONS.has(consentVersion)) errors.push('consentVersion');

  const consentAtRaw = String(input.consentAt || '');
  const consentAtMs = Date.parse(consentAtRaw);
  if (!CONSENT_AT_RE.test(consentAtRaw) || Number.isNaN(consentAtMs)) errors.push('consentAt');

  return {
    ok: errors.length === 0,
    errors,
    lead: {
      form,
      name,
      phone: phoneResult.normalized || '',
      title: String(input.title || '').slice(0, 200),
      comment: String(input.comment || '').slice(0, 2000),
      details: String(input.details || '').slice(0, 5000),
      consentGiven,
      consentVersion,
      consentAt: Number.isNaN(consentAtMs) ? null : new Date(consentAtMs).toISOString()
    }
  };
}

function persistLead(record) {
  return leadStore.persistLead(record, LEADS_DIR);
}

async function handleLead(req, res) {
  let input;
  try {
    input = await readJsonBody(req);
  } catch (err) {
    if (err.message === 'PAYLOAD_TOO_LARGE') {
      return sendJson(res, 413, { ok: false, error: 'Заявка слишком большая.' });
    }
    return sendJson(res, 400, { ok: false, error: 'Некорректный формат заявки.' });
  }

  const result = validateLead(input);
  if (!result.ok) {
    return sendJson(res, 400, { ok: false, error: 'Проверьте корректность полей заявки.', fields: result.errors });
  }

  try {
    persistLead({ receivedAt: new Date().toISOString(), lead: result.lead });
  } catch (err) {
    return sendJson(res, 500, { ok: false, error: 'Не удалось сохранить заявку. Пожалуйста, позвоните нам.' });
  }

  try {
    await yandexForms.submitLead(result.lead);
    return sendJson(res, 200, { ok: true });
  } catch (err) {
    if (err && typeof err.code === 'string' && err.code.indexOf('YANDEX_FORMS_') === 0) {
      return sendJson(res, 503, { ok: false, error: 'Приём заявок временно недоступен. Пожалуйста, позвоните нам или попробуйте позже.' });
    }
    return sendJson(res, 502, { ok: false, error: 'Не удалось передать заявку. Пожалуйста, позвоните нам или попробуйте позже.' });
  }
}

function serveStatic(req, res, pathname) {
  let rel;
  try {
    rel = decodeURIComponent(pathname);
  } catch (err) {
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('Bad request');
  }

  rel = rel.replace(/^\/+/, '');
  if (rel === '') rel = 'index.html';

  const relForCheck = rel.split(path.sep).join('/').toLowerCase();
  const top = relForCheck.split('/')[0];
  const base = path.basename(relForCheck);
  if (DENY_PREFIXES.indexOf(top) >= 0 || DENY_FILES.has(base)) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('Not found');
  }

  const filePath = path.resolve(ROOT, rel);
  if (filePath !== ROOT && filePath.indexOf(ROOT + path.sep) !== 0) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('Forbidden');
  }

  fs.stat(filePath, (err, stat) => {
    if (err || !stat.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Not found');
    }
    const type = MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream';
    res.writeHead(200, { 'Content-Type': type, 'Content-Length': stat.size });
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(filePath).pipe(res);
  });
}

function createServer() {
  return http.createServer((req, res) => {
    let parsed;
    try {
      parsed = new URL(req.url, 'http://localhost');
    } catch (err) {
      res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Bad request');
    }

    if (parsed.pathname === '/api/lead') {
      if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: 'Метод не поддерживается.' });
      return handleLead(req, res);
    }

    if (req.method === 'GET' || req.method === 'HEAD') {
      return serveStatic(req, res, parsed.pathname);
    }

    return sendJson(res, 405, { ok: false, error: 'Метод не поддерживается.' });
  });
}

function runRetentionCleanup() {
  try {
    return leadStore.cleanupLeads({ dir: LEADS_DIR, logger: console });
  } catch (err) {
    console.error('[lead-retention] cleanup failed: ' + (err.code || 'ERROR'));
    return null;
  }
}

let retentionTimer = null;

function startRetentionCleanup() {
  if (retentionTimer) return retentionTimer;
  runRetentionCleanup();
  retentionTimer = setInterval(runRetentionCleanup, RETENTION_INTERVAL_MS);
  if (retentionTimer.unref) retentionTimer.unref();
  return retentionTimer;
}

const server = createServer();

if (require.main === module) {
  server.listen(PORT, () => {
    console.log('MARTI server: http://localhost:' + PORT);
    console.log('Yandex Forms configured: ' + (yandexForms.isConfigured() ? 'yes' : 'no (stub mode)'));
    startRetentionCleanup();
  });
}

module.exports = {
  createServer,
  server,
  validateLead,
  persistLead,
  runRetentionCleanup,
  startRetentionCleanup,
  LEADS_DIR,
  RETENTION_INTERVAL_MS,
  SUPPORTED_CONSENT_VERSIONS
};
