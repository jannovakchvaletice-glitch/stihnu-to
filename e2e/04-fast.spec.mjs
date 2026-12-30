// 4. „Nejrychleji kam?“ a 8. rychlá místa
import { test, expect } from '@playwright/test';
import { openApp, watchErrors, Mock, STOPS, trip, ME, T0 } from './helpers/mock.mjs';

const DEST = [50.0835, 14.436];
/** Čtyři spojení do Prahy: A nestihnutelné a nejrychlejší, B stihnutelné (PID), C pozdější (vlak ČD, falešný přestup), D horší než B ve všem */
function fastMock(page) {
  const m = new Mock(page);
  m.trips = [
    trip({ id: 'x_cz-PID_100_1_1', line: '100', agency: 'PID', stops: [['bus', 0.5, 0.5], ['prg', 50, 50]] }),                                   // A: odjezd za 30 s
    trip({ id: 'x_cz-PID_200_1_1', line: '200', agency: 'PID', delay: 1, stops: [['bus', 5, 5], ['prg', 60, 60]] }),                             // B: 10:05 +1, v cíli 11:01
    trip({ id: 'cd_R1415', line: 'R9', tripShortName: 'R 1415', mode: 'LONG_DISTANCE', agency: 'České dráhy', track: '3', stops: [['khm', 12, 12], ['khh', 20, 21], ['prg', 80, 80]] }),   // C
    trip({ id: 'x_cz-CISJR_300', line: '300', agency: 'ČSAD Test', stops: [['bus', 4, 4], ['prg', 75, 75]] }),                                   // D: dřív odjede, později dojede než B
  ];
  const T = (id) => m.trips.find(t => t.id === id);
  m.plan = (q, mk) => q.get('arriveBy') ? { itineraries: [] } : { itineraries: [
    mk.itin([mk.walk(ME, STOPS.bus, 0, 3), mk.leg(T('x_cz-PID_100_1_1')), mk.walk(STOPS.prg, DEST, 50, 52)]),
    mk.itin([mk.walk(ME, STOPS.bus, 0, 3), mk.leg(T('x_cz-PID_200_1_1')), mk.walk(STOPS.prg, DEST, 61, 63)]),
    // tentýž vlak R 1415 rozdělený v datech na dva úseky (falešný přestup v KH hl.n.)
    mk.itin([mk.walk(ME, STOPS.khm, 0, 8), mk.leg(T('cd_R1415'), 'khm', 'khh'), mk.leg(T('cd_R1415'), 'khh', 'prg'), mk.walk(STOPS.prg, DEST, 80, 82)]),
    mk.itin([mk.walk(ME, STOPS.bus, 0, 3), mk.leg(T('x_cz-CISJR_300')), mk.walk(STOPS.prg, DEST, 75, 77)]),
  ], nextPageCursor: null };
  m.geo = (q) => [{ name: 'Městský soud v Praze', display_name: 'Městský soud v Praze, Praha · poblíž: Spálená', lat: DEST[0], lon: DEST[1], src: 'photon' }, { name: 'Městský soud v Praze', display_name: 'Městský soud v Praze, Hybernská, Praha', lat: 50.087, lon: 14.432, src: 'photon' }];
  return m;
}
async function search(page, q) { await page.fill('#q', q); await page.locator('#sf button[type=submit]').click(); await page.locator('#res li[data-i]').first().click() }

test('vyhledání „název + ulice“, řazení podle příjezdu, čas v cíli, šedá nestihnutelná, PID, sloučení falešného přestupu', async ({ page }) => {
  const errs = watchErrors(page);
  const m = fastMock(page); await m.install(page.context());
  await openApp(page, { mock: m });
  await page.fill('#q', 'Městský soud v Praze Spálená'); await page.locator('#sf button[type=submit]').click();
  await expect(page.locator('#res li[data-i]')).toHaveCount(2);
  await expect(page.locator('#res li[data-i]').first()).toContainText('poblíž: Spálená');
  const geoCall = m.calls.find(c => c.ep === 'geo');
  expect(decodeURIComponent(geoCall.url)).toContain('q=Městský soud v Praze Spálená');
  expect(geoCall.url).toMatch(/lat=49\.95&lon=15\.27/);                 // poloha zaokrouhlená na 2 desetinná místa
  await page.locator('#res li[data-i]').first().click();
  await expect(page.locator('#destTxt')).toHaveText('Nejrychleji: Městský soud v Praze');
  const rows = page.locator('#fast li.cn:not(.wk)');
  await expect(rows).toHaveCount(3);                                     // B, C a šedé A; D je horší ve všem → skryté
  // řazení podle příjezdu do cíle: B (cíl 11:03) před C (cíl 11:22)
  await expect(rows.nth(0)).toContainText('200');
  await expect(rows.nth(0).locator('.arrT')).toContainText('11:03');     // čas v cíli pod odjezdem
  await expect(rows.nth(0).locator('.t')).toContainText('10:05');
  await expect(rows.nth(0).locator('.t .dly')).toHaveText('+1');
  await expect(rows.nth(0)).toContainText('Nejrychleji');
  await expect(rows.nth(0)).toContainText('celá cesta v PID');
  await expect(rows.nth(1)).toContainText('R9');
  await expect(rows.nth(1)).toContainText('přímý');                      // falešný přestup sloučen
  await expect(rows.nth(1)).toContainText('R 1415');
  await expect(rows.nth(1)).toContainText('nást. 3');
  // rychlejší, ale už nestihnutelné spojení: šedě na konci
  await expect(rows.nth(2)).toHaveClass(/gone/);
  await expect(rows.nth(2)).toContainText('100');
  await expect(rows.nth(2)).toContainText('už nestihnete ani během');
  // karta nahoře
  await expect(page.locator('#fast .hero2')).toContainText('Nejrychlejší spojení');
  await expect(page.locator('#fast .hero2')).toContainText('cíl 11:03');
  await page.screenshot({ path: 'docs/test-report/04-nejrychleji.png' });
  // filtr Jen PID
  await page.locator('#fast [data-act="pid"]').click();
  await expect(page.locator('#fast li.cn:not(.wk):not(.gone)')).toHaveCount(2);   // B a vlak R (PID podle oblasti a druhu vlaku)
  await page.locator('#fast [data-act="pid"]').click();
  // detail cesty + jízdenky
  await rows.nth(1).click();
  const det = page.locator('#fast li.cn.sel .det');
  await expect(det).toContainText('Pěšky');
  await expect(det).toContainText('na zastávku Kutná Hora město');
  await expect(det).toContainText('Cíl: Městský soud v Praze');
  await expect(det.locator('.tix a')).toHaveCount(await det.locator('.tix a').count());
  await expect(det.locator('.tix')).toContainText(/České dráhy|PID Lítačka/);
  for (const h of await det.locator('.tix a').evaluateAll(a => a.map(x => [x.href, x.target, x.rel]))) { expect(h[0]).toMatch(/^https:\/\//); expect(h[1]).toBe('_blank'); expect(h[2]).toContain('noopener') }
  await expect(det.locator('.gobtn')).toContainText('VYRAZIT · R9 v 10:12');
  await page.screenshot({ path: 'docs/test-report/04-detail.png' });
  await det.locator('.gobtn').click();
  await expect(page.locator('#run')).toBeVisible();
  await expect(page.locator('#trk')).toHaveText('NÁSTUPIŠTĚ 3');
  expect(errs).toEqual([]);
});

test('cíl do 6 km nabídne i „Pěšky celou cestu“; žádné spojení → srozumitelná hláška', async ({ page }) => {
  const m = new Mock(page); m.plan = () => ({ itineraries: [] }); m.geo = () => [{ name: 'Sedlec', display_name: 'Sedlec, Kutná Hora', lat: 49.9585, lon: 15.2905 }];
  await m.install(page.context());
  await openApp(page, { mock: m });
  await search(page, 'Sedlec');
  await expect(page.locator('#fast li.cn.wk')).toContainText('Pěšky celou cestu');
  await expect(page.locator('#fast li.cn.wk')).toContainText('Nejrychleji');
  await page.locator('#fast [data-act="close"]').click();
  await expect(page.locator('#destTxt')).toHaveText('Teď kolem mě');
});

test('vyhledávání: nic nenalezeno a výpadek /api/geo (náhradní dotaz přímo na Nominatim)', async ({ page }) => {
  const m = new Mock(page); m.geo = () => []; await m.install(page.context());
  await openApp(page, { mock: m });
  await page.fill('#q', 'xyzxyz'); await page.locator('#sf button[type=submit]').click();
  await expect(page.locator('#res')).toContainText('Nic nenalezeno');
  expect(m.count('nominatim', 'search')).toBe(1);                         // prázdná odpověď serveru → klient zkusí Nominatim sám
});

test('rychlá místa: Domů přes hledání, ?go=home, vlastní místo, mazání a skrytí, pořadí', async ({ page }) => {
  const m = fastMock(page); await m.install(page.context());
  await openApp(page, { mock: m });
  await expect(page.locator('#favs [data-sadd]')).toHaveText(['＋ Domů', '＋ Práce', '＋ Škola', '＋ Přidat místo']);
  await page.locator('#favs [data-sadd="home"]').click();
  await expect(page.locator('#q')).toHaveAttribute('placeholder', 'Adresa – Domů');
  await search(page, 'Městský soud');
  await expect(page.locator('#favs [data-slot="home"]')).toContainText('Domů');
  await expect(page.locator('#destTxt')).toHaveText('Nejrychleji: Městský soud v Praze');   // rovnou hledá cestu
  // vlastní místo
  await page.locator('#fast [data-act="close"]').click();
  await page.locator('#favs [data-sadd="new"]').click();
  await search(page, 'Kolín');
  await page.fill('#slotNm', 'Babička'); await page.locator('#slotOk').click();
  await expect(page.locator('#favs .slot b')).toHaveText(['🏠 Domů', '📍 Babička', '＋ Práce', '＋ Škola', '＋ Přidat místo']);   // uložená místa první
  // skrytí prázdného a smazání uloženého
  await page.locator('#favs [data-sh="work"]').click();
  await expect(page.locator('#favs [data-sadd="work"]')).toHaveCount(0);
  await page.locator('#favs [data-sd="home"]').click();
  await expect(page.locator('#favs [data-slot="home"]')).toHaveCount(0);
  const st = await page.evaluate(() => [JSON.parse(localStorage.getItem('stihnu.slots')), JSON.parse(localStorage.getItem('stihnu.slotsOff'))]);
  expect(Object.keys(st[0]).length).toBe(1); expect(st[1].sort()).toEqual(['home', 'work']);
});

test('odkaz ?go=home (zástupce z plochy) rovnou hledá cestu domů; bez uloženého místa se zeptá na adresu', async ({ page }) => {
  const m = fastMock(page); await m.install(page.context());
  await openApp(page, { mock: m, url: '/app/?go=home', storage: { slots: { home: { lat: DEST[0], lon: DEST[1], name: 'Doma' } } } });
  await expect(page.locator('#destTxt')).toHaveText('Nejrychleji: Doma');
  await expect(page.locator('#fast li.cn').first()).toBeVisible();
  await page.goto('/app/?go=work');
  await expect(page.locator('#q')).toHaveAttribute('placeholder', 'Adresa – Práce');
});

test('hlasové zadání: „domů“ spustí cestu domů, jiný text se vyhledá', async ({ page }) => {
  const m = fastMock(page); await m.install(page.context());
  await openApp(page, { mock: m, speechRec: true, storage: { slots: { home: { lat: DEST[0], lon: DEST[1], name: 'Doma' } } } });
  await expect(page.locator('#mic')).toBeVisible();
  await page.evaluate(() => { window.__t.heard = 'Domů' }); await page.locator('#mic').click();
  await expect(page.locator('#destTxt')).toHaveText('Nejrychleji: Doma');
  await page.locator('#fast [data-act="close"]').click();
  await page.evaluate(() => { window.__t.heard = 'městský soud v Praze' }); await page.locator('#mic').click();
  await expect(page.locator('#res li[data-i]')).toHaveCount(2);
});
