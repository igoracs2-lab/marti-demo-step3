'use strict';

const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function findBrowser() {
  const candidates = [
    process.env.CHROME_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
  ].filter(Boolean);
  return candidates.find((candidate) => fs.existsSync(candidate)) || null;
}

async function waitForDebugPort(file, timeoutMs) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (fs.existsSync(file)) {
      const firstLine = fs.readFileSync(file, 'utf8').split(/\r?\n/)[0];
      const port = Number(firstLine);
      if (port > 0) return port;
    }
    await sleep(100);
  }
  throw new Error('Timed out waiting for ' + file);
}

async function waitForJsonList(port, timeoutMs) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const response = await fetch('http://127.0.0.1:' + port + '/json/list');
      if (response.ok) {
        const list = await response.json();
        const page = list.find((item) => item.type === 'page' && item.webSocketDebuggerUrl);
        if (page) return page;
      }
    } catch (err) {}
    await sleep(100);
  }
  throw new Error('Timed out waiting for Chrome page target');
}

function connect(wsUrl) {
  const ws = new WebSocket(wsUrl);
  let nextId = 1;
  const pending = new Map();
  const listeners = new Map();

  const ready = new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve);
    ws.addEventListener('error', reject);
  });

  ws.addEventListener('message', (event) => {
    const text = typeof event.data === 'string'
      ? event.data
      : Buffer.from(event.data).toString('utf8');
    const message = JSON.parse(text);
    if (message.id && pending.has(message.id)) {
      const entry = pending.get(message.id);
      pending.delete(message.id);
      if (message.error) entry.reject(new Error(message.error.message || 'CDP error'));
      else entry.resolve(message.result);
      return;
    }
    if (message.method) {
      const handlers = listeners.get(message.method) || [];
      handlers.slice().forEach((handler) => handler(message.params));
    }
  });

  return {
    ready,
    send(method, params) {
      const id = nextId++;
      return new Promise((resolve, reject) => {
        pending.set(id, { resolve, reject });
        ws.send(JSON.stringify({ id, method, params: params || {} }));
      });
    },
    on(method, handler) {
      const handlers = listeners.get(method) || [];
      handlers.push(handler);
      listeners.set(method, handlers);
      return () => {
        listeners.set(method, handlers.filter((item) => item !== handler));
      };
    },
    waitFor(method, timeoutMs) {
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          off();
          reject(new Error('Timed out waiting for ' + method));
        }, timeoutMs || 10000);
        const off = this.on(method, (params) => {
          clearTimeout(timer);
          off();
          resolve(params);
        });
      });
    },
    close() {
      try { ws.close(); } catch (err) {}
    }
  };
}

async function main() {
  if (typeof WebSocket === 'undefined') {
    console.log('headless tests: SKIP (WebSocket is unavailable in this Node.js version)');
    return;
  }

  const browserPath = findBrowser();
  if (!browserPath) {
    console.log('headless tests: SKIP (Chrome/Edge not found)');
    return;
  }

  const leadsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'marti-headless-leads-'));
  const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'marti-headless-profile-'));
  process.env.MARTI_LEADS_DIR = leadsDir;

  const { createServer } = require('../server');
  const server = createServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const baseUrl = 'http://127.0.0.1:' + server.address().port;

  let chrome = null;
  let chromeError = '';
  let client = null;

  try {
    chrome = spawn(browserPath, [
      '--headless=new',
      '--no-sandbox',
      '--disable-gpu',
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-extensions',
      '--disable-background-networking',
      '--disable-sync',
      '--metrics-recording-only',
      '--user-data-dir=' + profileDir,
      '--remote-debugging-port=0',
      'about:blank'
    ], { stdio: ['ignore', 'ignore', 'pipe'] });
    chrome.stderr.on('data', (chunk) => { chromeError += chunk.toString(); });

    const port = await waitForDebugPort(path.join(profileDir, 'DevToolsActivePort'), 15000);
    const target = await waitForJsonList(port, 15000);
    client = connect(target.webSocketDebuggerUrl);
    await client.ready;

    const runtimeErrors = [];
    const consoleErrors = [];
    client.on('Runtime.exceptionThrown', (params) => runtimeErrors.push(params));
    client.on('Runtime.consoleAPICalled', (params) => {
      if (params && params.type === 'error') consoleErrors.push(params);
    });

    await client.send('Page.enable');
    await client.send('Runtime.enable');
    await client.send('Page.addScriptToEvaluateOnNewDocument', {
      source: `
        (() => {
          window.__leadCalls = [];
          window.__pageErrors = [];
          window.addEventListener('error', (event) => {
            window.__pageErrors.push('error: ' + (event.message || 'unknown'));
          });
          window.addEventListener('unhandledrejection', (event) => {
            window.__pageErrors.push('unhandledrejection: ' + String(event.reason));
          });
          const nativeFetch = window.fetch.bind(window);
          window.fetch = function (input, init) {
            const url = typeof input === 'string' ? input : (input && input.url) || '';
            if (url.indexOf('/api/lead') !== -1) {
              let body = null;
              try { body = init && init.body ? JSON.parse(init.body) : null; } catch (err) {}
              window.__leadCalls.push(body);
              return Promise.resolve(new Response(JSON.stringify({ ok: true }), {
                status: 200,
                headers: { 'Content-Type': 'application/json' }
              }));
            }
            return nativeFetch(input, init);
          };
          window.__test = {
            fill(form, name, phone, comment) {
              const nameInput = form.querySelector('input[name="name"]');
              const phoneInput = form.querySelector('input[data-phone]');
              const commentInput = form.querySelector('input[name="comment"], textarea[name="comment"]');
              nameInput.value = name;
              nameInput.dispatchEvent(new Event('input', { bubbles: true }));
              phoneInput.value = phone;
              phoneInput.dispatchEvent(new Event('input', { bubbles: true }));
              if (commentInput) {
                commentInput.value = comment || '';
                commentInput.dispatchEvent(new Event('input', { bubbles: true }));
              }
            },
            consent(form, checked) {
              const input = form.querySelector('[data-consent]');
              input.checked = checked;
              input.dispatchEvent(new Event('change', { bubbles: true }));
            },
            submit(form) {
              form.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
            },
            submitButton(form) {
              return form.querySelector('button[type="submit"]');
            }
          };
        })();
      `
    });

    async function evaluate(expression) {
      const result = await client.send('Runtime.evaluate', {
        expression,
        awaitPromise: true,
        returnByValue: true
      });
      if (result.exceptionDetails) {
        throw new Error(result.exceptionDetails.text || 'Runtime.evaluate failed');
      }
      return result.result.value;
    }

    async function navigate(pathname) {
      runtimeErrors.length = 0;
      consoleErrors.length = 0;
      const loaded = client.waitFor('Page.loadEventFired', 15000);
      await client.send('Page.navigate', { url: baseUrl + pathname });
      await loaded;
      await sleep(1200);
      const pageErrors = await evaluate('window.__pageErrors || []');
      assert.deepEqual(pageErrors, [], 'no window errors on ' + pathname);
      assert.deepEqual(runtimeErrors, [], 'no runtime exceptions on ' + pathname);
      assert.deepEqual(consoleErrors, [], 'no console errors on ' + pathname);
    }

    await client.send('Emulation.setDeviceMetricsOverride', {
      width: 1440,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false
    });

    await navigate('/index.html');

    const initial = await evaluate(`(() => {
      return {
        title: document.title,
        consents: Array.from(document.querySelectorAll('[data-consent]')).map((input) => ({
          id: input.id,
          checked: input.checked,
          disabled: input.closest('form').querySelector('button[type="submit"]').disabled
        })),
        privacyLinks: document.querySelectorAll('a[href="privacy.html"]').length,
        oldPrivacyTriggers: document.querySelectorAll('[data-modal="privacy"]').length,
        materialPrices: Array.from(document.querySelectorAll('[data-material-price]')).map((el) => ({
          id: el.getAttribute('data-material-price'),
          text: el.textContent.replace(/[\s\u00a0\u202f]+/g, ' ').trim()
        }))
      };
    })()`);
    assert.equal(initial.consents.length, 3, 'three checkboxes in page');
    assert.ok(initial.consents.every((item) => item.checked === false), 'checkboxes start unchecked');
    assert.ok(initial.consents.every((item) => item.disabled === true), 'submit buttons start disabled');
    assert.ok(initial.privacyLinks >= 4, 'privacy page linked from forms/footer');
    assert.equal(initial.oldPrivacyTriggers, 0, 'old modal-only privacy triggers removed');

    const expectedPrices = {
      'msd-classic': ['1 400 ₽', '1 400 ₽/м²'],
      premium: ['1 600 ₽', '1 600 ₽/м²'],
      descor: ['2 050 ₽', '2 050 ₽/м²'],
      clipso: ['2 900 ₽', '2 900 ₽/м²']
    };
    for (const [id, expected] of Object.entries(expectedPrices)) {
      const actual = initial.materialPrices
        .filter((item) => item.id === id)
        .map((item) => item.text)
        .sort();
      assert.deepEqual(actual, expected.slice().sort(), id + ' prices in card and table');
    }

    async function calculatorFinal(area) {
      await evaluate(`(() => {
        const material = document.querySelector('input[name="material"][value="descor"]');
        material.checked = true;
        material.dispatchEvent(new Event('change', { bubbles: true }));
        const input = document.querySelector('#calcArea');
        input.value = ${area};
        input.dispatchEvent(new Event('input', { bubbles: true }));
      })()`);
      await sleep(450);
      return evaluate(`document.querySelector('#calcPrice').textContent.replace(/[\\s\\u00a0\\u202f]+/g, ' ').trim()`);
    }

    const descorTotals = {};
    for (const area of [5, 18, 35, 100]) {
      descorTotals[area] = await calculatorFinal(area);
    }
    assert.deepEqual(descorTotals, {
      5: '15 300 ₽',
      18: '36 900 ₽',
      35: '46 125 ₽',
      100: '131 786 ₽'
    }, 'Descor calculator totals at 5/18/35/100 m2');

    await evaluate(`(() => {
      const material = document.querySelector('input[name="material"][value="msd-classic"]');
      material.checked = true;
      material.dispatchEvent(new Event('change', { bubbles: true }));
      const input = document.querySelector('#calcArea');
      input.value = 18;
      input.dispatchEvent(new Event('input', { bubbles: true }));
    })()`);
    await sleep(450);

    const calcStep = await evaluate(`(() => {
      const next = document.querySelector('[data-wizard-next]');
      for (let i = 0; i < 6; i += 1) next.click();
      const form = document.querySelector('#calcForm');
      return {
        step: document.querySelector('.wizard__step.is-active').dataset.step,
        submitHidden: form.querySelector('button[type="submit"]').hidden
      };
    })()`);
    assert.equal(calcStep.step, '7', 'calculator reached final step');
    assert.equal(calcStep.submitHidden, false, 'calculator submit visible');

    async function testForm(selector, openModal, formType) {
      if (openModal) {
        await evaluate(`document.querySelector('[data-modal="lead"]').click()`);
        await sleep(80);
      }
      const before = await evaluate('window.__leadCalls.length');
      await evaluate(`window.__test.fill(document.querySelector(${JSON.stringify(selector)}), 'Тест', '+7 (999) 123-45-67', 'тестовая заявка')`);
      await evaluate(`window.__test.consent(document.querySelector(${JSON.stringify(selector)}), false)`);
      const disabled = await evaluate(`window.__test.submitButton(document.querySelector(${JSON.stringify(selector)})).disabled`);
      assert.equal(disabled, true, selector + ' submit disabled without consent');
      await evaluate(`window.__test.submit(document.querySelector(${JSON.stringify(selector)}))`);
      await sleep(120);
      assert.equal(await evaluate('window.__leadCalls.length'), before, selector + ' does not send without consent');

      await evaluate(`window.__test.consent(document.querySelector(${JSON.stringify(selector)}), true)`);
      const enabled = await evaluate(`window.__test.submitButton(document.querySelector(${JSON.stringify(selector)})).disabled === false`);
      assert.equal(enabled, true, selector + ' submit enabled with consent');
      await evaluate(`window.__test.submitButton(document.querySelector(${JSON.stringify(selector)})).click()`);
      await sleep(250);
      const calls = await evaluate('window.__leadCalls');
      assert.equal(calls.length, before + 1, selector + ' sends with consent');
      const payload = calls[calls.length - 1];
      assert.equal(payload.form, formType, selector + ' form type');
      assert.equal(payload.consentGiven, true, selector + ' consentGiven');
      assert.equal(payload.consentVersion, '2026-12-09', selector + ' consentVersion');
      assert.match(payload.consentAt, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/, selector + ' consentAt');
    }

    await testForm('#calcForm', false, 'calculator');
    await testForm('.contacts__form .lead-form', false, 'lead');
    await testForm('#modal-lead .lead-form', true, 'lead');

    await navigate('/consent.html');
    const consentPage = await evaluate(`(() => ({
      title: document.querySelector('h1').textContent,
      placeholders: /\\[(?:ДАТА|ПОДТВЕРДИТЬ|ЗАПОЛНИТЬ)/.test(document.body.textContent),
      privacyLinks: document.querySelectorAll('a[href="privacy.html"]').length
    }))()`);
    assert.ok(consentPage.title.includes('Согласие'), 'consent page title');
    assert.equal(consentPage.placeholders, false, 'consent has no placeholders');
    assert.ok(consentPage.privacyLinks >= 2, 'consent links to privacy');

    await navigate('/privacy.html');
    const privacyPage = await evaluate(`(() => ({
      title: document.querySelector('h1').textContent,
      hasPolicy: document.body.textContent.includes('Настоящая политика обработки персональных данных'),
      hasGoogle: document.body.textContent.includes('Google Fonts'),
      consentLinks: document.querySelectorAll('a[href="consent.html"]').length
    }))()`);
    assert.ok(privacyPage.title.includes('Политика'), 'privacy page title');
    assert.equal(privacyPage.hasPolicy, true, 'privacy page has policy text');
    assert.equal(privacyPage.hasGoogle, true, 'privacy page has Google Fonts disclosure');
    assert.ok(privacyPage.consentLinks >= 1, 'privacy page links to consent');

    await client.send('Emulation.setDeviceMetricsOverride', {
      width: 390,
      height: 844,
      deviceScaleFactor: 2,
      mobile: true
    });

    for (const pathname of ['/consent.html', '/privacy.html', '/index.html']) {
      await navigate(pathname);
      const layout = await evaluate(`(() => ({
        innerWidth: window.innerWidth,
        scrollWidth: document.documentElement.scrollWidth,
        h1: document.querySelector('h1') ? document.querySelector('h1').textContent : ''
      }))()`);
      assert.ok(layout.scrollWidth <= layout.innerWidth + 1, pathname + ' has no horizontal overflow on mobile');
      if (pathname === '/index.html') {
        const mobilePrices = await evaluate(`Array.from(document.querySelectorAll('[data-material-price="descor"]'))
          .map((el) => el.textContent.replace(/[\\s\\u00a0\\u202f]+/g, ' ').trim())
          .sort()`);
        assert.deepEqual(mobilePrices, ['2 050 ₽', '2 050 ₽/м²'], 'Descor mobile prices in card and table');
      }
    }

    console.log('headless tests: OK');
  } catch (err) {
    if (chromeError) console.error(chromeError.split(/\r?\n/).slice(-20).join('\n'));
    throw err;
  } finally {
    if (client) client.close();
    if (chrome) {
      try {
        if (process.platform === 'win32') spawn('taskkill', ['/PID', String(chrome.pid), '/T', '/F'], { stdio: 'ignore' });
        else chrome.kill('SIGKILL');
      } catch (err) {}
    }
    await new Promise((resolve) => server.close(resolve));
    await sleep(300);
    try { fs.rmSync(profileDir, { recursive: true, force: true }); } catch (err) {}
    try { fs.rmSync(leadsDir, { recursive: true, force: true }); } catch (err) {}
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
