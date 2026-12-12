// Optional offline browser integration tests. The page never gets a real native bridge.
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { resolve, join } = require('node:path');
const { pathToFileURL } = require('node:url');
const { webkit } = require('playwright-core');

const root = resolve(__dirname, '..');
const pageUrl = pathToFileURL(join(root, 'orbit', 'index.html')).href;
const errors = [];

async function createPage(browser, width = 1320, height = 800) {
  const page = await browser.newPage({ viewport: { width, height }, offline: true });

  page.setDefaultTimeout(8000);
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      errors.push(msg.text());
    }
  });
  page.on('request', (req) => {
    if (/^https?:/.test(req.url())) {
      errors.push('Network request to ' + req.url());
    }
  });

  return page;
}

async function showcase(browser, url) {
  const page = await createPage(browser);

  await page.goto(url);
  const count = () => page.locator('#numbers strong').last().textContent();

  assert.equal(await count(), '26');
  await page.keyboard.press('p');
  await page.getByRole('button', { name: 'Resume motion' }).waitFor();
  await page.mouse.move(310, 348);
  await page.mouse.down();
  await page.mouse.move(455, 415, { steps: 8 });
  await page.mouse.up();
  await page.mouse.wheel(0, -42);
  await page.keyboard.press('0');
  await page.keyboard.press('/');
  await page.locator('#query').fill('coastline');
  assert.equal(await page.locator('.row').count(), 1);
  await page.keyboard.press('Enter');
  assert.equal(await page.locator('#row-title').textContent(), 'Map the coastline');
  await page.getByRole('button', { name: 'Locate' }).click();
  await page.locator('#crumb').waitFor();
  assert.equal(await count(), '6');
  await page.locator('#out').click();
  await page.keyboard.press('p');
  await page.getByRole('button', { name: 'Tidy' }).click();
  await page.locator('#sequence').waitFor();
  await page.getByRole('button', { name: 'Restore' }).waitFor();
  assert.equal(await count(), '20');
  assert.match(await page.locator('#legend').textContent(), /12 working2 waiting5 idle1 done/);
  await page.getByRole('button', { name: 'Restore' }).click();
  assert.equal(await count(), '26');
  await page.keyboard.press('t');
  await page.getByRole('button', { name: 'Stop tour' }).waitFor();
  await page.locator('#crumb').waitFor();
  const caption = page.locator('.tour-idle #tour-caption');

  await caption.waitFor();
  await page.waitForFunction(
    () => getComputedStyle(document.getElementById('tour-caption')).opacity === '1'
  );
  assert.equal(await caption.locator('strong').textContent(), 'Atlas');
  assert.equal(await caption.locator('span').textContent(), '6 sessions');
  await page.mouse.move(500, 320);
  await page.locator('.tour-idle').waitFor({ state: 'detached' });
  await page.locator('#sequence').waitFor({ timeout: 12000 });
  await page.getByRole('button', { name: 'Restore' }).waitFor({ timeout: 12000 });
  assert.equal(await count(), '20');
  await page.getByRole('button', { name: 'Tidy' }).waitFor();
  assert.equal(await count(), '26');
  await page.keyboard.press('t');
  await page.getByRole('button', { name: 'Play tour' }).waitFor();
  await page.close();
  console.log('ok   standalone offline flight, search, cleanup, restore and tour');
}

async function smallScreen(browser) {
  const page = await createPage(browser, 375, 812);

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript(() => {
    const get = HTMLCanvasElement.prototype.getContext;

    HTMLCanvasElement.prototype.getContext = function (kind, ...args) {
      return kind === 'webgl2' ? null : get.call(this, kind, ...args);
    };
  });
  await page.goto(pageUrl);
  await page.getByRole('button', { name: 'Tidy' }).click();
  await page.getByRole('button', { name: 'Restore' }).waitFor();
  assert.equal(await page.locator('#numbers strong').last().textContent(), '20');
  await page.locator('#source').click();
  await page.getByRole('button', { name: 'How to fly' }).click();
  await page.locator('#instructions').waitFor();
  await page.keyboard.press('Escape');
  await page.locator('#index').click();
  assert.equal(await page.locator('.row').count(), 20);
  await page.close();
  console.log('ok   phone layout, reduced motion, 2D fallback and help');
}

async function guardedPreview(browser) {
  const page = await createPage(browser);

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript(() => {
    const sessions = ['a', 'b', 'c'].map((id) => ({
      id,
      address: 't' + id,
      title: 'Session <' + id + '>',
      app: 'Codex',
      space: '<b>Demo</b>',
      status: 'done',
      at: 0,
    }));
    const calls = [];

    window.seen = calls;

    const handler = async ({ action, source, ids }) => {
      calls.push({ action, source, ids });

      if (action === 'start') {
        return { backend: 'herdr', tidy: true };
      }

      if (action === 'plan') {
        return {
          sessions,
          close: ['a', 'b'],
          skipped: [{ name: 'Third', why: 'Pinned' }],
          issues: [],
        };
      }

      if (action === 'apply') {
        return { closed: ['b'], failures: [] };
      }

      if (action === 'read') {
        return { text: '<em>text only</em>' };
      }

      if (action === 'focus') {
        return { text: 'showing tc' };
      }

      return { sessions: sessions.filter((s) => s.id !== 'b') };
    };

    Object.defineProperty(window, 'webkit', {
      value: { messageHandlers: { salvo: { postMessage: handler } } },
    });
  });
  await page.goto(pageUrl);
  const checks = page.getByRole('checkbox');

  await checks.first().uncheck();
  await checks.last().uncheck();
  assert.equal(await page.getByRole('button', { name: 'Play preview' }).isDisabled(), true);
  assert.equal(await page.getByRole('button', { name: 'Close 0…' }).isDisabled(), true);
  await checks.last().check();
  await page.getByRole('button', { name: 'Play preview' }).click();
  await page.getByText('Preview complete. No sessions were closed.').waitFor();
  assert.deepEqual(await page.evaluate(() => window.seen.map((m) => m.action)), ['start', 'plan']);
  assert.equal(await checks.first().isChecked(), false);
  await page.getByRole('button', { name: 'Close 1…' }).click();
  await page.locator('#panel').waitFor({ state: 'hidden' });
  await page.waitForFunction(
    () => document.querySelector('#numbers strong:last-child')?.textContent === '2'
  );
  const calls = await page.evaluate(() => window.seen.filter((m) => m.action === 'apply'));

  assert.deepEqual(calls, [{ action: 'apply', source: 'herdr', ids: ['b'] }]);
  await page.locator('#index').click();
  await page.locator('.row').last().click();
  await page.getByRole('button', { name: 'View screen' }).click();
  assert.equal(await page.locator('#inspect pre').innerText(), '<em>text only</em>');
  assert.equal(await page.locator('#inspect em').count(), 0);
  await page.getByRole('button', { name: 'Focus in Herdr' }).click();
  assert.equal(await page.locator('#inspect pre').innerText(), 'showing tc');
  await page.close();
  console.log('ok   read-only preview, exact selection and safe text through a fake native bridge');
}

async function main() {
  const dir = mkdtempSync(join(tmpdir(), 'salvo-browser-'));
  const browser = await webkit.launch();

  try {
    const file = join(dir, 'Salvo.html');

    execFileSync('python3', [join(root, 'salvo'), 'orbit', '--export', file]);
    await smallScreen(browser);
    await guardedPreview(browser);
    await showcase(browser, pathToFileURL(file).href);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    rmSync(dir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
