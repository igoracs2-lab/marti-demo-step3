'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'marti-consent-'));
process.env.MARTI_LEADS_DIR = tempDir;

const serverModule = require('../server');
const { createServer, validateLead } = serverModule;

const CONSENT_VERSION = '2026-12-09';
const CONSENT_AT = '2026-12-09T10:00:00.000Z';

function read(file) {
  return fs.readFileSync(path.join(ROOT, file), 'utf8');
}

function count(haystack, needle) {
  return (haystack.match(new RegExp(needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g')) || []).length;
}

function assertLocalHtmlLinks(file) {
  const html = read(file);
  const hrefs = Array.from(html.matchAll(/href="([^"]+)"/g), (match) => match[1]);
  for (const href of hrefs) {
    if (!href || href.startsWith('#') || href.startsWith('http:') || href.startsWith('https:') || href.startsWith('mailto:') || href.startsWith('tel:')) continue;
    if (!href.endsWith('.html')) continue;
    const target = href.split('#')[0].split('?')[0];
    assert.ok(fs.existsSync(path.join(ROOT, target)), file + ' links to missing ' + target);
  }
}

function request(port, payload) {
  return new Promise((resolve, reject) => {
    const body = JSON.stringify(payload);
    const req = http.request({
      host: '127.0.0.1',
      port,
      path: '/api/lead',
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(body)
      }
    }, (res) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => {
        let parsed = null;
        try { parsed = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch (err) {}
        resolve({ status: res.statusCode, body: parsed });
      });
    });
    req.on('error', reject);
    req.end(body);
  });
}

async function main() {
  const consent = read('consent.html');
  assert.ok(consent.includes('09.12.2026'), 'consent header date');
  assert.ok(consent.includes('2026-12-09'), 'consent technical version');
  assert.ok(!consent.includes('2026-12-08'), 'current consent must not contain old version');
  assert.ok(!consent.includes('[ДАТА'), 'no date placeholder');
  assert.ok(!consent.includes('[ПОДТВЕРДИТЬ'), 'no address placeholder');
  assert.ok(!consent.includes('[ЗАПОЛНИТЬ'), 'no retention placeholder');
  assert.ok(!consent.includes('Шаблон документа'), 'no template block');
  assert.ok(!consent.includes('ПОДТВЕРДИТЬ ЮРИДИЧЕСКИЙ АДРЕС'), 'no legal address note');
  assert.ok(consent.includes('141108, Московская обл., г. о. Щёлково, г. Щёлково, ул. Фабричная, д. 7, помещ. 1, 6'), 'full legal address');
  assert.ok(consent.includes('5038135052'), 'INN');
  assert.ok(consent.includes('1185050006019'), 'OGRN');
  assert.ok(count(consent, 'info@marti-com.ru') >= 2, 'email in operator and withdrawal sections');
  assert.ok(consent.includes('+7 (495) 999-49-02'), 'phone');
  assert.ok(consent.includes('privacy.html'), 'privacy link');
  assert.ok(!consent.includes('Telegram'), 'no old Telegram transfer claim');
  assertLocalHtmlLinks('consent.html');

  const privacy = read('privacy.html');
  assert.ok(privacy.includes('Политика конфиденциальности'), 'privacy title');
  assert.ok(privacy.includes('Настоящая политика обработки персональных данных'), 'privacy body');
  assert.ok(privacy.includes('Использование виджета Яндекс Карт'), 'privacy Yandex section');
  assert.ok(privacy.includes('Использование Google Fonts'), 'privacy Google Fonts section');
  assert.ok(privacy.includes('5038135052'), 'privacy INN');
  assert.ok(privacy.includes('1185050006019'), 'privacy OGRN');
  assert.ok(privacy.includes('141108, Московская обл., г. о. Щёлково, г. Щёлково, ул. Фабричная, д. 7, помещ. 1, 6'), 'privacy legal address');
  assert.ok(privacy.includes('+7 (495) 999-49-02'), 'privacy phone');
  assert.ok(privacy.includes('info@marti-com.ru'), 'privacy email');
  assert.ok(privacy.includes('consent.html'), 'privacy links to consent');
  assertLocalHtmlLinks('privacy.html');

  const archive = read('legal/archive/consent-2026-12-08.html');
  assert.ok(archive.includes('2026-12-08'), 'archive keeps old version');

  const script = read('script.js');
  assert.ok(script.includes("var CONSENT_VERSION = '2026-12-09';"), 'script consent version');
  assert.ok(count(script, 'consentGiven: true') >= 2, 'both form payloads send consentGiven');

  const index = read('index.html');
  assert.equal(count(index, 'data-consent'), 3, 'three consent checkboxes');
  assert.equal(count(index, 'name="consent"'), 3, 'three consent checkbox names');
  assert.equal(count(index, 'ConsentInput'), 3, 'three unique consent ids');
  assert.ok(!/type="checkbox"[^>]*\bchecked\b/.test(index), 'consent checkbox is not checked by default');
  assert.ok(index.includes('"postalCode": "141108"'), 'JSON-LD postal code');
  assert.ok(!index.includes('"postalCode": "141109"'), 'old JSON-LD postal code removed');
  assert.ok(index.includes('href="privacy.html"'), 'form/footer privacy links');
  assertLocalHtmlLinks('index.html');

  const valid = {
    form: 'lead',
    title: 'Заказать замер',
    name: 'Тест',
    phone: '+7 (999) 123-45-67',
    comment: 'тестовая заявка',
    details: 'тестовая заявка',
    consentGiven: true,
    consentVersion: CONSENT_VERSION,
    consentAt: CONSENT_AT,
    receivedAt: '2000-01-01T00:00:00.000Z'
  };

  const direct = validateLead(valid);
  assert.equal(direct.ok, true, 'valid consent payload');
  assert.equal(direct.lead.consentGiven, true);
  assert.equal(direct.lead.consentVersion, CONSENT_VERSION);
  assert.equal(direct.lead.consentAt, CONSENT_AT);

  const missingConsent = validateLead(Object.assign({}, valid, { consentGiven: false }));
  assert.equal(missingConsent.ok, false, 'missing consent rejected');
  assert.ok(missingConsent.errors.includes('consentGiven'));

  const stringConsent = validateLead(Object.assign({}, valid, { consentGiven: 'true' }));
  assert.equal(stringConsent.ok, false, 'string consent rejected');
  assert.ok(stringConsent.errors.includes('consentGiven'));

  const badVersion = validateLead(Object.assign({}, valid, { consentVersion: '2026-12-08' }));
  assert.equal(badVersion.ok, false, 'old version rejected');
  assert.ok(badVersion.errors.includes('consentVersion'));

  const badDate = validateLead(Object.assign({}, valid, { consentAt: '09.12.2026' }));
  assert.equal(badDate.ok, false, 'non-ISO consent date rejected');
  assert.ok(badDate.errors.includes('consentAt'));

  const server = createServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;

  try {
    const withoutConsent = await request(port, Object.assign({}, valid, { consentGiven: false }));
    assert.equal(withoutConsent.status, 400, 'HTTP rejects missing consent');
    assert.ok(withoutConsent.body.fields.includes('consentGiven'));

    const withOldVersion = await request(port, Object.assign({}, valid, { consentVersion: '2026-12-08' }));
    assert.equal(withOldVersion.status, 400, 'HTTP rejects unsupported version');

    const accepted = await request(port, valid);
    assert.equal(accepted.status, 503, 'safe Yandex Forms stub returns 503 after local persistence');

    const files = fs.readdirSync(tempDir).filter((name) => name.endsWith('.jsonl'));
    assert.equal(files.length, 1, 'one accepted lead journal file');
    const lines = fs.readFileSync(path.join(tempDir, files[0]), 'utf8').trim().split('\n');
    assert.equal(lines.length, 1, 'only accepted lead is stored');
    const saved = JSON.parse(lines[0]);
    assert.ok(saved.receivedAt, 'server receivedAt saved');
    assert.notEqual(saved.receivedAt, valid.receivedAt, 'client receivedAt is ignored');
    assert.ok(Date.parse(saved.receivedAt) > Date.parse('2026-01-01T00:00:00.000Z'), 'server receivedAt is current');
    assert.equal(saved.lead.consentGiven, true, 'consentGiven saved');
    assert.equal(saved.lead.consentVersion, CONSENT_VERSION, 'consentVersion saved');
    assert.equal(saved.lead.consentAt, CONSENT_AT, 'consentAt saved');
    assert.equal(saved.lead.phone, '+79991234567', 'normalized phone saved');
  } finally {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(tempDir, { recursive: true, force: true });
  }

  console.log('consent tests: OK');
}

main().catch((err) => {
  try { fs.rmSync(tempDir, { recursive: true, force: true }); } catch (ignore) {}
  console.error(err);
  process.exit(1);
});
