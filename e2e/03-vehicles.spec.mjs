// 3. Poloha spoje na mapě, GPS štítek, vozidla jen z GPS, plynulost pohybu
import { test, expect } from '@playwright/test';
import { openApp, vehicles, watchErrors, Mock, STOPS, trip, T0, min, hav } from './helpers/mock.mjs';

const PID = '20260615_10:02_cz-PID_991_1234_260601';
function pidMock(page) {
  const m = new Mock(page);
  // autobus PID jede z Na Valech (10:02) přes Sedlec (10:08) na hl.n. (10:14)
  m.trips.push(trip({ id: PID, line: '991', agency: 'PID', stops: [['bus', 2, 2], ['far', 8, 8], ['khh', 14, 14]] }));
  return m;
}
// spoj 991 už odjel z mé zastávky → otevřít ho z tabule zastávky Sedlec, kam teprve přijede
async function openVeh(page, line) { const { tapMap } = await import('./helpers/mock.mjs'); await tapMap(page, STOPS.far.lat, STOPS.far.lon); await page.locator('#deps .vloc[data-veh]', { hasText: line }).first().click() }
const frac = (a, b, f) => [a.lat + (b.lat - a.lat) * f, a.lon + (b.lon - a.lon) * f];

test('vlaky se kreslí z jízdního řádu; autobusy až po zapnutí „Všechny spoje“', async ({ page }) => {
  const errs = watchErrors(page);
  await openApp(page, { time: T0 + min(11) });           // S28 jede 10:09–10:17
  await expect.poll(async () => (await vehicles(page)).map(v => v.name)).toContain('S28');
  expect((await vehicles(page)).map(v => v.name)).not.toContain('801');
  await page.locator('.vbtn').first().click();           // Vlaky → Všechny spoje
  await expect.poll(async () => (await vehicles(page)).map(v => v.name)).toContain('801');
  expect((await vehicles(page)).every(v => !v.gps)).toBe(true);
  expect(errs).toEqual([]);
});

test('klepnutí na číslo linky (⌖) ukáže spoj na mapě; u spoje PID s GPS štítek „GPS“', async ({ page }) => {
  const m = pidMock(page);
  const p = frac(STOPS.bus, STOPS.far, 0.5);
  m.gps = [{ t: '991_1234_260601', l: '991', y: 'bus', a: +p[0].toFixed(5), o: +p[1].toFixed(5), b: 60, d: 0, s: 'on_track' }];
  await m.install(page.context());
  await openApp(page, { mock: m, time: T0 + min(3) });
  await page.locator('#deps .vloc[data-veh]', { hasText: '801' }).first().waitFor();
  await page.evaluate(() => 0);
  await openVeh(page, '991');
  await expect(page.locator('.veh.mine')).toHaveCount(1);
  await expect(page.locator('.veh.mine.gps')).toHaveCount(1);
  await expect(page.locator('.vpop')).toContainText('GPS (PID / Golemio)');
  await expect(page.locator('.vpop')).toContainText('Kutná Hora hl.n.');
  expect(m.count('api', 'gps')).toBeGreaterThan(0);
  expect(m.calls.some(c => c.ep === 'gps' && /trip=991_1234_260601/.test(c.url))).toBe(true);
  await page.screenshot({ path: 'docs/test-report/03-gps-spoj.png' });
});

test('spoj bez GPS se ukáže jako odhad podle jízdního řádu', async ({ page }) => {
  await openApp(page, { time: T0 + min(10) });
  await page.locator('#deps .vloc[data-veh]', { hasText: '802' }).first().click();
  await expect(page.locator('.veh.mine')).toHaveCount(1);
  await expect(page.locator('.veh.mine.gps')).toHaveCount(0);
  await expect(page.locator('.vpop')).toContainText('odhad podle jízdního řádu');
});

test('vozidlo, které je jen v GPS (není v jízdních řádech), se ukáže se štítkem a bez podrobností', async ({ page }) => {
  const m = new Mock(page);
  m.gps = [{ t: '555_1_260601', l: '555', y: 'bus', a: 49.9512, o: 15.2725, b: 90, d: 180, s: 'on_track' }, { t: '556_1_260601', l: '556', y: 'bus', a: 49.9513, o: 15.2726, b: 90, d: 0, s: 'before_track' }];
  await m.install(page.context());
  await openApp(page, { mock: m, storage: { vehBus: true } });
  await expect.poll(async () => (await vehicles(page)).filter(v => v.free).map(v => v.name)).toEqual(['555']);   // before_track se nekreslí
  expect((await vehicles(page)).find(v => v.free).gps).toBe(true);
  await page.locator('.veh.gps b').first().dispatchEvent('click');
  await expect(page.locator('.vpop')).toContainText('Spoj není v jízdních řádech aplikace');
  await expect(page.locator('.vpop')).toContainText('Zpoždění 3 min');
});

test('plynulost: vozidlo s GPS necouvá a neskáče, i když GPS poskočí zpět', async ({ page }) => {
  const m = pidMock(page);
  // GPS: jede dopředu, ale každé třetí čtení „uskočí“ o ~120 m zpět (šum, starší poloha)
  m.gps = (now) => { const f0 = Math.max(0, Math.min(1, (now - (T0 + min(2))) / min(6))), k = Math.floor(now / 20000) % 3 === 2 ? -0.07 : 0, f = Math.max(0, f0 + k), p = frac(STOPS.bus, STOPS.far, f);
    return [{ t: '991_1234_260601', l: '991', y: 'bus', a: +p[0].toFixed(5), o: +p[1].toFixed(5), b: 60, d: 0, s: 'on_track' }] };
  await m.install(page.context());
  await openApp(page, { mock: m, time: T0 + min(3), storage: { vehBus: true } });
  await expect.poll(async () => (await vehicles(page)).some(v => v.name === '991')).toBe(true);
  const track = []; const start = [STOPS.bus.lat, STOPS.bus.lon];
  for (let i = 0; i < 360; i++) {                      // 90 s po 250 ms
    await page.clock.runFor(250);
    if (i % 20 === 0) await page.waitForTimeout(60);   // nechat doběhnout síťové odpovědi
    const v = (await vehicles(page)).find(x => x.name === '991'); if (v) track.push(hav(start, [v.lat, v.lon]));
  }
  let back = 0, jump = 0; for (let i = 1; i < track.length; i++) { back = Math.max(back, track[i - 1] - track[i]); jump = Math.max(jump, track[i] - track[i - 1]) }
  console.log('MĚŘENÍ plynulost: vzorků', track.length, 'největší krok zpět', back.toFixed(2), 'm, největší krok vpřed', jump.toFixed(2), 'm, ujeto', (track[track.length - 1] - track[0]).toFixed(0), 'm');
  expect(track.length).toBeGreaterThan(300);
  expect(back).toBeLessThan(1);                        // necouvá
  expect(jump).toBeLessThan(25);                       // neskáče (25 m za 250 ms = 360 km/h)
  expect(track[track.length - 1] - track[0]).toBeGreaterThan(100);   // a skutečně jede
});

test('[OPTIMALIZACE O2] sledovaný spoj (⌖): dotazy na /api/gps za minutu a běh na pozadí', async ({ page }) => {
  const m = pidMock(page);
  m.gps = [];
  await m.install(page.context());
  await openApp(page, { mock: m, time: T0 });
  await page.locator('#deps .vloc[data-veh]', { hasText: '991' }).first().click();
  await expect(page.locator('.veh.mine')).toHaveCount(1);
  m.reset(); const t1 = await m.now();
  for (let i = 0; i < 24; i++) { await page.clock.runFor(5000); await page.waitForTimeout(40) }   // 2 minuty v popředí
  const fg = m.perMinute(t1, await m.now());
  // totéž na pozadí (skrytá stránka)
  await page.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' }); document.dispatchEvent(new Event('visibilitychange')) });
  m.reset(); const t2 = await m.now();
  for (let i = 0; i < 24; i++) { await page.clock.runFor(5000); await page.waitForTimeout(40) }
  const bg = m.perMinute(t2, await m.now());
  console.log('MĚŘENÍ O2 popředí (dotazů/min):', JSON.stringify(fg)); console.log('MĚŘENÍ O2 pozadí (dotazů/min):', JSON.stringify(bg));
  expect((bg['api gps'] || 0) + (bg['transitous v5/map/trips'] || 0) + (bg['transitous v5/stoptimes'] || 0)).toBe(0);   // na pozadí se nemá dotazovat
});
