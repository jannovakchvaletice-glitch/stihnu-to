// Testy workeru (src/worker.mts) s úložištěm KV, rate limity, mezipamětí a externími službami v paměti.
// Spuštění: node --experimental-strip-types test/worker.test.mts
import { createHash } from "node:crypto";

const sha = (s: string) => createHash("sha256").update(s).digest("hex");
let n = 0, fail = 0;
const ok = (c: unknown, msg: string) => { n++; if (!c) { fail++; console.log("✗", msg) } else console.log("✓", msg) };
const eq = (a: unknown, b: unknown, msg: string) => ok(JSON.stringify(a) === JSON.stringify(b), msg + (JSON.stringify(a) === JSON.stringify(b) ? "" : " – čekal " + JSON.stringify(b) + ", dostal " + JSON.stringify(a)));

/* ---------- prostředí v paměti ---------- */
class KV {
  m = new Map<string, string>(); reads = 0;
  async get(k: string, t?: string) { this.reads++; const v = this.m.get(k); return v == null ? null : t === "json" ? JSON.parse(v) : v }
  async put(k: string, v: string) { this.m.set(k, v) }
  async delete(k: string) { this.m.delete(k) }
  async list(o: { prefix?: string; cursor?: string }) { // stránkování po 3 klíčích, aby se prověřil kurzor
    const keys = [...this.m.keys()].filter(k => !o.prefix || k.startsWith(o.prefix)).sort(), at = o.cursor ? +o.cursor : 0, page = keys.slice(at, at + 3);
    return { keys: page.map(name => ({ name })), list_complete: at + 3 >= keys.length, cursor: String(at + 3) } }
}
class Cache { m = new Map<string, { body: string; headers: Headers }>();
  async match(r: Request) { const e = this.m.get(r.url); return e ? new Response(e.body, { headers: e.headers }) : undefined }
  async put(r: Request, res: Response) { this.m.set(r.url, { body: await res.text(), headers: res.headers }) } }
const rl = (success = true) => ({ calls: [] as string[], success, async limit(o: { key: string }) { this.calls.push(o.key); return { success: this.success } } });

let NOW = Date.parse("2026-06-15T08:00:00Z"); const realNow = Date.now; Date.now = () => NOW;
type Up = (u: URL, init?: RequestInit) => Response | Promise<Response>;
let upstream: Up = () => new Response("[]"); const upCalls: { url: string; t: number; headers: Record<string, string> }[] = [];
(globalThis as any).fetch = async (input: any, init?: any) => { const u = new URL(typeof input === "string" ? input : input.url);
  upCalls.push({ url: u.href, t: realNow(), headers: Object.fromEntries(new Headers(init?.headers ?? {}).entries()) }); return upstream(u, init) };
let cache = new Cache(); Object.defineProperty(globalThis, "caches", { configurable: true, get: () => ({ default: cache }) });

const freshWorker = async () => (await import("../src/worker.mts?" + Math.random())).default;
function mkEnv(extra: Record<string, unknown> = {}) {
  return { ZEBRICEK: new KV(), ASSETS: { fetch: async () => new Response("asset") }, RL_REG: rl(), RL_RUNS: rl(), RL_BOARD: rl(), RL_FB: rl(), RL_ADM: rl(), RL_GPS: rl(), RL_GEO: rl(),
    ADMIN_HASH: sha("heslo-spravce"), READ_HASH: sha("cteci-klic"), ...extra } as any;
}
const ctx = { waitUntil(p: Promise<unknown>) { return p } };
async function call(w: any, env: any, method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
  const r: Response = await w.fetch(new Request("https://stihnuto.app" + path, { method, headers: { "cf-connecting-ip": "1.2.3.4", ...(body !== undefined ? { "content-type": "application/json" } : {}), ...headers }, body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body) }), env, ctx);
  const text = await r.text(); let json: any = null; try { json = JSON.parse(text) } catch { /* text */ }
  return { status: r.status, json, text, headers: r.headers };
}

/* ================= směrování, žebříček ================= */
{
  const w = await freshWorker(), env = mkEnv();
  eq((await call(w, env, "GET", "/")).text, "asset", "mimo /api/ obsluhují statické soubory");
  eq((await call(w, env, "GET", "/api/neznamy")).status, 404, "neznámý endpoint → 404");
  eq((await call(w, env, "GET", "/api/register")).status, 404, "GET /api/register → 404");
  eq((await call(w, env, "POST", "/api/register", "{nejson")).status, 400, "registrace: neplatný JSON → 400");
  eq((await call(w, env, "POST", "/api/register", { nick: "ab" })).status, 400, "registrace: krátká přezdívka → 400");
  const a = await call(w, env, "POST", "/api/register", { nick: "Tester" });
  ok(a.status === 201 && a.json.token.length === 48, "registrace → 201 a token");
  eq((await call(w, env, "POST", "/api/register", { nick: "tester" })).status, 409, "obsazená přezdívka → 409");
  eq(a.headers.get("cache-control"), "no-store", "odpovědi API mají cache-control: no-store");
  const auth = { authorization: "Bearer " + a.json.uid + ":" + a.json.token };
  eq((await call(w, env, "POST", "/api/runs", [{}])).status, 401, "doběhy bez přihlášení → 401");
  eq((await call(w, env, "POST", "/api/runs", "x", auth)).status, 400, "doběhy: neplatný JSON → 400");
  const run = { id: 1, date: NOW - 60000, stop: "Kutná Hora hl.n.", line: "R9", status: "ok", dist: 1200, dur: 480, margin: 25 };
  const r = await call(w, env, "POST", "/api/runs", [run, { ...run, id: 2, dist: 50 }, { ...run, id: 3, date: NOW - 4 * 864e5 }], auth);
  ok(r.status === 200 && r.json.accepted.length === 1 && r.json.rejected.length === 2, "doběhy: 1 přijat, 2 odmítnuty (krátký, starý)");
  eq((await call(w, env, "POST", "/api/runs", run, auth)).json.accepted.length, 1, "doběhy: jeden objekt místo pole se přijme");
  eq((await call(w, env, "POST", "/api/runs", Array.from({ length: 51 }, (_, i) => ({ ...run, id: 100 + i })), auth)).status, 400, "doběhy: víc než 50 najednou → 400");
  const b = await call(w, env, "GET", "/api/board?days=7", undefined, auth);
  ok(b.status === 200 && b.json.players.length === 1 && b.json.me?.nick === "Tester" && b.json.players[0].pts === 65, "žebříček: hráč, body 65, moje pořadí");
  ok(!b.text.includes(a.json.token) && !b.text.includes(a.json.uid), "žebříček neprozradí token ani uid");
  eq((await call(w, env, "GET", "/api/board?days=30")).json.days, 30, "žebříček: days=30");
  eq((await call(w, env, "GET", "/api/board?days=0")).json.days, 0, "žebříček: days=0 (vše)");
  eq((await call(w, env, "GET", "/api/board?days=999")).json.days, 7, "žebříček: neplatné days → 7");
  eq((await call(w, env, "GET", "/api/board")).json.days, 7, "[CHYBA B6] žebříček: chybějící days → výchozí 7 (týden)");
  eq((await call(w, env, "GET", "/api/board", undefined, { authorization: "Bearer nesmysl" })).json.me, null, "žebříček: neplatné přihlášení → anonymně");
  eq((await call(w, env, "GET", "/api/me", undefined, auth)).json.nick, "Tester", "GET /api/me");
  eq((await call(w, env, "GET", "/api/me")).status, 401, "GET /api/me bez přihlášení → 401");
  eq((await call(w, env, "POST", "/api/me", {}, auth)).status, 404, "POST /api/me → 404");
  eq((await call(w, env, "DELETE", "/api/me", undefined, auth)).json, { deleted: true }, "DELETE /api/me");
  eq((await call(w, env, "GET", "/api/me", undefined, auth)).status, 401, "po smazání účtu už přihlášení neplatí");
  eq((await call(w, env, "GET", "/api/board?days=0")).json.players.length, 0, "po smazání účtu zmizí ze žebříčku");
  // rate limity
  eq(env.RL_REG.calls[0], "reg:1.2.3.4", "rate limit se počítá podle IP adresy");
  const lim = mkEnv({ RL_REG: rl(false), RL_RUNS: rl(false), RL_BOARD: rl(false), RL_FB: rl(false), RL_ADM: rl(false), RL_GPS: rl(false), RL_GEO: rl(false), GOLEMIO_TOKEN: "t" });
  eq([(await call(w, lim, "POST", "/api/register", { nick: "Tester2" })).status, (await call(w, lim, "POST", "/api/runs", [run], auth)).status, (await call(w, lim, "GET", "/api/board")).status,
    (await call(w, lim, "POST", "/api/feedback", { text: "abc" })).status, (await call(w, lim, "GET", "/api/feedback")).status, (await call(w, lim, "GET", "/api/gps?bb=1,2,3,4")).status, (await call(w, lim, "GET", "/api/geo?q=Praha")).status],
    [429, 429, 429, 429, 429, 429, 429], "překročený limit → 429 na všech omezených endpointech");
  const broken = mkEnv({ RL_BOARD: { async limit() { throw new Error("x") } } });
  eq((await call(w, broken, "GET", "/api/board")).status, 200, "selhání rate limiteru požadavek nezablokuje");
  // škálování žebříčku: počet čtení KV na jeden dotaz
  const big = mkEnv(); for (let i = 0; i < 60; i++) await big.ZEBRICEK.put("runs/u" + i, JSON.stringify({ nick: "N" + i, runs: [{ ...run, id: i, avg: 9, pts: 65 }] }));
  big.ZEBRICEK.reads = 0; await call(w, big, "GET", "/api/board?days=7");
  console.log("  MĚŘENÍ: /api/board při 60 hráčích = " + big.ZEBRICEK.reads + " čtení KV na jeden dotaz (roste lineárně s počtem hráčů)");
  ok(big.ZEBRICEK.reads >= 60, "žebříček čte při každém dotazu data všech hráčů (viz návrh O6)");
}

/* ================= bug log ================= */
{
  const w = await freshWorker(), env = mkEnv();
  eq((await call(w, env, "POST", "/api/feedback", "{")).status, 400, "bug log: neplatný JSON → 400");
  eq((await call(w, env, "POST", "/api/feedback", { text: "ab" })).status, 400, "bug log: prázdná zpráva → 400");
  eq((await call(w, env, "POST", "/api/feedback", { text: "První <script>alert(1)</script>", contact: "a@b.cz", meta: { ver: "48", mode: "spoj", zlo: "x", ua: "U".repeat(500) } })).status, 201, "bug log: odeslání → 201");
  NOW += 1000; await call(w, env, "POST", "/api/feedback", { text: "Druhá poznámka", meta: "nesmysl" }); NOW += 1000;
  for (let i = 0; i < 3; i++) { await call(w, env, "POST", "/api/feedback", { text: "Další " + i }); NOW += 1000 }
  eq((await call(w, env, "GET", "/api/feedback")).status, 401, "bug log: čtení bez hesla → 401");
  eq((await call(w, env, "GET", "/api/feedback", undefined, { authorization: "Bearer spatne" })).status, 401, "bug log: špatné heslo → 401");
  const adm = { authorization: "Bearer heslo-spravce" };
  const list = await call(w, env, "GET", "/api/feedback", undefined, adm);
  ok(list.status === 200 && list.json.count === 5 && list.json.items[0].text === "Další 2", "bug log: správce vidí vše (i přes stránkování KV), nejnovější první");
  const first = list.json.items[4];
  ok(first.meta.ver === "48" && first.meta.zlo === undefined && first.meta.ua.length === 200, "bug log: z technických údajů se uloží jen povolené klíče, zkrácené");
  eq((await call(w, env, "GET", "/api/feedback?key=spatny")).status, 401, "čtecí klíč: špatný → 401");
  const rd = await call(w, env, "GET", "/api/feedback?key=cteci-klic");
  ok(rd.status === 200 && /text\/plain/.test(rd.headers.get("content-type") || "") && rd.text.includes("Druhá poznámka") && rd.text.includes("Kontakt: a@b.cz"), "čtecí klíč: textový výpis");
  eq(rd.headers.get("x-robots-tag"), "noindex", "čtecí výpis má noindex");
  eq((await call(w, env, "GET", "/api/feedback?key=cteci-klic&format=json&since=" + (NOW - 2500))).json.count, 2, "čtecí klíč: since + format=json");
  eq((await call(w, env, "DELETE", "/api/feedback?key=cteci-klic&id=" + first.id)).status, 401, "čtecí klíč neumí mazat (DELETE → 401)");
  eq((await call(w, env, "GET", "/api/feedback", undefined, { authorization: "Bearer cteci-klic" })).status, 401, "čtecí klíč nefunguje jako heslo správce");
  eq((await call(w, env, "GET", "/api/feedback?key=heslo-spravce")).status, 401, "heslo správce nefunguje jako čtecí klíč v adrese");
  eq((await call(w, env, "DELETE", "/api/feedback?id=nesmysl", undefined, adm)).status, 400, "mazání: špatné id → 400");
  eq((await call(w, env, "DELETE", "/api/feedback?id=" + first.id, undefined, adm)).json, { deleted: true }, "mazání správcem");
  eq((await call(w, env, "GET", "/api/feedback", undefined, adm)).json.count, 4, "po smazání o jednu méně");
  eq((await call(w, env, "PUT", "/api/feedback", {}, adm)).status, 405, "PUT → 405");
  const sec = mkEnv({ ADMIN_TOKEN: "tajny-secret" });
  eq((await call(w, sec, "GET", "/api/feedback", undefined, { authorization: "Bearer tajny-secret" })).status, 200, "secret ADMIN_TOKEN má přednost");
  const none = mkEnv({ ADMIN_HASH: undefined, READ_HASH: undefined });
  eq([(await call(w, none, "GET", "/api/feedback", undefined, adm)).status, (await call(w, none, "GET", "/api/feedback?key=cteci-klic")).status], [401, 401], "bez nastaveného hesla se nepřihlásí nikdo");
}

/* ================= GPS (Golemio) ================= */
{
  const w = await freshWorker(); cache = new Cache();
  const feat = (id: string | null, lat: number, lon: number, state = "on_track", extra: object = {}) => ({ geometry: { type: "Point", coordinates: [lon, lat] }, properties: { gtfs_trip_id: id, gtfs_route_short_name: "9", route_type: "tram", bearing: 90, delay: 60, state_position: state, ...extra } });
  let golemio = 0, status = 200;
  upstream = (u, init) => { if (u.hostname !== "api.golemio.cz") return new Response("[]"); golemio++;
    return status !== 200 ? new Response("chyba", { status }) : Response.json({ features: [feat("1_1_1", 50.08, 14.43), feat("2_2_2", 50.09, 14.44, "before_track_delayed"), feat("3_3_3", 50.085, 14.435, "canceled"), feat(null, 50.08, 14.43), feat("4_4_4", 49.2, 16.6), { properties: { gtfs_trip_id: "x" } }] }) };
  eq((await call(w, mkEnv(), "GET", "/api/gps?bb=51,14,50,15")).status, 503, "GPS bez klíče → 503");
  const env = mkEnv({ GOLEMIO_TOKEN: "TAJNY-KLIC" });
  status = 500; eq((await call(w, env, "GET", "/api/gps?bb=51,14,50,15")).status, 502, "Golemio nedostupné a nic v mezipaměti → 502"); status = 200;
  eq((await call(w, env, "GET", "/api/gps")).status, 400, "GPS bez bb i trip → 400");
  const g = await call(w, env, "GET", "/api/gps?bb=51,14,50,15");
  eq(g.json.v.map((x: any) => x.t), ["1_1_1"], "GPS: jen vozidla v oblasti, bez before_track / canceled / bez spoje");
  eq(g.json.v[0], { t: "1_1_1", l: "9", y: "tram", a: 50.08, o: 14.43, b: 90, d: 60, s: "on_track" }, "GPS: tvar záznamu");
  ok(upCalls.some(c => c.url.includes("golemio") && c.headers["x-access-token"] === "TAJNY-KLIC"), "klíč se posílá jen v hlavičce na Golemio");
  ok(!g.text.includes("TAJNY-KLIC"), "klíč Golemio není v odpovědi");
  eq(g.headers.get("cache-control"), "public, max-age=10", "GPS: cache-control pro prohlížeč 10 s");
  const before = golemio; await call(w, env, "GET", "/api/gps?trip=4_4_4"); await call(w, env, "GET", "/api/gps?bb=51,14,50,15");
  eq(golemio, before, "GPS: do 20 s se Golemio znovu nevolá (mezipaměť v paměti)");
  eq((await call(w, env, "GET", "/api/gps?trip=4_4_4")).json.v.length, 1, "GPS: dotaz na konkrétní spoj nezávisí na oblasti");
  NOW += 21000; await call(w, env, "GET", "/api/gps?bb=51,14,50,15");
  eq(golemio, before, "GPS: po 20 s poslouží sdílená mezipaměť (Cache API), je-li mladší 25 s");
  NOW += 10000; await call(w, env, "GET", "/api/gps?bb=51,14,50,15");
  eq(golemio, before + 1, "GPS: po vypršení se Golemio zavolá jednou");
  // souběh: 5 dotazů ve stejný okamžik po vypršení mezipaměti
  NOW += 60000; const b2 = golemio; await Promise.all([1, 2, 3, 4, 5].map(() => call(w, env, "GET", "/api/gps?bb=51,14,50,15")));
  console.log("  MĚŘENÍ: 5 souběžných dotazů po vypršení mezipaměti = " + (golemio - b2) + " volání Golemio");
  eq(golemio - b2, 1, "[CHYBA B7] souběžné dotazy po vypršení mezipaměti mají vyvolat jediné volání Golemio");
  // výpadek zdroje: stará data se nesmí vydávat za čerstvá donekonečna
  status = 500; NOW += 10 * 60000; const stale = await call(w, env, "GET", "/api/gps?bb=51,14,50,15");
  console.log("  MĚŘENÍ: při výpadku Golemio po 10 minutách: stav " + stale.status + ", stáří dat " + Math.round((NOW - (stale.json?.at ?? NOW)) / 1000) + " s, vozidel " + (stale.json?.v?.length ?? 0));
  ok(stale.status === 502 || (stale.json.v.length === 0) || NOW - stale.json.at <= 90000, "[CHYBA B8] při delším výpadku Golemio se nevracejí 10 minut staré polohy jako platné");
  status = 200;
}

/* ================= vyhledávání míst ================= */
{
  let w = await freshWorker(); cache = new Cache(); const env = mkEnv();
  const ph = (name: string, lat: number, lon: number, p: object = {}) => ({ geometry: { coordinates: [lon, lat] }, properties: { name, countrycode: "CZ", city: "Praha", osm_key: "amenity", osm_value: "courthouse", ...p } });
  const nm = (name: string, lat: number, lon: number) => ({ name, display_name: name + ", Praha, Česko", lat: String(lat), lon: String(lon), category: "amenity", type: "x" });
  let photonStatus = 200;
  upstream = (u) => { const q = u.searchParams.get("q") || "";
    if (u.hostname === "photon.komoot.io") { if (photonStatus !== 200) return new Response("x", { status: photonStatus });
      return Response.json({ features: q === "Praha hlavní nádraží" ? [ph("Praha hlavní nádraží", 50.0831, 14.4353), ph("Praha hlavní nádraží", 50.0832, 14.4354), ph("Wien Hbf", 48.18, 16.37, { countrycode: "AT" })]
        : q === "Městský soud v Praze" ? [ph("Městský soud v Praze", 50.0795, 14.4195), ph("Městský soud v Praze", 50.0750, 14.4400, { street: "Hybernská" })] : q === "Spálená" ? [ph("Spálená", 50.0800, 14.4200, { osm_key: "highway" })] : [] }) }
    if (u.hostname === "nominatim.openstreetmap.org") return Response.json(q === "Praha hlavní nádraží" ? [nm("Praha hlavní nádraží", 50.0830, 14.4350), nm("Hlavní nádraží (metro)", 50.0840, 14.4370)] : []);
    return new Response("[]") };
  eq((await call(w, env, "GET", "/api/geo?q=a")).json, [], "hledání: dotaz kratší než 2 znaky → []");
  upCalls.length = 0;
  const r1 = await call(w, env, "GET", "/api/geo?q=" + encodeURIComponent("Praha hlavní nádraží") + "&lat=49.95&lon=15.27");
  ok(r1.status === 200 && r1.json[0].name === "Praha hlavní nádraží" && r1.json.every((x: any) => x.lat > 49), "hledání: sloučené výsledky Photon + Nominatim, jen ČR");
  eq(r1.json.length, 2, "hledání: výsledky blíž než 80 m se sloučí");
  eq(upCalls.length, 2, "hledání: jednoduchý dotaz = 1× Photon + 1× Nominatim");
  ok(upCalls.every(c => /StihnuTo/.test(c.headers["user-agent"] || "")), "hledání: služby dostávají identifikaci aplikace (User-Agent)");
  upCalls.length = 0; const r2 = await call(w, env, "GET", "/api/geo?q=" + encodeURIComponent("praha  HLAVNÍ nádraží") + "&lat=49.951&lon=15.274");
  ok(r2.headers.get("x-cache") === "hit" && upCalls.length === 0, "hledání: stejný dotaz (jiná velikost písmen, poloha zaokrouhlená) jde z mezipaměti");
  // „název + ulice“
  upCalls.length = 0; const t0 = realNow();
  const r3 = await call(w, env, "GET", "/api/geo?q=" + encodeURIComponent("Městský soud v Praze Spálená") + "&lat=50.08&lon=14.42");
  ok(r3.json[0].name === "Městský soud v Praze" && Math.abs(r3.json[0].lat - 50.0795) < 1e-6 && /poblíž: Spálená/.test(r3.json[0].display_name), "hledání „název + ulice“: vyhraje pobočka u zadané ulice");
  const nomi = upCalls.filter(c => c.url.includes("nominatim")).map(c => c.t);
  console.log("  MĚŘENÍ: „název + ulice“ = " + upCalls.filter(c => c.url.includes("photon")).length + "× Photon, " + nomi.length + "× Nominatim, celkem " + (realNow() - t0) + " ms");
  ok(nomi.every((t, i) => !i || t - nomi[i - 1] >= 1000), "hledání: mezi dotazy na Nominatim v rámci jednoho hledání je odstup ≥ 1 s");
  // výpadek Photonu
  photonStatus = 503; upCalls.length = 0;
  await call(w, env, "GET", "/api/geo?q=Kolin"); await call(w, env, "GET", "/api/geo?q=Caslav");
  eq(upCalls.filter(c => c.url.includes("photon")).length, 1, "hledání: po chybě 5xx se Photon 10 minut přeskakuje");
  photonStatus = 200;
  const bad = await call(w, env, "GET", "/api/geo?q=Praha&lat=abc&lon=def");
  ok(bad.status === 200 && !upCalls.some(c => /NaN/.test(c.url)), "[CHYBA B9] hledání: neplatná poloha (lat=abc) se nepředává dál jako NaN");
  const dbg = await call(w, env, "GET", "/api/geo?q=Praha&dbg=1");
  ok(dbg.status === 200 && !Array.isArray(dbg.json?.dbg), "[CHYBA B10] hledání: ladicí výpis (?dbg) není veřejně dostupný");
  // souběh: dva různé dotazy ve stejný okamžik = dva dotazy na Nominatim ve stejné vteřině
  w = await freshWorker(); cache = new Cache(); upCalls.length = 0;
  await Promise.all(["Brno", "Ostrava", "Plzen"].map(q => call(w, env, "GET", "/api/geo?q=" + q)));
  const ts = upCalls.filter(c => c.url.includes("nominatim")).map(c => c.t).sort((a, b) => a - b);
  console.log("  MĚŘENÍ: 3 souběžná hledání = " + ts.length + " dotazy na Nominatim v rozmezí " + (ts[ts.length - 1] - ts[0]) + " ms (pravidlo Nominatim: nejvýše 1 dotaz za sekundu za celou aplikaci)");
}

console.log(`\n${n - fail}/${n} testů prošlo`); if (fail) process.exit(1);
