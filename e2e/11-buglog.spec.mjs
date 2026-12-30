// 11. Bug log: odeslání z brouka, /admin (přihlášení, mazání), čtení přes ?key= (jen GET)
import { test, expect } from '@playwright/test';
import { openApp, watchErrors } from './helpers/mock.mjs';

test('brouk 🐞 → odeslání → /admin (špatné a správné heslo, výpis, mazání) → čtecí klíč', async ({ page }) => {
  const errs = watchErrors(page); const mark = 'Testovací poznámka <img src=x onerror=window.__xss=1> ' + Date.now();
  await openApp(page, { ip: '10.11.0.' + (Date.now() % 250) });
  await page.locator('.bugbtn').click();
  await expect(page.locator('#bugDlg')).toBeVisible();
  await page.locator('#bugSend').click();
  await expect(page.locator('#bugMsg')).toContainText('alespoň pár slov');
  await page.fill('#bugTxt', mark); await page.fill('#bugCon', 'tester@example.com');
  expect(await page.evaluate(() => localStorage.getItem('stihnu.bugDraft'))).toContain('Testovací poznámka');   // rozepsaný text se ukládá
  await page.locator('#bugSend').click();
  await expect(page.locator('#bugMsg')).toContainText('Děkujeme');
  // správa
  await page.goto('/admin/');
  await page.fill('#pw', 'spatne-heslo'); await page.locator('#login button').click();
  await expect(page.locator('#msg')).toHaveText('Špatné heslo.');
  await page.fill('#pw', 'test-admin'); await page.locator('#login button').click();
  const card = page.locator('#list .card', { hasText: mark.slice(0, 30) }).filter({ hasText: mark.slice(-13) });
  await expect(card).toBeVisible();
  await expect(card).toContainText('tester@example.com');
  await expect(card).toContainText('verze ');
  expect(await page.evaluate(() => window.__xss)).toBeUndefined();     // text se vypisuje bezpečně
  expect(await page.evaluate(() => sessionStorage.getItem('stihnuAdm'))).toBe('test-admin');
  await page.screenshot({ path: 'docs/test-report/11-admin.png' });
  // čtecí klíč: jen GET
  const H = { 'cf-connecting-ip': '10.11.1.1' };
  const rd = await page.request.get('/api/feedback?key=test-read', { headers: H });
  expect(rd.status()).toBe(200); expect(rd.headers()['content-type']).toContain('text/plain'); expect(await rd.text()).toContain(mark);
  const id = (await (await page.request.get('/api/feedback?key=test-read&format=json', { headers: H })).json()).items.find(x => x.text === mark).id;
  expect((await page.request.delete('/api/feedback?key=test-read&id=' + id, { headers: H })).status()).toBe(401);
  expect((await page.request.get('/api/feedback?key=test-admin', { headers: H })).status()).toBe(401);
  expect((await page.request.get('/api/feedback', { headers: H })).status()).toBe(401);
  // smazání ve správě
  await card.locator('[data-del]').click();
  await expect(card).toHaveCount(0);
  expect(await (await page.request.get('/api/feedback?key=test-read', { headers: H })).text()).not.toContain(mark);
  await page.locator('#logout').click();
  expect(await page.evaluate(() => sessionStorage.getItem('stihnuAdm'))).toBeNull();
  expect(errs).toEqual([]);
});

test('bug log: při výpadku sítě zůstane text uložený', async ({ page }) => {
  await openApp(page);
  await page.route('**/api/feedback', r => r.abort());
  await page.locator('.bugbtn').click(); await page.fill('#bugTxt', 'Poznámka bez sítě'); await page.locator('#bugSend').click();
  await expect(page.locator('#bugMsg')).toContainText('Odeslání se nezdařilo');
  expect(await page.evaluate(() => localStorage.getItem('stihnu.bugDraft'))).toContain('Poznámka bez sítě');
});
