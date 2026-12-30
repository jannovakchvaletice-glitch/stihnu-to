// Výkon, přístupnost, mobilní šířky, tmavý režim, bezpečnost (XSS, hlavičky)
import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import zlib from 'node:zlib';
import { openApp, tapMap, Mock, STOPS, trip, ME, T0, watchErrors } from './helpers/mock.mjs';

const many = (n) => (m, now) => Array.from({ length: n }, (_, i) => {
  const a = [ME[0] - 0.02 + (i % 10) * 0.004, ME[1] - 0.03 + Math.floor(i / 10) * 0.006], ph = ((now / 1000) % 600) / 600;
  return { trips: [{ tripId: 'perf_' + i, routeShortName: String(100 + i), displayName: 'Os ' + (9000 + i) }], mode: 'REGIONAL_RAIL', realTime: true,
    departure: new Date(now - 300000).toISOString(), arrival: new Date(now + 300000).toISOString(), scheduledDeparture: new Date(now - 300000).toISOString(), scheduledArrival: new Date(now + 300000).toISOString(),
    from: { name: 'A' }, to: { name: 'B' }, polyline: enc([a, [a[0] + 0.01, a[1] + 0.02]]) } });
function enc(pts) { let o = '', pl = 0, po = 0; const e = (v) => { v = v < 0 ? ~(v << 1) : v << 1; let s = ''; while (v >= 0x20) { s += String.fromCharCode((0x20 | (v & 0x1f)) + 63); v >>= 5 } return s + String.fromCharCode(v + 63) };
  for (const [la, lo] of pts) { const a = Math.round(la * 1e5), b = Math.round(lo * 1e5); o += e(a - pl) + e(b - po); pl = a; po = b } return o }

test('výkon: velikost aplikace a doba načtení', async ({ page, request }) => {
  const sizes = {};
  for (const u of ['/app/', '/app/sw.js', '/app/manifest.json', '/app/mapa-kh.json', '/', '/vyvoj/', '/mapa/', '/admin/']) { const b = await (await request.get(u)).body(); sizes[u] = [b.length, zlib.gzipSync(b).length, zlib.brotliCompressSync(b).length] }
  console.log('MĚŘENÍ velikosti [bajty, gzip, brotli]:', JSON.stringify(sizes));
  const t = Date.now(); await openApp(page, { time: null }); await expect(page.locator('#deps li.d').first()).toBeVisible();
  const nav = await page.evaluate(() => { const n = performance.getEntriesByType('navigation')[0], p = performance.getEntriesByType('paint'); return { dcl: Math.round(n.domContentLoadedEventEnd), load: Math.round(n.loadEventEnd), fcp: Math.round(p.find(x => x.name === 'first-contentful-paint')?.startTime || 0) } });
  console.log('MĚŘENÍ načtení (místní server, podvržené služby):', JSON.stringify(nav), 'do zobrazení odjezdů ms:', Date.now() - t);
  expect(sizes['/app/'][1]).toBeLessThan(120000);
});

for (const n of [5, 60]) test(`výkon: cena překreslování mapy (${n} vozidel) a růst paměti`, async ({ page }) => {
  test.setTimeout(120000);
  const m = new Mock(page, { t0: Date.now() }); await m.install(page.context()); m.vehicles = many(n);
  await openApp(page, { time: null, mock: m, storage: { vehBus: true } });
  await page.waitForTimeout(3000);
  const cdp = await page.context().newCDPSession(page); await cdp.send('Performance.enable');
  const get = async () => Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map(x => [x.name, x.value]));
  await cdp.send('HeapProfiler.collectGarbage'); const a = await get(); const shown = await page.evaluate(() => document.querySelectorAll('.veh').length);
  await page.waitForTimeout(30000);
  await cdp.send('HeapProfiler.collectGarbage'); const b = await get();
  const r = { vozidelVMapě: shown, skriptMsZaS: +((b.ScriptDuration - a.ScriptDuration) * 1000 / 30).toFixed(1), layoutMsZaS: +((b.LayoutDuration - a.LayoutDuration) * 1000 / 30).toFixed(1), stylMsZaS: +((b.RecalcStyleDuration - a.RecalcStyleDuration) * 1000 / 30).toFixed(1), celkemMsZaS: +((b.TaskDuration - a.TaskDuration) * 1000 / 30).toFixed(1),
    haldaMB: [+(a.JSHeapUsedSize / 1e6).toFixed(2), +(b.JSHeapUsedSize / 1e6).toFixed(2)], uzlyDOM: [a.Nodes, b.Nodes], posluchače: [a.JSEventListeners, b.JSEventListeners] };
  console.log(`MĚŘENÍ výkon ${n} vozidel (30 s):`, JSON.stringify(r));
  expect(r.celkemMsZaS).toBeLessThan(250);                       // méně než čtvrtina jádra (stolní procesor; telefon je několikrát pomalejší)
  expect(b.Nodes - a.Nodes).toBeLessThan(200); expect(b.JSEventListeners - a.JSEventListeners).toBeLessThan(50);
});

test('provoz v klidu: počty dotazů za minutu na úvodní obrazovce (popředí)', async ({ page }) => {
  test.setTimeout(120000);
  const m = await openApp(page, { time: null });
  await expect(page.locator('#deps li.d').first()).toBeVisible(); await page.waitForTimeout(2000); const t = Date.now();
  await page.waitForTimeout(60000);
  console.log('MĚŘENÍ klid – dotazů za minutu:', JSON.stringify(m.perMinute(t, Date.now())));
});

for (const w of [320, 360, 390, 430]) test(`[PŘÍSTUPNOST A1] šířka ${w} px: nic nepřetéká vodorovně, ovládací prvky mají dostatečnou velikost`, async ({ page }) => {
  await page.setViewportSize({ width: w, height: 800 });
  await openApp(page);
  await expect(page.locator('#deps li.d').first()).toBeVisible();
  const check = async (label) => { const r = await page.evaluate(() => { const vis = (e) => { const b = e.getBoundingClientRect(), s = getComputedStyle(e); return b.width > 0 && b.height > 0 && s.visibility !== 'hidden' && e.offsetParent !== null };
      const small = [...document.querySelectorAll('button,a[href],input,select,[data-act],[data-go],.x')].filter(vis).map(e => { const b = e.getBoundingClientRect(); return { t: (e.id || e.className || e.tagName) + ':' + (e.textContent || '').trim().slice(0, 14), w: Math.round(b.width), h: Math.round(b.height) } }).filter(x => x.w < 44 || x.h < 44);
      return { over: document.documentElement.scrollWidth - innerWidth, small24: small.filter(x => x.w < 24 || x.h < 24), small44: small.length, list: small.slice(0, 40) } });
    console.log(`MĚŘENÍ ${w}px ${label}: přetečení ${r.over}px, prvků <44px: ${r.small44}, <24px: ${JSON.stringify(r.small24)}; ${w === 390 ? JSON.stringify(r.list) : ''}`); expect.soft(r.over, label + ' vodorovné přetečení').toBeLessThanOrEqual(0); expect.soft(r.small24.length, label + ' prvky menší než 24 px (WCAG 2.5.8)').toBe(0) };
  await check('odjezdy');
  await page.locator('#mConn').click(); await page.fill('#cTo', 'Praha hl.n.'); await page.locator('#cf button[type=submit]').click(); await expect(page.locator('#conns li.cn')).toHaveCount(1); await check('spojení');
  await page.locator('#setOpen').click(); await check('nastavení');
  if (w === 320) await page.screenshot({ path: 'docs/test-report/14-sirka-320.png' });
});

for (const scheme of ['light', 'dark']) test(`[PŘÍSTUPNOST A2] přístupnost (axe) – režim ${scheme}: úvodní obrazovka, spojení, nastavení, navádění`, async ({ page }) => {
  await page.emulateMedia({ colorScheme: scheme });
  await openApp(page);
  await expect(page.locator('#deps li.d').first()).toBeVisible();
  const run = async (label) => { const r = await new AxeBuilder({ page }).exclude('.leaflet-container').analyze();
    const v = r.violations.map(x => ({ id: x.id, dopad: x.impact, n: x.nodes.length, př: x.nodes.slice(0, 3).map(n => n.target.join(' ') + (n.any[0]?.data?.contrastRatio ? ' (' + n.any[0].data.contrastRatio + ':1)' : '')) }));
    console.log(`MĚŘENÍ axe ${scheme} ${label}:`, JSON.stringify(v)); return v.filter(x => x.dopad === 'critical' || x.dopad === 'serious') };
  const bad = [];
  bad.push(...await run('odjezdy'));
  if (scheme === 'dark') await page.screenshot({ path: 'docs/test-report/14-tmavy-rezim.png' });
  await page.locator('#deps .hero2 .go2').click(); await expect(page.locator('#run')).toBeVisible(); bad.push(...await run('navádění')); await page.locator('#stop').click();
  await page.locator('#setOpen').click(); bad.push(...await run('nastavení'));
  expect.soft(bad.map(x => x.id + '×' + x.n)).toEqual([]);
});

test('[PŘÍSTUPNOST A3] ovládání klávesnicí a čtečkou: řádky odjezdů a mazací křížky jsou dosažitelné', async ({ page }) => {
  await openApp(page);
  await expect(page.locator('#deps li.d').first()).toBeVisible();
  const r = await page.evaluate(() => { const li = [...document.querySelectorAll('#deps li.d')], f = (e) => e.tabIndex >= 0 || ['BUTTON', 'A', 'INPUT'].includes(e.tagName);
    return { řádků: li.length, dosažitelných: li.filter(e => f(e) || [...e.querySelectorAll('*')].some(f)).length, sRolí: li.filter(e => e.getAttribute('role')).length, lang: document.documentElement.lang, live: document.querySelectorAll('[aria-live]').length } });
  console.log('MĚŘENÍ klávesnice/čtečka:', JSON.stringify(r));
  expect(r.lang).toBe('cs');
  expect.soft(r.dosažitelných, 'řádky odjezdů dosažitelné klávesnicí').toBe(r.řádků);
});

test('[CHYBA B11] XSS: název zastávky z jízdních řádů se nesmí vykonat jako HTML (popisek v mapě)', async ({ page }) => {
  const m = new Mock(page); await m.install(page.context()); const evil = '<img src=x onerror="window.__xss=(window.__xss||0)+1">';
  m.stops = m.stops.map(s => s.id === 'cz-bus-near' ? { ...s, name: 'Na Valech' + evil } : s);
  const errs = watchErrors(page);
  await openApp(page, { mock: m });
  await expect(page.locator('#deps li.d').first()).toBeVisible();
  await tapMap(page, STOPS.bus.lat, STOPS.bus.lon);                         // klepnutí na zastávku v mapě → chooseStop → bindTooltip(st.name)
  await expect(page.locator('.leaflet-tooltip.stl').first()).toBeVisible();
  console.log('ZJIŠTĚNÍ popisek:', await page.locator('.leaflet-tooltip.stl').first().innerHTML());
  await page.locator('#mConn').click(); await page.fill('#cTo', 'Praha hl.n.'); await page.locator('#cf button[type=submit]').click(); await page.waitForTimeout(800);
  await page.locator('#setOpen').click(); await page.waitForTimeout(300);
  const x = await page.evaluate(() => ({ xss: window.__xss || 0, imgs: document.querySelectorAll('img[src="x"]').length }));
  console.log('ZJIŠTĚNÍ XSS:', JSON.stringify(x));
  expect(x).toEqual({ xss: 0, imgs: 0 });
});

test('XSS: nepřátelské texty v odjezdech, zpožděních, výsledcích hledání a v žebříčku se zobrazí jako text', async ({ page }) => {
  const m = new Mock(page); await m.install(page.context()); const evil = '<img src=x onerror="window.__xss=1">';
  m.trips = m.trips.map(t => ({ ...t, headsign: (t.headsign || 'X') + evil, displayName: (t.displayName || t.line) + evil }));
  m.geo = () => ({ results: [{ name: 'Místo' + evil, label: 'Ulice' + evil, lat: 49.96, lon: 15.29 }] });
  await openApp(page, { mock: m, storage: {} });
  await expect(page.locator('#deps li.d').first()).toBeVisible();
  await page.fill('#q', 'cokoli'); await page.locator('#sf button[type=submit]').click(); await page.waitForTimeout(800);
  expect(await page.evaluate(() => ({ xss: window.__xss || 0, imgs: document.querySelectorAll('img[src="x"]').length }))).toEqual({ xss: 0, imgs: 0 });
});

test('[DOPORUČENÍ S1] bezpečnostní hlavičky: CSP, X-Content-Type-Options, Referrer-Policy, zákaz vložení do rámce', async ({ request }) => {
  const out = {};
  for (const u of ['/app/', '/admin/', '/', '/api/board']) { const h = (await request.get(u)).headers(); out[u] = { csp: h['content-security-policy'] || null, nosniff: h['x-content-type-options'] || null, referrer: h['referrer-policy'] || null, frame: h['x-frame-options'] || null, cache: h['cache-control'] || null, cors: h['access-control-allow-origin'] || null } }
  console.log('MĚŘENÍ hlavičky:', JSON.stringify(out));
  expect.soft(out['/admin/'].nosniff, 'X-Content-Type-Options na /admin/').toBe('nosniff');
  expect.soft(out['/app/'].nosniff, 'X-Content-Type-Options na /app/').toBe('nosniff');
  expect.soft(!!(out['/admin/'].csp || out['/admin/'].frame), 'správa nesmí jít vložit do cizího rámce').toBe(true);
});

test('tajné údaje nejsou ve veřejných souborech ani v odpovědích API', async ({ request }) => {
  for (const u of ['/app/', '/admin/', '/mapa/', '/', '/vyvoj/', '/app/sw.js']) { const t = await (await request.get(u)).text();
    expect(t, u).not.toMatch(/x-access-token|GOLEMIO_TOKEN\s*[:=]\s*['"][^'"]{10,}|eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}/) }
  const g = await request.get('/api/gps?lat=50.08&lon=14.43'); expect(JSON.stringify(await g.json().catch(() => ({})))).not.toMatch(/token|eyJ/i);
});
