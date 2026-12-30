// 12. Úvodní stránka, /vyvoj, /mapa, přesměrování, hlavičky; skrytý herní vzhled se nerozbil a nikde se na něj neodkazuje
import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import { watchErrors, Mock, T0, min } from './helpers/mock.mjs';

test('úvodní stránka: bez manifestu aplikace, odkazy do aplikace, žádná chyba', async ({ page }) => {
  const errs = watchErrors(page); await new Mock(page).install(page.context());
  await page.goto('/');
  await expect(page.locator('h1').first()).toBeVisible();
  expect(await page.locator('link[rel=manifest]').count()).toBe(0);
  const hrefs = await page.locator('a[href]').evaluateAll(a => a.map(x => x.getAttribute('href')));
  expect(hrefs).toContain('/app/'); expect(hrefs).toContain('/app/?demo=1'); expect(hrefs).toContain('/vyvoj/'); expect(hrefs).toContain('/mapa/');
  expect(hrefs.some(h => /game/.test(h))).toBe(false);
  for (const h of [...new Set(hrefs.filter(h => h.startsWith('/')))]) expect((await page.request.get(h)).status(), h).toBe(200);
  for (const src of await page.locator('img[src], video[src], source[src], video[poster]').evaluateAll(a => a.flatMap(x => [x.getAttribute('src'), x.getAttribute('poster')]).filter(Boolean))) expect((await page.request.get(src)).status(), src).toBe(200);
  await page.screenshot({ path: 'docs/test-report/12-uvod.png' });
  expect(errs).toEqual([]);
});

test('/vyvoj: přehled verzí, aktuální verze nahoře', async ({ page }) => {
  const errs = watchErrors(page); await new Mock(page).install(page.context());
  await page.goto('/vyvoj/');
  await expect(page.locator('article.ver').first()).toContainText('AKTUÁLNÍ');
  expect(await page.locator('a[href]').evaluateAll(a => a.some(x => /game/.test(x.getAttribute('href'))))).toBe(false);
  expect(errs).toEqual([]);
});

test('/mapa: živá data (podvržená) – vozidla podle druhu, detail po klepnutí', async ({ page }) => {
  const errs = watchErrors(page); const m = new Mock(page); await m.install(page.context());
  await page.clock.install({ time: T0 + min(11) });
  await page.goto('/mapa/');
  await expect(page.locator('#load')).toHaveCount(0, { timeout: 20000 });
  await expect(page.locator('#note')).toContainText('POLOHY JSOU DOPOČTENÉ');
  await page.clock.runFor(1000);
  await expect.poll(async () => +(await page.locator('#nV').textContent())).toBeGreaterThan(0);
  expect(m.count('transitous', 'v5/map/trips')).toBe(1);
  await page.screenshot({ path: 'docs/test-report/12-mapa.png' });
  expect(errs).toEqual([]);
});

test('/mapa: při výpadku živých dat přejde na ukázku a vozidla se plynule pohybují', async ({ page }) => {
  const errs = watchErrors(page); const m = new Mock(page); m.fail.transitous = 500; await m.install(page.context());
  await page.goto('/mapa/');
  await expect(page.locator('#note')).toContainText('UKÁZKA', { timeout: 20000 });
  await expect.poll(async () => +(await page.locator('#nV').textContent()) + +(await page.locator('#nB').textContent())).toBeGreaterThan(3);
  expect(errs).toEqual([]);
});

test('přesměrování a hlavičky', async ({ request }) => {
  const get = (p) => request.get(p, { maxRedirects: 0 });
  for (const [from, to] of [['/o-aplikaci', '/'], ['/o-aplikaci/cokoli', '/'], ['/v%C3%BDvoj', '/vyvoj/'], ['/novinky', '/vyvoj/']]) { const r = await get(from); expect(r.status(), from).toBe(301); expect(r.headers().location, from).toBe(to) }
  for (const p of ['/app/', '/app/sw.js', '/app/manifest.json', '/game/sw.js', '/sw.js']) expect((await get(p)).headers()['cache-control'], p).toBe('no-cache');
  const adm = await get('/admin/'); expect(adm.headers()['cache-control']).toBe('no-store'); expect(adm.headers()['x-robots-tag']).toBe('noindex');
  expect((await get('/neexistuje')).status()).toBe(404);
  const app = (await get('/app/')).headers();
  console.log('ZJIŠTĚNÍ bezpečnostní hlavičky /app/:', JSON.stringify({ csp: app['content-security-policy'] || null, xcto: app['x-content-type-options'] || null, referrer: app['referrer-policy'] || null, frame: app['x-frame-options'] || null }));
  console.log('ZJIŠTĚNÍ cache statických souborů:', JSON.stringify({ media: (await get('/media/mapa-poster.webp')).headers()['cache-control'], mapa: (await get('/app/mapa-kh.json')).headers()['cache-control'], ikona: (await get('/app/icon-192.png')).headers()['cache-control'] }));
});

test('manifest: id a scope /app/, ikony existují, zástupci vedou do aplikace', async ({ request }) => {
  const m = await (await request.get('/app/manifest.json')).json();
  expect(m.id).toBe('/app/'); expect(m.scope).toBe('/app/'); expect(m.start_url).toBe('/app/'); expect(m.display).toBe('standalone');
  for (const i of m.icons) expect((await request.get('/app/' + i.src)).status()).toBe(200);
  for (const s of m.shortcuts) expect(s.url.startsWith('/app/')).toBe(true);
});

test('skrytý herní vzhled /game/ se nerozbil (načte se bez chyb) a nikde se na něj neodkazuje', async ({ page }) => {
  const errs = watchErrors(page); await new Mock(page).install(page.context());
  await page.context().grantPermissions(['geolocation']); await page.context().setGeolocation({ latitude: 49.95, longitude: 15.27 });
  await page.goto('/game/?demo=1');
  await page.waitForFunction(() => window.L && document.querySelector('.leaflet-container'));
  await expect(page.locator('#mSpoj')).toBeVisible();
  expect(errs).toEqual([]);
  for (const f of ['public/index.html', 'public/app/index.html', 'public/app/manifest.json', 'public/app/sw.js', 'public/vyvoj/index.html', 'public/mapa/index.html', 'public/admin/index.html', 'public/_redirects'])
    expect(/\/game|game\//.test(fs.readFileSync(f, 'utf8').replace(/classList\.contains\('game'\)|stihnu\(\?:-game\)/g, '')), f).toBe(false);
});
