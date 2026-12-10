'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const retention = require('../shared/lead-store');

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.parse('2026-12-09T12:00:00.000Z');
const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'marti-retention-'));

function record(name, receivedAt, extra) {
  return Object.assign({
    receivedAt,
    lead: { name, phone: '+79991234567' }
  }, extra || {});
}

function writeLines(file, lines) {
  fs.writeFileSync(file, lines.join('\n') + '\n', 'utf8');
}

function readLines(file) {
  return fs.readFileSync(file, 'utf8').split(/\r?\n/).filter(Boolean);
}

try {
  const file = path.join(tempDir, 'leads.jsonl');
  const old = new Date(NOW - 400 * DAY).toISOString();
  const fresh = new Date(NOW - 30 * DAY).toISOString();
  const missingDate = record('БезДаты', 'not-a-date');
  const invalidJson = '{"broken":';

  writeLines(file, [
    JSON.stringify(record('СтараяЗаявка', old)),
    JSON.stringify(record('СвежаяЗаявка', fresh)),
    JSON.stringify(record('Договор', old, { retentionExempt: true, retentionBasis: 'contract' })),
    JSON.stringify(missingDate),
    invalidJson
  ]);

  const logs = [];
  const logger = {
    log: (message) => logs.push(String(message)),
    error: (message) => logs.push(String(message))
  };

  const first = retention.cleanupLeads({ dir: tempDir, now: NOW, logger });
  assert.equal(first.skipped, false);
  assert.equal(first.deleted, 1, 'one old record deleted');
  assert.equal(first.kept, 4, 'fresh, exempt, invalid date and invalid JSON kept');
  assert.equal(first.filesChanged, 1, 'one file rewritten');
  assert.equal(first.errors, 0, 'no cleanup errors');

  const afterFirst = readLines(file);
  assert.equal(afterFirst.length, 4, 'neighboring JSONL records preserved');
  assert.ok(!afterFirst.some((line) => line.includes('СтараяЗаявка')), 'old record removed');
  assert.ok(afterFirst.some((line) => line.includes('СвежаяЗаявка')), 'fresh record preserved');
  assert.ok(afterFirst.some((line) => line.includes('Договор')), 'exempt record preserved');
  assert.ok(afterFirst.some((line) => line.includes('БезДаты')), 'record without valid receivedAt preserved');
  assert.ok(afterFirst.some((line) => line === invalidJson), 'invalid JSON line preserved');
  assert.ok(!logs.some((line) => line.includes('СтараяЗаявка') || line.includes('+79991234567')), 'logs contain no deleted PII');

  const second = retention.cleanupLeads({ dir: tempDir, now: NOW, logger });
  assert.equal(second.deleted, 0, 'repeat cleanup is safe');
  assert.equal(second.filesChanged, 0, 'repeat cleanup does not rewrite');

  const lockPath = path.join(tempDir, retention.LOCK_FILE);
  fs.writeFileSync(lockPath, JSON.stringify({ pid: process.pid, token: 'test', createdAt: new Date().toISOString() }), 'utf8');
  const locked = retention.cleanupLeads({ dir: tempDir, now: NOW, logger });
  assert.equal(locked.skipped, true, 'concurrent cleanup is skipped');
  assert.equal(locked.reason, 'locked');
  fs.unlinkSync(lockPath);

  const afterLocked = retention.cleanupLeads({ dir: tempDir, now: NOW, logger });
  assert.equal(afterLocked.deleted, 0, 'cleanup works after lock release');

  const leftover = fs.readdirSync(tempDir).filter((name) => name.startsWith('.tmp-retention-'));
  assert.equal(leftover.length, 0, 'no temporary files left behind');

  console.log('retention tests: OK');
} finally {
  fs.rmSync(tempDir, { recursive: true, force: true });
}
