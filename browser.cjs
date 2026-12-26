const { chromium } = require('playwright');
const assert = require('node:assert/strict');
(async () => {
  const { openStore } = await import('./store.js');
  const { server } = await import('./server.js');
  const db = openStore();
  const app = server(db);
  await new Promise((resolve) => app.listen(0, '127.0.0.1', resolve));
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const page = await browser.newPage({
      viewport: { width: 1200, height: 815 },
      deviceScaleFactor: 1.5,
    });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.setDefaultTimeout(6000);
    await page.goto('http://127.0.0.1:' + app.address().port);
    await page.getByText('2,400 proposals', { exact: false }).waitFor();
    assert.equal(await page.locator('tbody tr').count(), 20);
    await page.screenshot({ path: 'preview.png' });
    await page.check('[name=follow]');
    await page.getByText('171 proposals', { exact: false }).waitFor();
    await page.click('#new');
    await page.fill('#edit [name=title]', 'River ecology study');
    await page.fill('#edit [name=actor]', 'Demo reviewer');
    await page.click('#save');
    await page.getByText('River ecology study', { exact: true }).click();
    await page.fill('#edit [name=actor]', 'Second reviewer');
    await page.fill('#edit [name=note]', 'Confirmed scope');
    await page.click('#save');
    await page.locator('dialog').waitFor({ state: 'hidden' });
    await page.locator('tbody').getByText('Submitted', { exact: true }).waitFor();
    await page.getByText('River ecology study', { exact: true }).click();
    await page.getByText(/Confirmed scope/).waitFor();
    await page.click('#close');
    await page.setViewportSize({ width: 390, height: 820 });
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    app.close();
    db.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
