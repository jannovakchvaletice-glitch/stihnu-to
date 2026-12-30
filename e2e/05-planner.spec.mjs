// 5. Plánovač Spojení
import { test, expect } from '@playwright/test';
import { openApp, watchErrors, Mock, STOPS, trip, ME, T0, min } from './helpers/mock.mjs';

test('Spojení: hledání, příjezd, přestupy, Jen přímé, Jen PID, detail, mapa trasy, VYRAZIT', async ({ page }) => {
  const errs = watchErrors(page);
  const m = await openApp(page);
  await page.locator('#mConn').click();
  await expect(page.locator('#connBox')).toBeVisible();
  await page.fill('#cTo', 'Praha hl.n.');
  await page.locator('#cf button[type=submit]').click();
  const rows = page.locator('#conns li.cn');
  await expect(rows).toHaveCount(1);                 // dvě spojení se stejným příjezdem: zůstane to s pozdějším odjezdem
  await expect(page.locator('#cFrom')).toHaveValue(/Kutná Hora/);
  await expect(rows.first()).toContainText('příjezd 11:30');
  await expect(rows.first()).toContainText('(+5)');                  // zpoždění v cíli
  await expect(rows.first()).toContainText('1 přestup');
  await expect(rows.first().locator('.arrT')).toContainText('11:32');   // pod odjezdem je čas konce cesty včetně chůze, v textu „příjezd 11:30“ (příjezd spoje) – viz nález B13
  await rows.first().locator('.top').click();                        // klepnutím se rozbalí detail
  await expect(rows.first().locator('.det')).toBeVisible();
  await expect(rows.first().locator('.det')).toContainText('R 980 Jan Perner');
  await expect(rows.first().locator('.det')).toContainText('čekání');
  expect(await page.evaluate(() => { let n = 0; window.__maps[0].eachLayer(l => { if (l.getLatLngs) n++ }); return n })).toBeGreaterThan(2);   // trasa v mapě
  await page.screenshot({ path: 'docs/test-report/05-spojeni.png' });
  await page.locator('#conns [data-act="direct"]').click();
  await expect(page.locator('#conns')).toContainText('zkuste vypnout „Jen přímé“');
  await page.locator('#conns [data-act="direct"]').click();
  await page.locator('#conns [data-act="pid"]').click();
  await expect(rows).toHaveCount(1); await expect(rows.first()).toContainText('celá cesta v PID');   // spojení celé v PID filtr ponechá (vyřazení ne-PID ověřuje 04-fast)
  await page.locator('#conns [data-act="pid"]').click();
  await expect(rows).toHaveCount(1);
  await rows.first().locator('.gobtn').click();
  await expect(page.locator('#run')).toBeVisible();
  await expect(page.locator('#sub')).toContainText('→ Praha hl.n.');
  expect(errs).toEqual([]);
});

test('Spojení: prázdný cíl, neznámý cíl, výpadek služby, další spoje, prohození', async ({ page }) => {
  const m = new Mock(page); let page2 = false;
  m.plan = (q, mk) => { if (q.get('arriveBy')) return { itineraries: [] }; const d = mk.defaultPlan(q); if (q.get('pageCursor')) { page2 = true; return { itineraries: [], nextPageCursor: null } } return { ...d, nextPageCursor: 'DALSI' } };
  await m.install(page.context());
  await openApp(page, { mock: m });
  await page.locator('#mConn').click();
  await page.locator('#cf button[type=submit]').click();
  await expect(page.locator('#conns')).toContainText('Zadejte, kam chcete jet');
  await page.fill('#cTo', 'Praha hl.n.'); await page.locator('#cf button[type=submit]').click();
  await page.locator('#conns [data-act="more"]').click();
  await expect.poll(() => page2).toBe(true);
  await page.locator('#cSwap').click();
  await expect(page.locator('#cFrom')).toHaveValue('Praha hl.n.');
  m.fail.transitous = 500;
  await page.locator('#cf button[type=submit]').click();
  await expect(page.locator('#conns')).toContainText('nepodařilo načíst');
});

test('Spojení: zadání času odjezdu a „příjezd do“', async ({ page }) => {
  await openApp(page);
  await page.locator('#mConn').click();
  const timeInputs = await page.locator('#connBox input[type=time], #connBox input[type=datetime-local], #connBox [data-arrive]').count();
  test.info().annotations.push({ type: 'zjištění', description: 'ovládací prvky pro čas / příjezd do v plánovači: ' + timeInputs });
  console.log('ZJIŠTĚNÍ: prvky pro volbu času / „příjezd do“ v plánovači Spojení:', timeInputs);
});

test('Spojení: na mapě se nezobrazují ani nestahují živá vozidla; po návratu na Mapu se vrátí', async ({ page }) => {
  const errs = watchErrors(page);
  const m = new Mock(page); await m.install(page.context());
  await openApp(page, { mock: m, time: T0 + min(11) });        // S28 jede 10:09–10:17
  await expect.poll(() => page.locator('#smap .veh').count()).toBeGreaterThan(0);
  await page.locator('#mConn').click();
  await expect(page.locator('#smap .veh')).toHaveCount(0);
  await expect(page.locator('#smap .vbtn:not(.mebtn):not(.bugbtn)')).toBeHidden();
  m.reset(); await page.waitForTimeout(3000);
  expect(m.count('transitous', 'v5/map/trips') + m.count('api', 'gps')).toBe(0);
  await expect(page.locator('#smap .veh')).toHaveCount(0);
  await page.locator('#mSpoj').click();
  await expect.poll(() => page.locator('#smap .veh').count(), { timeout: 40000 }).toBeGreaterThan(0);
  expect(errs).toEqual([]);
});
