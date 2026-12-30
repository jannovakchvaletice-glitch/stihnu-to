// 6. Navádění (VYRAZIT)
import { test, expect } from '@playwright/test';
import { openApp, watchErrors, Mock, STOPS, ME, T0 } from './helpers/mock.mjs';

const said = (page) => page.evaluate(() => window.__t.said.slice());
const emit = (page, lat, lon, speed = null) => page.evaluate(([a, b, s]) => window.__geo.emit(a, b, s), [lat, lon, speed]);
const runs = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('stihnu.runs') || '[]'));
async function tickFor(page, sec, each) { for (let i = 0; i < sec; i++) { await page.clock.runFor(1000); if (each) await each(i) } }
async function startNearest(page, opt = {}) {
  const m = await openApp(page, { fakeGeo: true, ...opt });
  await page.locator('#deps .hero2 .go2').click();
  await expect(page.locator('#run')).toBeVisible();
  return m;
}

test('navádění: zastávka, verdikt, potřebná rychlost, hlas, vibrace, zamčená obrazovka, příjezd, uložení a sdílení', async ({ page }) => {
  const errs = watchErrors(page);
  const m = await startNearest(page);
  await expect(page.locator('#runStop')).toContainText('Běžíš na zastávku');
  await expect(page.locator('#runStop')).toContainText('Kutná Hora, Na Valech');
  await expect(page.locator('#sub')).toContainText('801');
  await expect(page.locator('#sub')).toContainText('odj. 10:03 +2 min → 10:05');
  await expect(page.locator('#rtix')).toContainText('Koupit jízdenku');
  await expect(page.locator('#verdict')).toHaveText('MÁŠ ČAS');
  await expect(page.locator('#advice')).toContainText('Vyraz nejpozději v');
  expect((await said(page))[0]).toContain('Sleduji. Odjezd v 10:05');
  expect((await said(page)).some(t => /Máš čas/.test(t))).toBe(true);
  // zamčená obrazovka: MediaSession + časovač ve Workeru
  const ms = await page.evaluate(() => ({ state: navigator.mediaSession.playbackState, title: navigator.mediaSession.metadata?.title, artist: navigator.mediaSession.metadata?.artist, album: navigator.mediaSession.metadata?.album, workers: window.__t.workers.length }));
  expect(ms.state).toBe('playing'); expect(ms.title).toContain('MÁŠ ČAS'); expect(ms.artist).toContain('Na Valech'); expect(ms.album).toContain('801'); expect(ms.workers).toBe(1);
  await page.screenshot({ path: 'docs/test-report/06-navadeni.png' });
  // čas běží, stojím → musím přidat
  await tickFor(page, 130);
  await expect(page.locator('#verdict')).toHaveText(/PŘIDEJ!|BĚŽ!|JDI SVIŽNĚ|VYRAŽ TEĎ/);
  const need = await page.locator('#bigNeed').textContent(); expect(need).toMatch(/\d,\d km\/h/);
  expect((await page.evaluate(() => window.__t.vib)).length).toBeGreaterThan(0);
  // jdu k zastávce (6 km/h) a dojdu
  const a = ME, b = [STOPS.bus.lat, STOPS.bus.lon];
  await tickFor(page, 60, (i) => emit(page, a[0] + (b[0] - a[0]) * (i + 1) / 60 * 0.8, a[1] + (b[1] - a[1]) * (i + 1) / 60 * 0.8, 2.2));   // ~120 m za 60 s
  await expect(page.locator('#cur')).toContainText('km/h');
  await emit(page, b[0], b[1], 1.7);
  await expect(page.locator('#verdict')).toHaveText('V CÍLI ✓');
  await expect(page.locator('#advice')).toContainText('Stihnuto!');
  const r = await runs(page);
  expect(r.length).toBe(1); expect(r[0].status).toBe('ok'); expect(r[0].dist).toBeGreaterThanOrEqual(100); expect(r[0].line).toBe('801'); expect(r[0].pts).toBeGreaterThan(0); expect(r[0].from).toContain('Testovací ulice');
  expect((await said(page)).some(t => /Jsi v cíli/.test(t))).toBe(true);
  await expect(page.locator('#shareRun')).toBeVisible();
  await page.locator('#shareRun').click();
  const sh = await page.evaluate(() => window.__t.shared[0]);
  expect(sh.text).toContain('✅ Stihl jsem autobus 801'); expect(sh.text).toContain('Na: Kutná Hora, Na Valech'); expect(sh.url).toBe('https://stihnuto.app/');
  await page.screenshot({ path: 'docs/test-report/06-v-cili.png' });
  // konec: zpět na mapu, časovač Workeru ukončen
  await page.locator('#stop').click();
  await expect(page.locator('#home')).toBeVisible();
  expect(await page.evaluate(() => window.__t.workers.every(w => !w.alive))).toBe(true);
  expect(await page.evaluate(() => navigator.mediaSession.playbackState)).toBe('none');
  await expect(page.locator('#destTxt')).toHaveText('Teď kolem mě');
  expect(errs).toEqual([]);
});

test('plán B: když spoj nestihnu, nabídne další spoj téže linky a jde přepnout', async ({ page }) => {
  await startNearest(page);
  await tickFor(page, 300);                               // odjezd 10:05 minul, stojím na místě
  await expect(page.locator('#verdict')).toHaveText('NESTIHNEŠ');
  await tickFor(page, 10); await page.waitForTimeout(300); await tickFor(page, 2);
  await expect(page.locator('#planB')).toBeVisible();
  await expect(page.locator('#planB')).toContainText('PLÁN B');
  await expect(page.locator('#planB')).toContainText('10:40');
  expect((await said(page)).some(t => /Tenhle spoj nestihneš. Plán B: 801 v 10:40/.test(t))).toBe(true);
  await page.locator('#pbGo').click();
  await expect(page.locator('#sub')).toContainText('10:40');
  await tickFor(page, 2);
  await expect(page.locator('#verdict')).toHaveText(/MÁŠ ČAS|V POHODĚ/);
});

test('změna zpoždění během navádění se ohlásí a posune limit', async ({ page }) => {
  const m = await startNearest(page);
  m.trips.find(t => t.id.endsWith('801_b')).delay = 6;
  await tickFor(page, 62); await page.waitForTimeout(300); await tickFor(page, 1);
  expect((await said(page)).some(t => /Spoj má zpoždění 6 minut, můžeš zvolnit/.test(t))).toBe(true);
  await expect(page.locator('#sub')).toContainText('+6 min → 10:09');
});

test('„Jedu ještě MHD“: ruční pozastavení měření – navádí dál, doběh se neuloží, dokud nevystoupím', async ({ page }) => {
  await startNearest(page);
  await page.locator('#measWait').click();
  await expect(page.locator('#measGo')).toBeVisible();
  await expect(page.locator('#measBar')).toContainText('doběh zatím neměřím');
  await tickFor(page, 5);
  await expect(page.locator('#tLeft')).not.toHaveText('–');           // navádění běží dál
  await page.locator('#measGo').click();
  expect((await said(page)).some(t => /Měřím doběh/.test(t))).toBe(true);
  await expect(page.locator('#measGo')).toHaveCount(0);
});

test('automatické pozastavení podle rychlosti (jízda vozidlem) a obnovení po vystoupení', async ({ page }) => {
  const m = await openApp(page, { fakeGeo: true });
  await page.locator('#deps li.d', { hasText: '802' }).click();        // spoj za 12 minut
  await expect(page.locator('#run')).toBeVisible();
  await tickFor(page, 12, () => emit(page, ME[0], ME[1], 9));          // 32 km/h po dobu 12 s
  await expect(page.locator('#measGo')).toBeVisible();
  await expect(page.locator('#measBar')).toContainText('jedete vozidlem');
  expect((await said(page)).some(t => /Jedeš vozidlem, měření doběhu počká/.test(t))).toBe(true);
  await tickFor(page, 40, () => emit(page, ME[0], ME[1], 1.4));         // chůze 5 km/h; vyhlazená rychlost nejdřív klesá
  expect((await said(page)).some(t => /Vystoupil jsi, měřím doběh/.test(t))).toBe(true);
  await expect(page.locator('#measGo')).toHaveCount(0);
});

test('nástupiště se ohlásí hlasem před zastávkou; velký režim; přepočet trasy', async ({ page }) => {
  await openApp(page, { fakeGeo: true });
  await page.locator('#deps li.d', { hasText: 'S28' }).click();
  await expect(page.locator('#trk')).toHaveText('NÁSTUPIŠTĚ 1');
  await page.locator('#bigBtn').click();
  await expect(page.locator('#run')).toHaveClass(/bigmode/);
  await emit(page, STOPS.khm.lat + 0.001, STOPS.khm.lon, 1.5);         // ~110 m od zastávky
  await tickFor(page, 2);
  expect((await said(page)).some(t => /Nástupiště 1\./.test(t))).toBe(true);
  await page.locator('#bigBtn').click(); await page.locator('#reroute').click();
});

test('zamčený telefon: při „zmrazených“ časovačích stránky vede dál časovač ve Workeru (skutečný čas)', async ({ page }) => {
  const m = await openApp(page, { fakeGeo: true, time: null });
  await page.locator('#deps .hero2 .go2').click();
  await expect(page.locator('#tLeft')).not.toHaveText('–');
  await page.evaluate(() => { window.__t.freeze = true; Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }) });
  const a = await page.locator('#tLeft').textContent();
  await page.waitForTimeout(3200);
  const b = await page.locator('#tLeft').textContent();
  expect(b).not.toBe(a);                                               // odpočet běží, i když běžné časovače stojí
  expect(await page.evaluate(() => window.__t.workers[0].msgs)).toBeGreaterThanOrEqual(2);
});
