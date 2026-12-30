// 2. Odjezdy ze zastávky po klepnutí do mapy
import { test, expect } from '@playwright/test';
import { openApp, tapMap, watchErrors, Mock, STOPS, trip, T0 } from './helpers/mock.mjs';

test('klepnutí na zastávku: čas podle řádu, červené zpoždění, skutečný čas, verdikt a „vyraz nejpozději“', async ({ page }) => {
  const errs = watchErrors(page);
  await openApp(page);
  await tapMap(page, STOPS.bus.lat, STOPS.bus.lon);
  await expect(page.locator('#deps li.hd').first()).toContainText('Odjezdy z okolí Kutná Hora, Na Valech');
  await expect(page.locator('#deps li.hd').first()).toContainText('pěšky');
  const row = page.locator('#deps li.d', { hasText: '10:03' });
  await expect(row.locator('.t')).toContainText('10:03');            // podle jízdního řádu
  await expect(row.locator('.dly')).toHaveText('+2');                // zpoždění
  await expect(row.locator('.rtm')).toHaveText('10:05');             // skutečný čas
  expect(await row.locator('.dly').evaluate(e => getComputedStyle(e).color)).toMatch(/rgb\((2\d\d|1[5-9]\d), ?(\d|[1-5]\d), ?(\d|[1-5]\d)\)/); // červená
  await expect(row).toContainText('V klidu chůzí');
  await expect(row).toContainText('vyraz nejpozději');
  // odjezd za půl minuty → „Nestihnu“, zešedlý
  const gone = page.locator('#deps li.d.gone');
  await expect(gone).toHaveCount(1);
  await expect(gone).toContainText('Nestihnu');
  await page.screenshot({ path: 'docs/test-report/02-odjezdy.png' });
  expect(errs).toEqual([]);
});

test('[CHYBA B1] dva různé odjezdy téže linky s odstupem 2 minut se nesmí sloučit', async ({ page }) => {
  const m = new Mock(page);
  m.trips = [trip({ id: 'A_1', line: 'B', mode: 'SUBWAY', stops: [['bus', 6, 6], ['khh', 20, 20]] }), trip({ id: 'A_2', line: 'B', mode: 'SUBWAY', stops: [['bus', 8, 8], ['khh', 22, 22]] }), trip({ id: 'A_3', line: 'B', mode: 'SUBWAY', stops: [['bus', 10, 10], ['khh', 24, 24]] })];
  await m.install(page.context());
  await openApp(page, { mock: m });
  await tapMap(page, STOPS.bus.lat, STOPS.bus.lon);
  await expect(page.locator('#deps li.d').first()).toBeVisible();
  await expect(page.locator('#deps li.d')).toHaveCount(3);          // 10:06, 10:08, 10:10
});

test('stejný spoj ze dvou datových sad (shodný čas) se sloučí do jednoho', async ({ page }) => {
  const m = new Mock(page);
  m.trips = [trip({ id: 'cz-PID_1', line: '9', mode: 'TRAM', realTime: true, delay: 1, stops: [['bus', 6, 6], ['khh', 20, 20]] }), trip({ id: 'cz-CISJR_1', line: '9', mode: 'TRAM', realTime: false, stops: [['bus', 6, 6], ['khh', 20, 20]] })];
  await m.install(page.context());
  await openApp(page, { mock: m });
  await tapMap(page, STOPS.bus.lat, STOPS.bus.lon);
  await expect(page.locator('#deps li.d')).toHaveCount(1);
  await expect(page.locator('#deps li.d .dly')).toHaveText('+1');   // přednost má kopie se zpožděním
});

test('[CHYBA B2] klepnutí mezi dvě zastávky nabídne výběr a nabídka vydrží (nepřepíše ji „Teď kolem mě“)', async ({ page }) => {
  const m = new Mock(page);
  m.stops = [...m.stops, { id: 'cz-bus-2', name: 'Kutná Hora, Lorecká', lat: 49.9516, lon: 15.2722, modes: ['BUS'] }];
  await m.install(page.context());
  await openApp(page, { mock: m });
  await expect(page.locator('#deps .hero2')).toBeVisible();
  await tapMap(page, 49.9512, 15.2717);
  await expect(page.locator('.stl', { hasText: 'Lorecká' })).toBeVisible();   // popisky zastávek v mapě
  await page.clock.runFor(11000);                                             // dvě periodická překreslení seznamu
  await expect(page.locator('#deps')).toContainText('Která zastávka?');
  await page.locator('#deps li.stc', { hasText: 'Lorecká' }).click();
  await expect(page.locator('#deps li.hd').first()).toContainText('Lorecká');
  await page.locator('[data-act="nearre"]').click();
  await expect(page.locator('#destTxt')).toHaveText('Teď kolem mě');
});

test('[CHYBA B2] klepnutí mimo zastávky: hláška a tlačítko „Najít spojení sem“ vydrží', async ({ page }) => {
  await openApp(page);
  await expect(page.locator('#deps .hero2')).toBeVisible();
  await tapMap(page, 49.99, 15.35);                                           // pole, žádná zastávka do 450 m
  await expect(page.locator('#deps')).toContainText('Tady není zastávka');
  await page.clock.runFor(11000);
  await expect(page.locator('[data-act="planhere"]')).toBeVisible();
  await page.locator('[data-act="planhere"]').click();
  await expect(page.locator('#mConn')).toHaveClass(/on/);
});

test('filtry Vše / Vlaky / Autobusy a MHD', async ({ page }) => {
  const m = new Mock(page);
  m.trips.push(trip({ id: 'bus_khh', line: '381', stops: [['khh', 20, 20], ['kol', 60, 60]] }));
  await m.install(page.context());
  await openApp(page, { mock: m, here: [STOPS.khh.lat + 0.001, STOPS.khh.lon] });
  await tapMap(page, STOPS.khh.lat, STOPS.khh.lon);
  await expect(page.locator('#deps li.d')).toHaveCount(2);
  await page.locator('#deps [data-f="vlak"]').click();
  await expect(page.locator('#deps li.d')).toHaveCount(1);
  await expect(page.locator('#deps li.d')).toContainText('R9');
  await expect(page.locator('#deps li.d')).toContainText('R 980 Jan Perner');
  await page.locator('#deps [data-f="bus"]').click();
  await expect(page.locator('#deps li.d')).toContainText('381');
  await page.locator('#deps [data-f="all"]').click();
  await expect(page.locator('#deps li.d')).toHaveCount(2);
});

test('urychlení přes MHD: vlak, na který pěšky nedojdu, nabídne autobus a jde s ním vyrazit', async ({ page }) => {
  const m = new Mock(page);
  m.trips.push(trip({ id: 'os_khh', line: 'S20', mode: 'REGIONAL_RAIL', agency: 'České dráhy', stops: [['khh', 20, 20], ['kol', 40, 40]] }));
  m.plan = (q, mk) => q.get('arriveBy') ? { itineraries: [mk.itin([mk.walk([49.95, 15.27], STOPS.bus, 0, 3), mk.leg(mk.trips.find(t => t.id.endsWith('801_b')), 'bus', 'khh')])] } : mk.defaultPlan(q);
  await m.install(page.context());
  await openApp(page, { mock: m });
  await tapMap(page, STOPS.khh.lat, STOPS.khh.lon);
  const row = page.locator('#deps li.d', { hasText: 'S20' });
  await expect(row).toContainText(/Sprintem|Během|Nestihnu/);
  const boost = row.locator('.boost[data-bb]');
  await expect(boost).toContainText('Urychlit MHD', { timeout: 15000 });
  await expect(boost).toContainText('801');
  await expect(boost).toContainText('na přestup');
  await page.screenshot({ path: 'docs/test-report/02-urychleni.png' });
  await boost.click();
  await expect(page.locator('#run')).toBeVisible();
  await expect(page.locator('#sub')).toContainText('pak S20');
  await expect(page.locator('#runStop')).toContainText('Na Valech');
});

test('[OPTIMALIZACE O1] počet dotazů na plánovač při hledání urychlení (vzdálená zastávka, mnoho spojů)', async ({ page }) => {
  const m = new Mock(page);
  for (let i = 0; i < 20; i++) m.trips.push(trip({ id: 'x' + i, line: 'X' + i, stops: [['khh', 6 + i, 6 + i], ['kol', 60 + i, 60 + i]] }));
  await m.install(page.context());
  await openApp(page, { mock: m });
  await tapMap(page, STOPS.khh.lat, STOPS.khh.lon);
  await expect(page.locator('#deps li.d').first()).toBeVisible();
  m.reset();
  for (let i = 0; i < 12; i++) { await page.clock.runFor(5000); await page.waitForTimeout(150) }   // 1 minuta
  const plans = m.count('transitous', 'v5/plan');
  test.info().annotations.push({ type: 'měření', description: 'v5/plan za 1 minutu na jedné tabuli: ' + plans });
  console.log('MĚŘENÍ O1: v5/plan za minutu =', plans);
  expect(plans).toBeLessThanOrEqual(6);
});
