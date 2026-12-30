// 10. Aktualizace nainstalované PWA (sw.js, controllerchange, návrat z pozadí), offline chování
import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import { openApp, Mock } from './helpers/mock.mjs';
import { startProxy } from './helpers/https-proxy.mjs';

test.use({ ignoreHTTPSErrors: true, launchOptions: { args: ['--ignore-certificate-errors'] } });
const VER = +fs.readFileSync('public/app/index.html', 'utf8').match(/const APP_VER='(\d+)'/)[1];
let px;
test.beforeAll(async () => { px = await startProxy() });
test.afterAll(async () => { await px.close() });
test.beforeEach(() => { Object.assign(px.state, { swVer: null, appVer: null, down: false }); px.state.hits.length = 0 });

async function openPwa(page, extra = {}) {
  const m = await openApp(page, { time: null, url: px.url + '/app/', fakeGeo: true, ...extra });
  await page.waitForFunction(() => navigator.serviceWorker.controller, null, { timeout: 20000 });
  await page.reload();                                   // druhé otevření: stránku už řídí service worker (jako nainstalovaná aplikace)
  await page.waitForFunction(() => window.L && navigator.serviceWorker.controller && document.getElementById('verNo')?.textContent);
  return m;
}
const ver = (page) => page.locator('#verNo').textContent();
const setHidden = (page, hidden) => page.evaluate((h) => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => h ? 'hidden' : 'visible' }); Object.defineProperty(document, 'hidden', { configurable: true, get: () => h }); document.dispatchEvent(new Event('visibilitychange')) }, hidden);

test('service worker se zaregistruje, uloží kostru aplikace a upozornění z navádění jde přes něj', async ({ page }) => {
  await openPwa(page);
  const info = await page.evaluate(async () => { const r = await navigator.serviceWorker.getRegistration(); const keys = await caches.keys(); const c = await caches.open(keys[0]); return { scope: r.scope, keys, urls: (await c.keys()).map(x => new URL(x.url).pathname).sort() } });
  expect(new URL(info.scope).pathname).toBe('/app/');
  expect(info.keys).toEqual(['stihnu-v' + VER]);
  for (const f of ['/app/', '/app/manifest.json', '/app/icon-192.png']) expect(info.urls).toContain(f);
  console.log('ZJIŠTĚNÍ obsah mezipaměti SW:', info.urls.join(' '));
  await page.locator('#deps .hero2 .go2').click();
  await expect(page.locator('#run')).toBeVisible();
  const perm = await page.evaluate(() => Notification.permission);
  if (perm !== 'granted') { console.log('NEOVĚŘENO: upozornění na liště – prohlížeč bez obrazovky hlásí Notification.permission =', perm); return }
  await expect.poll(async () => page.evaluate(async () => (await (await navigator.serviceWorker.getRegistration()).getNotifications({ tag: 'stihnu' })).map(n => n.title)[0] || ''), { timeout: 10000 }).toContain('Stihnu to? – ');
});

test('„Zkontrolovat aktualizaci“: nová verze na serveru se stáhne a aplikace se sama znovu načte', async ({ page }) => {
  await openPwa(page);
  expect(+(await ver(page))).toBe(VER);
  px.state.swVer = px.state.appVer = VER + 1;
  await page.locator('#setOpen').click(); await page.locator('#updChk').click();
  await expect(page.locator('#verNo')).toHaveText(String(VER + 1), { timeout: 20000 });
  expect(await page.evaluate(() => caches.keys())).toEqual(['stihnu-v' + (VER + 1)]);     // stará mezipaměť smazána
});

test('návrat z pozadí zkontroluje verzi a aktualizuje bez zásahu uživatele', async ({ page }) => {
  await openPwa(page);
  px.state.swVer = px.state.appVer = VER + 2;
  await setHidden(page, true); await page.waitForTimeout(300); await setHidden(page, false);
  await expect(page.locator('#verNo')).toHaveText(String(VER + 2), { timeout: 20000 });
});

test('během navádění se aktualizace odloží a provede se až po jeho ukončení', async ({ page }) => {
  await openPwa(page);
  await page.locator('#deps .hero2 .go2').click();
  await expect(page.locator('#run')).toBeVisible();
  px.state.swVer = px.state.appVer = VER + 3;
  await setHidden(page, true); await page.waitForTimeout(200); await setHidden(page, false);
  await page.waitForTimeout(7000);
  await expect(page.locator('#run')).toBeVisible();                                         // navádění nepřerušeno
  expect(+(await ver(page))).toBe(VER);
  await page.locator('#stop').click();
  await expect(page.locator('#verNo')).toHaveText(String(VER + 3), { timeout: 20000 });
});

test('[CHYBA B4] nesoulad verzí (sw.js novější než index.html) nesmí způsobit nekonečné znovunačítání', async ({ page }) => {
  await openPwa(page);
  px.state.swVer = VER + 5;                                 // např. zapomenuté zvýšení APP_VER, nebo stará kopie index.html
  let loads = 0; page.on('load', () => loads++);
  await page.locator('#setOpen').click(); await page.locator('#updChk').click();
  await page.waitForTimeout(40000);
  console.log('MĚŘENÍ B4: počet znovunačtení stránky za 40 s při nesouladu verzí =', loads);
  expect(loads).toBeLessThanOrEqual(1);
});

test('[CHYBA B5] offline: aplikace se po ztrátě připojení otevře z mezipaměti (včetně knihovny mapy)', async ({ page, context }) => {
  const errs = []; page.on('pageerror', e => errs.push(e.message));
  const m = await openPwa(page);
  m.offline = true; px.state.down = true;                  // server i externí služby nedostupné
  await page.reload({ waitUntil: 'domcontentloaded' }).catch(() => {});
  await page.waitForTimeout(2500);
  const st = await page.evaluate(() => ({ title: document.title, leaflet: !!window.L, ver: document.getElementById('verNo')?.textContent || '', home: !!document.getElementById('home') }));
  console.log('ZJIŠTĚNÍ offline:', JSON.stringify(st), 'chyby:', JSON.stringify(errs).slice(0, 200));
  expect(st.title).toBe('Stihnu to?');                      // kostra aplikace je z mezipaměti service workeru
  expect(st.leaflet && st.ver !== '').toBe(true);           // …ale bez knihovny mapy (cdnjs) se skript aplikace nespustí
});
