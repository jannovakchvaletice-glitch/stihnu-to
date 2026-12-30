// 9. Nastavení: verze, kontrola aktualizace, odkazy
import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import { openApp } from './helpers/mock.mjs';

const html = fs.readFileSync('public/app/index.html', 'utf8'), sw = fs.readFileSync('public/app/sw.js', 'utf8'), vyvoj = fs.readFileSync('public/vyvoj/index.html', 'utf8');
const APP_VER = html.match(/const APP_VER='(\d+)'/)[1];

test('číslo verze v aplikaci, v sw.js a na stránce /vyvoj se shoduje', () => {
  expect(sw.match(/stihnu-v(\d+)/)[1]).toBe(APP_VER);
  expect(vyvoj.match(/<h2>Verze (\d+)<\/h2>[^\n]*AKTUÁLNÍ/)[1]).toBe(APP_VER);
});

test('Nastavení: verze, „Zkontrolovat aktualizaci“, „Co je nového“, „O aplikaci“ vede na úvodní stránku', async ({ page }) => {
  await openApp(page);
  await page.locator('#setOpen').click();
  await expect(page.locator('#settings')).toBeVisible();
  await expect(page.locator('#verNo')).toHaveText(APP_VER);
  await page.locator('#updChk').click();
  await expect(page.locator('#updMsg')).toHaveText('– máte nejnovější verzi');
  const about = page.locator('#settings a', { hasText: 'O aplikaci' });
  // úvodní stránka je mimo rozsah (scope /app/) nainstalované aplikace → otevře se v prohlížeči, ne v aplikaci
  expect(await about.evaluate(a => [a.href, a.target, a.rel])).toEqual(['https://stihnuto.app/', '_blank', 'noopener']);
  expect(new URL(await about.getAttribute('href')).pathname.startsWith('/app')).toBe(false);
  expect(await page.locator('#settings a', { hasText: 'Co je nového' }).getAttribute('href')).toBe('https://stihnuto.app/vyvoj/');
  await page.screenshot({ path: 'docs/test-report/09-nastaveni.png', fullPage: true });
  // nastavení tempa se uloží
  await page.fill('#vw', '5.5'); await page.locator('#vw').dispatchEvent('change');
  expect(await page.evaluate(() => localStorage.getItem('stihnu.vw'))).toBe('5.5');
  await page.locator('#setBack').click();
  await expect(page.locator('#home')).toBeVisible();
});

test('[CHYBA B3] ukázkový režim ?demo=1: po startu ukáže nejbližší odjezd; bez sítě k jízdním řádům, mapa z vloženého souboru, navádění posuvníkem', async ({ page }) => {
  const m = await openApp(page, { url: '/app/?demo=1' });
  await expect(page.locator('#demoBar')).toBeVisible();
  await expect(page.locator('#deps .hero2')).toBeVisible();
  await page.locator('#deps .hero2 .go2').click();
  await expect(page.locator('#simBox')).toBeVisible();
  await page.clock.runFor(3000);
  await expect(page.locator('#verdict')).not.toHaveText('…');
  expect(m.count('transitous')).toBe(0); expect(m.count('osrm')).toBe(0); expect(m.count('tiles')).toBe(0); expect(m.count('api', 'gps')).toBe(0); expect(m.count('nominatim')).toBe(0);
  await page.screenshot({ path: 'docs/test-report/09-ukazka.png' });
});
