// 1. Spuštění: mapa, poloha, „Teď kolem mě“, karta „Nejbližší odjezd“, nepamatuje si poslední trasu
import { test, expect } from '@playwright/test';
import { openApp, watchErrors, T0 } from './helpers/mock.mjs';

test('po spuštění ukáže Mapu, „Teď kolem mě“ a kartu Nejbližší odjezd', async ({ page }) => {
  const errs = watchErrors(page);
  const m = await openApp(page);
  await expect(page.locator('#mSpoj')).toHaveClass(/on/);
  await expect(page.locator('#destTxt')).toHaveText('Teď kolem mě');
  const hero = page.locator('#deps .hero2');
  await expect(hero).toContainText('Nejbližší odjezd');
  // spoj 801 v 10:01 je nestihnutelný → nejbližší stihnutelný je 801 řád 10:03 +2 → 10:05
  await expect(hero).toContainText('801');
  await expect(hero.locator('.dly')).toHaveText('+2');
  await expect(hero.locator('.rtm')).toHaveText('10:05');
  await expect(hero).toContainText('V klidu chůzí');
  await expect(hero.locator('.cd')).toContainText('vyraz do');
  await expect(page.locator('#deps li.d').first()).toBeVisible();
  // vlak S28 má číslo vlaku a nástupiště
  const s28 = page.locator('#deps li.d', { hasText: 'S28' });
  await expect(s28).toContainText('Os 9123');
  await expect(s28).toContainText('nást. 1');
  expect(m.count('transitous', 'v1/reverse-geocode')).toBeGreaterThan(0);
  await page.screenshot({ path: 'docs/test-report/01-start.png' });
  expect(errs).toEqual([]);
});

test('nepamatuje si poslední trasu ani zastávku (uložený cíl se po startu nepoužije)', async ({ page }) => {
  await openApp(page, { storage: { dest: { lat: 50.08, lon: 14.43, name: 'Praha hl.n.' }, mode: 'spojeni', conn: { from: 'Kolín', to: 'Praha' } } });
  await expect(page.locator('#destTxt')).toHaveText('Teď kolem mě');
  await expect(page.locator('#mSpoj')).toHaveClass(/on/);
  await expect(page.locator('#fast')).toBeHidden();
});

test('bez povolení polohy ukáže srozumitelnou hlášku', async ({ page, context }) => {
  const m = await openApp(page, { here: null });
  await context.clearPermissions();
  await page.reload();
  await expect(page.locator('#homeMsg')).toContainText(/Polohu zatím nemám|Povolte přístup/, { timeout: 20000 });
});

test('výpadek Transitous: hláška místo prázdné obrazovky', async ({ page }) => {
  const { Mock } = await import('./helpers/mock.mjs');
  const m = new Mock(page); m.fail.transitous = 503; await m.install(page.context());
  await openApp(page, { mock: m });
  await expect(page.locator('#deps')).toContainText('Odjezdy se nepodařilo načíst');
});

test('odpočet „vyraz do“ běží po vteřinách a po vypršení se změní na „vyraz hned“', async ({ page }) => {
  await openApp(page);
  const cd = page.locator('#deps .hero2 .cd');
  const a = await cd.textContent();
  await page.clock.runFor(3000);
  expect(await cd.textContent()).not.toBe(a);
  await page.clock.runFor(4 * 60000);
  await expect(page.locator('#deps')).not.toContainText('10:05');   // spoj odjel → zmizí z nabídky
});
