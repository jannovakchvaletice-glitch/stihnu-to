// Podvržené externí služby pro testy aplikace „Stihnu to?“.
// Tvar odpovědí odpovídá tomu, co čte klient v public/app/index.html (Transitous/MOTIS v5, OSRM, Nominatim, /api/gps, /api/geo).
// POZOR: tvar je odvozen z kódu klienta, nikoli ověřen proti živým službám.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const LEAFLET = fs.readFileSync(path.join(ROOT, 'node_modules/leaflet/dist/leaflet.js'));
const PNG1 = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

/** Pevný čas testů: pondělí 15. 6. 2026 10:00 SELČ */
export const T0 = Date.parse('2026-06-15T10:00:00+02:00');
export const ME = [49.95, 15.27];
export const min = (m) => m * 60000;

export function encPoly(pts, precision = 5) {
  const f = 10 ** precision; let o = '', pl = 0, pn = 0;
  const e = (v) => { v = v < 0 ? ~(v << 1) : v << 1; let s = ''; while (v >= 32) { s += String.fromCharCode((32 | (v & 31)) + 63); v >>= 5 } return s + String.fromCharCode(v + 63) };
  for (const [a, b] of pts) { const la = Math.round(a * f), ln = Math.round(b * f); o += e(la - pl) + e(ln - pn); pl = la; pn = ln }
  return o;
}
export function hav(a, b) {
  const R = 6371000, r = Math.PI / 180, x = Math.sin((b[0] - a[0]) * r / 2) ** 2 + Math.cos(a[0] * r) * Math.cos(b[0] * r) * Math.sin((b[1] - a[1]) * r / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}
/** úsečka rozdělená na n dílů (tvar trasy) */
export function line(a, b, n = 10) { const o = []; for (let i = 0; i <= n; i++) o.push([a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n]); return o }

export const STOPS = {
  bus: { id: 'cz-bus-near', name: 'Kutná Hora, Na Valech', lat: 49.9508, lon: 15.2712, modes: ['BUS'] },
  khm: { id: 'cz-khm', name: 'Kutná Hora město', lat: 49.94986, lon: 15.27735, modes: ['REGIONAL_RAIL'] },
  khh: { id: 'cz-khh', name: 'Kutná Hora hl.n.', lat: 49.96195, lon: 15.30065, modes: ['REGIONAL_RAIL', 'BUS'] },
  kol: { id: 'cz-kol', name: 'Kolín', lat: 50.0268, lon: 15.203, modes: ['REGIONAL_RAIL'] },
  prg: { id: 'cz-prg', name: 'Praha hl.n.', lat: 50.0831, lon: 14.4353, modes: ['REGIONAL_RAIL', 'LONG_DISTANCE'] },
  far: { id: 'cz-far', name: 'Kutná Hora, Sedlec', lat: 49.9585, lon: 15.2905, modes: ['BUS'] },
};

/** Spoj: stops = [[klíč zastávky, minuta příjezdu podle řádu, minuta odjezdu podle řádu]], delay v minutách */
export function trip(o) {
  return { mode: 'BUS', agency: 'ČSAD Test', realTime: true, delay: 0, track: '', headsign: STOPS[o.stops[o.stops.length - 1][0]].name, ...o };
}
export const DEFAULT_TRIPS = () => [
  trip({ id: '20260615_10:00_cz-CISJR_801_a', line: '801', stops: [['bus', 0.5, 0.5], ['khh', 14, 14]] }),                    // za půl minuty – nestihnutelný
  trip({ id: '20260615_10:03_cz-CISJR_801_b', line: '801', delay: 2, stops: [['bus', 3, 3], ['far', 9, 9], ['khh', 15, 15]] }), // řád 10:03, +2 → 10:05
  trip({ id: '20260615_10:12_cz-CISJR_802_a', line: '802', stops: [['bus', 12, 12], ['kol', 45, 45]] }),
  trip({ id: '20260615_10:09_cz-CD_9123', line: 'S28', displayName: 'S28 (Os 9123)', mode: 'REGIONAL_RAIL', agency: 'České dráhy', track: '1', stops: [['khm', 9, 9], ['khh', 17, 17]] }),
  trip({ id: '20260615_10:25_cz-CD_980', line: 'R9', tripShortName: 'R 980 Jan Perner', mode: 'LONG_DISTANCE', agency: 'České dráhy', delay: 5, track: '2', stops: [['khh', 25, 25], ['kol', 38, 39], ['prg', 85, 85]] }),
  trip({ id: '20260615_10:40_cz-CISJR_801_c', line: '801', stops: [['bus', 40, 40], ['khh', 53, 53]] }),
];

export class Mock {
  constructor(page, { t0 = T0, base = 'http://127.0.0.1:8799' } = {}) {
    this.page = page; this.t0 = t0; this.base = base;
    this.trips = DEFAULT_TRIPS();
    this.stops = Object.values(STOPS);
    this.calls = [];               // {svc, ep, url, t}
    this.gps = null;               // null → /api/gps odpoví 503 (jako bez klíče); pole → vozidla
    this.geo = null;               // funkce (q) → pole výsledků; null → výchozí
    this.fail = {};                // např. {transitous: 500, osrm: true}
    this.plan = null;              // funkce (params, mock) → {itineraries, nextPageCursor}
    this.vehicles = null;          // funkce (mock) → pole map/trips; null → podle this.trips
    this.offline = false;
  }
  iso(ms) { return new Date(ms).toISOString() }
  at(m) { return this.t0 + min(m) }
  async now() { try { return await this.page.evaluate(() => Date.now()) } catch { return Date.now() } }
  count(svc, ep) { return this.calls.filter(c => c.svc === svc && (!ep || c.ep === ep)).length }
  reset() { this.calls.length = 0 }
  perMinute(sinceMs, untilMs) {
    const m = {}; for (const c of this.calls) { if (c.t < sinceMs || c.t > untilMs) continue; const k = c.svc + (c.ep ? ' ' + c.ep : ''); m[k] = (m[k] || 0) + 1 }
    const mins = Math.max(1 / 60, (untilMs - sinceMs) / 60000); for (const k in m) m[k] = +(m[k] / mins).toFixed(2); return m;
  }
  stopOf(key) { return STOPS[key] || this.stops.find(s => s.id === key) }
  placeOf(t, i) { const [k, a, d] = t.stops[i], s = this.stopOf(k); return { name: s.name, stopId: s.id, lat: s.lat, lon: s.lon,
    arrival: this.iso(this.at(a + t.delay)), departure: this.iso(this.at(d + t.delay)), scheduledArrival: this.iso(this.at(a)), scheduledDeparture: this.iso(this.at(d)),
    track: i === 0 ? t.track : '', scheduledTrack: i === 0 ? t.track : '' } }
  meta(t) { return { mode: t.mode, realTime: t.realTime, headsign: t.headsign, agencyName: t.agency, routeShortName: t.line, displayName: t.displayName || t.line, tripShortName: t.tripShortName || '', tripId: t.id, cancelled: !!t.cancelled } }
  /** úsek jízdy pro v5/plan a v5/trip */
  leg(t, fromKey, toKey) {
    if (typeof t === 'string') t = this.trips.find(x => x.id === t);
    const i = fromKey ? t.stops.findIndex(s => s[0] === fromKey) : 0, j = toKey ? t.stops.findIndex(s => s[0] === toKey) : t.stops.length - 1;
    const from = this.placeOf(t, i), to = this.placeOf(t, j), pts = [];
    for (let k = i; k < j; k++) { const a = this.stopOf(t.stops[k][0]), b = this.stopOf(t.stops[k + 1][0]); pts.push(...line([a.lat, a.lon], [b.lat, b.lon], 8).slice(k > i ? 1 : 0)) }
    const inter = []; for (let k = i + 1; k < j; k++) inter.push(this.placeOf(t, k));
    return { ...this.meta(t), from, to, startTime: from.departure, endTime: to.arrival, scheduledStartTime: from.scheduledDeparture, scheduledEndTime: to.scheduledArrival,
      intermediateStops: inter, legGeometry: { points: encPoly(pts, 6), precision: 6 } };
  }
  walk(from, to, startMin, endMin) {
    const P = (p, n) => p.id ? { name: p.name, stopId: p.id, lat: p.lat, lon: p.lon } : { name: n, lat: p[0], lon: p[1] };
    const a = P(from, 'START'), b = P(to, 'END');
    return { mode: 'WALK', from: a, to: b, startTime: this.iso(this.at(startMin)), endTime: this.iso(this.at(endMin)), distance: Math.round(hav([a.lat, a.lon], [b.lat, b.lon]) * 1.2),
      legGeometry: { points: encPoly(line([a.lat, a.lon], [b.lat, b.lon], 3), 6), precision: 6 } };
  }
  itin(legs) { return { startTime: legs[0].startTime, endTime: legs[legs.length - 1].endTime, legs } }
  defaultPlan(q) {
    const T = id => this.trips.find(x => x.id.endsWith(id)), S = STOPS;
    const its = [
      this.itin([this.walk(ME, S.bus, 0, 3), this.leg(T('801_b'), 'bus', 'khh'), this.walk(S.khh, S.khh, 17, 20), this.leg(T('CD_980'), 'khh', 'prg'), this.walk(S.prg, [50.0835, 14.436], 90, 92)]),
      this.itin([this.walk(ME, S.khm, 0, 8), this.leg(T('CD_9123'), 'khm', 'khh'), this.walk(S.khh, S.khh, 17, 20), this.leg(T('CD_980'), 'khh', 'prg'), this.walk(S.prg, [50.0835, 14.436], 90, 92)]),
    ];
    return { itineraries: q.get('arriveBy') ? [] : its, nextPageCursor: null };
  }
  board(stopId, n) {
    const out = [];
    for (const t of this.trips) t.stops.forEach((s, i) => { if (this.stopOf(s[0]).id !== stopId || i === t.stops.length - 1) return; out.push({ ...this.meta(t), tripCancelled: false, place: this.placeOf(t, i) }) });
    return { stopTimes: out.sort((a, b) => Date.parse(a.place.departure) - Date.parse(b.place.departure)).slice(0, n) };
  }
  mapTrips(now) {
    if (this.vehicles) return this.vehicles(this, now);
    const out = [];
    for (const t of this.trips) { const dep = this.at(t.stops[0][2] + t.delay), arr = this.at(t.stops[t.stops.length - 1][1] + t.delay); if (now < dep - 60000 || now > arr + 240000) continue;
      const pts = []; for (let k = 0; k < t.stops.length - 1; k++) { const a = this.stopOf(t.stops[k][0]), b = this.stopOf(t.stops[k + 1][0]); pts.push(...line([a.lat, a.lon], [b.lat, b.lon], 8).slice(k ? 1 : 0)) }
      out.push({ trips: [{ tripId: t.id, routeShortName: t.line, displayName: t.displayName || t.line }], mode: t.mode, realTime: t.realTime, departure: this.iso(dep), arrival: this.iso(arr),
        scheduledDeparture: this.iso(dep - min(t.delay)), scheduledArrival: this.iso(arr - min(t.delay)), from: { name: this.stopOf(t.stops[0][0]).name }, to: { name: this.stopOf(t.stops[t.stops.length - 1][0]).name }, polyline: encPoly(pts, 5) }) }
    return out;
  }
  async transitous(url) {
    const ep = url.pathname.replace('/api/', ''), q = url.searchParams;
    if (ep === 'v1/reverse-geocode') { const [la, lo] = q.get('place').split(',').map(Number);
      return this.stops.map(s => ({ type: 'STOP', ...s, d: hav([la, lo], [s.lat, s.lon]) })).filter(s => s.d < 5000).sort((a, b) => a.d - b.d).map(({ d, ...s }) => s) }
    if (ep === 'v1/geocode') { const n = (x) => x.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(), t = n(q.get('text'));
      const hits = this.stops.filter(s => n(s.name).includes(t) || t.includes(n(s.name).split(' ')[0])).map(s => ({ type: 'STOP', id: s.id, name: s.name, lat: s.lat, lon: s.lon, country: 'CZ', areas: [] }));
      return q.get('type') === 'STOP' ? hits : hits.concat([{ type: 'PLACE', id: 'p1', name: q.get('text'), lat: 50.0835, lon: 14.436, country: 'CZ', areas: [{ adminLevel: 8, name: 'Praha' }] }]) }
    if (ep === 'v5/stoptimes') return this.board(q.get('stopId'), +q.get('n') || 20);
    if (ep === 'v5/plan') return (this.plan || ((p) => this.defaultPlan(p)))(q, this);
    if (ep === 'v5/trip') { const t = this.trips.find(x => x.id === q.get('tripId')); return t ? { legs: [this.leg(t)] } : { legs: [] } }
    if (ep === 'v5/map/trips') return this.mapTrips(await this.now());
    return null;
  }
  async install(context) {
    const json = (route, body, status = 200, headers = {}) => route.fulfill({ status, contentType: 'application/json; charset=utf-8', body: JSON.stringify(body), headers: { 'access-control-allow-origin': '*', ...headers } });
    const rec = async (svc, ep, url) => this.calls.push({ svc, ep, url: String(url), t: await this.now() });
    await context.route('https://cdnjs.cloudflare.com/**', r => this.offline ? r.abort('internetdisconnected') : r.fulfill({ contentType: 'application/javascript', body: LEAFLET }));
    await context.route(/https:\/\/fonts\.(googleapis|gstatic)\.com\/.*/, r => r.abort());
    await context.route('https://tile.openstreetmap.org/**', async r => { await rec('tiles', '', r.request().url()); this.offline ? r.abort('internetdisconnected') : r.fulfill({ contentType: 'image/png', body: PNG1 }) });
    await context.route('https://api.transitous.org/**', async r => { const u = new URL(r.request().url()), ep = u.pathname.replace('/api/', ''); await rec('transitous', ep, u);
      if (this.offline) return r.abort('internetdisconnected');
      if (this.fail.transitous) return json(r, { error: 'x' }, this.fail.transitous);
      const body = await this.transitous(u); return body == null ? json(r, { error: 'neznámý endpoint v mocku: ' + ep }, 404) : json(r, body) });
    await context.route('https://routing.openstreetmap.de/**', async r => { const u = new URL(r.request().url()); await rec('osrm', '', u);
      if (this.offline) return r.abort('internetdisconnected');
      if (this.fail.osrm) return json(r, { code: 'NoRoute', routes: [] });
      const m = u.pathname.match(/foot\/([\d.-]+),([\d.-]+);([\d.-]+),([\d.-]+)/), a = [+m[2], +m[1]], b = [+m[4], +m[3]];
      // trasa „po ulicích“: o 20 % delší než vzdušná čára (jedno zalomení)
      const mid = [(a[0] + b[0]) / 2 + (b[1] - a[1]) * .33, (a[1] + b[1]) / 2 - (b[0] - a[0]) * .33];
      return json(r, { code: 'Ok', routes: [{ geometry: { type: 'LineString', coordinates: [...line(a, mid, 4), ...line(mid, b, 4).slice(1)].map(p => [p[1], p[0]]) } }] }) });
    await context.route('https://nominatim.openstreetmap.org/**', async r => { const u = new URL(r.request().url()); await rec('nominatim', u.pathname.slice(1), u);
      if (this.offline) return r.abort('internetdisconnected');
      return u.pathname === '/reverse' ? json(r, { name: '', display_name: 'Testovací ulice, Kutná Hora', address: { road: 'Testovací ulice', town: 'Kutná Hora' } }) : json(r, []) });
    await context.route('**/api/gps*', async r => { const u = new URL(r.request().url()); await rec('api', 'gps', u);
      if (this.offline) return r.abort('internetdisconnected');
      if (!this.gps) return json(r, { error: 'GPS není nastaveno.' }, 503);
      const trip = u.searchParams.get('trip'), list = typeof this.gps === 'function' ? this.gps(await this.now()) : this.gps;
      return json(r, { at: await this.now(), src: 'test', v: trip ? list.filter(x => x.t === trip) : list }) });
    await context.route('**/api/geo*', async r => { const u = new URL(r.request().url()); await rec('api', 'geo', u);
      if (this.offline) return r.abort('internetdisconnected');
      const q = u.searchParams.get('q') || '';
      return json(r, this.geo ? this.geo(q) : [{ name: q, display_name: q + ', Praha', lat: 50.0835, lon: 14.436, src: 'test' }]) });
    return this;
  }
}

/** Háčky vložené do stránky před startem aplikace: přístup k mapám Leaflet, záznam hlasu, vibrací, sdílení, řízená poloha, sledování Workeru. */
function hooks(opt) {
  window.__t = { said: [], vib: [], shared: [], clip: [], workers: [], notif: [], media: null, freeze: false };
  let _L; Object.defineProperty(window, 'L', { configurable: true, get() { return _L }, set(v) { _L = v; if (v && v.map && !v.__w) { v.__w = 1; const om = v.map; window.__maps = []; v.map = function (...a) { const m = om.apply(this, a); window.__maps.push(m); return m } } } });
  // hlas
  const synth = { cancel() {}, getVoices() { return [] }, speak(u) { window.__t.said.push(u.text) } };
  try { Object.defineProperty(window, 'speechSynthesis', { configurable: true, get: () => synth }) } catch (e) {}
  window.SpeechSynthesisUtterance = function (t) { this.text = t };
  navigator.vibrate = (p) => { window.__t.vib.push(p); return true };
  navigator.share = async (d) => { window.__t.shared.push(d) };
  try { Object.defineProperty(navigator, 'clipboard', { configurable: true, get: () => ({ writeText: async (t) => { window.__t.clip.push(t) } }) }) } catch (e) {}
  // Worker (časovač pro zamčený telefon)
  const OW = window.Worker; window.Worker = function (...a) { const w = new OW(...a), rec = { alive: true, msgs: 0 }; window.__t.workers.push(rec); w.addEventListener('message', () => rec.msgs++); const ot = w.terminate.bind(w); w.terminate = () => { rec.alive = false; ot() }; return w };
  // „zmrazení“ běžných časovačů hlavního vlákna (jako na zamčeném telefonu) – Worker běží dál
  const si = window.setInterval.bind(window); window.setInterval = (fn, ms, ...x) => si(() => { if (!window.__t.freeze) fn(...x) }, ms);
  // hlasové zadání
  if (opt.speechRec) { window.SpeechRecognition = function () { const r = this; r.start = () => setTimeout(() => { r.onresult && r.onresult({ results: [[{ transcript: window.__t.heard || '' }]] }); r.onend && r.onend() }, 10) } }
  // řízená poloha (místo skutečného Geolocation API)
  if (opt.fakeGeo) {
    const G = { pos: opt.fakeGeo, watchers: new Map(), id: 0, speed: null, acc: 8,
      mk() { return { coords: { latitude: G.pos[0], longitude: G.pos[1], accuracy: G.acc, speed: G.speed }, timestamp: Date.now() } },
      emit(lat, lon, speed = null, acc = 8) { G.pos = [lat, lon]; G.speed = speed; G.acc = acc; G.watchers.forEach(f => f(G.mk())) } };
    window.__geo = G;
    const geo = { getCurrentPosition(ok) { setTimeout(() => ok(G.mk()), 0) }, watchPosition(ok) { const i = ++G.id; G.watchers.set(i, ok); setTimeout(() => ok(G.mk()), 0); return i }, clearWatch(i) { G.watchers.delete(i) } };
    Object.defineProperty(navigator, 'geolocation', { configurable: true, get: () => geo });
  }
}

/** Otevře aplikaci s pevným časem, polohou a podvrženými službami. time:null = skutečný čas. */
export async function openApp(page, { url = '/app/', time = T0, mock, storage, here = ME, wait = true, fakeGeo = false, speechRec = false, ip } = {}) {
  const context = page.context();
  const m = mock || new Mock(page, { t0: time == null ? Date.now() : T0 });   // jízdní řád je vždy vztažen k T0 (nebo ke skutečnému času)
  if (!mock) await m.install(context);
  await context.grantPermissions(['geolocation', 'notifications']);
  if (ip) await context.setExtraHTTPHeaders({ 'cf-connecting-ip': ip });
  if (here) await context.setGeolocation({ latitude: here[0], longitude: here[1], accuracy: 8 });
  if (time != null) await page.clock.install({ time });
  await page.addInitScript(hooks, { fakeGeo: fakeGeo ? (here || ME) : null, speechRec });
  if (storage) await page.addInitScript((s) => { if (sessionStorage.getItem('__seeded')) return; sessionStorage.setItem('__seeded', '1'); for (const [k, v] of Object.entries(s)) localStorage.setItem('stihnu.' + k, JSON.stringify(v)) }, storage);
  await page.goto(url);
  if (wait) await page.waitForFunction(() => window.L && document.getElementById('verNo')?.textContent);
  return m;
}

/** Klepnutí do mapy na zeměpisné souřadnice (mapa se nejdřív posune tak, aby bod byl ve viditelné horní části). */
export async function tapMap(page, lat, lon, mapIndex = 0) {
  const pt = await page.evaluate(([lat, lon, i]) => { const m = window.__maps[i]; m.setView([lat, lon], Math.max(m.getZoom(), 16), { animate: false }); const h = m.getContainer().clientHeight; m.panBy([0, h * 0.25], { animate: false });
    const p = m.latLngToContainerPoint([lat, lon]), r = m.getContainer().getBoundingClientRect(); return { x: r.left + p.x, y: r.top + p.y } }, [lat, lon, mapIndex]);
  await page.mouse.click(pt.x, pt.y);
}
/** Značky vozidel na mapě: [{id, name, lat, lon, gps, mine, free}] */
export const vehicles = (page, mapIndex = 0) => page.evaluate((i) => { const o = []; window.__maps[i].eachLayer(l => { if (l._v && l.getLatLng) { const ll = l.getLatLng(), el = l.getElement(); o.push({ id: l._v.id, name: l._v.name, lat: ll.lat, lon: ll.lng, gps: !!(el && el.querySelector('.veh.gps')), mine: !!(el && el.querySelector('.veh.mine')), free: !!l._v.free }) } }); return o }, mapIndex);

/** Sběr chyb konzole a neodchycených výjimek. */
export function watchErrors(page) {
  const errs = [];
  page.on('pageerror', e => errs.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|net::ERR_/.test(m.text())) errs.push('console: ' + m.text()) });
  return errs;
}
