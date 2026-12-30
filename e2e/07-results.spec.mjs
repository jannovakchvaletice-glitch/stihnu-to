// 7. Výsledky: historie, body, statistiky, sdílení, žebříček (proti lokálnímu workeru se skutečným KV)
import { test, expect } from '@playwright/test';
import { openApp, watchErrors } from './helpers/mock.mjs';

const H = 3600e3;
const mkRuns = (now) => [
  { id: now - 1 * H, date: now - 1 * H, stop: 'Kutná Hora hl.n., nást. 2', from: 'Masarykova, Kutná Hora', mode: 'LONG_DISTANCE', line: 'R9', head: 'Praha hl.n.', dep: now - 1 * H + 20000, status: 'ok', dur: 480, dist: 1200, avg: 9, maxV: 14.2, margin: 20, trace: '_p~iF~ps|U_ulLnnqC', pts: 65 },
  { id: now - 5 * H, date: now - 5 * H, stop: 'Kolín', mode: 'BUS', line: '801', head: 'Kolín', dep: now - 5 * H - 40000, status: 'missed', dur: 300, dist: 600, avg: 7.2, maxV: 10, margin: -40, trace: '', pts: 0 },
  { id: now - 30 * H, date: now - 30 * H, stop: 'Kutná Hora město', mode: 'REGIONAL_RAIL', line: 'S28', head: 'Kolín', dep: now - 30 * H + 90000, status: 'ok', dur: 400, dist: 700, avg: 6.3, maxV: 9, margin: 90, trace: '', pts: 27 },
  { id: now - 12 * 24 * H, date: now - 12 * 24 * H, stop: 'Čáslav', mode: 'BUS', line: '381', head: '', dep: 0, status: 'ok', dur: 200, dist: 400, avg: 7.2, maxV: 9, margin: 200, trace: '', pts: 17 },
  { id: now - 2 * H, date: now - 2 * H, stop: 'Sedlec', line: 'X', head: '', dep: 0, status: 'ok', dur: 10, dist: 400, avg: 144, maxV: 0, margin: 5, trace: '', pts: 0, flag: 'gps' },
];

test('Moje výsledky: souhrn, období, rekordy, historie, sdílení doběhu i souhrnu, kopie dat, smazání', async ({ page }) => {
  const errs = watchErrors(page); const now = Date.now();
  await openApp(page, { time: null, url: '/app/?view=vysledky', storage: { runs: mkRuns(now).sort((a, b) => b.date - a.date) } });
  await expect(page.locator('#stats')).toBeVisible();
  await expect(page.locator('#stN')).toHaveText('5');
  await expect(page.locator('#stOk')).toHaveText('80 %');
  await expect(page.locator('#stPts')).toHaveText('109');
  await expect(page.locator('#stStreak')).toHaveText('2');             // od nejnovějšího: ok, ok(gps), pak „Ujelo“
  await expect(page.locator('#stBoard li')).toHaveCount(3);            // doběh s chybou GPS se do žebříčku nepočítá
  await expect(page.locator('#stBoard li').first()).toContainText('R9');
  await expect(page.locator('#stHist li')).toHaveCount(5);
  await expect(page.locator('#stHist')).toContainText('bez bodů – chyba GPS');
  await expect(page.locator('#stHist')).toContainText('Ujelo');
  await expect(page.locator('#stRecs')).toContainText('Za pět dvanáct');
  await page.locator('#stPer [data-p="7"]').click();
  await expect(page.locator('#stN')).toHaveText('4');
  await page.locator('#stPer [data-p="0"]').click();
  await page.screenshot({ path: 'docs/test-report/07-vysledky.png', fullPage: true });
  // sdílení jednoho doběhu
  await page.locator('#stHist [data-share]').first().click();
  let sh = await page.evaluate(() => window.__t.shared.pop());
  expect(sh.text).toContain('✅ Stihl jsem vlak R9 (směr Praha hl.n.)!'); expect(sh.text).toContain('Z: Masarykova, Kutná Hora'); expect(sh.text).toContain('Na: Kutná Hora hl.n. · odjezd'); expect(sh.text).toContain('+65 bodů');
  expect(sh.text).not.toContain('nást.');
  // sdílení souhrnu
  await page.locator('#stShare').click();
  sh = await page.evaluate(() => window.__t.shared.pop());
  expect(sh.text).toContain('Stihnuto 4 z 5 spojů (80 %)'); expect(sh.text).toContain('109 bodů');
  await page.locator('#stExport').click();
  expect(JSON.parse(await page.evaluate(() => window.__t.clip.pop())).length).toBe(5);
  // smazání s potvrzením
  await page.locator('#stClear').click();
  await expect(page.locator('#stClear')).toHaveText('Opravdu smazat vše?');
  await expect(page.locator('#stN')).toHaveText('5');
  await page.locator('#stClear').click();
  await expect(page.locator('#stN')).toHaveText('0');
  await expect(page.locator('#stHist')).toContainText('Historie je prázdná');
  expect(errs).toEqual([]);
});

test('žebříček: registrace přezdívky, odeslání doběhů z posledních 3 dnů, období 7/30/vše, přehledy, smazání účtu', async ({ page }) => {
  const errs = watchErrors(page); const now = Date.now(), nick = 'Test ' + String(now).slice(-7);
  await openApp(page, { time: null, url: '/app/?view=vysledky', ip: '10.7.0.' + (now % 250), storage: { runs: mkRuns(now).sort((a, b) => b.date - a.date) } });
  await page.locator('#stTab [data-t="comm"]').click();
  await expect(page.locator('#kJoin')).toBeVisible();
  await page.fill('#kNick', 'x'); await page.locator('#kJoinBtn').click();
  await expect(page.locator('#kMsg')).toContainText('3 až 20 znaků');
  await page.fill('#kNick', '<b>zlo</b>'); await page.locator('#kJoinBtn').click();
  await expect(page.locator('#kMsg')).toContainText('jen písmena');
  await page.fill('#kNick', nick); await page.locator('#kJoinBtn').click();
  await expect(page.locator('#kBoard')).toBeVisible();
  await expect(page.locator('#kMe .nick')).toHaveText(nick);
  // odeslány jen doběhy z posledních 3 dnů bez chyby GPS: R9 (65 b.), 801 (ujelo, 0 b.), S28 (27 b.)
  await expect(page.locator('#kList li.me')).toContainText(nick + ' (vy)');
  await expect(page.locator('#kList li.me')).toContainText('2 stihnutých z 3');
  await expect(page.locator('#kList li.me .pts')).toContainText('92');
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('stihnu.outbox')))).toEqual([]);
  const acct = await page.evaluate(() => JSON.parse(localStorage.getItem('stihnu.acct')));
  expect(acct.token).toMatch(/^[0-9a-f]{48}$/);
  await page.locator('#kSub [data-s="runs"]').click();
  await expect(page.locator('#kList li.me').first()).toContainText('R9 · Kutná Hora hl.n.');
  await page.locator('#kSub [data-s="stations"]').click();
  await expect(page.locator('#kList')).toContainText('Král: ' + nick);
  await page.locator('#kPer [data-p="30"]').click(); await expect(page.locator('#kPer [data-p="30"]')).toHaveClass(/on/);
  await page.locator('#kPer [data-p="0"]').click(); await expect(page.locator('#kList')).toContainText(nick);
  await page.locator('#kSub [data-s="players"]').click();
  await page.screenshot({ path: 'docs/test-report/07-zebricek.png' });
  // stejná přezdívka podruhé (jiné zařízení) → obsazeno
  const r = await page.request.post('/api/register', { data: { nick: nick.toUpperCase() }, headers: { 'cf-connecting-ip': '10.7.1.1' } });
  expect(r.status()).toBe(409);
  // odebrání ze žebříčku s potvrzením
  await page.locator('#kLeave').click();
  await expect(page.locator('#kLeave')).toHaveText('Opravdu smazat můj účet a body?');
  await page.locator('#kLeave').click();
  await expect(page.locator('#kMsg')).toContainText('smazána');
  await expect(page.locator('#kJoin')).toBeVisible();
  const b = await (await page.request.get('/api/board?days=0', { headers: { 'cf-connecting-ip': '10.7.1.2' } })).json();
  expect(b.players.some(p => p.nick === nick)).toBe(false);
  expect(errs).toEqual([]);
});
