// Šetrný průchod proti ŽIVÝM službám (Transitous, Nominatim, dlaždice OSM). Spouští se jen ručně: LIVE=1 npx playwright test e2e/live.spec.mjs
// Jeden průchod = několik desítek dotazů; nespouštět opakovaně ani v CI (podmínky Transitous a Nominatim).
import { test, expect } from '@playwright/test';
test.skip(!process.env.LIVE, 'živé služby jen na výslovné vyžádání (LIVE=1)');
test.setTimeout(180000);

test('živá data: start, odjezdy, poloha spoje, Nejrychleji kam, Spojení', async ({ page, context }) => {
  const calls = [], errs = [], fails = [];
  page.on('request', r => { const u = new URL(r.url()); if (u.hostname !== '127.0.0.1') calls.push(u.hostname + ' ' + u.pathname.replace(/\/\d+\/\d+\/\d+\.png$/, '/{z}/{x}/{y}.png')) });
  page.on('console', m => { if (m.type() === 'error') errs.push(m.text().slice(0, 200)) });
  page.on('pageerror', e => errs.push('VÝJIMKA ' + e.message));
  page.on('requestfailed', r => fails.push(new URL(r.url()).hostname + ' ' + (r.failure()?.errorText || '')));
  await context.route('https://fonts.googleapis.com/**', r => r.abort()); await context.route('https://fonts.gstatic.com/**', r => r.abort());
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ latitude: 49.9497, longitude: 15.2690, accuracy: 10 });       // Kutná Hora, Palackého náměstí
  const t0 = Date.now();
  await page.goto('/app/');
  await expect(page.locator('#deps li').first()).toBeVisible({ timeout: 30000 });
  await page.waitForTimeout(6000);
  const near = await page.locator('#deps').innerText();
  console.log('ŽIVĚ start (' + (Date.now() - t0) + ' ms): ' + near.replace(/\s+/g, ' ').slice(0, 600));
  await page.screenshot({ path: 'docs/test-report/live-01-start.png' });
  const hero = page.locator('#deps .hero2'); console.log('ŽIVĚ karta Nejbližší odjezd:', await hero.count() ? (await hero.first().innerText()).replace(/\s+/g, ' ').slice(0, 200) : 'není');
  // poloha spoje
  const ln = page.locator('#deps li.d .ln').first();
  if (await ln.count()) { await ln.click(); await page.waitForTimeout(5000); const v = await page.evaluate(() => [...document.querySelectorAll('.veh')].map(e => e.className + ':' + e.textContent.trim().slice(0, 20)).slice(0, 8));
    console.log('ŽIVĚ značky vozidel po klepnutí na linku:', JSON.stringify(v), '| popisek:', (await page.locator('.leaflet-popup-content').first().innerText().catch(() => '')).replace(/\s+/g, ' ').slice(0, 300));
    await page.screenshot({ path: 'docs/test-report/live-02-spoj.png' }) }
  // Nejrychleji kam
  await page.fill('#q', 'Městský soud v Praze Spálená'); await page.locator('#sf button[type=submit]').click();
  await page.waitForTimeout(6000);
  console.log('ŽIVĚ hledání:', (await page.locator('#res').innerText().catch(() => '')).replace(/\s+/g, ' ').slice(0, 400));
  const first = page.locator('#res li[data-i]').first();
  if (await first.count()) { await first.click(); await page.waitForTimeout(12000); console.log('ŽIVĚ nejrychleji:', (await page.locator('#conns, #deps').first().innerText()).replace(/\s+/g, ' ').slice(0, 700)); await page.screenshot({ path: 'docs/test-report/live-03-nejrychleji.png' }) }
  // Spojení
  await page.locator('#mConn').click(); await page.fill('#cTo', 'Praha hl.n.'); await page.locator('#cf button[type=submit]').click();
  await page.waitForTimeout(12000);
  console.log('ŽIVĚ spojení:', (await page.locator('#conns').innerText()).replace(/\s+/g, ' ').slice(0, 700));
  await page.screenshot({ path: 'docs/test-report/live-04-spojeni.png' });
  const cnt = {}; for (const c of calls) cnt[c] = (cnt[c] || 0) + 1;
  console.log('ŽIVĚ dotazy za průchod (' + Math.round((Date.now() - t0) / 1000) + ' s):', JSON.stringify(cnt));
  console.log('ŽIVĚ chyby konzole:', JSON.stringify([...new Set(errs)]).slice(0, 1200));
  console.log('ŽIVĚ selhané požadavky:', JSON.stringify([...new Set(fails)]).slice(0, 600));
});
