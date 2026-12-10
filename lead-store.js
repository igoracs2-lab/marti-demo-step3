'use strict';

const fs = require('fs');
const path = require('path');

const RETENTION_MS = 365 * 24 * 60 * 60 * 1000;
const LOCK_STALE_MS = 10 * 60 * 1000;
const LOCK_FILE = '.retention.lock';

function dayFileName(date) {
  return date.toISOString().slice(0, 10) + '.jsonl';
}

function persistLead(record, leadsDir) {
  fs.mkdirSync(leadsDir, { recursive: true });
  const file = path.join(leadsDir, dayFileName(new Date(record.receivedAt)));
  fs.appendFileSync(file, JSON.stringify(record) + '\n', 'utf8');
  return file;
}

function isRetentionExempt(record) {
  return Boolean(
    record &&
    record.retentionExempt === true &&
    typeof record.retentionBasis === 'string' &&
    record.retentionBasis.trim().length > 0
  );
}

function recordReceivedAt(record) {
  if (!record || typeof record !== 'object') return null;
  const ms = Date.parse(String(record.receivedAt || ''));
  return Number.isNaN(ms) ? null : ms;
}

function acquireLock(lockPath) {
  const token = String(process.pid) + '-' + Date.now() + '-' + Math.random().toString(16).slice(2);
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const fd = fs.openSync(lockPath, 'wx');
      try {
        fs.writeFileSync(fd, JSON.stringify({ pid: process.pid, token, createdAt: new Date().toISOString() }));
      } finally {
        fs.closeSync(fd);
      }
      return { acquired: true, path: lockPath, token };
    } catch (err) {
      if (err.code !== 'EEXIST') throw err;
      try {
        const stat = fs.statSync(lockPath);
        if (Date.now() - stat.mtimeMs > LOCK_STALE_MS) {
          fs.unlinkSync(lockPath);
          continue;
        }
      } catch (statErr) {
        if (statErr.code === 'ENOENT') continue;
        throw statErr;
      }
      return { acquired: false, reason: 'locked' };
    }
  }
  return { acquired: false, reason: 'locked' };
}

function releaseLock(lock) {
  if (!lock || !lock.acquired) return;
  try {
    const raw = fs.readFileSync(lock.path, 'utf8');
    const data = JSON.parse(raw);
    if (data && data.token === lock.token) fs.unlinkSync(lock.path);
  } catch (err) {
    if (err.code !== 'ENOENT') {
      try { console.error('[lead-retention] failed to release lock:', err.code || err.message); } catch (ignore) {}
    }
  }
}

function atomicWrite(filePath, content) {
  const dir = path.dirname(filePath);
  const tmp = path.join(dir, '.tmp-retention-' + process.pid + '-' + Date.now() + '-' + Math.random().toString(16).slice(2));
  try {
    fs.writeFileSync(tmp, content, 'utf8');
    fs.renameSync(tmp, filePath);
  } catch (err) {
    try { if (fs.existsSync(tmp)) fs.unlinkSync(tmp); } catch (ignore) {}
    throw err;
  }
}

function cleanupLeads(options) {
  const opts = options || {};
  const dir = opts.dir;
  if (!dir) throw new Error('LEADS_DIR_REQUIRED');
  const now = Number.isFinite(opts.now) ? opts.now : Date.now();
  const retentionMs = Number.isFinite(opts.retentionMs) ? opts.retentionMs : RETENTION_MS;
  const logger = opts.logger || console;
  const lockPath = opts.lockPath || path.join(dir, LOCK_FILE);
  const cutoff = now - retentionMs;

  fs.mkdirSync(dir, { recursive: true });
  const lock = acquireLock(lockPath);
  if (!lock.acquired) {
    try { logger.log('[lead-retention] skipped: cleanup already running'); } catch (ignore) {}
    return { skipped: true, reason: lock.reason, scanned: 0, deleted: 0, kept: 0, filesChanged: 0, errors: 0 };
  }

  const summary = { skipped: false, scanned: 0, deleted: 0, kept: 0, filesChanged: 0, errors: 0 };

  try {
    const entries = fs.readdirSync(dir, { withFileTypes: true })
      .filter((entry) => entry.isFile() && entry.name.endsWith('.jsonl'))
      .sort((a, b) => a.name.localeCompare(b.name));

    for (const entry of entries) {
      const filePath = path.join(dir, entry.name);
      try {
        const original = fs.readFileSync(filePath, 'utf8');
        const eol = original.includes('\r\n') ? '\r\n' : '\n';
        const lines = original.split(/\r?\n/);
        const keptLines = [];
        let fileDeleted = 0;

        for (const line of lines) {
          if (!line.trim()) {
            keptLines.push(line);
            continue;
          }

          let record;
          try {
            record = JSON.parse(line);
          } catch (err) {
            keptLines.push(line);
            summary.scanned += 1;
            summary.kept += 1;
            continue;
          }

          summary.scanned += 1;
          if (isRetentionExempt(record)) {
            keptLines.push(line);
            summary.kept += 1;
            continue;
          }

          const receivedAt = recordReceivedAt(record);
          if (receivedAt === null || receivedAt >= cutoff) {
            keptLines.push(line);
            summary.kept += 1;
            continue;
          }

          fileDeleted += 1;
          summary.deleted += 1;
        }

        if (fileDeleted > 0) {
          atomicWrite(filePath, keptLines.join(eol));
          summary.filesChanged += 1;
          logger.log('[lead-retention] cleaned ' + entry.name + ': deleted=' + fileDeleted);
        }
      } catch (err) {
        summary.errors += 1;
        logger.error('[lead-retention] error while processing ' + entry.name + ': ' + (err.code || 'ERROR'));
      }
    }

    logger.log(
      '[lead-retention] scanned=' + summary.scanned +
      ' deleted=' + summary.deleted +
      ' kept=' + summary.kept +
      ' filesChanged=' + summary.filesChanged +
      ' errors=' + summary.errors
    );
    return summary;
  } finally {
    releaseLock(lock);
  }
}

module.exports = {
  RETENTION_MS,
  LOCK_STALE_MS,
  LOCK_FILE,
  persistLead,
  cleanupLeads,
  isRetentionExempt,
  recordReceivedAt
};
