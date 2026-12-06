import type { Config } from "@netlify/functions";
import { auth, board } from "../../lib/core.mts";
import { store, json, handle } from "../../lib/http.mts";

// GET /api/board?days=7|30|0 – hráči, nejlepší doběhy, králové stanic; s přihlášením i moje pořadí
export default async (req: Request) => handle(async () => {
  const s = store();
  const days = [7, 30, 0].includes(Number(new URL(req.url).searchParams.get("days"))) ? Number(new URL(req.url).searchParams.get("days")) : 7;
  let me: string | null = null;
  if (req.headers.get("authorization")) { try { me = (await auth(s, req.headers.get("authorization"))).uid } catch { /* anonymně */ } }
  return json(await board(s, days, me));
});

export const config: Config = {
  path: "/api/board",
  method: "GET",
  rateLimit: { windowLimit: 60, windowSize: 60, aggregateBy: ["ip", "domain"] },
};
