// Testy jádra žebříčku s úložištěm v paměti: node --experimental-strip-types test/core.test.mts
import { register, auth, addRuns, board, deleteMe, validateRun, scoreOf, cleanNick, ApiError, type Store } from "../lib/core.mts";

class Mem implements Store {
  m = new Map<string, string>();
  async get(k: string) { const v = this.m.get(k); return v == null ? null : JSON.parse(v) }
  async setJSON(k: string, v: unknown, o?: { onlyIfNew?: boolean }) { if (o?.onlyIfNew && this.m.has(k)) return { modified: false }; this.m.set(k, JSON.stringify(v)); return { modified: true } }
  async delete(k: string) { this.m.delete(k) }
  async list(o?: { prefix?: string }) { return { blobs: [...this.m.keys()].filter(k => !o?.prefix || k.startsWith(o.prefix)).map(key => ({ key })) } }
}
let n = 0, fail = 0;
const ok = (c: unknown, msg: string) => { n++; if (!c) { fail++; console.log("✗", msg) } else console.log("✓", msg) };
const rejects = async (p: Promise<unknown>, status: number, msg: string) => { try { await p; ok(false, msg) } catch (e) { ok(e instanceof ApiError && e.status === status, msg + " (" + (e as Error).message + ")") } };

const s = new Mem(), now = Date.now();
const a = await register(s, "Honza");
ok(a.token.length === 48 && a.uid.length === 36, "registrace vrací uid a token");
await rejects(register(s, "honza"), 409, "stejná přezdívka jinými písmeny je obsazená");
await rejects(register(s, "Hónza"), 409, "i s diakritikou");
await rejects(register(s, "ab"), 400, "krátká přezdívka");
await rejects(register(s, "<script>"), 400, "zakázané znaky");
ok(cleanNick("  Kutnohorský   běžec ") === "Kutnohorský běžec", "přezdívka se očistí");
const b = await register(s, "Běžec_2");
const ua = await auth(s, "Bearer " + a.uid + ":" + a.token);
ok(ua.nick === "Honza", "přihlášení tokenem");
await rejects(auth(s, "Bearer " + a.uid + ":" + "0".repeat(48)), 401, "špatný token");
await rejects(auth(s, null), 401, "bez přihlášení");

const run = (o: object) => ({ id: Math.floor(now + Math.random() * 1e6), date: now - 60e3, stop: "Kutná Hora hl.n.", line: "R9", status: "ok", dist: 1200, dur: 480, avg: 99, margin: 25, ...o });
ok(validateRun(run({})).avg === 9, "rychlost přepočítá server (klient poslal 99)");
ok(scoreOf({ status: "ok", dist: 1200, avg: 9, margin: 25 }) === 24 + 16 + 25, "body: 24 + 16 + 25");
const r1 = await addRuns(s, ua, [run({ id: 1 }), run({ id: 2, dist: 3000, dur: 300 }), run({ id: 3, status: "missed", margin: -40 }), run({ id: 4, dist: 50 })]);
ok(r1.accepted.length === 2 && r1.rejected.length === 2, "přijaty 2, odmítnuty 2 (36 km/h a 50 m)");
const ub = await auth(s, "Bearer " + b.uid + ":" + b.token);
await addRuns(s, ub, [run({ id: 10, stop: "Kolín", dist: 2500, dur: 700, margin: 70 }), run({ id: 11, stop: "Kutná Hora hl.n.", dist: 1800, dur: 500, margin: 10 })]);
await addRuns(s, ua, [run({ id: 5, stop: "Kutná Hora, hlavní nádraží", dist: 900, dur: 400, margin: 200 })]);
await addRuns(s, ua, [run({ id: 1 })]); // opakované odeslání se nezdvojí
const bd = await board(s, 7, a.uid);
ok(bd.players.length === 2 && bd.players[0].pts >= bd.players[1].pts, "hráči seřazení podle bodů");
ok(bd.players.find(p => p.nick === "Honza")!.runs === 3, "opakovaný doběh se nezapočetl dvakrát");
ok(bd.stations.find(x => x.stop === "Kutná Hora hl.n.")!.nick === "Běžec_2", "král stanice Kutná Hora hl.n.");
ok(bd.stations.filter(x => /Kutná Hora/.test(x.stop)).length === 1, "„hl.n.“ a „hlavní nádraží“ je jedna stanice");
ok(bd.me?.nick === "Honza", "moje pořadí");
ok(!JSON.stringify(bd).includes("token") && !JSON.stringify(bd).includes(a.uid), "žebříček neprozradí token ani ID");
await addRuns(s, ua, [run({ id: 20, date: now - 20 * 864e5 })]).catch(() => 0);
ok((await board(s, 7)).total.runs === 5, "starý doběh mimo týden (a mimo povolené 3 dny)");
await deleteMe(s, ua);
ok((await board(s, 0)).players.length === 1 && (await register(s, "Honza")).nick === "Honza", "smazání účtu uvolní data i přezdívku");
console.log(`\n${n - fail}/${n} testů prošlo`); if (fail) process.exit(1);
