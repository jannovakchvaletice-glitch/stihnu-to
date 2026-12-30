// Cloudflare Worker: statické stránky (public/) + API veřejného žebříčku na /api/*
// Logika je v lib/core.mts (stejná jako dřív na Netlify), zde jen napojení na úložiště KV.
import { register, auth, addRuns, deleteMe, board, ApiError, type Store } from "../lib/core.mts";

interface KV {
  get(key: string, type: "json"): Promise<any>;
  get(key: string): Promise<string | null>;
  put(key: string, value: string): Promise<void>;
  delete(key: string): Promise<void>;
  list(opts: { prefix?: string; cursor?: string }): Promise<{ keys: { name: string }[]; list_complete: boolean; cursor?: string }>;
}
interface RL { limit(o: { key: string }): Promise<{ success: boolean }> }
interface Env { ZEBRICEK: KV; ASSETS: { fetch(r: Request): Promise<Response> }; RL_REG?: RL; RL_RUNS?: RL; RL_BOARD?: RL; RL_FB?: RL; RL_ADM?: RL; RL_GPS?: RL; RL_GEO?: RL; GOLEMIO_TOKEN?: string; GEO_DEBUG?: string;
  ADMIN_TOKEN?: string; ADMIN_HASH?: string; READ_HASH?: string }

// Úložiště KV v podobě, kterou čeká jádro (dříve Netlify Blobs)
function kvStore(kv: KV): Store {
  return {
    get: (key) => kv.get(key, "json"),
    async setJSON(key, value, opts) {
      if (opts?.onlyIfNew && (await kv.get(key)) !== null) return { modified: false };
      await kv.put(key, JSON.stringify(value));
      return { modified: true };
    },
    delete: (key) => kv.delete(key),
    async list(opts) {
      const blobs: { key: string }[] = []; let cursor: string | undefined;
      do { const r = await kv.list({ prefix: opts?.prefix, cursor }); r.keys.forEach(k => blobs.push({ key: k.name })); cursor = r.list_complete ? undefined : r.cursor } while (cursor);
      return { blobs };
    },
  };
}

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });

async function limited(rl: RL | undefined, req: Request, name: string) {
  if (!rl) return false;
  try { const { success } = await rl.limit({ key: name + ":" + (req.headers.get("cf-connecting-ip") ?? "?") }); return !success } catch { return false }
}

// ---- bug log (poznámky uživatelů) ----
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, "0")).join("");
function same(a: string, b: string) { if (a.length !== b.length) return false; let r = 0; for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i); return r === 0 }
async function isAdmin(req: Request, env: Env) {
  const t = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "").trim(); if (!t) return false;
  if (env.ADMIN_TOKEN && same(t, env.ADMIN_TOKEN)) return true;
  if (env.ADMIN_HASH) return same(hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t))), env.ADMIN_HASH.toLowerCase());
  return false;
}
const clip = (v: unknown, n: number) => typeof v === "string" ? v.slice(0, n) : typeof v === "number" || typeof v === "boolean" ? v : undefined;
async function feedbackItems(env: Env): Promise<any[]> {
  const kv = env.ZEBRICEK, keys: string[] = []; let cursor: string | undefined;
  do { const r = await kv.list({ prefix: "fb:", cursor }); r.keys.forEach(k => keys.push(k.name)); cursor = r.list_complete || keys.length >= 500 ? undefined : r.cursor } while (cursor);
  return (await Promise.all(keys.slice(0, 500).map(k => kv.get(k, "json")))).filter(Boolean);
}
// čitelný výpis pro Clauda: ?since=<ms nebo ISO> jen novější; ?format=json pro strojové zpracování
async function feedbackRead(req: Request, env: Env): Promise<Response> {
  const u = new URL(req.url), sv = u.searchParams.get("since") ?? "", since = /^\d+$/.test(sv) ? +sv : sv ? Date.parse(sv) || 0 : 0;
  const items = (await feedbackItems(env)).filter((x: any) => x.at > since).sort((a: any, b: any) => b.at - a.at);
  if (u.searchParams.get("format") === "json") return json({ now: Date.now(), count: items.length, items });
  const fmt = (t: number) => new Date(t).toLocaleString("cs-CZ", { timeZone: "Europe/Prague" });
  const lines = ["BUG LOG – Stihnu to? (stihnuto.app)", "Stav k: " + fmt(Date.now()) + " · záznamů: " + items.length + (since ? " (od " + fmt(since) + ")" : ""), "Pro novější použij &since=" + Date.now(), ""];
  for (const x of items) { const m = x.meta ?? {};
    lines.push("=== " + fmt(x.at) + " · id " + x.id);
    lines.push(String(x.text));
    if (x.contact) lines.push("Kontakt: " + x.contact);
    const tech = [m.ver && "verze " + m.ver, m.mode && "režim " + m.mode, m.demo && "ukázka", m.pwa && "nainstalovaná", m.on === false && "offline", m.scr, x.country].filter(Boolean).join(" · ");
    if (tech) lines.push("Tech: " + tech); if (m.ua) lines.push("Prohlížeč: " + m.ua); lines.push("") }
  return new Response(lines.join("\n"), { headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex" } });
}
async function feedback(req: Request, env: Env, m: string): Promise<Response> {
  const kv = env.ZEBRICEK;
  if (m === "POST") {
    if (await limited(env.RL_FB, req, "fb")) return json({ error: "Příliš mnoho zpráv, zkuste to za chvíli." }, 429);
    let b: any; try { b = await req.json() } catch { return json({ error: "Neplatný požadavek." }, 400) }
    const text = typeof b?.text === "string" ? b.text.trim().slice(0, 2000) : "";
    if (text.length < 3) return json({ error: "Prázdná zpráva." }, 400);
    const meta: Record<string, unknown> = {};
    if (b?.meta && typeof b.meta === "object") for (const k of ["ver", "mode", "demo", "ua", "scr", "pwa", "on"]) { const v = clip(b.meta[k], 200); if (v !== undefined) meta[k] = v }
    const at = Date.now(), id = (9e15 - at).toString().padStart(16, "0") + "-" + crypto.randomUUID().slice(0, 8); // novější první
    const country = (req as any).cf?.country ?? null;
    await kv.put("fb:" + id, JSON.stringify({ id, at, text, contact: typeof b?.contact === "string" ? b.contact.trim().slice(0, 120) : "", meta, country }));
    return json({ ok: true }, 201);
  }
  if (await limited(env.RL_ADM, req, "adm")) return json({ error: "Příliš mnoho pokusů." }, 429);
  // jen čtení pro Clauda: klíč v adrese (?key=…), samostatný od hesla správce, jen GET
  const rk = new URL(req.url).searchParams.get("key");
  if (m === "GET" && rk && env.READ_HASH && same(hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(rk))), env.READ_HASH.toLowerCase())) return feedbackRead(req, env);
  if (!(await isAdmin(req, env))) return json({ error: "Nepřihlášeno." }, 401);
  if (m === "DELETE") {
    const id = new URL(req.url).searchParams.get("id") ?? ""; if (!/^[0-9]{16}-[0-9a-f]{8}$/.test(id)) return json({ error: "Špatné id." }, 400);
    await kv.delete("fb:" + id); return json({ deleted: true });
  }
  if (m === "GET") { const items = await feedbackItems(env); return json({ count: items.length, items }) }
  return json({ error: "Nepodporováno." }, 405);
}

// ---- GPS polohy vozidel PID (Golemio, Operátor ICT) ----
// Jedno volání Golemio za ~20 s na datové centrum; všichni uživatelé dostávají kopii z mezipaměti (podmínky: zákaz vytěžování).
type GV = { t: string; l: string; y: string; a: number; o: number; b: number | null; d: number | null; s: string | null };
const STALE = 90000;
let mem: { at: number; v: GV[] } | null = null, gpsBusy: Promise<GV[] | null> | null = null;
// souběžné dotazy v jednom isolatu sdílejí jediné stažení (jinak po vypršení mezipaměti každý z nich volal Golemio zvlášť)
function gpsAll(env: Env, ctx: any): Promise<GV[] | null> {
  if (!env.GOLEMIO_TOKEN) return Promise.resolve(null);
  if (mem && Date.now() - mem.at < 20000) return Promise.resolve(mem.v);
  return gpsBusy ??= gpsLoad(env, ctx).finally(() => { gpsBusy = null });
}
async function gpsLoad(env: Env, ctx: any): Promise<GV[] | null> {
  const cache = (globalThis as any).caches?.default, ck = new Request("https://stihnuto.app/__cache/gps-v1");
  if (cache) { const c = await cache.match(ck); if (c) { const j = await c.json() as any; if (Date.now() - j.at < 25000) { mem = j; return j.v } } }
  const r = await fetch("https://api.golemio.cz/v2/public/vehiclepositions", { headers: { "X-Access-Token": env.GOLEMIO_TOKEN, "accept-encoding": "gzip" } });
  if (!r.ok) { console.error("golemio", r.status, (await r.text()).slice(0, 200)); return mem && Date.now() - mem.at < STALE ? mem.v : null } // při výpadku jen krátce stará data, pak 502
  const j: any = await r.json(), v: GV[] = [];
  for (const f of j.features ?? []) {
    const g = f.geometry, p = f.properties ?? {};
    if (!g || g.type !== "Point" || !Array.isArray(g.coordinates) || !p.gtfs_trip_id) continue;
    if (/^(canceled|before_track)/.test(String(p.state_position ?? ""))) continue; // before_track i before_track_delayed: vozidlo ještě jede předchozí spoj
    v.push({ t: p.gtfs_trip_id, l: p.gtfs_route_short_name ?? "", y: p.route_type ?? "", a: +(+g.coordinates[1]).toFixed(5), o: +(+g.coordinates[0]).toFixed(5),
      b: typeof p.bearing === "number" ? p.bearing : null, d: typeof p.delay === "number" ? p.delay : null, s: p.state_position ?? null });
  }
  mem = { at: Date.now(), v };
  if (cache) { const put = cache.put(ck, new Response(JSON.stringify(mem), { headers: { "cache-control": "max-age=30" } })); ctx?.waitUntil ? ctx.waitUntil(put) : await put }
  return v;
}
async function gps(req: Request, env: Env, ctx: any): Promise<Response> {
  if (await limited(env.RL_GPS, req, "gps")) return json({ error: "Příliš mnoho požadavků." }, 429);
  if (!env.GOLEMIO_TOKEN) return json({ error: "GPS není nastaveno." }, 503);
  let all: GV[] | null; try { all = await gpsAll(env, ctx) } catch (e) { console.error(e); all = null }
  if (!all) return json({ error: "Zdroj GPS je nedostupný." }, 502);
  const u = new URL(req.url), trip = u.searchParams.get("trip"), bb = (u.searchParams.get("bb") ?? "").split(",").map(Number);
  let v = all;
  if (trip) v = all.filter(x => x.t === trip);
  else if (bb.length === 4 && bb.every(Number.isFinite)) { const [n, w, s, e] = bb; v = all.filter(x => x.a <= n && x.a >= s && x.o >= w && x.o <= e).slice(0, 1500) }
  else return json({ error: "Chybí oblast (bb) nebo spoj (trip)." }, 400);
  return new Response(JSON.stringify({ at: mem?.at ?? Date.now(), age: mem ? Math.max(0, Date.now() - mem.at) : 0, src: "PID / Golemio (Operátor ICT)", v }), { headers: { "content-type": "application/json; charset=utf-8", "cache-control": "public, max-age=10" } });
}

// ---- vyhledávání míst: Photon + Nominatim (OpenStreetMap), sloučené, s mezipamětí ----
const UA = "StihnuTo/1.0 (+https://stihnuto.app; bug log /app)";
type GH = { name: string; display_name: string; lat: number; lon: number; kind: string; src: string; score: number };
const nrm = (x: string) => x.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const hv = (a: number, b: number, c: number, d: number) => { const R = 6371e3, r = Math.PI / 180, x = Math.sin((c - a) * r / 2) ** 2 + Math.cos(a * r) * Math.cos(c * r) * Math.sin((d - b) * r / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(x)) };
function matchScore(q: string, text: string) { const qt = nrm(q).split(" ").filter(w => w.length > 1), t = " " + nrm(text) + " "; if (!qt.length) return 0;
  let h = 0; for (const w of qt) if (t.includes(" " + w) || t.includes(w)) h++; return h / qt.length }
const DBG: string[] = []; let photonDownUntil = 0;
async function photon(q: string, lat?: number, lon?: number): Promise<GH[]> {
  if (Date.now() < photonDownUntil) return [];
  let u = "https://photon.komoot.io/api/?limit=10&lang=default&bbox=12.09,48.55,18.87,51.06&q=" + encodeURIComponent(q);
  if (lat != null && lon != null) u += "&lat=" + lat + "&lon=" + lon + "&location_bias_scale=0.3";
  const r = await fetch(u, { headers: { "user-agent": UA } }); DBG.push("photon " + q + " → " + r.status); if (!r.ok) { if (r.status >= 500) photonDownUntil = Date.now() + 600000; return [] }
  const j: any = await r.json(); const out: GH[] = []; DBG.push("  n=" + (j.features?.length ?? 0));
  for (const f of j.features ?? []) { const p = f.properties ?? {}, c = f.geometry?.coordinates; if (!c) continue;
    if (p.countrycode && p.countrycode !== "CZ") continue;
    const street = [p.street, p.housenumber].filter(Boolean).join(" "), town = p.city || p.town || p.village || p.district || "";
    const name = p.name || street || town; if (!name) continue;
    const parts = [name, street && street !== name ? street : "", town && town !== name ? town : ""].filter(Boolean);
    out.push({ name, display_name: parts.join(", "), lat: +c[1], lon: +c[0], kind: (p.osm_key || "") + ":" + (p.osm_value || ""), src: "photon", score: 0 }) }
  return out }
async function nominatim(q: string, lat?: number, lon?: number): Promise<GH[]> {
  let u = "https://nominatim.openstreetmap.org/search?format=jsonv2&limit=8&accept-language=cs&countrycodes=cz&q=" + encodeURIComponent(q);
  if (lat != null && lon != null) u += "&viewbox=" + (lon - .6) + "," + (lat + .4) + "," + (lon + .6) + "," + (lat - .4);
  const r = await fetch(u, { headers: { "user-agent": UA, "accept-language": "cs" } }); DBG.push("nominatim " + q + " → " + r.status); if (!r.ok) return [];
  const j: any = await r.json(); DBG.push("  n=" + (Array.isArray(j) ? j.length : -1));
  return (Array.isArray(j) ? j : []).map((x: any) => ({ name: x.name || String(x.display_name).split(",")[0], display_name: String(x.display_name).split(",").slice(0, 4).join(",").trim(),
    lat: +x.lat, lon: +x.lon, kind: (x.category || "") + ":" + (x.type || ""), src: "nominatim", score: 0 })) }
async function geo(req: Request, env: Env, ctx: any): Promise<Response> {
  if (await limited(env.RL_GEO, req, "geo")) return json({ error: "Příliš mnoho hledání, zkuste to za chvíli." }, 429);
  const u = new URL(req.url), q = (u.searchParams.get("q") ?? "").trim().slice(0, 120);
  const num = (k: string, max: number) => { const s = u.searchParams.get(k), n = s === null || s.trim() === "" ? NaN : Number(s); return Number.isFinite(n) && Math.abs(n) <= max ? +n.toFixed(2) : undefined };
  let lat = num("lat", 90), lon = num("lon", 180); if (lat === undefined || lon === undefined) lat = lon = undefined; // neplatná poloha se ignoruje (dřív šlo NaN do dotazů na Photon/Nominatim i do řazení)
  if (q.length < 2) return json([]);
  const dbg = env.GEO_DEBUG === "1" && u.searchParams.has("dbg"); DBG.length = 0; // ladicí výpis jen při výslovném zapnutí (proměnná GEO_DEBUG), ne veřejně
  const cache = (globalThis as any).caches?.default, ck = new Request("https://stihnuto.app/__cache/geo-v1?" + new URLSearchParams({ q: nrm(q), lat: String(lat ?? ""), lon: String(lon ?? "") }));
  if (cache && !dbg) { const c = await cache.match(ck); if (c) return new Response(c.body, { headers: { "content-type": "application/json; charset=utf-8", "x-cache": "hit" } }) }
  const words = q.split(/\s+/).filter(Boolean), sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
  const score = (x: GH) => matchScore(q, x.display_name) * 10 + (x.src === "photon" ? .5 : 0) + (/amenity|office|building|tourism|shop|leisure|railway|public_transport/.test(x.kind) ? .3 : 0)
    - (lat != null && lon != null ? Math.min(3, hv(lat, lon, x.lat, x.lon) / 100000) : 0);
  // 1. kolo: celý dotaz (Nominatim max. 1 dotaz za sekundu → zde jen jeden)
  let all = (await Promise.all([photon(q, lat, lon).catch(() => []), nominatim(q, lat, lon).catch(() => [])])).flat();
  // 2. kolo, když nic neobsahuje všechna slova: „název + ulice/místo“ → hledat zvlášť název a zvlášť poslední slovo/slova a upřednostnit shodu v blízkosti
  if (words.length >= 2 && !all.some(x => matchScore(q, x.display_name) >= 1)) {
    const extra: GH[] = [], near: { k: number; pts: GH[] }[] = [];
    for (const k of [1, 2]) { if (words.length - k < 1) break;
      const head = words.slice(0, -k).join(" "), tail = words.slice(-k).join(" ");
      const [h, t] = await Promise.all([photon(head, lat, lon).catch(() => []), photon(tail, lat, lon).catch(() => [])]);
      extra.push(...h); near.push({ k, pts: t }) }
    await sleep(1100); extra.push(...await nominatim(words.slice(0, -1).join(" "), lat, lon).catch(() => []));
    // ulice/místo z konce dotazu dohledat jen v okolí nalezených kandidátů (Nominatim, ohraničená oblast)
    if (extra.length && !near.some(n => n.pts.length)) {
      const la = extra.map(x => x.lat), lo = extra.map(x => x.lon);
      const vb = [Math.min(...lo) - .01, Math.max(...la) + .01, Math.max(...lo) + .01, Math.min(...la) - .01].join(",");
      await sleep(1100);
      const tail = words[words.length - 1];
      const r = await fetch("https://nominatim.openstreetmap.org/search?format=jsonv2&limit=10&accept-language=cs&countrycodes=cz&bounded=1&viewbox=" + vb + "&q=" + encodeURIComponent(tail), { headers: { "user-agent": UA } }).catch(() => null);
      DBG.push("nominatim (okolí) " + tail + " → " + (r ? r.status : "chyba"));
      const j: any = r && r.ok ? await r.json().catch(() => []) : [];
      if (Array.isArray(j) && j.length) near.push({ k: 1, pts: j.map((x: any) => ({ name: x.name, display_name: "", lat: +x.lat, lon: +x.lon, kind: "", src: "nominatim", score: 0 })) });
    }
    for (const x of extra) { const t = near.find(n => n.pts.some(p => hv(p.lat, p.lon, x.lat, x.lon) < 400)); if (t) { x.display_name += " · poblíž: " + words.slice(-t.k).join(" "); (x as any).bonus = 6 } }
    all = all.concat(extra) }
  for (const x of all) x.score = score(x) + ((x as any).bonus ?? 0);
  all.sort((a, b) => b.score - a.score);
  const out: GH[] = []; for (const x of all) { if (out.some(y => hv(x.lat, x.lon, y.lat, y.lon) < 80)) continue; out.push(x); if (out.length >= 8) break }
  const body = JSON.stringify(out.map(x => ({ name: x.name, display_name: x.display_name, lat: x.lat, lon: x.lon, src: x.src })));
  if (dbg) return json({ dbg: DBG, out });
  if (cache && out.length) { const put = cache.put(ck, new Response(body, { headers: { "cache-control": "max-age=86400" } })); ctx?.waitUntil ? ctx.waitUntil(put) : await put }
  return new Response(body, { headers: { "content-type": "application/json; charset=utf-8" } });
}

async function api(req: Request, env: Env, path: string, ctx?: any): Promise<Response> {
  if (path === "/api/geo" && req.method === "GET") return geo(req, env, ctx);
  if (path === "/api/gps" && req.method === "GET") return gps(req, env, ctx);
  if (path === "/api/feedback") return feedback(req, env, req.method);
  const s = kvStore(env.ZEBRICEK), m = req.method;
  if (path === "/api/register" && m === "POST") {
    if (await limited(env.RL_REG, req, "reg")) return json({ error: "Příliš mnoho pokusů, zkuste to za chvíli." }, 429);
    let body: any; try { body = await req.json() } catch { throw new ApiError(400, "Neplatný požadavek.") }
    return json(await register(s, body?.nick), 201);
  }
  if (path === "/api/runs" && m === "POST") {
    if (await limited(env.RL_RUNS, req, "runs")) return json({ error: "Příliš mnoho požadavků." }, 429);
    const user = await auth(s, req.headers.get("authorization"));
    let body: any; try { body = await req.json() } catch { throw new ApiError(400, "Neplatný požadavek.") }
    return json(await addRuns(s, user, Array.isArray(body) ? body : [body]));
  }
  if (path === "/api/board" && m === "GET") {
    if (await limited(env.RL_BOARD, req, "board")) return json({ error: "Příliš mnoho požadavků." }, 429);
    const dq = new URL(req.url).searchParams.get("days"), d = dq === null || dq.trim() === "" ? 7 : Number(dq), days = [7, 30, 0].includes(d) ? d : 7;
    let me: string | null = null;
    if (req.headers.get("authorization")) { try { me = (await auth(s, req.headers.get("authorization"))).uid } catch { /* anonymně */ } }
    return json(await board(s, days, me));
  }
  if (path === "/api/me" && (m === "GET" || m === "DELETE")) {
    const user = await auth(s, req.headers.get("authorization"));
    if (m === "DELETE") { await deleteMe(s, user); return json({ deleted: true }) }
    return json({ uid: user.uid, nick: user.nick });
  }
  return json({ error: "Nenalezeno." }, 404);
}

export default {
  async fetch(req: Request, env: Env, ctx?: any): Promise<Response> {
    const path = new URL(req.url).pathname;
    if (path.startsWith("/api/")) {
      try { return await api(req, env, path, ctx) }
      catch (e) { if (e instanceof ApiError) return json({ error: e.message }, e.status); console.error(e); return json({ error: "Chyba serveru." }, 500) }
    }
    return env.ASSETS.fetch(req);
  },
};
