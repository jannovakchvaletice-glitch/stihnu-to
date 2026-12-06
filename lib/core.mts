// Jádro veřejného žebříčku „Stihnu to?“ – nezávislé na úložišti (kvůli testům).
// Ukládají se jen čísla o dobíhání a přezdívka. Žádná poloha ani trasa.

export interface Store {
  get(key: string, opts?: { type?: "json"; consistency?: "strong" | "eventual" }): Promise<any>;
  setJSON(key: string, value: unknown, opts?: { onlyIfNew?: boolean }): Promise<{ modified: boolean }>;
  delete(key: string): Promise<void>;
  list(opts?: { prefix?: string }): Promise<{ blobs: { key: string }[] }>;
}

export interface Run {
  id: number; date: number; stop: string; line: string; status: "ok" | "late" | "missed";
  dist: number; dur: number; avg: number; margin: number; pts: number;
}
interface User { uid: string; nick: string; tokenHash: string; created: number }

export class ApiError extends Error {
  status: number;
  constructor(status: number, msg: string) { super(msg); this.status = status }
}

const MAX_RUNS = 300;
const enc = new TextEncoder();
async function sha256(s: string): Promise<string> {
  const h = await crypto.subtle.digest("SHA-256", enc.encode(s));
  return [...new Uint8Array(h)].map(b => b.toString(16).padStart(2, "0")).join("");
}
function randomToken(): string {
  const b = new Uint8Array(24); crypto.getRandomValues(b);
  return [...b].map(x => x.toString(16).padStart(2, "0")).join("");
}

/* ---------- přezdívka ---------- */
export function cleanNick(raw: unknown): string {
  const n = String(raw ?? "").normalize("NFC").replace(/\s+/g, " ").trim();
  if (n.length < 3 || n.length > 20) throw new ApiError(400, "Přezdívka musí mít 3 až 20 znaků.");
  if (!/^[\p{L}\p{N} _.\-]+$/u.test(n)) throw new ApiError(400, "Přezdívka smí obsahovat jen písmena, číslice, mezeru, tečku, pomlčku a podtržítko.");
  return n;
}
const nickKey = (n: string) => "nick/" + n.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]/g, "");

/* ---------- body (shodně s aplikací, ale počítá je server) ---------- */
export function scoreOf(r: Pick<Run, "status" | "dist" | "avg" | "margin">): number {
  if (r.status !== "ok") return 0;
  const m = r.margin;
  return Math.round(r.dist / 50 + Math.max(0, r.avg - 5) * 4 + (m <= 30 ? 25 : m <= 60 ? 15 : m <= 120 ? 8 : 0));
}

/* ---------- ověření doběhu: odmítnout nesmysly a chyby GPS ---------- */
export function validateRun(x: any, now = Date.now()): Run {
  const num = (v: unknown, min: number, max: number, name: string) => {
    const n = Number(v);
    if (!Number.isFinite(n) || n < min || n > max) throw new ApiError(400, "Neplatná hodnota: " + name);
    return n;
  };
  const status = x?.status;
  if (!["ok", "late", "missed"].includes(status)) throw new ApiError(400, "Neplatný výsledek.");
  const id = Math.round(num(x.id, 1, 1e15, "id"));
  const date = Math.round(num(x.date, now - 3 * 864e5, now + 5 * 60e3, "datum"));
  const dist = Math.round(num(x.dist, 100, 20000, "vzdálenost"));
  const dur = Math.round(num(x.dur, 20, 4 * 3600, "čas"));
  const margin = Math.round(num(x.margin, -2 * 3600, 6 * 3600, "rezerva"));
  const avg = +(dist / dur * 3.6).toFixed(1);                // počítá server, ne klient
  if (avg > 25) throw new ApiError(422, "Nereálná rychlost – zřejmě chyba GPS.");
  const txt = (v: unknown, max: number) => String(v ?? "").replace(/[\u0000-\u001f]/g, "").trim().slice(0, max);
  const r: Run = { id, date, stop: txt(x.stop, 80) || "?", line: txt(x.line, 20), status, dist, dur, avg, margin, pts: 0 };
  r.pts = scoreOf(r);
  return r;
}

/* ---------- účty ---------- */
export async function register(store: Store, rawNick: unknown) {
  const nick = cleanNick(rawNick);
  const uid = crypto.randomUUID();
  const reserved = await store.setJSON(nickKey(nick), { uid }, { onlyIfNew: true });
  if (!reserved.modified) throw new ApiError(409, "Tato přezdívka je už obsazená.");
  const token = randomToken();
  const user: User = { uid, nick, tokenHash: await sha256(token), created: Date.now() };
  await store.setJSON("user/" + uid, user);
  return { uid, nick, token };
}

export async function auth(store: Store, header: string | null): Promise<User> {
  const m = /^Bearer ([0-9a-f-]{36}):([0-9a-f]{48})$/.exec(header ?? "");
  if (!m) throw new ApiError(401, "Chybí přihlášení.");
  const user = (await store.get("user/" + m[1], { type: "json", consistency: "strong" })) as User | null;
  if (!user || user.tokenHash !== (await sha256(m[2]))) throw new ApiError(401, "Neplatné přihlášení.");
  return user;
}

export async function addRuns(store: Store, user: User, items: unknown[]) {
  if (!Array.isArray(items) || !items.length || items.length > 50) throw new ApiError(400, "Očekávám 1 až 50 doběhů.");
  const fresh: Run[] = []; const rejected: { id: unknown; reason: string }[] = [];
  for (const it of items) {
    try { fresh.push(validateRun(it)) } catch (e) { rejected.push({ id: (it as any)?.id, reason: (e as Error).message }) }
  }
  const key = "runs/" + user.uid;
  const cur = ((await store.get(key, { type: "json", consistency: "strong" })) as { nick: string; runs: Run[] } | null)?.runs ?? [];
  const byId = new Map(cur.map(r => [r.id, r]));
  for (const r of fresh) byId.set(r.id, r);
  const runs = [...byId.values()].sort((a, b) => b.date - a.date).slice(0, MAX_RUNS);
  await store.setJSON(key, { nick: user.nick, runs });
  return { accepted: fresh.map(r => ({ id: r.id, pts: r.pts })), rejected };
}

export async function deleteMe(store: Store, user: User) {
  await store.delete("runs/" + user.uid);
  await store.delete("user/" + user.uid);
  await store.delete(nickKey(user.nick));
}

/* ---------- žebříček ---------- */
export async function board(store: Store, days: number, meUid: string | null = null) {
  const since = days > 0 ? Date.now() - days * 864e5 : 0;
  const { blobs } = await store.list({ prefix: "runs/" });
  const all: (Run & { nick: string; uid: string })[] = [];
  await Promise.all(blobs.map(async b => {
    const d = (await store.get(b.key, { type: "json" })) as { nick: string; runs: Run[] } | null;
    if (!d) return;
    const uid = b.key.slice(5);
    for (const r of d.runs) if (r.date >= since) all.push({ ...r, nick: d.nick, uid });
  }));
  // hráči podle součtu bodů
  const per = new Map<string, { nick: string; uid: string; pts: number; runs: number; ok: number; dist: number }>();
  for (const r of all) {
    const p = per.get(r.uid) ?? { nick: r.nick, uid: r.uid, pts: 0, runs: 0, ok: 0, dist: 0 };
    p.pts += r.pts; p.runs++; if (r.status === "ok") { p.ok++; p.dist += r.dist }
    per.set(r.uid, p);
  }
  const players = [...per.values()].sort((a, b) => b.pts - a.pts || b.ok - a.ok)
    .map((p, i) => ({ rank: i + 1, nick: p.nick, pts: p.pts, runs: p.runs, ok: p.ok, dist: p.dist, me: p.uid === meUid }));
  // nejlepší jednotlivé doběhy
  const ok = all.filter(r => r.status === "ok");
  const runs = [...ok].sort((a, b) => b.pts - a.pts).slice(0, 30)
    .map(r => ({ nick: r.nick, stop: r.stop, line: r.line, dist: r.dist, dur: r.dur, avg: r.avg, margin: r.margin, pts: r.pts, date: r.date, me: r.uid === meUid }));
  // králové stanic: nejvíc bodů za jeden doběh na dané zastávce
  const kings = new Map<string, (typeof ok)[number]>();
  // stejná stanice se v datech jmenuje různě („Kutná Hora hl.n.“ / „Kutná Hora, hlavní nádraží“) – sjednotit
  const sk = (n: string) => n.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/hlavni nadrazi|hl\.? ?n\.?(?![a-z])/g, "hln").replace(/[^a-z0-9]/g, "");
  for (const r of ok) { const key = sk(r.stop), k = kings.get(key); if (!k || r.pts > k.pts) kings.set(key, r) }
  const stations = [...kings.values()].sort((a, b) => b.pts - a.pts).slice(0, 40)
    .map(r => ({ stop: r.stop, nick: r.nick, pts: r.pts, avg: r.avg, dist: r.dist, date: r.date, me: r.uid === meUid }));
  const me = players.find(p => p.me) ?? null;
  return { days, players: players.slice(0, 50), runs, stations, me, total: { players: players.length, runs: all.length }, at: Date.now() };
}
