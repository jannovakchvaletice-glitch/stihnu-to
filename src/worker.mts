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
interface Env { ZEBRICEK: KV; ASSETS: { fetch(r: Request): Promise<Response> }; RL_REG?: RL; RL_RUNS?: RL; RL_BOARD?: RL; RL_FB?: RL; RL_ADM?: RL; RL_GPS?: RL; GOLEMIO_TOKEN?: string;
  ADMIN_TOKEN?: string; ADMIN_HASH?: string }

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
  if (!(await isAdmin(req, env))) return json({ error: "Nepřihlášeno." }, 401);
  if (m === "DELETE") {
    const id = new URL(req.url).searchParams.get("id") ?? ""; if (!/^[0-9]{16}-[0-9a-f]{8}$/.test(id)) return json({ error: "Špatné id." }, 400);
    await kv.delete("fb:" + id); return json({ deleted: true });
  }
  if (m === "GET") {
    const keys: string[] = []; let cursor: string | undefined;
    do { const r = await kv.list({ prefix: "fb:", cursor }); r.keys.forEach(k => keys.push(k.name)); cursor = r.list_complete || keys.length >= 500 ? undefined : r.cursor } while (cursor);
    const items = (await Promise.all(keys.slice(0, 500).map(k => kv.get(k, "json")))).filter(Boolean);
    return json({ count: items.length, items });
  }
  return json({ error: "Nepodporováno." }, 405);
}

// ---- GPS polohy vozidel PID (Golemio, Operátor ICT) ----
// Jedno volání Golemio za ~20 s na datové centrum; všichni uživatelé dostávají kopii z mezipaměti (podmínky: zákaz vytěžování).
type GV = { t: string; l: string; y: string; a: number; o: number; b: number | null; d: number | null; s: string | null };
let mem: { at: number; v: GV[] } | null = null;
async function gpsAll(env: Env, ctx: any): Promise<GV[] | null> {
  if (!env.GOLEMIO_TOKEN) return null;
  if (mem && Date.now() - mem.at < 20000) return mem.v;
  const cache = (globalThis as any).caches?.default, ck = new Request("https://stihnuto.app/__cache/gps-v1");
  if (cache) { const c = await cache.match(ck); if (c) { const j = await c.json() as any; if (Date.now() - j.at < 25000) { mem = j; return j.v } } }
  const r = await fetch("https://api.golemio.cz/v2/public/vehiclepositions", { headers: { "X-Access-Token": env.GOLEMIO_TOKEN, "accept-encoding": "gzip" } });
  if (!r.ok) { console.error("golemio", r.status, (await r.text()).slice(0, 200)); return mem?.v ?? null }
  const j: any = await r.json(), v: GV[] = [];
  for (const f of j.features ?? []) {
    const g = f.geometry, p = f.properties ?? {};
    if (!g || g.type !== "Point" || !Array.isArray(g.coordinates) || !p.gtfs_trip_id) continue;
    if (p.state_position === "canceled" || p.state_position === "before_track") continue;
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
  return new Response(JSON.stringify({ at: mem?.at ?? Date.now(), src: "PID / Golemio (Operátor ICT)", v }), { headers: { "content-type": "application/json; charset=utf-8", "cache-control": "public, max-age=10" } });
}

async function api(req: Request, env: Env, path: string, ctx?: any): Promise<Response> {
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
    const d = Number(new URL(req.url).searchParams.get("days")), days = [7, 30, 0].includes(d) ? d : 7;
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
